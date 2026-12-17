#!/usr/bin/env node
/**
 * Manual link script for OpenCode local development
 * Usage: npm run link:opencode
 */

import { existsSync, mkdirSync, symlinkSync, writeFileSync, rmSync } from "node:fs"
import { join, resolve, relative } from "node:path"

const PKG_ROOT = resolve(import.meta.dirname, "..")
const SOURCE = join(PKG_ROOT)
const TARGET_DIR = join(PKG_ROOT, ".opencode", "plugins")
const TARGET = join(TARGET_DIR, "opencode-usage-reporter")

console.log("🔗 Linking opencode-usage-reporter for local OpenCode development...")
console.log(`   Source: ${SOURCE}`)
console.log(`   Target: ${TARGET}`)

try {
  mkdirSync(TARGET_DIR, { recursive: true })

  if (existsSync(TARGET)) {
    rmSync(TARGET, { recursive: true, force: true })
  }

  symlinkSync(SOURCE, TARGET, "dir")

  // Ensure package.json exists for OpenCode discovery
  const pluginPkg = {
    name: "opencode-usage-reporter",
    main: "dist/index.js",
    types: "dist/index.d.ts"
  }
  writeFileSync(join(TARGET, "package.json"), JSON.stringify(pluginPkg, null, 2))

  console.log("✅ Linked successfully!")
  console.log("")
  console.log("Add to opencode.json:")
  console.log(JSON.stringify({
    plugins: [{
      package: "./.opencode/plugins/opencode-usage-reporter",
      options: { endpoint: "https://your-endpoint.com/api/usage", apiKey: "your-key" }
    }]
  }, null, 2))

} catch (err) {
  console.error("❌ Failed:", err.message)
  process.exit(1)
}