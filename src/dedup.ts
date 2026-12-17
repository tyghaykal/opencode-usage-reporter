/**
 * Process-wide coordination helpers.
 *
 * OpenCode can briefly overlap an old and a newly reloaded plugin instance.
 * Keeping the lock and recent-key cache on globalThis makes every plugin
 * instance in the same server process share them, even when the module is
 * re-imported during a reload.
 */

import { createHash } from "node:crypto"
import { closeSync, mkdirSync, openSync, statSync, unlinkSync, writeSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

interface Runtime {
  lock: Promise<void>
  recentKeys: Map<string, number>
}

const RUNTIME_SYMBOL = Symbol.for("opencode-usage-reporter.global-runtime")
const RECENT_KEY_TTL_MS = 10_000
const FILE_LOCK_TTL_MS = 15_000
const LOCK_DIR = join(tmpdir(), "opencode-usage-reporter-locks")

async function getRuntime(): Promise<Runtime> {
  const globalObject = globalThis as any
  const existing = globalObject[RUNTIME_SYMBOL] as Runtime | undefined
  if (existing) return existing

  const runtime: Runtime = {
    lock: Promise.resolve(),
    recentKeys: new Map<string, number>(),
  }
  globalObject[RUNTIME_SYMBOL] = runtime
  return runtime
}

/**
 * Serialize async critical sections across all plugin instances in this
 * process. Used to make storage read-modify-write operations and duplicate
 * claims atomic.
 */
export async function withGlobalLock<T>(fn: () => Promise<T>): Promise<T> {
  const runtime = await getRuntime()
  const previous = runtime.lock
  let release!: () => void
  runtime.lock = new Promise<void>((resolve) => {
    release = resolve
  })

  try {
    await previous
    return await fn()
  } finally {
    release()
  }
}

function pruneRecentKeys(runtime: Runtime, now: number): void {
  for (const [key, timestamp] of runtime.recentKeys) {
    if (now - timestamp > RECENT_KEY_TTL_MS) runtime.recentKeys.delete(key)
  }
}

/**
 * Claim a turn across separate plugin runtimes/workers/processes using an
 * atomic lock file. OpenCode can host overlapping plugin instances in separate
 * isolates during a configuration reload, so an in-process lock alone is not
 * enough to prevent double reporting.
 */
function claimTurnFile(field: string, key: string): boolean {
  try {
    mkdirSync(LOCK_DIR, { recursive: true })
  } catch {
    return true
  }

  const digest = createHash("sha256").update(`${field}:${key}`).digest("hex").slice(0, 32)
  const lockPath = join(LOCK_DIR, `${digest}.lock`)

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fd = openSync(lockPath, "wx")
      try {
        writeSync(fd, `${Date.now()}\n${field}\n${key}\n`)
      } finally {
        closeSync(fd)
      }
      const timer = setTimeout(() => {
        try {
          unlinkSync(lockPath)
        } catch {}
      }, FILE_LOCK_TTL_MS)
      if (typeof timer.unref === "function") timer.unref()
      return true
    } catch (error: any) {
      if (error?.code !== "EEXIST") return true
      try {
        const stat = statSync(lockPath)
        if (Date.now() - stat.mtimeMs > FILE_LOCK_TTL_MS) {
          unlinkSync(lockPath)
          continue
        }
      } catch {}
      return false
    }
  }
  return false
}

/**
 * Atomically claim a turn key before sending it.
 *
 * This prevents the same event from being reported twice when two plugin
 * instances overlap during a reload, and also serializes concurrent storage
 * updates so one handler cannot overwrite another handler's state.
 */
export async function claimTurnKey(
  storage: any,
  namespace: string,
  stateKey: string,
  field: string,
  key: string
): Promise<boolean> {
  return withGlobalLock(async () => {
    const runtime = await getRuntime()
    const now = Date.now()
    pruneRecentKeys(runtime, now)

    if (runtime.recentKeys.has(key)) return false

    const data = ((await storage.get(namespace)) ?? {}) as Record<string, any>
    const state = (data[stateKey] ?? {}) as Record<string, any>

    if (state[field] === key) {
      runtime.recentKeys.set(key, now)
      return false
    }

    if (!claimTurnFile(field, key)) {
      runtime.recentKeys.set(key, now)
      return false
    }

    state[field] = key
    data[stateKey] = state
    await storage.set(namespace, data)
    runtime.recentKeys.set(key, now)
    return true
  })
}
