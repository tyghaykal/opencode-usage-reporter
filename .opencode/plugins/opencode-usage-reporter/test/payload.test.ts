/**
 * Payload format tests — ensures 1:1 compatibility with claude-usage-reporter
 */

import { describe, it, expect } from "node:test"
import {
  buildPayload,
  applyPromptMode,
  errorMark,
  resolveProvider,
  getProjectName,
  makeTurnKey,
} from "../index.js"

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

    expect(payload.project).toBe("my-project")
    expect(payload.project_label).toBe("Client Alpha")
    expect(payload.datetime).toBe("2026-08-28T10:15:00.000Z")
    expect(payload.prompt).toBe("fix the login bug")
    expect(payload.session_id).toBe("abc-123")
    expect(payload.model).toBe("claude-sonnet-5")
    expect(payload.provider).toBe("https://api.anthropic.com")
    expect(payload.user).toBe("alice")
    expect(payload.tokens).toEqual({
      input: 1234,
      cache_read: 800,
      cache_write: 200,
      output: 570, // output + reasoning
      total: 2804,
    })
    expect(payload.error).toBeUndefined()
    expect(payload.error_type).toBeUndefined()
    expect(payload.turn_id).toBeUndefined()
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

    expect(payload.error).toBe(true)
    expect(payload.error_type).toBe("rate_limit")
    expect(payload.error_details).toBe("retry in 2s")
    expect(payload.model).toBeUndefined()
    expect(payload.provider).toBeUndefined()
  })

  it("applies promptMode correctly", () => {
    expect(applyPromptMode("hello world", "full")).toBe("hello world")
    expect(applyPromptMode("hello world", "none")).toBe("")
    expect(applyPromptMode("hello world", "truncate:5")).toBe("hello…")
    expect(applyPromptMode("hi", "truncate:5")).toBe("hi")
  })

  it("normalizes error types", () => {
    expect(errorMark({ type: "rate_limit", details: "x" })).toEqual({ type: "rate_limit", details: "x" })
    expect(errorMark({ type: "INVALID_TYPE", details: "x" })).toEqual({ type: "unknown", details: "x" })
    expect(errorMark({ type: "valid_type", details: "a".repeat(400) })).toEqual({
      type: "valid_type",
      details: "a".repeat(300),
    })
    expect(errorMark(null)).toBeNull()
  })

  it("resolves provider from base URL", () => {
    expect(resolveProvider("https://api.anthropic.com/v1")).toBe("https://api.anthropic.com")
    expect(resolveProvider("http://localhost:8080/v1")).toBe("http://localhost:8080")
    expect(resolveProvider("")).toBe("opencode")
    expect(resolveProvider(undefined)).toBe("opencode")
    expect(resolveProvider("invalid")).toBe("opencode")
  })

  it("extracts project name from git repo", () => {
    // This would need a real git repo to test properly
    expect(getProjectName("/home/user/my-repo")).toBe("my-repo")
  })

  it("generates consistent turn keys for deduplication", () => {
    const tokens1 = { ...baseTokens, total: 100 }
    const tokens2 = { ...baseTokens, total: 100 }
    const tokens3 = { ...baseTokens, total: 200 }

    expect(makeTurnKey("session-1", tokens1)).toBe("session-1:100")
    expect(makeTurnKey("session-1", tokens2)).toBe("session-1:100") // same key = dedup
    expect(makeTurnKey("session-1", tokens3)).toBe("session-1:200") // different total = different key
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

    expect(payload.tokens.output).toBe(500) // 300 + 200
    expect(payload.tokens.total).toBe(2100)
  })
})