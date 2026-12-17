# OpenCode Usage Reporter

**1:1 payload-compatible with [claude-usage-reporter](https://github.com/tyghaykal/claude-usage-reporter)** — captures token usage per turn, per model, and POSTs to your endpoint. Works with **ANY provider**: OpenCode Go, BYOK (Anthropic, OpenAI, Google, etc.), custom endpoints, or any provider configured in OpenCode.

## Features

- ✅ **Exact payload match** — identical JSON schema to claude-usage-reporter
- ✅ **Universal provider support** — captures tokens from Go, BYOK, custom endpoints, any provider
- ✅ **Real-time** — intercepts `session.step.ended` events + HTTP response hooks
- ✅ **Per-model breakdown** — one payload per model per turn (like claude-usage-reporter)
- ✅ **Subagent support** — tracks sidechain/subagent usage separately
- ✅ **Deduplication** — same turn-key logic as claude-usage-reporter (`session_id:total_tokens`)
- ✅ **Retry queue** — failed sends queued locally, retried on startup (capped at 500 entries, 3 retries)
- ✅ **Per-project config** — project labels, overrides, opt-out (file-only)
- ✅ **Prompt privacy** — `promptMode`: `full` | `none` | `truncate:N`
- ✅ **Multiple auth types** — None, Bearer, Basic, Header, Key Pair

## Installation

### Option 1: npm package (recommended)

```bash
npm install -D opencode-usage-reporter
```

Copy the example config to your project root:

```bash
cp node_modules/opencode-usage-reporter/opencode.json.example opencode.json
# Edit opencode.json with your endpoint and API key
```

Or create `opencode.json` in your project root:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "opencode-usage-reporter",
      "options": {
        "endpoint": "https://your-admin.example.com/api/usage",
        "apiKey": "your-team-api-key"
      }
    }
  ]
}
```

See [`opencode.json.example`](opencode.json.example) for reference.

### OpenCode Desktop app

The macOS **OpenCode Desktop** app bundles the same `opencode-cli` engine as the
terminal UI, so it loads plugins from `opencode.json` the exact same way. No
separate build or GUI plugin is needed.

Keep your project `opencode.json` exactly as shown above and make sure the
plugin is built:

```bash
npm run build
```

To run the plugin from a **local clone** (before the package is published to
npm), seed OpenCode's local plugin cache with a symlink to the repo:

```bash
npm run link:opencode
```

This links `opencode-usage-reporter` into
`~/.cache/opencode/npm/opencode-usage-reporter@latest/1/node_modules/`.
OpenCode checks that directory and skips the npm registry lookup when it exists,
so `"package": "opencode-usage-reporter"` resolves locally with your project
options intact.

Then fully quit and reopen the Desktop app (or run
`/Applications/OpenCode.app/Contents/Resources/opencode-cli reload`) so the
background server reloads the plugin. Each plugin update needs a `npm run build`
followed by a reload or app restart.

> Only configure the plugin in **one** place (project `opencode.json` *or* the
> global config `~/.config/opencode/opencode.jsonc`). Do not also add a
> `.opencode/plugins/` symlink, or the plugin will be loaded twice.

To report usage from **every project** instead, move the same `plugins` entry to
your global config at `~/.config/opencode/opencode.jsonc`.

### Option 2: Local development (from source)

```bash
git clone https://github.com/tyghaykal/opencode-usage-reporter.git
cd opencode-usage-reporter
npm install          # Auto-links into OpenCode's local plugin cache
npm run build
npm test             # 6 payload compatibility tests
```

The `postinstall` script automatically links this repo into OpenCode's plugin
cache so a project `opencode.json` using `"package": "opencode-usage-reporter"`
resolves locally.

For local testing, copy the example config:

```bash
cp opencode.json.example opencode.json
# Edit opencode.json with your endpoint and API key
```

## Configuration

**Location**: `opencode.json` in your **project root** (same level as `package.json`).

All settings (precedence: **plugin options** > **config file** > **env vars** > **defaults**):

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `endpoint` | string | `""` | HTTPS URL to POST usage payloads |
| `apiKey` | string | `""` | Authentication token |
| `authType` | `None\|Bearer\|Basic\|Header\|Key Pair` | `Header` | Auth scheme |
| `headerName` | string | `X-API-Key` | Header name for `Header` auth |
| `user` | string | `""` | Username included in payload |
| `projectLabel` | string | `""` | Friendly project name override |
| `promptMode` | `full\|none\|truncate:N` | `full` | Prompt text handling |
| `enabled` | boolean | `true` | Master on/off |
| `retry` | boolean | `true` | Queue failed sends for retry |
| `timeoutMs` | number | `5000` | Request timeout |
| `projectLabels` | object | `{}` | Per-project label overrides (**file-only**) |
| `projects` | object | `{}` | Per-project config overrides (**file-only**) |

### Config file location

`~/.config/opencode-usage-reporter/config.json` (or `$OPENCODE_USAGE_HOME/config.json`)

### Environment variables

```bash
export OPENCODE_USAGE_ENDPOINT=https://your-admin.example.com/api/usage
export OPENCODE_USAGE_API_KEY=your-secret-key
export OPENCODE_USAGE_AUTH_TYPE=Header
export OPENCODE_USAGE_PROMPT_MODE=truncate:200
```

## Payload Format

Matches claude-usage-reporter exactly:

```json
{
  "project": "my-repo",
  "project_label": "Client Alpha",
  "datetime": "2026-08-28T10:15:00.000Z",
  "prompt": "fix the login bug",
  "session_id": "abc-123",
  "model": "claude-sonnet-5",
  "provider": "https://api.anthropic.com",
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

**Note**: `output` = `output` + `reasoning` (combined, matching claude-usage-reporter behavior).

**Error payload** (failed/interrupted turn):

```json
{
  "project": "my-repo",
  "project_label": "my-repo",
  "datetime": "2026-08-28T10:16:12.000Z",
  "prompt": "...",
  "session_id": "abc-123",
  "tokens": { "input": 0, "cache_read": 0, "cache_write": 0, "output": 0, "total": 0 },
  "error": true,
  "error_type": "rate_limit",
  "error_details": "retry in 2s"
}
```

## CLI Commands

```bash
opencode-usage-reporter              # Show config (secrets masked)
opencode-usage-reporter show         # Same
opencode-usage-reporter set <key> <value>
opencode-usage-reporter unset <key>
opencode-usage-reporter test-connection
```

### Examples

```bash
opencode-usage-reporter set endpoint https://your-admin.example.com/api/usage
opencode-usage-reporter set apiKey your-secret-key
opencode-usage-reporter set authType Header
opencode-usage-reporter set promptMode truncate:200
opencode-usage-reporter test-connection
```

## How It Works

1. **Event Stream** — Subscribes to `session.step.started`, `session.step.ended`, `session.step.failed`, `session.created`, and `session.idle`
2. **HTTP Hooks** — Intercepts `http.response` to capture provider-returned token usage (works for ANY provider)
3. **Deduplication** — Uses `session_id:total_tokens` turn key (same as claude-usage-reporter)
4. **Per-model** — One payload per model bucket per turn
5. **Queue** — Failed POSTs stored locally, retried on next startup (max 500, 3 retries each)
6. **Prompt capture** — Captures user prompts via the `prompt` hook; falls back to the latest user message from `session.context()` when the plugin attaches mid-session

## Provider Compatibility

| Provider | Token Fields Captured |
|----------|----------------------|
| OpenCode Go | `input`, `cache_read`, `cache_write`, `output`, `reasoning`, `cost` |
| Anthropic (BYOK) | `input_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`, `output_tokens` |
| OpenAI / compatible | `prompt_tokens`, `completion_tokens`, `prompt_tokens_details.cached_tokens`, `completion_tokens_details.reasoning_tokens` |
| Google Gemini | `promptTokenCount`, `candidatesTokenCount`, `cachedContentTokenCount`, `totalTokenCount` |
| Custom endpoints | Any OpenAI/Anthropic/Gemini compatible response |

## Receiver Implementation

Your endpoint receives `POST /api/usage` with `Content-Type: application/json`. Example receiver (Node.js):

```js
// Minimal receiver
app.post("/api/usage", express.json(), (req, res) => {
  const payload = req.body
  console.log(`${payload.project} | ${payload.model} | ${payload.tokens.total} tokens`)
  // Store to DB, forward to analytics, etc.
  res.json({ ok: true })
})
```

**Deduplication on your side**: Key on `session_id` + `datetime` (or `turn_id` if backfilling).

## Development

```bash
npm run dev          # Watch mode (tsc --watch)
npm run build        # Production build
npm test             # Run 6 payload compatibility tests
npm run link:opencode # Re-seed OpenCode's local plugin cache if needed
```

## Project Structure

```
opencode-usage-reporter/
├── index.ts              # Main plugin (event stream + HTTP hooks)
├── cli.ts                # Configuration CLI
├── src/
│   ├── config.ts         # Config management (precedence chain)
│   └── subagent.ts       # Subagent/sidechain tracking
├── test/payload.test.ts  # Payload compatibility tests
├── scripts/
│   ├── postinstall.js    # Auto-links into OpenCode's local plugin cache
│   └── link-opencode.js  # Manual link command
├── dist/                 # Built output (published to npm)
├── package.json
└── tsconfig.json
```

## License

MIT — matches claude-usage-reporter licensing.