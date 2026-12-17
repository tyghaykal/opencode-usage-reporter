/**
 * Configuration management — matches claude-usage-reporter precedence:
 * plugin options > config file > environment variables > defaults
 */

import { readFileSync } from "node:fs"
import * as FS from "node:fs/promises"
import * as Path from "node:path"
import * as OS from "node:os"
import type { PluginConfig, RequiredPluginConfig } from "../index.js"

export const CONFIG_DIR = process.env.OPENCODE_USAGE_HOME || Path.join(OS.homedir(), ".config", "opencode-usage-reporter")
export const CONFIG_FILE = Path.join(CONFIG_DIR, "config.json")

const DEFAULTS_RAW = {
  endpoint: "",
  apiKey: "",
  authType: "Header",
  headerName: "X-API-Key",
  user: "",
  projectLabel: "",
  promptMode: "full",
  enabled: true,
  retry: true,
  timeoutMs: 5000,
  projectLabels: {},
  projects: {},
  reportAllProjects: false,
} as const

export const DEFAULTS: RequiredPluginConfig = DEFAULTS_RAW as RequiredPluginConfig

export const CONFIG_KEYS = Object.keys(DEFAULTS_RAW) as Array<keyof typeof DEFAULTS_RAW>

export const ENV_KEYS: Record<keyof PluginConfig, string> = {
  endpoint: "OPENCODE_USAGE_ENDPOINT",
  apiKey: "OPENCODE_USAGE_API_KEY",
  authType: "OPENCODE_USAGE_AUTH_TYPE",
  headerName: "OPENCODE_USAGE_HEADER_NAME",
  user: "OPENCODE_USAGE_USER",
  projectLabel: "OPENCODE_USAGE_PROJECT_LABEL",
  promptMode: "OPENCODE_USAGE_PROMPT_MODE",
  enabled: "OPENCODE_USAGE_ENABLED",
  retry: "OPENCODE_USAGE_RETRY",
  timeoutMs: "OPENCODE_USAGE_TIMEOUT_MS",
  projectLabels: "",
  projects: "",
  reportAllProjects: "OPENCODE_USAGE_REPORT_ALL_PROJECTS",
}

export const VALID_AUTH_TYPES = ["None", "Bearer", "Basic", "Header", "Key Pair"] as const
export const VALID_PROMPT_MODES = ["full", "none"] as const

const SECRET_KEYS = new Set(["apiKey"])

export function normalizeAuthType(value: string): "None" | "Bearer" | "Basic" | "Header" | "Key Pair" {
  const key = value.toLowerCase().replace(/[\s_-]+/g, "")
  const match = VALID_AUTH_TYPES.find((t) => t.toLowerCase().replace(/\s+/g, "") === key)
  return match || "None"
}

export function normalizePromptMode(value: string): "full" | "none" | `truncate:${number}` {
  const raw = value.trim()
  if (VALID_PROMPT_MODES.includes(raw as "full" | "none")) return raw as "full" | "none"
  const truncate = /^truncate:(\d+)$/.exec(raw)
  if (truncate && Number(truncate[1]) > 0) return `truncate:${Number(truncate[1])}` as `truncate:${number}`
  return "full"
}

export function normalizeBool(value: unknown): boolean {
  if (typeof value === "boolean") return value
  return !/^(0|false|no|off)$/i.test(String(value).trim())
}

export function normalizeTimeout(value: unknown): number {
  const ms = Number(value)
  if (Number.isFinite(ms) && ms > 0) return Math.floor(ms)
  return DEFAULTS.timeoutMs
}

export function normalizeEndpoint(value: string): string {
  try {
    const url = new URL(value)
    if (url.protocol !== "http:" && url.protocol !== "https:") return ""
    return url.toString()
  } catch {
    return ""
  }
}

export async function readConfigFile(): Promise<Partial<PluginConfig>> {
  try {
    const content = await FS.readFile(CONFIG_FILE, "utf8")
    const parsed = JSON.parse(content)
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed
    }
  } catch {}
  return {}
}

export async function writeConfigFile(config: Partial<PluginConfig>): Promise<void> {
  await FS.mkdir(CONFIG_DIR, { recursive: true })
  await FS.writeFile(CONFIG_FILE, JSON.stringify(config, null, 2))
}

export function maskConfig(config: RequiredPluginConfig): RequiredPluginConfig {
  const masked = { ...config }
  for (const key of SECRET_KEYS) {
    if (masked[key as keyof RequiredPluginConfig]) {
      (masked as any)[key] = "***set***"
    }
  }
  return masked
}

export function buildEffectiveConfig(pluginOptions: Partial<PluginConfig>): RequiredPluginConfig {
  let fileConfig: Partial<PluginConfig> = {}
  try {
    const content = readFileSync(CONFIG_FILE, "utf8")
    const parsed = JSON.parse(content)
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      fileConfig = parsed
    }
  } catch {}

  const config = { ...DEFAULTS }

  for (const key of CONFIG_KEYS) {
    const fileVal = fileConfig[key]
    if (fileVal !== undefined && fileVal !== null) {
      (config as any)[key] = fileVal
    }
  }

  for (const key of CONFIG_KEYS) {
    const envKey = ENV_KEYS[key]
    if (envKey && process.env[envKey] !== undefined) {
      (config as any)[key] = process.env[envKey]
    }
  }

  for (const key of CONFIG_KEYS) {
    const pluginVal = pluginOptions[key]
    if (pluginVal !== undefined && pluginVal !== null) {
      (config as any)[key] = pluginVal
    }
  }

  config.endpoint = normalizeEndpoint(config.endpoint)
  config.authType = normalizeAuthType(config.authType)
  config.promptMode = normalizePromptMode(config.promptMode)
  config.enabled = normalizeBool(config.enabled)
  config.retry = normalizeBool(config.retry)
  config.reportAllProjects = normalizeBool(config.reportAllProjects)
  config.timeoutMs = normalizeTimeout(config.timeoutMs)
  config.user = String(config.user)
  config.projectLabel = String(config.projectLabel)
  config.headerName = String(config.headerName)

  config.projectLabels = config.projectLabels || {}
  config.projects = config.projects || {}

  return config as RequiredPluginConfig
}

export function getEffectiveProjectConfig(
  baseConfig: RequiredPluginConfig,
  project: string
): RequiredPluginConfig {
  const override = baseConfig.projects[project]
  if (!override || typeof override !== "object" || Array.isArray(override)) {
    return baseConfig
  }
  const merged = { ...baseConfig, ...override }
  merged.endpoint = normalizeEndpoint(merged.endpoint)
  merged.authType = normalizeAuthType(merged.authType)
  merged.promptMode = normalizePromptMode(merged.promptMode)
  merged.enabled = normalizeBool(merged.enabled)
  merged.retry = normalizeBool(merged.retry)
  merged.reportAllProjects = normalizeBool(merged.reportAllProjects)
  merged.timeoutMs = normalizeTimeout(merged.timeoutMs)
  return merged
}