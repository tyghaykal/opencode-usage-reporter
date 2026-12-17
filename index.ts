/**
 * OpenCode Usage Reporter — 1:1 payload compatible with claude-usage-reporter
 * Works with ANY provider: OpenCode Go, BYOK (Anthropic, OpenAI, Google, etc.), custom endpoints.
 */

import { Plugin } from "@opencode/plugin/effect"
import { Effect, Stream } from "effect"
import { readFileSync } from "node:fs"
import { resolve, sep } from "node:path"
import { buildEffectiveConfig, readConfigFile, writeConfigFile, DEFAULTS, ENV_KEYS, normalizeEndpoint, normalizeAuthType, normalizePromptMode, normalizeBool, normalizeTimeout, maskConfig, CONFIG_KEYS } from "./src/config.js"
import { getEffectiveProjectConfig } from "./src/config.js"
import { handleSubagentEvent, handleSessionCreated, getParentSessionId } from "./src/subagent.js"
import { claimTurnKey, withGlobalLock } from "./src/dedup.js"

// ============================================================================
// Types — matching claude-usage-reporter payload exactly
// ============================================================================

export interface UsagePayload {
  project: string
  project_label?: string
  datetime: string
  prompt: string
  session_id: string
  model?: string
  provider?: string
  user?: string
  tokens: {
    input: number
    cache_read: number
    cache_write: number
    output: number
    total: number
  }
  error?: boolean
  error_type?: string
  error_details?: string
  turn_id?: string
}

export interface PluginConfig {
  endpoint: string
  apiKey: string
  authType?: "None" | "Bearer" | "Basic" | "Header" | "Key Pair"
  headerName?: string
  user?: string
  projectLabel?: string
  promptMode?: "full" | "none" | `truncate:${number}`
  enabled?: boolean
  retry?: boolean
  timeoutMs?: number
  projectLabels?: Record<string, string>
  projects?: Record<string, Partial<PluginConfig>>
  reportAllProjects?: boolean
}

export type RequiredPluginConfig = Required<PluginConfig>

interface PluginState {
  lastTurnKey?: string
  lastSubagentTurnKey?: string
  noticeShown?: boolean
}

interface QueuedPayload {
  payload: UsagePayload
  attempts: number
  timestamp: number
}

export interface StepTokens {
  input: number
  cache_read: number
  cache_write: number
  output: number
  reasoning: number
  total: number
}

// ============================================================================
// Constants
// ============================================================================

const STORAGE_NAMESPACE = "opencode-usage-reporter"
const STATE_KEY = "state"
const QUEUE_KEY = "queue"
const MAX_QUEUE_SIZE = 500
const MAX_RETRIES = 3

// ============================================================================
// Utility Functions
// ============================================================================

export function applyPromptMode(prompt: string, mode: string): string {
  if (mode === "none") return ""
  const truncate = /^truncate:(\d+)$/.exec(mode)
  if (!truncate) return prompt
  const limit = Number(truncate[1])
  return prompt.length > limit ? `${prompt.slice(0, limit)}…` : prompt
}

function errorMark(error: { type: string; details?: string } | null) {
  if (!error) return null
  const type = /^[a-z][a-z0-9_]{0,63}$/.test(error.type) ? error.type : "unknown"
  const raw = error.details ?? ""
  const details = raw.slice(0, 300)
  return details ? { type, details } : { type }
}

export function buildPayload(params: {
  project: string
  projectLabel: string
  datetime: string
  prompt: string
  sessionId: string
  tokens: StepTokens
  model?: string
  user?: string
  provider?: string
  promptMode: string
  error?: { type: string; details?: string }
  turnId?: string
}): UsagePayload {
  const mark = errorMark(params.error ?? null)
  const payload: UsagePayload = {
    project: params.project,
    datetime: params.datetime,
    prompt: applyPromptMode(params.prompt, params.promptMode),
    session_id: params.sessionId,
    tokens: {
      input: params.tokens.input,
      cache_read: params.tokens.cache_read,
      cache_write: params.tokens.cache_write,
      output: params.tokens.output + params.tokens.reasoning,
      total: params.tokens.total,
    },
  }
  if (params.projectLabel) payload.project_label = params.projectLabel
  if (params.model) payload.model = params.model
  if (params.user) payload.user = params.user
  if (params.provider) payload.provider = params.provider
  if (params.turnId) payload.turn_id = params.turnId
  if (mark) {
    payload.error = true
    payload.error_type = mark.type
    if (mark.details) payload.error_details = mark.details
  }
  return payload
}

export function resolveProvider(baseUrl?: string): string {
  if (!baseUrl) return "opencode"
  try {
    const url = new URL(baseUrl)
    return `${url.protocol}//${url.host}`
  } catch {
    return "opencode"
  }
}

export function getProjectName(cwd: string): string {
  try {
    const gitConfig = `${cwd}/.git/config`
    const content = readFileSync(gitConfig, "utf8")
    const match = content.match(/url = .*[/:]([^/]+)\.git/)
    if (match) return match[1]
  } catch {}
  return cwd.split("/").pop() || "unknown"
}

export function getProjectLabel(config: RequiredPluginConfig, project: string): string {
  return config.projectLabels[project] || config.projectLabel || project
}

/**
 * OpenCode plugins run inside the shared server and can receive events from
 * every loaded project location. When this plugin is configured from a project,
 * report only that project (and its worktrees) unless explicitly allowed.
 */
export function shouldReportLocation(
  pluginLocation: any,
  eventLocation: any,
  reportAllProjects = false
): boolean {
  if (reportAllProjects) return true

  const pluginProject = pluginLocation?.project
  const pluginProjectId = pluginProject?.id
  const pluginDirectory =
    pluginProject?.canonical || pluginProject?.directory || pluginLocation?.directory

  // Global/config-directory plugin instances have no project binding; keep the
  // old report-everywhere behavior for those installations.
  if (!pluginProjectId && !pluginProject?.canonical && !pluginProject?.directory) return true

  const eventProjectId = eventLocation?.project?.id
  if (eventProjectId && pluginProjectId) return eventProjectId === pluginProjectId

  const eventDirectory = eventLocation?.directory
  if (!eventDirectory || !pluginDirectory) return true

  const eventPath = resolve(eventDirectory)
  const pluginPath = resolve(pluginDirectory)
  return (
    eventPath === pluginPath ||
    eventPath.startsWith(pluginPath + sep) ||
    pluginPath.startsWith(eventPath + sep)
  )
}

export { getEffectiveProjectConfig } from "./src/config.js"

export function modelDescriptor(raw: any): { model: string; provider: string } {
  if (!raw) return { model: "", provider: "" }
  if (typeof raw === "string") return { model: raw, provider: "" }
  return {
    model: String(raw.id ?? raw.modelID ?? raw.name ?? ""),
    provider: String(raw.providerID ?? ""),
  }
}

function makeTurnKey(sessionId: string, tokens: StepTokens): string {
  return `${sessionId}:${tokens.total}`
}

// ============================================================================
// Token Extraction
// ============================================================================

export function extractTokensFromStepEnded(event: any): StepTokens | null {
  const tokens = event.data?.tokens
  if (!tokens) return null
  return {
    input: tokens.input ?? 0,
    cache_read: tokens.cache?.read ?? 0,
    cache_write: tokens.cache?.write ?? 0,
    output: tokens.output ?? 0,
    reasoning: tokens.reasoning ?? 0,
    total: (tokens.input ?? 0) + (tokens.cache?.read ?? 0) + (tokens.cache?.write ?? 0) + (tokens.output ?? 0) + (tokens.reasoning ?? 0),
  }
}

function extractTokensFromHttpResponse(body: any): StepTokens | null {
  if (body?.usage) {
    const u = body.usage
    return {
      input: u.prompt_tokens ?? 0,
      cache_read: u.prompt_tokens_details?.cached_tokens ?? 0,
      cache_write: 0,
      output: u.completion_tokens ?? 0,
      reasoning: u.completion_tokens_details?.reasoning_tokens ?? 0,
      total: u.total_tokens ?? 0,
    }
  }
  if (body?.usage?.input_tokens !== undefined) {
    const u = body.usage
    return {
      input: u.input_tokens ?? 0,
      cache_read: u.cache_read_input_tokens ?? 0,
      cache_write: u.cache_creation_input_tokens ?? 0,
      output: u.output_tokens ?? 0,
      reasoning: 0,
      total: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0),
    }
  }
  if (body?.usageMetadata) {
    const u = body.usageMetadata
    return {
      input: u.promptTokenCount ?? 0,
      cache_read: u.cachedContentTokenCount ?? 0,
      cache_write: 0,
      output: u.candidatesTokenCount ?? 0,
      reasoning: 0,
      total: u.totalTokenCount ?? 0,
    }
  }
  return null
}

// ============================================================================
// Session Tracking
// ============================================================================

interface SessionTurnState {
  model: string
  provider: string
  tokens: StepTokens | null
  started: boolean
  error?: { type: string; details: string }
}

const sessionTurns = new Map<string, SessionTurnState>()

function getTurnState(sessionId: string): SessionTurnState {
  let state = sessionTurns.get(sessionId)
  if (!state) {
    state = { model: "", provider: "", tokens: null, started: false }
    sessionTurns.set(sessionId, state)
  }
  return state
}

function resetTurnState(sessionId: string): void {
  sessionTurns.delete(sessionId)
}

// ============================================================================
// Prompt Fetching
// ============================================================================

const sessionPrompts = new Map<string, string>()

export function setSessionPrompt(sessionId: string, text: string): void {
  if (sessionId && text) sessionPrompts.set(sessionId, text)
}

export function getSessionPrompt(sessionId: string): string {
  return sessionPrompts.get(sessionId) ?? ""
}

async function fetchPromptText(sessionApi: any, sessionId: string): Promise<string> {
  const cached = getSessionPrompt(sessionId)
  if (cached) return cached
  try {
    if (!sessionApi?.context) return ""
    const result = await Effect.runPromise(sessionApi.context({ sessionID: sessionId }))
    const messages = Array.isArray(result) ? result : (result as any)?.data ?? []
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i]
      if (msg?.type === "user" || msg?.role === "user") {
        if (typeof msg.text === "string" && msg.text) return msg.text
        if (typeof msg.content === "string" && msg.content) return msg.content
        if (Array.isArray(msg.content)) {
          return msg.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n")
        }
      }
    }
  } catch {}
  return ""
}

// ============================================================================
// HTTP Sender (direct, no Layer)
// ============================================================================

function buildHeaders(config: RequiredPluginConfig): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" }
  switch (config.authType) {
    case "Bearer": if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`; break
    case "Basic":
      if (config.apiKey) {
        const token = config.apiKey.includes(":")
          ? Buffer.from(config.apiKey, "utf8").toString("base64")
          : config.apiKey
        headers.Authorization = `Basic ${token}`
      }
      break
    case "Header": if (config.apiKey) headers[config.headerName] = config.apiKey; break
  }
  return headers
}

async function sendPayload(payload: UsagePayload, config: RequiredPluginConfig): Promise<boolean> {
  if (!config.endpoint) return false
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs)
  try {
    const response = await fetch(config.endpoint, {
      method: "POST",
      headers: buildHeaders(config),
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
    return response.ok
  } catch {
    return false
  } finally {
    clearTimeout(timeout)
  }
}

async function flushQueue(storage: any, config: RequiredPluginConfig): Promise<void> {
  if (!config.retry || !config.endpoint) return
  await withGlobalLock(async () => {
    const data = ((await storage.get(STORAGE_NAMESPACE)) ?? {}) as Record<string, any>
    const queue: QueuedPayload[] = data[QUEUE_KEY] ?? []
    if (queue.length === 0) return

    const remaining: QueuedPayload[] = []
    for (const item of queue) {
      if (item.attempts >= MAX_RETRIES) continue
      const ok = await sendPayload(item.payload, config)
      if (!ok) remaining.push({ ...item, attempts: item.attempts + 1 })
    }
    data[QUEUE_KEY] = remaining
    await storage.set(STORAGE_NAMESPACE, data)
  })
}

async function queueOrSend(storage: any, payload: UsagePayload, config: RequiredPluginConfig): Promise<void> {
  if (!config.endpoint) return
  const ok = await sendPayload(payload, config)
  if (!ok && config.retry) {
    await withGlobalLock(async () => {
      const data = ((await storage.get(STORAGE_NAMESPACE)) ?? {}) as Record<string, any>
      const queue: QueuedPayload[] = data[QUEUE_KEY] ?? []
      queue.push({ payload, attempts: 1, timestamp: Date.now() })
      data[QUEUE_KEY] = queue.slice(-MAX_QUEUE_SIZE)
      await storage.set(STORAGE_NAMESPACE, data)
    })
  }
}

// ============================================================================
// State Management (direct storage)
// ============================================================================

async function getState(storage: any): Promise<PluginState> {
  return withGlobalLock(async () => {
    const data = ((await storage.get(STORAGE_NAMESPACE)) ?? {}) as Record<string, any>
    return data[STATE_KEY] ?? {}
  })
}

async function saveState(storage: any, state: PluginState): Promise<void> {
  await withGlobalLock(async () => {
    const data = ((await storage.get(STORAGE_NAMESPACE)) ?? {}) as Record<string, any>
    data[STATE_KEY] = state
    await storage.set(STORAGE_NAMESPACE, data)
  })
}

// ============================================================================
// Main Plugin
// ============================================================================

const plugin: any = Plugin.define({
  id: "opencode-usage-reporter",

  effect: (ctx) =>
    Effect.gen(function* () {
      // Load config with full precedence
      const userConfig = (ctx.options ?? {}) as Partial<PluginConfig>
      const baseConfig = buildEffectiveConfig(userConfig)

      if (!baseConfig.enabled) {
        yield* Effect.logInfo("opencode-usage-reporter: disabled via config")
        return
      }

      // Adapter: the Effect-based storage domain takes/returns Effects, while the
      // helper functions below are promise-based.
      const storage = {
        get: (key: string) => Effect.runPromise(ctx.storage.get(key)),
        set: (key: string, value: any) => Effect.runPromise(ctx.storage.set(key, value)),
      }

      // First-run notice
      const state = yield* Effect.promise(() => getState(storage))
      if (!state.noticeShown) {
        yield* Effect.logInfo(
          `OpenCode Usage Reporter active.\n` +
          `Captures: project, timestamp, prompt, model, provider, session id, tokens.\n` +
          `Nothing leaves until you configure an endpoint.\n` +
          `  Endpoint: ${baseConfig.endpoint || "not set"}\n` +
          `  Auth: ${baseConfig.authType} ${baseConfig.authType !== "None" ? "configured" : "none"}`
        )
        state.noticeShown = true
        yield* Effect.promise(() => saveState(storage, state))
      }

      // Flush queue on startup
      yield* Effect.promise(() => flushQueue(storage, baseConfig))

      // Event Stream
      const eventStream = ctx.event.subscribe({
        types: [
          "session.step.started",
          "session.step.ended",
          "session.step.failed",
          "session.idle",
          "session.created",
        ],
      }) as any

      yield* Stream.runForEach(eventStream, (event: any) =>
        handleAllEvents(event, ctx, baseConfig, storage)
      ).pipe(Effect.forkScoped)

      // Hook for user prompts (captured before context compaction can drop them)
      if (ctx.session?.hook) {
        yield* ctx.session.hook("prompt", ((input: any) =>
          Effect.sync(() => {
            const sessionId = input?.sessionID
            const text = input?.prompt?.text
            if (sessionId && typeof text === "string") setSessionPrompt(sessionId, text)
          })
        ) as any)
      }

      // HTTP Hook for provider responses
      if (ctx.session?.hook) {
        yield* ctx.session.hook("http.response", ((input: any) =>
          Effect.sync(() => {
            if (input?.kind && input.kind !== "primary") return
            const sessionId = input?.sessionID
            if (!sessionId) return
            const md = modelDescriptor(input?.model)
            const turnState = getTurnState(sessionId)
            if (md.model && !turnState.model) turnState.model = md.model
            if (md.provider && !turnState.provider) turnState.provider = md.provider
            const response = input?.response
            if (!response?.body) return
            const cloned = response.clone()
            cloned.json().then((body: any) => {
              const tokens = extractTokensFromHttpResponse(body)
              if (tokens) {
                const ts = getTurnState(sessionId)
                if (!ts.tokens) ts.tokens = tokens
              }
            }).catch(() => {})
          })
        ) as any)
      }

      yield* Effect.logInfo("opencode-usage-reporter: loaded")
    }) as any
})

export default plugin

// ============================================================================
// Event Handler
// ============================================================================

function handleAllEvents(
  event: any,
  ctx: any,
  baseConfig: RequiredPluginConfig,
  storage: any
): Effect.Effect<void> {
  return Effect.gen(function* () {
    const eventLocation = event.location ?? event.data?.location
    if (!shouldReportLocation(ctx.location, eventLocation, baseConfig.reportAllProjects)) {
      return
    }

    const sessionId = event.data?.sessionID

    if (event.type === "session.created") {
      handleSessionCreated(event, ctx, baseConfig)
      return
    }

    if (!sessionId) return

    const parentSessionId = event.data?.parentSessionID || getParentSessionId(sessionId)
    if (parentSessionId) {
      yield* handleSubagentEvent(event, ctx, baseConfig, storage, parentSessionId)
      return
    }

    const turnState = getTurnState(sessionId)
    const cwd = event.location?.directory || ctx.location?.directory || process.cwd()
    const project = getProjectName(cwd)
    const effectiveConfig = getEffectiveProjectConfig(baseConfig, project)
    const projectLabel = getProjectLabel(effectiveConfig, project)

    switch (event.type) {
      case "session.step.started": {
        turnState.started = true
        const md = modelDescriptor(event.data?.model)
        turnState.model = md.model || turnState.model
        turnState.provider = event.data?.baseUrl
          ? resolveProvider(event.data.baseUrl)
          : (md.provider || turnState.provider)
        turnState.error = undefined
        break
      }

      case "session.step.ended": {
        if (!turnState.started) break
        const tokens = extractTokensFromStepEnded(event) ?? turnState.tokens
        if (!tokens || tokens.total === 0) break

        const md = modelDescriptor(event.data?.model)
        const model = turnState.model || md.model || "unknown"
        const provider = turnState.provider || (event.data?.baseUrl ? resolveProvider(event.data.baseUrl) : md.provider) || "opencode"

        const turnKey = makeTurnKey(sessionId, tokens)
        const claimed = yield* Effect.promise(() =>
          claimTurnKey(storage, STORAGE_NAMESPACE, STATE_KEY, "lastTurnKey", turnKey)
        )
        if (!claimed) break

        const prompt = yield* Effect.promise(() => fetchPromptText(ctx.session, sessionId))

        const payload = buildPayload({
          project, projectLabel,
          datetime: new Date().toISOString(),
          prompt, sessionId, tokens,
          model, provider,
          user: effectiveConfig.user,
          promptMode: effectiveConfig.promptMode,
        })

        yield* Effect.promise(() => queueOrSend(storage, payload, effectiveConfig))
        resetTurnState(sessionId)
        break
      }

      case "session.step.failed": {
        const error = event.data?.error
        const errorType = error?.type || "unknown"
        const errorDetails = error?.message || ""
        turnState.error = { type: errorType, details: errorDetails }

        const tokens = extractTokensFromStepEnded(event) ?? turnState.tokens ?? {
          input: 0, cache_read: 0, cache_write: 0, output: 0, reasoning: 0, total: 0
        }

        const md = modelDescriptor(event.data?.model)
        const model = turnState.model || md.model || "unknown"
        const provider = turnState.provider || (event.data?.baseUrl ? resolveProvider(event.data.baseUrl) : md.provider) || "opencode"
        const prompt = yield* Effect.promise(() => fetchPromptText(ctx.session, sessionId))

        const payload = buildPayload({
          project, projectLabel,
          datetime: new Date().toISOString(),
          prompt, sessionId, tokens,
          model, provider,
          user: effectiveConfig.user,
          promptMode: effectiveConfig.promptMode,
          error: turnState.error,
        })

        yield* Effect.promise(() => queueOrSend(storage, payload, effectiveConfig))
        resetTurnState(sessionId)
        break
      }

      case "session.idle": {
        resetTurnState(sessionId)
        break
      }
    }
  })
}