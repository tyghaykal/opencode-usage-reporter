#!/usr/bin/env node
/**
 * Post-install script: Sets up opencode-usage-reporter for local OpenCode testing.
 *
 * OpenCode resolves `"package": "opencode-usage-reporter"` from its local npm
 * cache at `~/.cache/opencode/npm/opencode-usage-reporter@latest/<generation>/node_modules/`.
 * When that directory already exists, OpenCode skips the registry install.
 * Seeding it with a symlink to this repo lets your existing project
 * `opencode.json` work locally before the package is published to npm.
 *
 * - If run from repo root: links this source into OpenCode's cache
 * - If run from node_modules (dependency): shows npm install instructions
 */

import { existsSync, mkdirSync, symlinkSync, rmSync, lstatSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"

const PKG_ROOT = resolve(import.meta.dirname, "..")

// Detect if we're in node_modules (installed as dependency)
const isInNodeModules = PKG_ROOT.split("/").includes("node_modules")

if (isInNodeModules) {
  console.log("📦 opencode-usage-reporter: Installed as dependency")
  console.log("   Add to your project's opencode.json:")
  console.log('   { "plugins": [{ "package": "opencode-usage-reporter", "options": {...} }] }')
  process.exit(0)
}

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

try {
  mkdirSync(TARGET_DIR, { recursive: true })

  try {
    lstatSync(TARGET)
    rmSync(TARGET, { recursive: true, force: true })
  } catch {}

  symlinkSync(PKG_ROOT, TARGET, process.platform === "win32" ? "junction" : "dir")

  console.log("✅ Local OpenCode plugin linked!")
  console.log(`   ${TARGET} -> ${PKG_ROOT}`)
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
  console.error("❌ Failed to link plugin:", err.message)
  console.log("")
  console.log("Manual setup:")
  console.log(`  mkdir -p "${TARGET_DIR}"`)
  console.log(`  ln -sfn "${PKG_ROOT}" "${TARGET}"`)
  process.exit(1)
}
