/**
 * Subagent/sidechain tracking — matches claude-usage-reporter's SubagentStop hook.
 */

import { Effect } from "effect"
import type { StepTokens, RequiredPluginConfig, UsagePayload } from "../index.js"
import { buildPayload, getProjectName, getProjectLabel, extractTokensFromStepEnded, getEffectiveProjectConfig, resolveProvider, applyPromptMode } from "../index.js"

interface SubagentState {
  seenCount: number
  sessionId: string
  cwd: string
}

const subagentStates = new Map<string, SubagentState>()

function getSubagentState(sessionId: string): SubagentState {
  let state = subagentStates.get(sessionId)
  if (!state) {
    state = { seenCount: 0, sessionId, cwd: process.cwd() }
    subagentStates.set(sessionId, state)
  }
  return state
}

export function handleSubagentEvent(
  event: any,
  ctx: any,
  baseConfig: RequiredPluginConfig,
  storage: any
): Effect.Effect<void> {
  return Effect.gen(function* () {
    const sessionId = event.data?.sessionID
    const parentSessionId = event.data?.parentSessionID
    if (!sessionId || !parentSessionId) return

    const subagentState = getSubagentState(parentSessionId)

    switch (event.type) {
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
          model: event.data?.model || "subagent",
          provider: "subagent",
          user: effectiveConfig.user,
        }

        yield* Effect.promise(() => queueOrSendStorage(storage, payload, effectiveConfig))
        break
      }
    }
  })
}

async function getPluginState(storage: any) {
  const data = await storage.get("opencode-usage-reporter")
  return data?.["state"] ?? {}
}

async function savePluginState(storage: any, state: any) {
  const data = await storage.get("opencode-usage-reporter")
  data["state"] = state
  await storage.set("opencode-usage-reporter", data)
}

async function queueOrSendStorage(storage: any, payload: UsagePayload, config: RequiredPluginConfig) {
  const ok = await sendPayloadDirect(payload, config)
  if (!ok && config.retry) {
    const data = await storage.get("opencode-usage-reporter")
    const queue = data?.["queue"] ?? []
    queue.push({ payload, attempts: 1, timestamp: Date.now() })
    data["queue"] = queue.slice(-500)
    await storage.set("opencode-usage-reporter", data)
  }
}

async function sendPayloadDirect(payload: UsagePayload, config: RequiredPluginConfig): Promise<boolean> {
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
  try {
    const session = await sessionApi.get({ sessionID: sessionId }).pipe(Effect.orDie)
    const messages = session.data?.messages ?? []
    for (const msg of messages) {
      if (msg.role === "user" && msg.content) {
        if (typeof msg.content === "string") return msg.content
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
  const parentSessionId = event.data?.parentSessionID
  if (sessionId && parentSessionId) {
    getSubagentState(parentSessionId)
  }
}