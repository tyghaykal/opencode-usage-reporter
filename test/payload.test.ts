/**
 * Payload format tests — ensures 1:1 compatibility with claude-usage-reporter
 */

import assert from "node:assert"
import { describe, it } from "node:test"
import {
  buildPayload,
  applyPromptMode,
  resolveProvider,
  getProjectName,
  shouldReportLocation,
} from "../index.js"
import { claimTurnKey } from "../src/dedup.js"

describe("Payload compatibility with claude-usage-reporter", () => {
  const baseTokens = {
    input: 1234,
    cache_read: 800,
    cache_write: 200,
    output: 450,
    reasoning: 120,
    total: 2804,
  }

  it("builds normal turn payload matching exact schema", () => {
    const payload = buildPayload({
      project: "my-project",
      projectLabel: "Client Alpha",
      datetime: "2026-08-28T10:15:00.000Z",
      prompt: "fix the login bug",
      sessionId: "abc-123",
      tokens: baseTokens,
      model: "claude-sonnet-5",
      provider: "https://api.anthropic.com",
      user: "alice",
      promptMode: "full",
    })

    assert.strictEqual(payload.project, "my-project")
    assert.strictEqual(payload.project_label, "Client Alpha")
    assert.strictEqual(payload.datetime, "2026-08-28T10:15:00.000Z")
    assert.strictEqual(payload.prompt, "fix the login bug")
    assert.strictEqual(payload.session_id, "abc-123")
    assert.strictEqual(payload.model, "claude-sonnet-5")
    assert.strictEqual(payload.provider, "https://api.anthropic.com")
    assert.strictEqual(payload.user, "alice")
    assert.deepStrictEqual(payload.tokens, {
      input: 1234,
      cache_read: 800,
      cache_write: 200,
      output: 570, // output + reasoning
      total: 2804,
    })
    assert.strictEqual(payload.error, undefined)
    assert.strictEqual(payload.error_type, undefined)
    assert.strictEqual(payload.turn_id, undefined)
  })

  it("builds error payload with error fields", () => {
    const payload = buildPayload({
      project: "my-project",
      projectLabel: "my-project",
      datetime: "2026-08-28T10:16:12.000Z",
      prompt: "...",
      sessionId: "abc-123",
      tokens: { input: 0, cache_read: 0, cache_write: 0, output: 0, reasoning: 0, total: 0 },
      promptMode: "full",
      error: { type: "rate_limit", details: "retry in 2s" },
    })

    assert.strictEqual(payload.error, true)
    assert.strictEqual(payload.error_type, "rate_limit")
    assert.strictEqual(payload.error_details, "retry in 2s")
    assert.strictEqual(payload.model, undefined)
    assert.strictEqual(payload.provider, undefined)
  })

  it("applies promptMode correctly", () => {
    assert.strictEqual(applyPromptMode("hello world", "full"), "hello world")
    assert.strictEqual(applyPromptMode("hello world", "none"), "")
    assert.strictEqual(applyPromptMode("hello world", "truncate:5"), "hello…")
    assert.strictEqual(applyPromptMode("hi", "truncate:5"), "hi")
  })

  it("resolves provider from base URL", () => {
    assert.strictEqual(resolveProvider("https://api.anthropic.com/v1"), "https://api.anthropic.com")
    assert.strictEqual(resolveProvider("http://localhost:8080/v1"), "http://localhost:8080")
    assert.strictEqual(resolveProvider(""), "opencode")
    assert.strictEqual(resolveProvider(undefined), "opencode")
    assert.strictEqual(resolveProvider("invalid"), "opencode")
  })

  it("extracts project name from git repo", () => {
    // This would need a real git repo to test properly
    assert.strictEqual(getProjectName("/home/user/my-repo"), "my-repo")
  })

  it("claims a turn key only once even with concurrent handlers", async () => {
    let data: Record<string, any> = {}
    const storage = {
      async get(key: string) {
        await new Promise((resolve) => setTimeout(resolve, 5))
        return data[key]
      },
      async set(key: string, value: any) {
        await new Promise((resolve) => setTimeout(resolve, 5))
        data[key] = value
      },
    }
    const key = `ses_concurrent_${Date.now()}:100`

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        claimTurnKey(storage, "opencode-usage-reporter", "state", "lastTurnKey", key)
      )
    )

    assert.strictEqual(results.filter(Boolean).length, 1)
    assert.strictEqual(data["opencode-usage-reporter"].state.lastTurnKey, key)
  })
})

describe("Project scoping", () => {
  const pluginLocation = {
    directory: "/home/user/projects/my-app",
    project: {
      id: "proj_my_app",
      directory: "/home/user/projects/my-app",
      canonical: "/home/user/projects/my-app",
    },
  }

  it("reports events from the same project id", () => {
    assert.strictEqual(
      shouldReportLocation(pluginLocation, {
        directory: "/home/user/projects/my-app",
        project: { id: "proj_my_app", directory: "/home/user/projects/my-app", canonical: "/home/user/projects/my-app" },
      }),
      true
    )
  })

  it("reports events from worktrees of the same project id", () => {
    assert.strictEqual(
      shouldReportLocation(pluginLocation, {
        directory: "/home/user/.local/share/opencode/worktree/proj_my_app/wrk_123",
        project: { id: "proj_my_app", directory: "/home/user/projects/my-app", canonical: "/home/user/projects/my-app" },
      }),
      true
    )
  })

  it("rejects events from another project", () => {
    assert.strictEqual(
      shouldReportLocation(pluginLocation, {
        directory: "/home/user/projects/other-app",
        project: { id: "proj_other", directory: "/home/user/projects/other-app", canonical: "/home/user/projects/other-app" },
      }),
      false
    )
  })

  it("falls back to directory containment when project ids are unavailable", () => {
    assert.strictEqual(
      shouldReportLocation(pluginLocation, { directory: "/home/user/projects/my-app/packages/web" }),
      true
    )
    assert.strictEqual(
      shouldReportLocation(pluginLocation, { directory: "/home/user/projects/other-app" }),
      false
    )
  })

  it("reports all locations when explicitly enabled", () => {
    assert.strictEqual(
      shouldReportLocation(pluginLocation, { directory: "/somewhere/else" }, true),
      true
    )
  })

  it("reports all locations for plugin instances without a project binding", () => {
    assert.strictEqual(
      shouldReportLocation({ directory: "/home/user/.config/opencode" }, { directory: "/home/user/projects/other-app" }),
      true
    )
  })
})

describe("Token combination", () => {
  it("combines reasoning into output like claude-usage-reporter", () => {
    const tokens = {
      input: 1000,
      cache_read: 500,
      cache_write: 100,
      output: 300,
      reasoning: 200,
      total: 2100,
    }

    const payload = buildPayload({
      project: "test",
      projectLabel: "test",
      datetime: new Date().toISOString(),
      prompt: "test",
      sessionId: "test",
      tokens,
      promptMode: "full",
    })

    assert.strictEqual(payload.tokens.output, 500) // 300 + 200
    assert.strictEqual(payload.tokens.total, 2100)
  })
})