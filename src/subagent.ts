/**
 * Subagent/sidechain tracking — matches claude-usage-reporter's SubagentStop hook.
 */

import { Effect } from "effect"
import type { StepTokens, RequiredPluginConfig, UsagePayload } from "../index.js"
import { buildPayload, getProjectName, getProjectLabel, extractTokensFromStepEnded, getEffectiveProjectConfig, resolveProvider, applyPromptMode, modelDescriptor, getSessionPrompt } from "../index.js"

interface SubagentState {
  seenCount: number
  sessionId: string
  cwd: string
  model: string
  provider: string
}

const subagentStates = new Map<string, SubagentState>()
const childToParent = new Map<string, string>()

export function getParentSessionId(sessionId: string): string | undefined {
  return childToParent.get(sessionId)
}

function getSubagentState(sessionId: string, cwd = process.cwd()): SubagentState {
  let state = subagentStates.get(sessionId)
  if (!state) {
    state = { seenCount: 0, sessionId, cwd, model: "", provider: "" }
    subagentStates.set(sessionId, state)
  }
  return state
}

export function handleSubagentEvent(
  event: any,
  ctx: any,
  baseConfig: RequiredPluginConfig,
  storage: any,
  parentSessionIdOverride?: string
): Effect.Effect<void> {
  return Effect.gen(function* () {
    const sessionId = event.data?.sessionID
    const parentSessionId = event.data?.parentSessionID || parentSessionIdOverride
    if (!sessionId || !parentSessionId) return

    const cwd = event.location?.directory || ctx.location?.directory || process.cwd()
    const subagentState = getSubagentState(parentSessionId, cwd)

    switch (event.type) {
      case "session.step.started": {
        const md = modelDescriptor(event.data?.model)
        if (md.model) subagentState.model = md.model
        if (event.data?.baseUrl) subagentState.provider = resolveProvider(event.data.baseUrl)
        else if (md.provider) subagentState.provider = md.provider
        break
      }

      case "session.step.ended": {
        const tokens = extractTokensFromStepEnded(event)
        if (!tokens || tokens.total === 0) break

        const turnKey = `${parentSessionId}:subagent:${tokens.total}`
        const pluginState = yield* Effect.promise(() => getPluginState(storage))
        const lastSubagentKey = (pluginState as any).lastSubagentTurnKey
        if (lastSubagentKey === turnKey) break
        ;(pluginState as any).lastSubagentTurnKey = turnKey
        yield* Effect.promise(() => savePluginState(storage, pluginState))

        const project = getProjectName(subagentState.cwd)
        const effectiveConfig = getEffectiveProjectConfig(baseConfig, project)
        const projectLabel = getProjectLabel(effectiveConfig, project)

        const prompt = yield* Effect.promise(() => fetchSubagentPrompt(ctx.session, sessionId))

        const md = modelDescriptor(event.data?.model)
        const payload: UsagePayload = {
          project,
          project_label: projectLabel,
          datetime: new Date().toISOString(),
          prompt: applyPromptMode(prompt, effectiveConfig.promptMode),
          session_id: parentSessionId,
          tokens: {
            input: tokens.input,
            cache_read: tokens.cache_read,
            cache_write: tokens.cache_write,
            output: tokens.output + tokens.reasoning,
            total: tokens.total,
          },
          model: subagentState.model || md.model || "subagent",
          provider: subagentState.provider || md.provider || "subagent",
          user: effectiveConfig.user,
        }

        yield* Effect.promise(() => queueOrSendStorage(storage, payload, effectiveConfig))
        break
      }
    }
  })
}

async function getPluginState(storage: any) {
  const data = ((await storage.get("opencode-usage-reporter")) ?? {}) as Record<string, any>
  return data["state"] ?? {}
}

async function savePluginState(storage: any, state: any) {
  const data = ((await storage.get("opencode-usage-reporter")) ?? {}) as Record<string, any>
  data["state"] = state
  await storage.set("opencode-usage-reporter", data)
}

async function queueOrSendStorage(storage: any, payload: UsagePayload, config: RequiredPluginConfig) {
  if (!config.endpoint) return
  const ok = await sendPayloadDirect(payload, config)
  if (!ok && config.retry) {
    const data = ((await storage.get("opencode-usage-reporter")) ?? {}) as Record<string, any>
    const queue = data["queue"] ?? []
    queue.push({ payload, attempts: 1, timestamp: Date.now() })
    data["queue"] = queue.slice(-500)
    await storage.set("opencode-usage-reporter", data)
  }
}

async function sendPayloadDirect(payload: UsagePayload, config: RequiredPluginConfig): Promise<boolean> {
  if (!config.endpoint) return false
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
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs)
  try {
    const response = await fetch(config.endpoint, { method: "POST", headers, body: JSON.stringify(payload), signal: controller.signal })
    return response.ok
  } catch { return false } finally { clearTimeout(timeout) }
}

async function fetchSubagentPrompt(sessionApi: any, sessionId: string): Promise<string> {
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

export function handleSessionCreated(
  event: any,
  _ctx: any,
  _baseConfig: RequiredPluginConfig
): void {
  const sessionId = event.data?.sessionID
  const parentSessionId = event.data?.parentID ?? event.data?.parentSessionID
  if (sessionId && parentSessionId) {
    childToParent.set(sessionId, parentSessionId)
    getSubagentState(parentSessionId, event.location?.directory || event.data?.location?.directory)
  }
}
