#!/usr/bin/env node
/**
 * Post-install script: Sets up opencode-usage-reporter for local OpenCode testing
 * - If run from root package: links source to .opencode/plugins/
 * - If run from node_modules (dependency): shows npm install instructions
 */

import { existsSync, mkdirSync, symlinkSync, writeFileSync, rmSync } from "node:fs"
import { join, resolve, relative } from "node:path"

const PKG_ROOT = resolve(import.meta.dirname, "..")

// Detect if we're in node_modules (installed as dependency)
const isInNodeModules = PKG_ROOT.split("/").includes("node_modules")

if (isInNodeModules) {
  console.log("📦 opencode-usage-reporter: Installed as dependency")
  console.log("   Add to your project's opencode.json:")
  console.log('   { "plugins": [{ "package": "opencode-usage-reporter", "options": {...} }] }')
  process.exit(0)
}

// Root package - link source to .opencode/plugins for local development
const SOURCE = PKG_ROOT
const TARGET_DIR = join(PKG_ROOT, ".opencode", "plugins")
const TARGET = join(TARGET_DIR, "opencode-usage-reporter")

console.log("🔗 Setting up local OpenCode plugin link...")

try {
  mkdirSync(TARGET_DIR, { recursive: true })

  if (existsSync(TARGET)) {
    rmSync(TARGET, { recursive: true, force: true })
  }

  symlinkSync(SOURCE, TARGET, "dir")

  // Ensure package.json exists for OpenCode plugin discovery
  const pluginPkg = {
    name: "opencode-usage-reporter",
    main: "dist/index.js",
    types: "dist/index.d.ts"
  }
  writeFileSync(join(TARGET, "package.json"), JSON.stringify(pluginPkg, null, 2))

  console.log("✅ Local OpenCode plugin linked!")
  console.log(`   .opencode/plugins/opencode-usage-reporter -> ${relative(TARGET_DIR, SOURCE)}`)
  console.log("")
  console.log("Add to your opencode.json:")
  console.log(JSON.stringify({
    plugins: [{
      package: "./.opencode/plugins/opencode-usage-reporter",
      options: { endpoint: "https://your-endpoint.com/api/usage", apiKey: "your-key" }
    }]
  }, null, 2))

} catch (err) {
  console.error("❌ Failed to create symlink:", err.message)
  console.log("")
  console.log("Manual setup:")
  console.log(`  ln -s ${SOURCE} ${TARGET}`)
  process.exit(1)
}