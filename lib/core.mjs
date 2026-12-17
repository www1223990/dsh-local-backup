import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'

export const VERSION = '0.4.0'
export const FULL_PREFIX = 'dsh-local-backup-'
export const PRE_PREFIX = 'dsh-pre-upgrade-'
export const STATE_FILE = 'state.json'
export const MAX_TOTAL_GB_LIMIT = 1024
export const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  intervalHours: 12,
  keep: 14,
  preKeep: 3,
  maxTotalGb: 8,
  destination: '',
})

export function nowIso() {
  return new Date().toISOString()
}

export function resolveHome(env = process.env) {
  return path.resolve(env.DSH_HOME || path.join(os.homedir(), '.dsh'))
}

export function resolveProfile(env = process.env) {
  return String(env.DSH_PROFILE || 'desktop')
}

export function resolveDataDir(home, profile) {
  return path.join(home, 'profiles', profile, '.dsh-local-backup')
}

export function settingsPath(home, profile) {
  return path.join(resolveDataDir(home, profile), 'settings.json')
}

function numberInRange(value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n) || n < min || n > max) return fallback
  return n
}

function normalizeSettings(raw, defaults = DEFAULT_SETTINGS) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const out = {
    enabled: source.enabled === undefined ? defaults.enabled : source.enabled !== false,
    intervalHours: numberInRange(source.intervalHours, defaults.intervalHours, 0, 720),
    keep: Math.trunc(numberInRange(source.keep, defaults.keep, 1, 200)),
    preKeep: Math.trunc(numberInRange(source.preKeep, defaults.preKeep, 1, 30)),
    maxTotalGb: Math.round(numberInRange(source.maxTotalGb, defaults.maxTotalGb, 0, MAX_TOTAL_GB_LIMIT) * 100) / 100,
    destination: typeof source.destination === 'string' ? source.destination.trim() : defaults.destination,
  }
  // 0 means scheduling disabled, but never allow an accidental 0 keep.
  if (out.keep < 1) out.keep = defaults.keep
  if (out.preKeep < 1) out.preKeep = defaults.preKeep
  return out
}

export async function loadSettings({ home, profile, config = {} } = {}) {
  const env = process.env
  const resolvedHome = home || resolveHome(env)
  const resolvedProfile = profile || resolveProfile(env)
  let disk = null
  try {
    disk = JSON.parse(await fsp.readFile(settingsPath(resolvedHome, resolvedProfile), 'utf8'))
  } catch {
    disk = null
  }
  const merged = normalizeSettings({ ...(disk || {}), ...pickConfig(config) })
  return merged
}

function pickConfig(config) {
  if (!config || typeof config !== 'object') return {}
  const out = {}
  for (const key of ['enabled', 'intervalHours', 'keep', 'preKeep', 'maxTotalGb', 'destination']) {
    if (config[key] !== undefined) out[key] = config[key]
  }
  return out
}

export async function saveSettings({ home, profile, settings }) {
  const out = normalizeSettings(settings)
  const file = settingsPath(home, profile)
  await writeJsonAtomic(file, out)
  return out
}

export function expandHome(input) {
  const s = String(input || '').trim()
  if (!s) return ''
  if (s === '~') return os.homedir()
  if (s.startsWith('~/') || s.startsWith('~\\')) return path.join(os.homedir(), s.slice(2))
  return s
}

export function defaultDestination(home, env = process.env) {
  if (env.DSH_BACKUP_DIR && String(env.DSH_BACKUP_DIR).trim()) {
    return path.resolve(expandHome(env.DSH_BACKUP_DIR))
  }
  return path.join(path.resolve(home), 'backups')
}

export function resolveDestination(settings, home, env = process.env) {
  const raw = expandHome(settings?.destination || '')
  if (raw) return path.resolve(raw)
  return path.resolve(defaultDestination(home, env))
}

export function maxTotalBytesFor(settings) {
  const gb = Number(settings?.maxTotalGb || 0)
  if (!Number.isFinite(gb) || gb <= 0) return 0
  return Math.round(Math.min(gb, MAX_TOTAL_GB_LIMIT) * 1024 * 1024 * 1024)
}

function resolvedRealPath(file) {
  try {
    return typeof fs.realpathSync.native === 'function' ? fs.realpathSync.native(file) : fs.realpathSync(file)
  } catch {
    return path.resolve(file)
  }
}

function comparablePath(file) {
  const resolved = resolvedRealPath(file)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

export function isPathInside(parent, child) {
  if (!parent || !child) return false
  const relative = path.relative(comparablePath(parent), comparablePath(child))
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}

function isSamePath(left, right) {
  return comparablePath(left) === comparablePath(right)
}

function isSafeNodeFile(candidate, installRoot) {
  if (!candidate) return false
  try {
    const resolved = path.resolve(candidate)
    if (!fs.statSync(resolved).isFile()) return false
    return !installRoot || (!isSamePath(installRoot, resolved) && !isPathInside(installRoot, resolved))
  } catch {
    return false
  }
}

function nodeExecutableNames() {
  return process.platform === 'win32' ? ['node.exe'] : ['node']
}

function runtimeNodeCandidates(home) {
  const candidates = []
  const runtimes = path.join(home, 'dsh-runtimes')
  let entries = []
  try {
    entries = fs.readdirSync(runtimes, { withFileTypes: true })
  } catch {
    entries = []
  }
  const roots = entries
    .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
    .map((entry) => path.join(runtimes, entry.name))
  for (const root of roots) {
    for (const name of nodeExecutableNames()) {
      candidates.push(path.join(root, 'dependencies', 'node', 'bin', name))
      candidates.push(path.join(root, 'node', 'bin', name))
    }
  }
  return candidates
}

function pathNodeCandidates(env) {
  const name = nodeExecutableNames()[0]
  const pathValue = env.PATH || env.Path || ''
  const directories = String(pathValue).split(path.delimiter)
    .map((entry) => entry.trim().replace(/^"|"$/g, ''))
    .filter(Boolean)
  return directories.map((directory) => path.join(directory, name))
}

/**
 * Find a Node binary that the DSH update installer will not mistake for the
 * DSH desktop process. The DSH desktop executable itself must never be used
 * for the detached watcher: the Windows installer waits for every process
 * running `DeepSeek Harness.exe` to exit and aborts silently otherwise.
 */
export function resolveWatcherNode({ home, installRoot = '', env = process.env, execPath = process.execPath } = {}) {
  const candidates = []
  const override = String(env.DSH_LOCAL_BACKUP_NODE || '').trim()
  if (override) candidates.push(path.resolve(expandHome(override)))
  candidates.push(...runtimeNodeCandidates(home))
  candidates.push(...pathNodeCandidates(env))
  // The Electron app executable is the update-blocking process; a plain Node
  // host (CLI install) has a safe process.execPath.
  if (execPath && !process.versions?.electron) candidates.push(execPath)
  for (const candidate of candidates) {
    if (isSafeNodeFile(candidate, installRoot)) return path.resolve(candidate)
  }
  return null
}

export function watcherExecutableIsSafe(executable, installRoot) {
  return isSafeNodeFile(executable, installRoot)
}

export async function readState(backupDir) {
  try {
    const parsed = JSON.parse(await fsp.readFile(path.join(backupDir, STATE_FILE), 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export async function writeState(backupDir, state) {
  await writeJsonAtomic(path.join(backupDir, STATE_FILE), state && typeof state === 'object' ? state : {})
  return state
}

export async function patchState(backupDir, patch) {
  const current = await readState(backupDir)
  const next = { ...current, ...(patch || {}), updatedAt: nowIso() }
  await writeState(backupDir, next)
  return next
}

export async function writeJsonAtomic(file, value) {
  await fsp.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  await fsp.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  try {
    await fsp.rename(tmp, file)
  } catch {
    try { await fsp.rm(file, { force: true }) } catch { /* best effort */ }
    await fsp.rename(tmp, file)
  }
}

export function pidAlive(pid) {
  const n = Number(pid)
  if (!Number.isInteger(n) || n <= 0) return false
  if (n === process.pid) return true
  try {
    process.kill(n, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

function findInstallRoot(env, execPath) {
  const candidates = []
  const installDir = env.DSH_INSTALL_DIR ? String(env.DSH_INSTALL_DIR) : ''
  const match = installDir.match(/^(.*?)[\\/]resources[\\/]app\.asar(?:[\\/]|$)/)
  if (match) candidates.push(match[1])
  if (env.DSH_NODE_EXECUTABLE) candidates.push(path.dirname(String(env.DSH_NODE_EXECUTABLE)))
  if (execPath) candidates.push(path.dirname(execPath))
  for (const candidate of candidates) {
    if (!candidate) continue
    try {
      if (fs.existsSync(path.join(candidate, 'resources', 'app.asar'))) return candidate
    } catch { /* try next */ }
  }
  return candidates.find(Boolean) || (execPath ? path.dirname(execPath) : process.cwd())
}

function withNoAsar(fn) {
  const previous = process.noAsar
  process.noAsar = true
  try {
    return fn()
  } finally {
    if (previous === undefined) delete process.noAsar
    else process.noAsar = previous
  }
}

function readAsarEntry(asarPath, entryPath) {
  let fd
  try {
    return withNoAsar(() => {
      fd = fs.openSync(asarPath, 'r')
    const sizeBuf = Buffer.alloc(8)
    if (fs.readSync(fd, sizeBuf, 0, 8, 0) !== 8) return null
    if (sizeBuf.readUInt32LE(0) !== 4) return null
    const headerSize = sizeBuf.readUInt32LE(4)
    if (!headerSize || headerSize > 64 * 1024 * 1024) return null
    const headerBuf = Buffer.alloc(headerSize)
    if (fs.readSync(fd, headerBuf, 0, headerSize, 8) !== headerSize) return null
    const stringLen = headerBuf.readUInt32LE(4)
    if (!stringLen || stringLen > headerSize - 8) return null
    const header = JSON.parse(headerBuf.subarray(8, 8 + stringLen).toString('utf8'))
    let node = header
    for (const part of entryPath.replace(/\\/g, '/').split('/')) {
      if (!part) continue
      node = node?.files?.[part]
      if (!node) return null
    }
    if (typeof node.size !== 'number' || node.offset == null) return null
    const data = Buffer.alloc(node.size)
    const dataOffset = 8 + headerSize + Number(node.offset)
    if (fs.readSync(fd, data, 0, node.size, dataOffset) !== node.size) return null
    return data
    })
  } catch {
    return null
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd) } catch { /* ignore */ }
    }
  }
}

function readHostVersion(installRoot, env) {
  const candidates = []
  if (env.DSH_INSTALL_DIR) candidates.push(path.join(String(env.DSH_INSTALL_DIR), 'package.json'))
  const asarPath = path.join(installRoot, 'resources', 'app.asar')
  for (const entry of ['dsh/package.json', 'package.json']) {
    const data = readAsarEntry(asarPath, entry)
    if (!data) continue
    try {
      const parsed = JSON.parse(data.toString('utf8'))
      if (typeof parsed?.version === 'string' && parsed.version.trim()) return parsed.version.trim()
    } catch { /* try next */ }
  }
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'))
      if (typeof parsed?.version === 'string' && parsed.version.trim()) return parsed.version.trim()
    } catch { /* try next */ }
  }
  return null
}

export function hostInfo(env = process.env, execPath = process.execPath, installRootOverride = null) {
  const installRoot = installRootOverride || findInstallRoot(env, execPath)
  const asarPath = path.join(installRoot, 'resources', 'app.asar')
  let fingerprint = 'unknown'
  try {
    // Electron patches fs so an .asar path stats as its virtual directory
    // (size 0, mtime = process start). Read the real archive file instead.
    const st = withNoAsar(() => fs.statSync(asarPath))
    fingerprint = `${st.size}:${Math.round(st.mtimeMs)}`
  } catch {
    try {
      const st = fs.statSync(installRoot)
      fingerprint = `dir:${Math.round(st.mtimeMs)}`
    } catch { /* keep unknown */ }
  }
  const version = readHostVersion(installRoot, env)
  const key = `${version || 'v?'}|${fingerprint}`
  return {
    version,
    fingerprint,
    key,
    installRoot,
    asarPath,
    stagingPaths: [
      `${installRoot}.new`,
      `${installRoot}.update`,
      `${installRoot}.staging`,
    ],
  }
}

export function hasStaging(host) {
  if (!host?.stagingPaths) return false
  for (const candidate of host.stagingPaths) {
    try {
      if (fs.existsSync(candidate)) return true
    } catch { /* ignore */ }
  }
  return false
}

export function tarBinary() {
  if (process.platform === 'win32') {
    const root = process.env.SystemRoot || 'C:\\Windows'
    const systemTar = path.join(root, 'System32', 'tar.exe')
    if (fs.existsSync(systemTar)) return systemTar
  }
  return 'tar'
}

function runCommand(command, args, { signal, timeoutMs = 30 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(command, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        signal,
      })
    } catch (error) {
      reject(error)
      return
    }
    const limit = 512 * 1024
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      try { child.kill() } catch { /* ignore */ }
      settled = true
      reject(new Error(`命令执行超时（${timeoutMs}ms）: ${command}`))
    }, timeoutMs)
    timer.unref?.()
    child.stdout?.on('data', (chunk) => {
      if (stdout.length < limit) stdout += chunk.toString('utf8')
    })
    child.stderr?.on('data', (chunk) => {
      if (stderr.length < limit) stderr += chunk.toString('utf8')
    })
    child.on('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code, sig) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code: code ?? -1, signal: sig ?? null, stdout, stderr })
    })
  })
}

export async function sha256File(file) {
  return await new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    const stream = fs.createReadStream(file)
    stream.on('error', reject)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

function localTimestamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`
}

async function uniqueArchivePath(backupDir, prefix, date = new Date()) {
  const stem = `${prefix}${localTimestamp(date)}`
  for (let i = 0; i < 1000; i += 1) {
    const name = i === 0 ? `${stem}.tar.gz` : `${stem}-${i}.tar.gz`
    try {
      await fsp.access(path.join(backupDir, name))
    } catch {
      return name
    }
  }
  return `${stem}-${Date.now()}.tar.gz`
}

export async function acquireBackupLock(backupDir, { maxAgeMs = 2 * 60 * 60 * 1000 } = {}) {
  const lockPath = path.join(backupDir, '.backup.lock')
  const token = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const fh = await fsp.open(lockPath, 'wx')
      try {
        await fh.writeFile(JSON.stringify({ pid: process.pid, token, createdAt: nowIso(), host: os.hostname() }), 'utf8')
      } finally {
        await fh.close()
      }
      return { path: lockPath, token }
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error
      let info = null
      try { info = JSON.parse(await fsp.readFile(lockPath, 'utf8')) } catch { /* stale/corrupt */ }
      const age = info?.createdAt ? Date.now() - Date.parse(info.createdAt) : Number.POSITIVE_INFINITY
      if (info && pidAlive(info.pid) && Number.isFinite(age) && age < maxAgeMs) return null
      try { await fsp.rm(lockPath, { force: true }) } catch { /* ignore */ }
    }
  }
  return null
}

export async function releaseBackupLock(lock) {
  if (!lock) return
  try {
    const info = JSON.parse(await fsp.readFile(lock.path, 'utf8'))
    if (info?.token === lock.token) await fsp.rm(lock.path, { force: true })
  } catch { /* ignore */ }
}

function relativeInside(baseAbs, targetAbs) {
  const rel = path.relative(baseAbs, targetAbs)
  if (!rel || rel === '.' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return ''
  return rel
}

function buildExcludeSpec(home, backupDir) {
  const homeAbs = path.resolve(home)
  const archiveBase = path.basename(homeAbs)
  // `cache` and `backups` are reserved storage locations inside DSH_HOME.
  // Never archive them: caches can be huge, and backups would otherwise
  // recursively contain older backups.
  // `c-relocated` holds relocated Windows user-profile data (DSH home,
  // Electron/Chromium user data, npm config...). Chromium keeps databases
  // such as Network/Cookies locked while running, which makes tar fail on
  // Windows with "Permission denied", so skip the whole tree.
  const relative = new Set(['cache', 'backups', 'c-relocated'])
  // Also exclude a user-configured destination that points inside DSH_HOME.
  const destinationRel = relativeInside(homeAbs, path.resolve(backupDir))
  if (destinationRel) relative.add(destinationRel)
  const args = [
    '--exclude=*node_modules*',
    '--exclude=*dsh-runtimes*',
    '--exclude=*.lock',
    '--exclude=*.tmp-*',
  ]
  const excludedArchivePaths = []
  for (const rel of relative) {
    const archiveRel = `${archiveBase}/${rel.replace(/\\/g, '/')}`
    excludedArchivePaths.push(archiveRel)
    args.push(`--exclude=${archiveRel}/*`, `--exclude=${archiveRel}`)
  }
  return {
    args,
    excludes: ['node_modules', 'dsh-runtimes', '*.lock', '*.tmp-*', ...excludedArchivePaths],
  }
}

export async function createBackup({
  home,
  profile,
  backupDir,
  kind = 'full',
  prefix = FULL_PREFIX,
  host = null,
  signal = undefined,
}) {
  const homeAbs = path.resolve(home)
  const destAbs = path.resolve(backupDir)
  await fsp.mkdir(destAbs, { recursive: true })
  const lock = await acquireBackupLock(destAbs)
  if (!lock) throw new Error('已有备份任务正在运行，请稍后再试')
  try {
    const homeStat = await fsp.stat(homeAbs)
    if (!homeStat.isDirectory()) throw new Error(`DSH_HOME 不是目录: ${homeAbs}`)
    const tar = tarBinary()
    if (process.platform === 'win32' && !fs.existsSync(tar)) throw new Error(`找不到系统 tar: ${tar}`)
    const archiveName = await uniqueArchivePath(destAbs, prefix)
    const archivePath = path.join(destAbs, archiveName)
    const parent = path.dirname(homeAbs)
    const base = path.basename(homeAbs)
    const excludeSpec = buildExcludeSpec(homeAbs, destAbs)
    const args = [
      '-czf', archivePath,
      '-C', parent,
      ...excludeSpec.args,
      base,
    ]
    const startedAt = nowIso()
    const result = await runCommand(tar, args, { signal })
    if (result.code !== 0) {
      await fsp.rm(archivePath, { force: true }).catch(() => {})
      throw new Error(`tar 打包失败 (exit ${result.code}): ${(result.stderr || result.stdout || '').trim().slice(-600)}`)
    }
    let stat
    try {
      stat = await fsp.stat(archivePath)
    } catch {
      throw new Error(`tar 返回成功但没有生成归档: ${archivePath}`)
    }
    if (!stat.isFile() || stat.size === 0) {
      await fsp.rm(archivePath, { force: true }).catch(() => {})
      throw new Error('生成的备份归档为空，已删除')
    }
    const sha256 = await sha256File(archivePath)
    await fsp.writeFile(`${archivePath}.sha256`, `${sha256}  ${archiveName}\n`, 'utf8')
    const meta = {
      format: 'dsh-local-backup',
      formatVersion: 1,
      pluginVersion: VERSION,
      kind,
      name: archiveName,
      createdAt: startedAt,
      completedAt: nowIso(),
      sourceHome: homeAbs,
      profile,
      hostVersion: host?.version ?? null,
      hostFingerprint: host?.fingerprint ?? null,
      hostKey: host?.key ?? null,
      size: stat.size,
      sha256,
      excludes: excludeSpec.excludes,
    }
    await writeJsonAtomic(`${archivePath}.meta.json`, meta)
    return {
      name: archiveName,
      path: archivePath,
      sha256,
      size: stat.size,
      createdAt: meta.createdAt,
      meta,
    }
  } finally {
    await releaseBackupLock(lock)
  }
}

export async function listBackups(backupDir) {
  const destAbs = path.resolve(backupDir)
  let entries = []
  try {
    entries = await fsp.readdir(destAbs, { withFileTypes: true })
  } catch {
    return []
  }
  const archives = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.tar.gz'))
    .map((entry) => entry.name)
    .sort((a, b) => b.localeCompare(a))
  const out = []
  for (const name of archives) {
    let stat = null
    let meta = null
    try { stat = await fsp.stat(path.join(destAbs, name)) } catch { /* ignore */ }
    try { meta = JSON.parse(await fsp.readFile(path.join(destAbs, `${name}.meta.json`), 'utf8')) } catch { /* ignore */ }
    out.push({
      name,
      path: path.join(destAbs, name),
      size: stat?.size ?? null,
      mtime: stat?.mtime?.toISOString?.() ?? null,
      kind: name.startsWith(PRE_PREFIX) ? 'pre-upgrade' : (meta?.kind || 'full'),
      meta,
    })
  }
  return out
}

const MANAGED_ARCHIVE_PATTERN = /^(?:dsh-local-backup|dsh-pre-upgrade)-\d{8}-\d{6}(?:-\d+)?\.tar\.gz$/

export function isManagedArchiveName(name) {
  return typeof name === 'string' && path.basename(name) === name && MANAGED_ARCHIVE_PATTERN.test(name)
}

function archiveOrderMs(item) {
  const fromMeta = item?.meta?.createdAt ? Date.parse(item.meta.createdAt) : Number.NaN
  if (Number.isFinite(fromMeta)) return fromMeta
  const fromMtime = item?.mtime ? Date.parse(item.mtime) : Number.NaN
  if (Number.isFinite(fromMtime)) return fromMtime
  return 0
}

function newestFirst(a, b) {
  return archiveOrderMs(b) - archiveOrderMs(a) || b.name.localeCompare(a.name)
}

function oldestFirst(a, b) {
  return archiveOrderMs(a) - archiveOrderMs(b) || a.name.localeCompare(b.name)
}

function cleanupResult(extra = {}) {
  return {
    removed: [],
    freedBytes: 0,
    keptFull: 0,
    keptPre: 0,
    totalBytes: 0,
    limitBytes: 0,
    overLimit: false,
    skipped: false,
    reason: null,
    failed: [],
    ...extra,
  }
}

function totalArchiveBytes(items) {
  return items.reduce((sum, item) => sum + (Number.isFinite(item.size) ? item.size : 0), 0)
}

async function removeManagedArchive(backupDir, name) {
  if (!isManagedArchiveName(name)) return { ok: false, error: '不是本插件管理的归档文件名' }
  const archivePath = path.join(backupDir, name)
  let stat
  try {
    stat = await fsp.lstat(archivePath)
  } catch (error) {
    return { ok: false, error: error?.message || String(error) }
  }
  // Refuse symlinks and directories: deletion must only ever remove plugin-created archive files.
  if (!stat.isFile() || stat.isSymbolicLink()) return { ok: false, error: '目标不是普通归档文件' }
  try {
    await fsp.unlink(archivePath)
  } catch (error) {
    return { ok: false, error: error?.message || String(error) }
  }
  const warnings = []
  for (const suffix of ['.sha256', '.meta.json']) {
    const sidecar = `${archivePath}${suffix}`
    try {
      const sidecarStat = await fsp.lstat(sidecar)
      if (sidecarStat.isFile() && !sidecarStat.isSymbolicLink()) await fsp.unlink(sidecar)
    } catch (error) {
      if (error?.code !== 'ENOENT') warnings.push(`${name}${suffix}: ${error?.message || error}`)
    }
  }
  return { ok: true, name, freedBytes: stat.size, warnings }
}

async function removeBatch(backupDir, items, state) {
  for (const item of items) {
    if (state.attempted.has(item.name)) continue
    state.attempted.add(item.name)
    const outcome = await removeManagedArchive(backupDir, item.name)
    if (!outcome.ok) {
      state.failed.push({ name: item.name, error: outcome.error || '删除失败' })
      continue
    }
    state.removed.add(item.name)
    state.freedBytes += outcome.freedBytes
  }
}

export async function pruneBackups(backupDir, { keep = 14, preKeep = 3, maxTotalBytes = 0 } = {}) {
  const destAbs = path.resolve(backupDir)
  const parsedLimit = Number(maxTotalBytes)
  const limitBytes = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.round(parsedLimit) : 0
  try {
    await fsp.access(destAbs)
  } catch {
    return cleanupResult({ limitBytes })
  }
  const lock = await acquireBackupLock(destAbs)
  if (!lock) return cleanupResult({ limitBytes, skipped: true, reason: 'busy' })
  try {
    // Cleanup only considers files created by this plugin. Anything else the user keeps in the
    // backup directory is counted as untouchable, even if it happens to end in `.tar.gz`.
    const archives = (await listBackups(destAbs)).filter((item) => isManagedArchiveName(item.name))
    const full = archives.filter((item) => !item.name.startsWith(PRE_PREFIX)).sort(newestFirst)
    const pre = archives.filter((item) => item.name.startsWith(PRE_PREFIX)).sort(newestFirst)
    const keepFull = Math.max(1, Math.trunc(Number(keep)) || 1)
    const keepPre = Math.max(1, Math.trunc(Number(preKeep)) || 1)
    const dueByCount = [...full.slice(keepFull), ...pre.slice(keepPre)]
    const state = { removed: new Set(), attempted: new Set(), failed: [], freedBytes: 0 }
    await removeBatch(destAbs, dueByCount, state)
    let remaining = archives.filter((item) => !state.removed.has(item.name))
    let totalBytes = totalArchiveBytes(remaining)
    if (limitBytes > 0 && totalBytes > limitBytes) {
      const newestFull = full.find((item) => !state.removed.has(item.name))
      const newestPre = pre.find((item) => !state.removed.has(item.name))
      const protectedNames = new Set([newestFull?.name, newestPre?.name].filter(Boolean))
      for (const item of [...remaining].sort(oldestFirst)) {
        if (totalBytes <= limitBytes) break
        if (protectedNames.has(item.name) || state.attempted.has(item.name)) continue
        const outcome = await removeManagedArchive(destAbs, item.name)
        if (!outcome.ok) {
          state.failed.push({ name: item.name, error: outcome.error || '删除失败' })
          continue
        }
        state.removed.add(item.name)
        state.freedBytes += outcome.freedBytes
        totalBytes -= Number.isFinite(item.size) ? item.size : 0
      }
      remaining = archives.filter((item) => !state.removed.has(item.name))
      totalBytes = totalArchiveBytes(remaining)
    }
    const keptFull = remaining.filter((item) => !item.name.startsWith(PRE_PREFIX)).length
    return cleanupResult({
      removed: [...state.removed],
      freedBytes: state.freedBytes,
      keptFull,
      keptPre: remaining.length - keptFull,
      totalBytes,
      limitBytes,
      overLimit: limitBytes > 0 && totalBytes > limitBytes,
      failed: state.failed,
    })
  } finally {
    await releaseBackupLock(lock)
  }
}

export async function deleteArchive(backupDir, name) {
  const destAbs = path.resolve(backupDir)
  const target = String(name || '').trim()
  if (!isManagedArchiveName(target)) throw new Error('只能删除本插件创建的具体归档名（不能使用 latest、通配符或路径）')
  try {
    await fsp.access(destAbs)
  } catch {
    throw new Error(`备份目录里没有归档: ${destAbs}`)
  }
  const lock = await acquireBackupLock(destAbs)
  if (!lock) throw new Error('已有备份任务正在运行，请稍后再试')
  try {
    const item = (await listBackups(destAbs)).find((entry) => entry.name === target)
    if (!item) throw new Error(`找不到归档: ${target}`)
    const outcome = await removeManagedArchive(destAbs, target)
    if (!outcome.ok) throw new Error(`删除归档失败: ${target}\n${outcome.error || '未知错误'}`)
    return { name: target, freedBytes: outcome.freedBytes, warnings: outcome.warnings || [] }
  } finally {
    await releaseBackupLock(lock)
  }
}

export function formatBytes(n) {
  const value = Number(n)
  if (!Number.isFinite(value) || value < 0) return '?'
  if (value < 1024) return `${value} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let size = value / 1024
  let i = 0
  while (size >= 1024 && i < units.length - 1) {
    size /= 1024
    i += 1
  }
  return `${size.toFixed(size >= 100 ? 0 : size >= 10 ? 1 : 2)} ${units[i]}`
}

export async function resolveArchive(backupDir, query) {
  const destAbs = path.resolve(backupDir)
  const raw = String(query || '').trim()
  const all = await listBackups(destAbs)
  if (!all.length) throw new Error(`备份目录里没有归档: ${destAbs}`)
  if (!raw || raw.toLowerCase() === 'latest') return all[0]
  const base = path.basename(raw.replace(/\\/g, '/'))
  const name = base.endsWith('.tar.gz') ? base : `${base}.tar.gz`
  const found = all.find((a) => a.name === name)
  if (!found) throw new Error(`找不到归档: ${name}`)
  return found
}

export async function verifyArchive(backupDir, query) {
  const item = await resolveArchive(backupDir, query)
  const sha = await sha256File(item.path)
  let expected = null
  try {
    expected = (await fsp.readFile(`${item.path}.sha256`, 'utf8')).trim().split(/\s+/)[0] || null
  } catch { /* checksum sidecar optional */ }
  if (expected && expected.toLowerCase() !== sha.toLowerCase()) {
    throw new Error(`SHA-256 校验失败: 归档=${sha}，记录=${expected}`)
  }
  const tar = tarBinary()
  const result = await runCommand(tar, ['-tzf', item.path], { timeoutMs: 10 * 60 * 1000 })
  if (result.code !== 0) {
    throw new Error(`归档完整性检查失败 (exit ${result.code}): ${(result.stderr || result.stdout || '').trim().slice(-400)}`)
  }
  const entries = result.stdout.split(/\r?\n/).filter(Boolean).length
  return { name: item.name, path: item.path, sha256: sha, checksumMatched: expected ? true : null, entries, size: item.size }
}

export async function extractArchive(backupDir, query, { force = false, targetRoot = null } = {}) {
  const item = await resolveArchive(backupDir, query)
  const stem = item.name.replace(/\.tar\.gz$/, '')
  const root = targetRoot ? path.resolve(targetRoot) : path.join(path.resolve(backupDir), 'extracted')
  const targetDir = path.join(root, stem)
  try {
    await fsp.access(targetDir)
    if (!force) throw new Error(`解包目录已存在: ${targetDir}\n如要覆盖请加 --force`)
  } catch (error) {
    if (error?.message?.startsWith('解包目录已存在') && !force) throw error
  }
  if (force) await fsp.rm(targetDir, { recursive: true, force: true })
  await fsp.mkdir(targetDir, { recursive: true })
  const tar = tarBinary()
  const result = await runCommand(tar, ['-xzf', item.path, '-C', targetDir], { timeoutMs: 30 * 60 * 1000 })
  if (result.code !== 0) {
    throw new Error(`解包失败 (exit ${result.code}): ${(result.stderr || result.stdout || '').trim().slice(-400)}`)
  }
  return { name: item.name, path: item.path, targetDir }
}

export async function watcherStatus(backupDir) {
  const lockPath = path.join(path.resolve(backupDir), '.watcher.json')
  try {
    const info = JSON.parse(await fsp.readFile(lockPath, 'utf8'))
    return { ...info, lockPath, alive: pidAlive(info?.pid) }
  } catch {
    return { pid: null, alive: false, lockPath }
  }
}

export async function stopWatcher(backupDir) {
  const status = await watcherStatus(backupDir)
  if (status.alive && status.pid && status.pid !== process.pid) {
    try { process.kill(status.pid, 'SIGTERM') } catch { /* ignore */ }
  }
  await fsp.rm(status.lockPath, { force: true }).catch(() => {})
}
