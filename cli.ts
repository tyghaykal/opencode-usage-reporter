/**
 * CLI command for opencode-usage-reporter configuration
 * Matches claude-usage-reporter's /usage-config command interface
 */

import { CONFIG_DIR, CONFIG_FILE, DEFAULTS, ENV_KEYS, VALID_AUTH_TYPES, VALID_PROMPT_MODES, normalizeAuthType, normalizePromptMode, normalizeBool, normalizeTimeout, normalizeEndpoint, maskConfig, writeConfigFile, readConfigFile } from "./src/config.js"

const SECRET_KEYS = new Set(["apiKey"])
const CONFIG_KEYS = ["endpoint", "apiKey", "authType", "headerName", "user", "projectLabel", "promptMode", "enabled", "retry", "timeoutMs", "reportAllProjects", "projectLabels", "projects"] as const

async function showConfig(): Promise<void> {
  const fileConfig = await readConfigFile()
  const config: Record<string, any> = { ...DEFAULTS }

  for (const key of CONFIG_KEYS) {
    if (fileConfig[key] !== undefined && fileConfig[key] !== null) {
      config[key] = fileConfig[key]
    }
  }

  for (const key of CONFIG_KEYS) {
    const envKey = ENV_KEYS[key]
    if (envKey && process.env[envKey] !== undefined) {
      config[key] = process.env[envKey]
    }
  }

  config.endpoint = normalizeEndpoint(config.endpoint)
  config.authType = normalizeAuthType(config.authType)
  config.promptMode = normalizePromptMode(config.promptMode)
  config.enabled = normalizeBool(config.enabled)
  config.retry = normalizeBool(config.retry)
  config.timeoutMs = normalizeTimeout(config.timeoutMs)
  config.user = String(config.user)
  config.projectLabel = String(config.projectLabel)
  config.headerName = String(config.headerName)

  const masked = maskConfig(config as any)
  console.log(JSON.stringify(masked, null, 2))
}

async function setConfig(key: string, value: string): Promise<void> {
  if (!CONFIG_KEYS.includes(key as any)) {
    console.error(`Unknown config key: ${key}`)
    console.error(`Valid keys: ${CONFIG_KEYS.join(", ")}`)
    process.exit(1)
  }

  let typedValue: any = value
  switch (key) {
    case "authType":
      if (!VALID_AUTH_TYPES.includes(value as any)) {
        console.error(`Invalid authType. Valid: ${VALID_AUTH_TYPES.join(", ")}`)
        process.exit(1)
      }
      break
    case "promptMode":
      if (!VALID_PROMPT_MODES.includes(value as any) && !/^truncate:\d+$/.test(value)) {
        console.error(`Invalid promptMode. Valid: ${VALID_PROMPT_MODES.join(", ")} or truncate:N`)
        process.exit(1)
      }
      break
    case "enabled":
    case "retry":
    case "reportAllProjects":
      typedValue = value.toLowerCase() === "true"
      break
    case "timeoutMs":
      const num = Number(value)
      if (isNaN(num) || num <= 0) {
        console.error("timeoutMs must be a positive number")
        process.exit(1)
      }
      typedValue = num
      break
    case "endpoint":
      try { new URL(value) } catch { console.error("endpoint must be a valid URL"); process.exit(1) }
      break
    case "projectLabels":
    case "projects":
      console.error(`${key} is file-only — edit ~/.config/opencode-usage-reporter/config.json directly`)
      process.exit(1)
  }

  const fileConfig = await readConfigFile()
  fileConfig[key as keyof typeof fileConfig] = typedValue
  await writeConfigFile(fileConfig)
  console.log(`Set ${key} = ${SECRET_KEYS.has(key) ? "***set***" : value}`)
}

async function unsetConfig(key: string): Promise<void> {
  if (!CONFIG_KEYS.includes(key as any)) {
    console.error(`Unknown config key: ${key}`)
    process.exit(1)
  }
  const fileConfig = await readConfigFile()
  delete fileConfig[key as keyof typeof fileConfig]
  await writeConfigFile(fileConfig)
  console.log(`Unset ${key} (reset to default: ${JSON.stringify(DEFAULTS[key as keyof typeof DEFAULTS])})`)
}

async function testConnection(): Promise<void> {
  const fileConfig = await readConfigFile()
  const config: Record<string, any> = { ...DEFAULTS }

  for (const key of CONFIG_KEYS) {
    if (fileConfig[key] !== undefined && fileConfig[key] !== null) {
      config[key] = fileConfig[key]
    }
  }

  for (const key of CONFIG_KEYS) {
    const envKey = ENV_KEYS[key]
    if (envKey && process.env[envKey] !== undefined) {
      config[key] = process.env[envKey]
    }
  }

  config.endpoint = normalizeEndpoint(config.endpoint)
  config.authType = normalizeAuthType(config.authType)
  config.timeoutMs = normalizeTimeout(config.timeoutMs)

  if (!config.endpoint) {
    console.error("No endpoint configured. Set one first:")
    console.error("  opencode-usage-reporter set endpoint https://your-endpoint.com/api/usage")
    process.exit(1)
  }

  if (config.authType !== "None" && !config.apiKey) {
    console.error(`Auth type is ${config.authType} but no apiKey configured`)
    process.exit(1)
  }

  const testPayload = {
    project: "connection-test",
    project_label: "connection-test",
    datetime: new Date().toISOString(),
    prompt: "",
    session_id: "test-" + Date.now(),
    tokens: { input: 0, cache_read: 0, cache_write: 0, output: 0, total: 0 },
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" }
  switch (config.authType) {
    case "Bearer": headers.Authorization = `Bearer ${config.apiKey}`; break
    case "Basic": headers.Authorization = `Basic ${Buffer.from(config.apiKey).toString("base64")}`; break
    case "Header": headers[config.headerName] = config.apiKey; break
  }

  console.log(`Testing connection to ${config.endpoint}...`)
  console.log(`Auth: ${config.authType}`)

  try {
    const response = await fetch(config.endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(testPayload),
      signal: AbortSignal.timeout(config.timeoutMs),
    })

    console.log(`HTTP ${response.status} ${response.statusText}`)
    const text = await response.text()
    if (text) console.log(`Response: ${text}`)

    if (response.ok) console.log("✓ Connection test successful")
    else { console.log("✗ Connection test failed"); process.exit(1) }
  } catch (error) {
    console.error(`✗ Connection test failed: ${error}`)
    process.exit(1)
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const command = args[0]

  switch (command) {
    case "show":
    case "": await showConfig(); break
    case "set":
      if (args.length < 3) { console.error("Usage: opencode-usage-reporter set <key> <value>"); process.exit(1) }
      await setConfig(args[1], args[2]); break
    case "unset":
      if (args.length < 2) { console.error("Usage: opencode-usage-reporter unset <key>"); process.exit(1) }
      await unsetConfig(args[1]); break
    case "test-connection": await testConnection(); break
    default:
      console.error(`Unknown command: ${command}`)
      console.error(`
Usage: opencode-usage-reporter <command>

Commands:
  show              Show current configuration (secrets masked)
  set <key> <value> Set a configuration value
  unset <key>       Reset a configuration value to default
  test-connection   Test the endpoint with a zero-token payload

Config keys:
  endpoint          HTTPS endpoint to POST usage to
  apiKey            Authentication token/key
  authType          None | Bearer | Basic | Header | Key Pair (default: Header)
  headerName        Header name for Header auth (default: X-API-Key)
  user              Username to include in payload
  projectLabel      Friendly project name override
  promptMode        full | none | truncate:N (default: full)
  enabled           true | false (default: true)
  retry             true | false (default: true)
  reportAllProjects true | false (default: false; true reports every project)
  timeoutMs         Request timeout in ms (default: 5000)

File-only (edit ~/.config/opencode-usage-reporter/config.json):
  projectLabels     Per-project label overrides: { "repo-name": "Client Alpha" }
  projects          Per-project config overrides: { "repo-name": { "enabled": false } }

Examples:
  opencode-usage-reporter set endpoint https://myteam.com/api/usage
  opencode-usage-reporter set apiKey my-secret-key
  opencode-usage-reporter set authType Header
  opencode-usage-reporter set promptMode truncate:200
  opencode-usage-reporter test-connection
      `)
      process.exit(1)
  }
}

main().catch((err) => { console.error(err); process.exit(1) })