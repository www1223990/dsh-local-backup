#!/usr/bin/env node
/**
 * Detached pre-upgrade snapshot watcher for dsh-local-backup.
 *
 * It stays alive across a DSH desktop update so that it can snapshot DSH_HOME
 * when the installer stages a new app directory / replaces resources/app.asar,
 * before the new version starts and potentially migrates or resets the profile.
 *
 * This is a best-effort safety net, not a replacement for regular backups.
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import {
  PRE_PREFIX,
  VERSION,
  createBackup,
  hasStaging,
  hostInfo,
  loadSettings,
  maxTotalBytesFor,
  nowIso,
  patchState,
  pidAlive,
  pruneBackups,
} from './core.mjs'

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg.startsWith('--')) {
      const key = arg.slice(2)
      out[key] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : '1'
    }
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
const home = args.home
const profile = args.profile || 'desktop'
const backupDir = args['backup-dir'] || args.backupDir
const installRoot = args['install-root'] || args.installRoot || null
const pollMs = Math.max(2000, Number(args['poll-ms'] || args.pollMs || 10000))

if (!home || !backupDir) {
  console.error('watch.mjs requires --home and --backup-dir')
  process.exit(2)
}

const lockPath = path.join(path.resolve(backupDir), '.watcher.json')
const logPath = path.join(path.resolve(backupDir), 'watcher.log')
const SECONDS = 1000
const MINUTE = 60 * SECONDS
const STAGING_COOLDOWN_MS = 5 * MINUTE
const RETRY_MS = 60 * SECONDS

async function log(message) {
  const line = `[${nowIso()}] ${message}\n`
  try {
    await fsp.mkdir(path.dirname(logPath), { recursive: true })
    try {
      const st = await fsp.stat(logPath)
      if (st.size > 512 * 1024) {
        await fsp.rename(logPath, `${logPath}.1`).catch(() => {})
      }
    } catch { /* first log */ }
    await fsp.appendFile(logPath, line, 'utf8')
  } catch { /* logging must never kill the watcher */ }
}

async function readLock() {
  try {
    return JSON.parse(await fsp.readFile(lockPath, 'utf8'))
  } catch {
    return null
  }
}

async function writeLock() {
  const info = {
    pid: process.pid,
    home: path.resolve(home),
    profile,
    backupDir: path.resolve(backupDir),
    version: VERSION,
    executable: process.execPath,
    startedAt: nowIso(),
  }
  await fsp.mkdir(path.dirname(lockPath), { recursive: true })
  await fsp.writeFile(lockPath, `${JSON.stringify(info, null, 2)}\n`, 'utf8')
}

async function releaseLock() {
  const current = await readLock()
  if (current?.pid === process.pid) {
    await fsp.rm(lockPath, { force: true }).catch(() => {})
  }
}

let stopping = false
async function stop(reason) {
  if (stopping) return
  stopping = true
  await log(`watcher stopping: ${reason || 'signal'}`)
  await releaseLock()
  process.exit(0)
}

process.on('SIGTERM', () => { void stop('SIGTERM') })
process.on('SIGINT', () => { void stop('SIGINT') })
process.on('exit', () => {
  // Best-effort synchronous cleanup; async release may not run during exit.
  try {
    const text = fs.readFileSync(lockPath, 'utf8')
    const info = JSON.parse(text)
    if (info?.pid === process.pid) fs.rmSync(lockPath, { force: true })
  } catch { /* ignore */ }
})

async function main() {
  const existing = await readLock()
  if (existing?.pid && existing.pid !== process.pid && pidAlive(existing.pid)) {
    process.exit(0)
  }
  await writeLock()

  await fsp.mkdir(path.resolve(backupDir), { recursive: true })
  let host = hostInfo(process.env, process.execPath, installRoot)
  let baselineKey = host.key
  let snapshotForBaseline = null
  let lastStagingSnapshotAt = 0
  let lastInstallSnapshotAt = 0
  let running = false
  await log(`watcher started pid=${process.pid} version=${VERSION} home=${home} backupDir=${backupDir} installRoot=${host.installRoot} baseline=${baselineKey}`)

  async function snapshot(reason) {
    const currentHost = hostInfo(process.env, process.execPath, installRoot)
    const result = await createBackup({
      home,
      profile,
      backupDir,
      kind: 'pre-upgrade',
      prefix: PRE_PREFIX,
      host: currentHost,
    })
    await patchState(backupDir, {
      lastPreUpgradeAt: nowIso(),
      lastPreUpgradeName: result.name,
      lastPreUpgradeReason: reason,
    })
    let settings = { keep: 14, preKeep: 3, maxTotalGb: 0 }
    try {
      settings = await loadSettings({ home, profile })
    } catch { /* fall back to defaults */ }
    try {
      const cleanup = await pruneBackups(backupDir, { keep: settings.keep, preKeep: settings.preKeep, maxTotalBytes: maxTotalBytesFor(settings) })
      if (cleanup.skipped) await log(`retention cleanup deferred (${cleanup.reason})`)
      else if (cleanup.failed?.length) await log(`retention cleanup incomplete: ${cleanup.failed.map((item) => item.name).join(', ')}`)
    } catch (error) {
      await log(`retention cleanup failed: ${error?.message || error}`)
    }
    await log(`pre-upgrade snapshot created (${reason}): ${result.name} (${result.size} bytes)`)
    return result
  }

  async function poll() {
    if (running || stopping) return
    running = true
    try {
      const current = await readLock()
      if (current?.pid !== process.pid) {
        await stop('lock lost or replaced')
        return
      }
      host = hostInfo(process.env, process.execPath, installRoot)
      const staging = hasStaging(host)
      if (staging && snapshotForBaseline !== baselineKey && Date.now() - lastStagingSnapshotAt >= STAGING_COOLDOWN_MS) {
        lastStagingSnapshotAt = Date.now()
        try {
          await snapshot('staging-detected')
          snapshotForBaseline = baselineKey
        } catch (error) {
          await log(`staging snapshot failed: ${error?.message || error}`)
        }
      }
      if (host.key !== baselineKey && Date.now() - lastInstallSnapshotAt >= RETRY_MS) {
        lastInstallSnapshotAt = Date.now()
        let ok = true
        if (snapshotForBaseline !== baselineKey) {
          try {
            await snapshot('install-changed')
          } catch (error) {
            ok = false
            await log(`install-change snapshot failed: ${error?.message || error}`)
          }
        }
        if (ok) {
          baselineKey = host.key
          snapshotForBaseline = null
          await patchState(backupDir, {
            hostKey: `${host.version || 'v?'}|${host.fingerprint}`,
            hostVersion: host.version,
            hostFingerprint: host.fingerprint,
            lastHostKeyChangedAt: nowIso(),
          })
          await log(`baseline updated after install change: ${baselineKey}`)
        }
      }
    } catch (error) {
      await log(`poll error: ${error?.message || error}`)
    } finally {
      running = false
    }
  }

  // Poll quickly enough to notice a staged install while still being cheap.
  const timer = setInterval(() => { void poll() }, pollMs)
  await poll()
}

main().catch(async (error) => {
  await log(`watcher fatal: ${error?.stack || error}`)
  await releaseLock()
  process.exit(1)
})
