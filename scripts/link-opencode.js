#!/usr/bin/env node
/**
 * Manual link script for OpenCode local development
 * Usage: npm run link:opencode
 *
 * Seeds OpenCode's local npm cache with a symlink to this repo so a project
 * `opencode.json` using `"package": "opencode-usage-reporter"` resolves locally
 * without hitting the npm registry.
 */

import { existsSync, mkdirSync, symlinkSync, rmSync, lstatSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"

const PKG_ROOT = resolve(import.meta.dirname, "..")
const CACHE_ROOT = process.env.XDG_CACHE_HOME || join(homedir(), ".cache")
const TARGET_DIR = join(
  CACHE_ROOT,
  "opencode",
  "npm",
  "opencode-usage-reporter@latest",
  "1",
  "node_modules"
)
const TARGET = join(TARGET_DIR, "opencode-usage-reporter")

console.log("🔗 Linking opencode-usage-reporter into OpenCode's local plugin cache...")
console.log(`   Source: ${PKG_ROOT}`)
console.log(`   Target: ${TARGET}`)

try {
  mkdirSync(TARGET_DIR, { recursive: true })

  try {
    lstatSync(TARGET)
    rmSync(TARGET, { recursive: true, force: true })
  } catch {}

  symlinkSync(PKG_ROOT, TARGET, process.platform === "win32" ? "junction" : "dir")

  console.log("✅ Linked successfully!")
  console.log("")
  console.log("Your existing opencode.json now resolves the package locally:")
  console.log(JSON.stringify({
    $schema: "https://opencode.ai/config.json",
    plugins: [{
      package: "opencode-usage-reporter",
      options: { endpoint: "https://your-endpoint.com/api/usage", apiKey: "your-key" }
    }]
  }, null, 2))
  console.log("")
  console.log("Run `npm run build` after changing TypeScript sources, then reload/restart OpenCode Desktop.")

  if (!existsSync(join(PKG_ROOT, "dist", "index.js"))) {
    console.log("")
    console.log("⚠️  dist/index.js not found yet — run `npm run build` before starting OpenCode.")
  }
} catch (err) {
  console.error("❌ Failed:", err.message)
  process.exit(1)
}
