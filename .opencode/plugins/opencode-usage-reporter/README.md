# OpenCode Usage Reporter

**1:1 payload-compatible with [claude-usage-reporter](https://github.com/tyghaykal/claude-usage-reporter)** — captures token usage per turn, per model, and POSTs to your endpoint. Works with **ANY provider**: OpenCode Go, BYOK (Anthropic, OpenAI, Google, etc.), custom endpoints, or any provider configured in OpenCode.

## Features

- ✅ **Exact payload match** — identical JSON schema to claude-usage-reporter
- ✅ **Universal provider support** — captures tokens from Go, BYOK, custom endpoints, any provider
- ✅ **Real-time** — intercepts `session.step.ended` events + HTTP response hooks
- ✅ **Per-model breakdown** — one payload per model per turn (like claude-usage-reporter)
- ✅ **Subagent support** — tracks sidechain/subagent usage separately
- ✅ **Deduplication** — same turn-key logic as claude-usage-reporter
- ✅ **Retry queue** — failed sends queued locally, retried on startup (capped at 500)
- ✅ **Per-project config** — project labels, overrides, opt-out
- ✅ **Prompt privacy** — `promptMode`: `full` | `none` | `truncate:N`
- ✅ **Multiple auth types** — None, Bearer, Basic, Header, Key Pair

## Installation

### 1. Add the plugin

```bash
mkdir -p .opencode/plugins
cd .opencode/plugins
git clone https://github.com/your-org/opencode-usage-reporter.git
cd opencode-usage-reporter
bun install
bun run build
```

### 2. Register in `opencode.json`

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "./.opencode/plugins/opencode-usage-reporter",
      "options": {
        "endpoint": "https://your-admin.example.com/api/usage",
        "apiKey": "your-team-api-key"
      }
    }
  ]
}
```

### 3. Configure (or use CLI)

```bash
# From project root
.opencode/plugins/opencode-usage-reporter/dist/cli.js set endpoint https://your-admin.example.com/api/usage
.opencode/plugins/opencode-usage-reporter/dist/cli.js set apiKey your-secret-key
.opencode/plugins/opencode-usage-reporter/dist/cli.js set authType Header
.opencode-usage-reporter set promptMode truncate:200  # optional: truncate prompts
.opencode-usage-reporter test-connection
```

## Configuration

All settings (precedence: plugin options > config file > env vars > defaults):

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
| `projectLabels` | object | `{}` | Per-project label overrides (file-only) |
| `projects` | object | `{}` | Per-project config overrides (file-only) |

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
    "output": 450,
    "total": 2684
  }
}
```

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

## How It Works

1. **Event Stream** — Subscribes to `session.step.started`, `session.step.ended`, `session.step.failed`, `session.idle`
2. **HTTP Hooks** — Intercepts `http.response` to capture provider-returned token usage (works for ANY provider)
3. **Deduplication** — Uses `session_id:total_tokens` turn key (same as claude-usage-reporter)
4. **Per-model** — One payload per model bucket per turn
4. **Queue** — Failed POSTs stored locally, retried on next startup (max 500, 3 retries each)
5. **Prompt capture** — Fetches latest user message via `session.get()`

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
cd .opencode/plugins/opencode-usage-reporter
bun run dev        # Watch mode
bun run build      # Production build
bun test           # Run tests
```

## License

MIT — matches claude-usage-reporter licensing.