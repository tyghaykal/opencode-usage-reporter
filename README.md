# OpenCode Usage Reporter

Track token usage from **any** OpenCode provider and send it to your own usage
tracker.

- **1:1 payload compatible** with [claude-usage-reporter](https://github.com/tyghaykal/claude-usage-reporter)
- **Works with any provider** — OpenCode Go, Anthropic, OpenAI, Google, custom
  OpenAI-compatible endpoints, or anything configured in OpenCode
- **Works in OpenCode Desktop and the terminal UI** — both use the same plugin
  system and the same `opencode.json`
- **Captures every model call** — input, cache read, cache write, output, and
  reasoning tokens, plus model, provider, project, prompt, and session ID
- **Private by default** — data is only sent to the endpoint **you** configure
- **Cross-platform** — works on **macOS, Linux, and Windows** with OpenCode
  Desktop or the terminal UI

---

## Installation

There are three ways to install the plugin. Use only **one** of them — loading
multiple copies of the plugin will cause duplicate usage entries.

### Option A — Project install from npm (recommended)

Install the package in your project:

```bash
npm install -D opencode-usage-reporter
```

Then add the `plugins` entry from [Quick start](#quick-start) below to your
project's `opencode.json`. The plugin resolves
`"package": "opencode-usage-reporter"` from your project dependencies.

### Option B — Global install (report every project)

To report usage from **every project** opened in OpenCode Desktop, add the same
entry to your global OpenCode config:

- **macOS / Linux:** `~/.config/opencode/opencode.jsonc`
- **Windows:** `%USERPROFILE%\.config\opencode\opencode.jsonc`

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "opencode-usage-reporter",
      "options": {
        "endpoint": "http://127.0.0.1:38080/api/usage",
        "apiKey": "your-api-key"
      }
    }
  ]
}
```

Then reload or restart OpenCode Desktop.

### Option C — Local clone (using from source)

Use this before the package is published, or while developing the plugin.

```bash
git clone https://github.com/tyghaykal/opencode-usage-reporter.git
cd opencode-usage-reporter
npm install
npm run build
npm run link:opencode
```

`npm run link:opencode` links the repo into OpenCode's local plugin cache:

**macOS / Linux:**

```text
~/.cache/opencode/npm/opencode-usage-reporter@latest/1/node_modules/opencode-usage-reporter
```

**Windows:**

```text
%USERPROFILE%\.cache\opencode\npm\opencode-usage-reporter@latest\1\node_modules\opencode-usage-reporter
```

OpenCode checks this cache directory first and skips downloading the package,
so your existing project `opencode.json` with
`"package": "opencode-usage-reporter"` works locally without publishing to npm.
The link script creates a directory symlink on macOS/Linux and a junction on
Windows, so no Developer Mode or Administrator privileges are required on
Windows.

Then add the plugin entry to your project's `opencode.json`, or reuse your
existing one, and reload OpenCode Desktop.

> **Important:** Do not also add a `.opencode/plugins/opencode-usage-reporter`
> symlink or a second config entry. Only one config location should list the
> plugin.

---

## Platform support

This plugin supports **macOS, Linux, and Windows**.

### File locations by platform

| Item | macOS / Linux | Windows |
|------|---------------|---------|
| Project config | `<project>/opencode.json` | `<project>\opencode.json` |
| Global OpenCode config | `~/.config/opencode/opencode.jsonc` | `%USERPROFILE%\.config\opencode\opencode.jsonc` |
| Reporter config file | `~/.config/opencode-usage-reporter/config.json` | `%USERPROFILE%\.config\opencode-usage-reporter\config.json` |
| Local plugin cache | `~/.cache/opencode/npm/opencode-usage-reporter@latest/1/node_modules/opencode-usage-reporter` | `%USERPROFILE%\.cache\opencode\npm\opencode-usage-reporter@latest\1\node_modules\opencode-usage-reporter` |
| OpenCode log file | `~/.local/share/opencode/log/opencode.log` | `%USERPROFILE%\.local\share\opencode\log\opencode.log` |

> On Linux and macOS, `$XDG_CACHE_HOME` overrides `~/.cache` for the local
> plugin cache. The link script respects this variable on every platform.

### Shell commands

Examples in this README show bash/zsh commands. On Windows, use **PowerShell**
or **Command Prompt** with these equivalents:

| Task | macOS / Linux (bash/zsh) | Windows (PowerShell) |
|------|--------------------------|-----------------------|
| Reload OpenCode CLI | `opencode reload` | `opencode reload` |
| Create a folder | `mkdir -p my-folder` | `New-Item -ItemType Directory -Force my-folder` |
| Show env var | `echo $OPENCODE_USAGE_ENDPOINT` | `$env:OPENCODE_USAGE_ENDPOINT` |
| Set env var | `export OPENCODE_USAGE_ENDPOINT="https://..."` | `$env:OPENCODE_USAGE_ENDPOINT = "https://..."` |

For the **OpenCode Desktop app**, the simplest cross-platform way to apply
config changes is to **fully quit and reopen the app**. If the OpenCode CLI is
on your `PATH`, `opencode reload` also works:

```bash
# macOS / Linux
opencode reload
```

```powershell
# Windows PowerShell
opencode reload
```

On macOS, the Desktop app's bundled CLI can also be called directly:

```bash
/Applications/OpenCode.app/Contents/Resources/opencode-cli reload
```

On Linux and Windows, if `opencode` is not on your `PATH`, simply quit and
reopen OpenCode Desktop.

---

## Quick start

You need:

1. OpenCode Desktop (or OpenCode CLI v2)
2. A usage tracker endpoint that accepts the payload format below
3. Your API key for that endpoint

### Step 1 — Add the plugin to `opencode.json`

In **your project root**, open `opencode.json` (or create it) and add:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "opencode-usage-reporter",
      "options": {
        "endpoint": "http://127.0.0.1:38080/api/usage",
        "apiKey": "your-api-key"
      }
    }
  ]
}
```

Replace:

- `endpoint` with the URL that receives usage data
- `apiKey` with the key your endpoint expects

That's all the plugin needs for the common setup. The default auth mode sends
the key in the `X-API-Key` header.

### Step 2 — Reload OpenCode Desktop

**macOS / Linux (bash/zsh):**

```bash
opencode reload
```

On macOS, the Desktop app's bundled CLI can also be used:

```bash
/Applications/OpenCode.app/Contents/Resources/opencode-cli reload
```

**Windows (PowerShell or Command Prompt):**

```powershell
opencode reload
```

Or, on any platform, simply **fully quit and reopen OpenCode Desktop**.

### Step 3 — Use OpenCode normally

Send a message in any session inside that project. The plugin sends one usage
entry for each model call to your endpoint in real time.

### Step 4 — Confirm it works

- Check your tracker dashboard or logs
- Or test the connection from the CLI:

```bash
opencode-usage-reporter test-connection
```

> **Using a local clone instead of npm?** Jump to
> [Option C — Local clone](#option-c--local-clone-using-from-source).

---

## OpenCode Desktop notes

**OpenCode Desktop** on macOS, Linux, and Windows bundles the same OpenCode
engine as the terminal UI, so plugins are loaded the exact same way. No
separate GUI plugin is required.

After changing plugin code or configuration:

1. Rebuild if you changed TypeScript sources: `npm run build`
2. Reload configuration:
   - **macOS / Linux / Windows CLI:** `opencode reload`
   - **macOS bundled CLI:**
     `/Applications/OpenCode.app/Contents/Resources/opencode-cli reload`
   - Or fully quit and reopen OpenCode Desktop
3. If the plugin still isn't picked up, fully quit and reopen OpenCode Desktop
   (reload can reuse the already-loaded plugin module, so a full quit/reopen is
   required after changing plugin code)

For local development, the plugin entry point is `dist/index.js`, so **always
run `npm run build` after editing TypeScript files**.

---

## Configuration

You can configure the plugin in three places:

1. **Plugin options in `opencode.json`** — highest priority, recommended for
   project or Desktop use
2. **Config file** — `~/.config/opencode-usage-reporter/config.json`
   (macOS/Linux), `%USERPROFILE%\.config\opencode-usage-reporter\config.json`
   (Windows), or `$OPENCODE_USAGE_HOME/config.json` / `%OPENCODE_USAGE_HOME%\config.json`
3. **Environment variables** — useful for CI or keeping secrets out of files

If the same key is set in more than one place, the higher-priority source wins.

### All configuration keys

| Key | Type | Default | What it does |
|-----|------|---------|--------------|
| `endpoint` | string | `""` | URL where usage payloads are POSTed |
| `apiKey` | string | `""` | Authentication key/token for the endpoint |
| `authType` | `None\|Bearer\|Basic\|Header\|Key Pair` | `Header` | How `apiKey` is sent |
| `headerName` | string | `X-API-Key` | Header name when `authType` is `Header` |
| `user` | string | `""` | Optional username attached to payloads |
| `projectLabel` | string | `""` | Friendly project name for reports |
| `promptMode` | `full\|none\|truncate:N` | `full` | Controls whether prompt text is sent |
| `enabled` | boolean | `true` | Turn reporting on or off |
| `retry` | boolean | `true` | Queue failed sends and retry on next startup |
| `reportAllProjects` | boolean | `false` | Report sessions from every project, not only the plugin's project |
| `timeoutMs` | number | `5000` | Request timeout in milliseconds |
| `projectLabels` | object | `{}` | Per-project label overrides (**file-only**) |
| `projects` | object | `{}` | Per-project config overrides (**file-only**) |

### Common configuration examples

#### Change the auth header

```json
{
  "plugins": [
    {
      "package": "opencode-usage-reporter",
      "options": {
        "endpoint": "https://tracker.example.com/api/usage",
        "apiKey": "your-api-key",
        "authType": "Header",
        "headerName": "X-API-Key"
      }
    }
  ]
}
```

#### Use Bearer auth

```json
{
  "plugins": [
    {
      "package": "opencode-usage-reporter",
      "options": {
        "endpoint": "https://tracker.example.com/api/usage",
        "apiKey": "your-api-key",
        "authType": "Bearer"
      }
    }
  ]
}
```

#### Only report the configured project

By default, a project-level plugin reports only sessions from the project that
loaded it, including that project's worktrees. This is important because
OpenCode Desktop runs one shared server, and server plugins can otherwise see
events from every open project window.

To report every project instead, set:

```json
{
  "plugins": [
    {
      "package": "opencode-usage-reporter",
      "options": {
        "endpoint": "https://tracker.example.com/api/usage",
        "apiKey": "your-api-key",
        "reportAllProjects": true
      }
    }
  ]
}
```

#### Turn off sending for one project

In the reporter config file
(`~/.config/opencode-usage-reporter/config.json` on macOS/Linux,
`%USERPROFILE%\.config\opencode-usage-reporter\config.json` on Windows):

```json
{
  "projects": {
    "secret-project": {
      "enabled": false
    }
  }
}
```

#### Give projects friendly names

In the reporter config file:

```json
{
  "projectLabels": {
    "my-repo": "Client Alpha"
  }
}
```

#### Protect prompt privacy

Send prompts truncated to 120 characters:

```json
{
  "plugins": [
    {
      "package": "opencode-usage-reporter",
      "options": {
        "endpoint": "https://tracker.example.com/api/usage",
        "apiKey": "your-api-key",
        "promptMode": "truncate:120"
      }
    }
  ]
}
```

Or never send prompt text (`"promptMode": "none"`). Token counts, model, and
project metadata are still reported.

### Environment variables

**macOS / Linux (bash/zsh):**

```bash
export OPENCODE_USAGE_ENDPOINT="https://tracker.example.com/api/usage"
export OPENCODE_USAGE_API_KEY="your-api-key"
export OPENCODE_USAGE_AUTH_TYPE="Header"
export OPENCODE_USAGE_HEADER_NAME="X-API-Key"
export OPENCODE_USAGE_PROMPT_MODE="truncate:200"
export OPENCODE_USAGE_USER="alice"
export OPENCODE_USAGE_PROJECT_LABEL="Client Alpha"
export OPENCODE_USAGE_ENABLED="true"
export OPENCODE_USAGE_RETRY="true"
export OPENCODE_USAGE_TIMEOUT_MS="5000"
```

**Windows (PowerShell):**

```powershell
$env:OPENCODE_USAGE_ENDPOINT = "https://tracker.example.com/api/usage"
$env:OPENCODE_USAGE_API_KEY = "your-api-key"
$env:OPENCODE_USAGE_AUTH_TYPE = "Header"
$env:OPENCODE_USAGE_HEADER_NAME = "X-API-Key"
$env:OPENCODE_USAGE_PROMPT_MODE = "truncate:200"
$env:OPENCODE_USAGE_USER = "alice"
$env:OPENCODE_USAGE_PROJECT_LABEL = "Client Alpha"
$env:OPENCODE_USAGE_ENABLED = "true"
$env:OPENCODE_USAGE_RETRY = "true"
$env:OPENCODE_USAGE_TIMEOUT_MS = "5000"
```

To set variables permanently, use your shell profile on macOS/Linux or
`setx` / System Environment Variables on Windows.

---

## CLI commands

The package ships with a CLI matching the
`/claude-usage-reporter:usage-config` interface. The same commands work on
macOS, Linux, and Windows:

```bash
opencode-usage-reporter              # Show config (secrets masked)
opencode-usage-reporter show         # Same
opencode-usage-reporter set <key> <value>
opencode-usage-reporter unset <key>
opencode-usage-reporter test-connection
```

> If the `opencode-usage-reporter` command is not on your `PATH` (common on
> Windows or with a local install), run it with
> `npx opencode-usage-reporter ...` or
> `node node_modules/opencode-usage-reporter/dist/cli.js ...`.

Examples:

```bash
opencode-usage-reporter set endpoint https://tracker.example.com/api/usage
opencode-usage-reporter set apiKey your-api-key
opencode-usage-reporter set authType Header
opencode-usage-reporter set promptMode truncate:200
opencode-usage-reporter test-connection
```

> The CLI reads and writes the **global config file** and environment
> variables. It does not read options from a project's `opencode.json`. When
> using Desktop with the plugin configured in `opencode.json`, those plugin
> options take precedence over the CLI config.

---

## What gets sent

Each entry matches the claude-usage-reporter payload exactly:

```json
{
  "project": "my-repo",
  "project_label": "Client Alpha",
  "datetime": "2026-08-28T10:15:00.000Z",
  "prompt": "fix the login bug",
  "session_id": "ses_abc123",
  "model": "claude-sonnet-5",
  "provider": "anthropic",
  "user": "alice",
  "tokens": {
    "input": 1234,
    "cache_read": 800,
    "cache_write": 200,
    "output": 570,
    "total": 2804
  }
}
```

Notes:

- `output` includes reasoning tokens, matching claude-usage-reporter behavior.
- `prompt` is empty when `promptMode` is `none`, or shortened with
  `truncate:N`.
- Failed model calls send an error payload:

```json
{
  "project": "my-repo",
  "project_label": "my-repo",
  "datetime": "2026-08-28T10:16:12.000Z",
  "prompt": "...",
  "session_id": "ses_abc123",
  "tokens": { "input": 0, "cache_read": 0, "cache_write": 0, "output": 0, "total": 0 },
  "error": true,
  "error_type": "rate_limit",
  "error_details": "retry in 2s"
}
```

### Receiver requirements

Your endpoint receives `POST /api/usage` with
`Content-Type: application/json`. Return any 2xx status (for example `204 No
Content` or `200 OK`) when the payload was accepted.

Example minimal receiver in Node.js:

```js
app.post("/api/usage", express.json(), (req, res) => {
  const payload = req.body
  console.log(`${payload.project} | ${payload.model} | ${payload.tokens.total} tokens`)
  // Save payload to your database or analytics pipeline here
  res.status(204).end()
})
```

---

## How it works

1. **Event stream** — subscribes to `session.step.started`,
   `session.step.ended`, `session.step.failed`, `session.created`, and
   `session.idle`
2. **HTTP hooks** — inspects provider responses for token fields as a fallback,
   so it works with any provider
3. **Deduplication** — uses the same `session_id:total_tokens` turn key as
   claude-usage-reporter and a process-wide lock, so overlapping plugin
   instances during a reload cannot double-send the same step
4. **Per-model reporting** — sends one payload per model bucket per step
5. **Retry queue** — failed sends are stored locally and retried on startup
   (up to 500 queued entries, 3 attempts each)
6. **Prompt capture** — records user prompts through the `prompt` hook before
   context compaction can remove them, with a fallback to
   `session.context()`

### Provider compatibility

| Provider | Token fields captured |
|----------|----------------------|
| OpenCode Go | `input`, `cache_read`, `cache_write`, `output`, `reasoning`, `cost` |
| Anthropic (BYOK) | `input_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`, `output_tokens` |
| OpenAI / compatible | `prompt_tokens`, `completion_tokens`, `prompt_tokens_details.cached_tokens`, `completion_tokens_details.reasoning_tokens` |
| Google Gemini | `promptTokenCount`, `candidatesTokenCount`, `cachedContentTokenCount`, `totalTokenCount` |
| Custom endpoints | Any OpenAI, Anthropic, or Gemini compatible response |

---

## Troubleshooting

### The plugin isn't loading

- Confirm `opencode.json` is in the **project root** and is valid JSON.
- Make sure only **one** of these is configured:
  - Project `opencode.json`
  - Global OpenCode config (`~/.config/opencode/opencode.jsonc` on macOS/Linux,
    `%USERPROFILE%\.config\opencode\opencode.jsonc` on Windows)
  - A `.opencode/plugins/` symlink
- If using a local clone, run `npm run build` and `npm run link:opencode`,
  then reload or restart OpenCode Desktop.
- Check the OpenCode log and search for `opencode-usage-reporter`:
  - **macOS / Linux:** `~/.local/share/opencode/log/opencode.log`
  - **Windows:** `%USERPROFILE%\.local\share\opencode\log\opencode.log`

### Requests return 401 or 400

- Check `endpoint` is your tracker's `/api/usage` URL.
- Check `apiKey` is correct.
- Most self-hosted trackers expect `authType: "Header"` and header name
  `X-API-Key` (the defaults).
- Inspect the response body in the tracker logs for validation details.

### Requests aren't arriving

- Confirm the endpoint is reachable from the machine running OpenCode.
- Check the tracker dashboard/logs.
- Check `enabled` is not set to `false` in config, environment, or project
  overrides.
- Failed sends may be waiting in the local retry queue until next startup.

### Prompts are empty

- The plugin captures prompts when they're submitted through the `prompt` hook.
  Prompts sent before the plugin loaded, or removed by an earlier compaction,
  may not be available when the plugin attaches mid-session.
- Verify `promptMode` is `full` or `truncate:N`, not `none`.

### Usage entries appear twice

- You likely have the plugin configured in both a project config and a global
  config, or you have both a config entry and a `.opencode/plugins/` symlink.
  Remove all duplicates and reload.

### Changes to plugin code aren't taking effect

Run `npm run build`, then **fully quit and reopen OpenCode Desktop** on macOS,
Linux, or Windows. `opencode-cli reload` refreshes configuration, but it can
keep the previously imported plugin module cached; a full quit/reopen loads the
new `dist/` build.

---

## Security and privacy

- Usage data only goes to the `endpoint` you configure.
- Prefer environment variables or a local config file for secrets in shared
  environments.
- Do not commit `opencode.json` if it contains an `apiKey`. This repo ignores
  its local `opencode.json` by default.
- Use `"promptMode": "none"` if prompt text should never be sent.

---

## Development

```bash
npm run dev           # Watch TypeScript sources
npm run build         # Build dist/
npm test              # Run payload compatibility tests
npm run link:opencode # Re-seed OpenCode's local plugin cache
```

Project structure:

```text
opencode-usage-reporter/
├── index.ts              # Main plugin (event stream, hooks, payload sender)
├── cli.ts                # Configuration CLI
├── src/
│   ├── config.ts         # Config loading and precedence
│   └── subagent.ts       # Subagent/sidechain tracking
├── test/payload.test.ts  # Payload compatibility tests
├── scripts/
│   ├── postinstall.js    # Auto-links into OpenCode's local plugin cache
│   └── link-opencode.js  # Manual link command
├── opencode.json.example # Example project configuration
├── dist/                 # Built output (published to npm)
├── package.json
└── tsconfig.json
```

## License

MIT — matches claude-usage-reporter licensing.
