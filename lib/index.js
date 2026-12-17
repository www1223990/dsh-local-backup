import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  FULL_PREFIX,
  MAX_TOTAL_GB_LIMIT,
  PRE_PREFIX,
  VERSION,
  createBackup,
  deleteArchive,
  expandHome,
  extractArchive,
  formatBytes,
  hostInfo,
  isManagedArchiveName,
  listBackups,
  loadSettings,
  maxTotalBytesFor,
  nowIso,
  patchState,
  pruneBackups,
  readState,
  resolveDataDir,
  resolveDestination,
  resolveHome,
  resolveProfile,
  resolveWatcherNode,
  saveSettings,
  stopWatcher,
  verifyArchive,
  watcherExecutableIsSafe,
  watcherStatus,
} from './core.mjs'
import { BACKUP_API_PATH, createBackupApiHandler } from './ui-api.mjs'

const WATCHER_PATH = fileURLToPath(new URL('./watch.mjs', import.meta.url))
const MINUTE = 60 * 1000

export function apply(ctx, config = {}) {
  const env = process.env
  const home = resolveHome(env)
  const profile = resolveProfile(env)
  const dataDir = resolveDataDir(home, profile)
  const logPath = path.join(dataDir, 'plugin.log')

  const log = (message) => {
    const line = `[${nowIso()}] ${message}\n`
    try {
      fs.mkdirSync(dataDir, { recursive: true })
      try {
        if (fs.statSync(logPath).size > 512 * 1024) fs.renameSync(logPath, `${logPath}.1`)
      } catch { /* first log */ }
      fs.appendFileSync(logPath, line, 'utf8')
    } catch { /* logging must not break the plugin */ }
  }

  const getSettings = () => loadSettings({ home, profile, config })
  const getHost = () => hostInfo(env, process.execPath)

  function spawnWatcher(backupDir) {
    const host = getHost()
    const executable = resolveWatcherNode({
      home,
      installRoot: host.installRoot,
      env,
      execPath: process.execPath,
    })
    if (!executable) {
      log('watcher skipped: no safe Node executable outside the DSH install root; set DSH_LOCAL_BACKUP_NODE or provide Node under DSH_HOME/dsh-runtimes')
      return null
    }
    // The old watcher ran as the Electron app itself, whose executable path is
    // what the Windows installer waits on. A real Node process keeps the
    // watcher independent of the installed app and out of the installer's way.
    const childEnv = { ...process.env }
    delete childEnv.ELECTRON_RUN_AS_NODE
    const child = spawn(executable, [
      WATCHER_PATH,
      '--home', home,
      '--profile', profile,
      '--backup-dir', backupDir,
      '--install-root', host.installRoot,
      '--poll-ms', '10000',
    ], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: childEnv,
      cwd: dataDir,
    })
    child.on('error', (error) => { log(`watcher spawn failed: ${error?.message || error}`) })
    child.unref()
    log(`requested watcher spawn pid=${child.pid} node=${executable} backupDir=${backupDir}`)
    return child.pid
  }

  async function ensureWatcher(backupDir) {
    const host = getHost()
    const status = await watcherStatus(backupDir)
    if (status.alive) {
      const current = status.version === VERSION && watcherExecutableIsSafe(status.executable, host.installRoot)
      if (current) return status
      log(`stopping stale watcher pid=${status.pid} version=${status.version || 'unknown'} executable=${status.executable || 'unknown'}`)
      await stopWatcher(backupDir)
    }
    spawnWatcher(backupDir)
    return await watcherStatus(backupDir)
  }

  async function performBackup({ backupDir, settings, host, kind, prefix = FULL_PREFIX, auto = false }) {
    const attemptAt = nowIso()
    if (auto) await patchState(backupDir, { lastAutoAttemptAt: attemptAt })
    try {
      const result = await createBackup({
        home,
        profile,
        backupDir,
        kind,
        prefix,
        host,
      })
      const patch = {
        lastBackupName: result.name,
        lastBackupAt: result.createdAt,
        lastBackupKind: kind,
      }
      if (auto) {
        patch.lastAutoAt = attemptAt
        patch.lastAutoSuccessAt = result.createdAt
        patch.lastAutoError = null
        patch.autoFailCount = 0
      } else {
        patch.lastManualAt = attemptAt
      }
      await patchState(backupDir, patch)
      try {
        const cleanup = await pruneBackups(backupDir, { keep: settings.keep, preKeep: settings.preKeep, maxTotalBytes: maxTotalBytesFor(settings) })
        if (cleanup.skipped) log(`retention cleanup deferred (${cleanup.reason})`)
        else if (cleanup.failed?.length) log(`retention cleanup incomplete: ${cleanup.failed.map((item) => item.name).join(', ')}`)
      } catch (error) {
        log(`retention cleanup failed: ${error?.message || error}`)
      }
      return result
    } catch (error) {
      if (auto) {
        const state = await readState(backupDir)
        await patchState(backupDir, {
          lastAutoError: String(error?.message || error),
          autoFailCount: Number(state.autoFailCount || 0) + 1,
        })
      }
      throw error
    }
  }

  async function checkHostChange({ backupDir, settings, host, state }) {
    if (!state.hostKey) {
      await patchState(backupDir, {
        hostKey: host.key,
        hostVersion: host.version,
        hostFingerprint: host.fingerprint,
      })
      return null
    }
    if (state.hostKey === host.key) return null
    const lastAttempt = state.lastPreAttemptAt ? Date.parse(state.lastPreAttemptAt) : 0
    if (Number.isFinite(lastAttempt) && Date.now() - lastAttempt < 5 * MINUTE) return null
    await patchState(backupDir, { lastPreAttemptAt: nowIso() })
    const result = await performBackup({
      backupDir,
      settings,
      host,
      kind: 'pre-upgrade',
      prefix: PRE_PREFIX,
      auto: false,
    })
    await patchState(backupDir, {
      hostKey: host.key,
      hostVersion: host.version,
      hostFingerprint: host.fingerprint,
      lastPreUpgradeAt: nowIso(),
      lastPreUpgradeName: result.name,
      lastPreUpgradeReason: 'host-version-changed',
    })
    log(`host changed; pre-upgrade snapshot created: ${result.name}`)
    return result
  }

  let ticking = false
  async function tick() {
    if (ticking) return
    ticking = true
    try {
      const settings = await getSettings()
      const backupDir = resolveDestination(settings, home, env)
      await fsp.mkdir(backupDir, { recursive: true })
      const host = getHost()
      let state = await readState(backupDir)
      if (!state.hostKey || state.hostKey !== host.key) {
        try {
          await checkHostChange({ backupDir, settings, host, state })
        } catch (error) {
          log(`host-change snapshot failed: ${error?.message || error}`)
        }
      }
      if (!settings.enabled || !(settings.intervalHours > 0)) return
      state = await readState(backupDir)
      const interval = settings.intervalHours * 60 * MINUTE
      const lastAttempt = state.lastAutoAttemptAt ? Date.parse(state.lastAutoAttemptAt) : 0
      const lastSuccess = state.lastAutoAt ? Date.parse(state.lastAutoAt) : 0
      let due = false
      if (state.lastAutoError) {
        const retryAfter = Math.min(interval, 30 * MINUTE)
        due = !Number.isFinite(lastAttempt) || Date.now() - lastAttempt >= retryAfter
      } else if (!lastSuccess && !lastAttempt) {
        due = true
      } else {
        const reference = Math.max(Number.isFinite(lastSuccess) ? lastSuccess : 0, Number.isFinite(lastAttempt) ? lastAttempt : 0)
        due = Date.now() - reference >= interval
      }
      if (!due) return
      try {
        const result = await performBackup({
          backupDir,
          settings,
          host,
          kind: 'scheduled',
          prefix: FULL_PREFIX,
          auto: true,
        })
        log(`scheduled backup created: ${result.name} (${result.size} bytes)`)
      } catch (error) {
        log(`scheduled backup failed: ${error?.message || error}`)
      }
    } catch (error) {
      log(`tick failed: ${error?.message || error}`)
    } finally {
      ticking = false
    }
  }

  async function startup() {
    try {
      const settings = await getSettings()
      const backupDir = resolveDestination(settings, home, env)
      await fsp.mkdir(backupDir, { recursive: true })
      await ensureWatcher(backupDir)
    } catch (error) {
      log(`startup watcher failed: ${error?.message || error}`)
    }
    await tick()
  }

  function nextDueText(state, settings) {
    if (!settings.enabled || !(settings.intervalHours > 0)) return '已关闭定时备份'
    const last = state.lastAutoAttemptAt || state.lastAutoAt
    if (!last) return '即将执行首次备份'
    const t = Date.parse(last)
    if (!Number.isFinite(t)) return '待计算'
    const next = t + settings.intervalHours * 60 * MINUTE
    return new Date(next).toLocaleString()
  }

  function nextDueIso(state, settings) {
    if (!settings.enabled || !(settings.intervalHours > 0)) return null
    const last = state.lastAutoAttemptAt || state.lastAutoAt
    if (!last) return null
    const after = Date.parse(last)
    if (!Number.isFinite(after)) return null
    const interval = settings.intervalHours * 60 * MINUTE
    const delay = state.lastAutoError ? Math.min(interval, 30 * MINUTE) : interval
    return new Date(after + delay).toISOString()
  }

  function watcherSummary(watcher, host) {
    return {
      alive: Boolean(watcher.alive),
      pid: watcher.pid ?? null,
      version: watcher.version ?? null,
      executable: watcher.executable ?? null,
      lockPath: watcher.lockPath || null,
      current: Boolean(watcher.alive && watcher.version === VERSION && watcherExecutableIsSafe(watcher.executable, host.installRoot)),
      nodeAvailable: Boolean(resolveWatcherNode({ home, installRoot: host.installRoot, env, execPath: process.execPath })),
    }
  }

  function backupSummary(item) {
    return {
      name: item.name,
      kind: item.name.startsWith(PRE_PREFIX) ? 'pre-upgrade' : (item.meta?.kind || 'backup'),
      size: item.size,
      createdAt: item.meta?.createdAt || item.mtime || null,
      managed: isManagedArchiveName(item.name),
    }
  }

  async function buildOverview() {
    const settings = await getSettings()
    const backupDir = resolveDestination(settings, home, env)
    const host = getHost()
    const [list, state, watcher] = await Promise.all([
      listBackups(backupDir),
      readState(backupDir),
      watcherStatus(backupDir),
    ])
    const managed = list.filter((item) => isManagedArchiveName(item.name))
    const fullCount = managed.filter((item) => !item.name.startsWith(PRE_PREFIX)).length
    const totalBytes = managed.reduce((sum, item) => sum + (Number.isFinite(item.size) ? item.size : 0), 0)
    const limitBytes = maxTotalBytesFor(settings)
    return {
      version: VERSION,
      home,
      profile,
      backupDir,
      host: { version: host.version, fingerprint: host.fingerprint },
      settings,
      counts: { full: fullCount, pre: managed.length - fullCount, total: managed.length },
      storage: { totalBytes, limitBytes, overLimit: limitBytes > 0 && totalBytes > limitBytes },
      state: {
        lastAutoAt: state.lastAutoAt || null,
        lastAutoError: state.lastAutoError || null,
        lastBackupAt: state.lastBackupAt || null,
        lastBackupKind: state.lastBackupKind || null,
        lastManualAt: state.lastManualAt || null,
        lastPreUpgradeAt: state.lastPreUpgradeAt || null,
        lastPreUpgradeName: state.lastPreUpgradeName || null,
      },
      nextDueAt: nextDueIso(state, settings),
      watcher: watcherSummary(watcher, host),
      backups: list.slice(0, 50).map(backupSummary),
    }
  }

  async function runManualBackup(settings, backupDir, host) {
    const started = Date.now()
    const result = await performBackup({ backupDir, settings, host, kind: 'manual', prefix: FULL_PREFIX, auto: false })
    log(`manual backup created: ${result.name}`)
    return { ...result, elapsedMs: Date.now() - started }
  }

  async function runPreUpgradeSnapshot(settings, backupDir, host) {
    const result = await performBackup({ backupDir, settings, host, kind: 'pre-upgrade', prefix: PRE_PREFIX, auto: false })
    await patchState(backupDir, { lastPreUpgradeAt: nowIso(), lastPreUpgradeName: result.name, lastPreUpgradeReason: 'manual' })
    log(`manual pre-upgrade snapshot created: ${result.name}`)
    return result
  }

  function parseUiInterval(value) {
    const text = String(value ?? '').trim()
    if (!text) throw new Error('定时备份间隔不能为空')
    const hours = Number(text)
    if (!Number.isFinite(hours) || hours < 0 || (hours > 0 && hours < 0.25) || hours > 720) {
      throw new Error('定时备份间隔需为 0（关闭）或 0.25 到 720 小时')
    }
    return hours
  }

  function parseUiRetention(value, label, max) {
    const text = String(value ?? '').trim()
    if (!text) throw new Error(`${label}不能为空`)
    const n = Number(text)
    if (!Number.isInteger(n) || n < 1 || n > max) throw new Error(`${label}需为 1 到 ${max} 的整数`)
    return n
  }

  function parseUiMaxTotalGb(value) {
    const text = String(value ?? '').trim()
    if (!text) throw new Error('总容量上限不能为空')
    const n = Number(text)
    if (!Number.isFinite(n) || n < 0 || n > MAX_TOTAL_GB_LIMIT || (n > 0 && n < 0.1)) {
      throw new Error(`总容量上限需为 0（不限制）或 0.1 到 ${MAX_TOTAL_GB_LIMIT} GB`)
    }
    return Math.round(n * 100) / 100
  }

  async function resolveUiDestination(value) {
    const raw = expandHome(String(value ?? '').trim())
    if (!raw) throw new Error('备份目录不能为空')
    const nextDir = path.resolve(raw)
    if (nextDir.toLowerCase() === home.toLowerCase()) throw new Error('备份目录不能等于 DSH_HOME')
    try {
      await fsp.mkdir(nextDir, { recursive: true })
      await fsp.access(nextDir, fs.constants.W_OK)
    } catch (error) {
      throw new Error(`目录不可写或无法创建：${nextDir}\n${error?.message || error}`)
    }
    return nextDir
  }

  async function saveUiSettings(patch, options = {}) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('设置参数无效')
    const current = await getSettings()
    const next = { ...current }
    if (patch.intervalHours !== undefined) {
      const hours = parseUiInterval(patch.intervalHours)
      next.intervalHours = hours
      if (hours > 0) next.enabled = true
    }
    if (patch.keep !== undefined) next.keep = parseUiRetention(patch.keep, '普通备份保留份数', 200)
    if (patch.preKeep !== undefined) next.preKeep = parseUiRetention(patch.preKeep, '更新前快照保留份数', 30)
    if (patch.maxTotalGb !== undefined) next.maxTotalGb = parseUiMaxTotalGb(patch.maxTotalGb)
    if (patch.destination !== undefined) next.destination = await resolveUiDestination(patch.destination)
    const oldDir = resolveDestination(current, home, env)
    const saved = await saveSettings({ home, profile, settings: next })
    const newDir = resolveDestination(saved, home, env)
    if (oldDir.toLowerCase() !== newDir.toLowerCase()) {
      const watcher = await watcherStatus(oldDir)
      if (watcher.alive) await stopWatcher(oldDir)
      try { await ensureWatcher(newDir) } catch (error) { log(`watcher restart failed: ${error?.message || error}`) }
    }
    let cleanup = null
    if (options.cleanupNow === true) {
      try {
        cleanup = await pruneBackups(newDir, { keep: saved.keep, preKeep: saved.preKeep, maxTotalBytes: maxTotalBytesFor(saved) })
      } catch (error) {
        log(`immediate retention cleanup failed: ${error?.message || error}`)
        cleanup = {
          removed: [], freedBytes: 0, keptFull: 0, keptPre: 0, totalBytes: 0, limitBytes: maxTotalBytesFor(saved),
          overLimit: false, skipped: false, reason: null, failed: [{ name: '', error: String(error?.message || error) }],
        }
      }
      if (cleanup.skipped) log(`immediate retention cleanup deferred (${cleanup.reason})`)
      else if (cleanup.removed?.length || cleanup.failed?.length) {
        log(`immediate retention cleanup removed=${cleanup.removed?.length || 0} freed=${cleanup.freedBytes || 0} failed=${cleanup.failed?.length || 0}`)
      }
    }
    log(`settings updated from settings page: interval=${saved.intervalHours} keep=${saved.keep} preKeep=${saved.preKeep} maxTotalGb=${saved.maxTotalGb}`)
    return { settings: saved, cleanup }
  }

  async function uiBackup() {
    const settings = await getSettings()
    const backupDir = resolveDestination(settings, home, env)
    const result = await runManualBackup(settings, backupDir, getHost())
    return { name: result.name, path: result.path, size: result.size, sha256: result.sha256, createdAt: result.createdAt, elapsedMs: result.elapsedMs }
  }

  async function uiPre() {
    const settings = await getSettings()
    const backupDir = resolveDestination(settings, home, env)
    const result = await runPreUpgradeSnapshot(settings, backupDir, getHost())
    return { name: result.name, path: result.path, size: result.size, sha256: result.sha256, createdAt: result.createdAt }
  }

  async function uiVerify(query) {
    if (!query) throw new Error('请选择一个归档')
    const settings = await getSettings()
    return await verifyArchive(resolveDestination(settings, home, env), query)
  }

  async function uiExtract(query, force) {
    if (!query) throw new Error('请选择一个归档')
    const settings = await getSettings()
    return await extractArchive(resolveDestination(settings, home, env), query, { force: force === true })
  }

  async function uiDeleteArchive(name, confirmed) {
    if (confirmed !== true) throw new Error('删除归档需要明确确认')
    const settings = await getSettings()
    const backupDir = resolveDestination(settings, home, env)
    const result = await deleteArchive(backupDir, name)
    log(`archive deleted: ${result.name} freed=${result.freedBytes}`)
    return result
  }

  async function uiWatcher(action) {
    const settings = await getSettings()
    const backupDir = resolveDestination(settings, home, env)
    if (action === 'start') await ensureWatcher(backupDir)
    else if (action === 'stop') await stopWatcher(backupDir)
    else throw new Error('未知的守护进程操作')
    return { alive: (await watcherStatus(backupDir)).alive }
  }

  const uiOperations = {
    overview: buildOverview,
    backup: uiBackup,
    pre: uiPre,
    verify: uiVerify,
    extract: uiExtract,
    deleteArchive: uiDeleteArchive,
    saveSettings: saveUiSettings,
    watcher: uiWatcher,
  }

  const commandHelp = () => ({
    kind: 'success',
    text: [
      'dsh-local-backup 用法：',
      '/backup-local                  立即备份',
      '/backup-local status           查看状态与下次计划',
      '/backup-local list             列出备份归档',
      '/backup-local verify <归档>    校验 SHA-256 与归档完整性（可用 latest）',
      '/backup-local extract <归档>   解包到备份目录的 extracted/（不覆盖当前 DSH 数据；可加 --force）',
      '/backup-local pre              立即生成一份更新前快照',
      '/backup-local every <小时|off> 设置定时备份间隔',
      '/backup-local keep <份数>      设置普通备份保留份数',
      '/backup-local prekeep <份数>   设置更新前快照保留份数',
      '/backup-local destination [<目录>] 查看或修改备份目录',
      '/backup-local watch|startwatch|stopwatch 查看/启动/停止更新前守护进程',
    ].join('\n'),
  })

  async function commandStatus({ backupDir, settings, host }) {
    const list = await listBackups(backupDir)
    const state = await readState(backupDir)
    const watcher = await watcherStatus(backupDir)
    const managed = list.filter((item) => isManagedArchiveName(item.name))
    const fullCount = managed.filter((item) => !item.name.startsWith(PRE_PREFIX)).length
    const preCount = managed.length - fullCount
    const totalBytes = managed.reduce((sum, item) => sum + (Number.isFinite(item.size) ? item.size : 0), 0)
    const lines = [
      `dsh-local-backup v${VERSION}`,
      `DSH_HOME: ${home}`,
      `备份目录: ${backupDir}`,
      `定时备份: ${settings.enabled && settings.intervalHours > 0 ? `每 ${settings.intervalHours} 小时` : '已关闭'}`,
      `保留: 普通 ${settings.keep} 份 / 更新前快照 ${settings.preKeep} 份`,
      `容量上限: ${settings.maxTotalGb > 0 ? `${settings.maxTotalGb} GB` : '不限制'}`,
      `归档占用: ${formatBytes(totalBytes)}`,
      `已有归档: 普通 ${fullCount} 份 / 更新前 ${preCount} 份`,
      `上次定时备份: ${state.lastAutoAt || '无'}`,
      `上次失败: ${state.lastAutoError || '无'}`,
      `上次手动备份: ${state.lastManualAt || '无'}`,
      `上次更新前快照: ${state.lastPreUpgradeAt || '无'}${state.lastPreUpgradeName ? ` (${state.lastPreUpgradeName})` : ''}`,
      `下次定时: ${nextDueText(state, settings)}`,
      `宿主版本: ${host.version || '未能读取（仍用安装指纹检测更新）'}`,
      `安装指纹: ${host.fingerprint}`,
      `更新前守护: ${watcher.alive ? `运行中 (pid ${watcher.pid})` : '未运行'}`,
    ]
    if (state.lastAutoError) lines.push('提示: 定时备份失败后会每 30 分钟内重试一次；可先运行 /backup-local 查看具体错误。')
    return { kind: 'success', text: lines.join('\n') }
  }

  async function commandList({ backupDir }) {
    const list = await listBackups(backupDir)
    if (!list.length) return { kind: 'success', text: `备份目录暂无归档: ${backupDir}` }
    const shown = list.slice(0, 30)
    const lines = [`备份目录: ${backupDir}`, ...shown.map((item, i) => {
      const kind = item.name.startsWith(PRE_PREFIX) ? '更新前快照' : (item.meta?.kind === 'scheduled' ? '定时备份' : item.meta?.kind === 'manual' ? '手动备份' : '备份')
      const created = item.meta?.createdAt || item.mtime || ''
      return `${i + 1}. [${kind}] ${item.name}  ${formatBytes(item.size)}  ${created}`
    })]
    if (list.length > shown.length) lines.push(`… 还有 ${list.length - shown.length} 份未列出`)
    return { kind: 'success', text: lines.join('\n') }
  }

  async function commandBackup({ backupDir, settings, host }) {
    const started = Date.now()
    const result = await runManualBackup(settings, backupDir, host)
    return { kind: 'success', text: `备份完成：${result.name}\n路径：${result.path}\n大小：${formatBytes(result.size)}\n耗时：${((Date.now() - started) / 1000).toFixed(1)}s\nSHA-256：${result.sha256}` }
  }

  async function commandPre({ backupDir, settings, host }) {
    const result = await runPreUpgradeSnapshot(settings, backupDir, host)
    return { kind: 'success', text: `更新前快照已创建：${result.name}\n路径：${result.path}\n大小：${formatBytes(result.size)}` }
  }

  async function commandVerify({ backupDir, arg }) {
    if (!arg) return { kind: 'error', text: '用法：/backup-local verify <归档名|latest>' }
    const result = await verifyArchive(backupDir, arg)
    return { kind: 'success', text: `校验通过：${result.name}\nSHA-256 一致：${result.checksumMatched === null ? '无校验记录（已检查 tar 可读）' : '是'}\n归档条目：${result.entries}\n大小：${formatBytes(result.size)}` }
  }

  async function commandExtract({ backupDir, cmd, arg }) {
    const force = /\s--force\b/i.test(arg) || /(^|\s)--force$/i.test(arg)
    const query = arg.replace(/\s*--force\b/ig, '').trim()
    if (!query) return { kind: 'error', text: '用法：/backup-local extract <归档名|latest> [--force]' }
    if (cmd === 'restore') {
      return { kind: 'error', text: '为避免覆盖正在运行的 DSH，本插件不直接解包到 DSH_HOME。请用 /backup-local extract <归档名> 解包到备份目录后手动恢复；解包不会影响当前数据。' }
    }
    const result = await extractArchive(backupDir, query, { force })
    return { kind: 'success', text: `已解包（不会改动当前 DSH 数据）：${result.name}\n目录：${result.targetDir}\n提示：确认无误后可在退出 DSH 的情况下，将所需目录从解包目录复制回 DSH_HOME；建议先让 DSH 退出并保留现有备份。` }
  }

  async function commandEvery({ settings, arg }) {
    if (!arg) return { kind: 'error', text: '用法：/backup-local every <小时|off>（例如 every 12 或 every off）' }
    let next
    if (arg.toLowerCase() === 'off' || arg === '0') {
      next = { ...settings, intervalHours: 0 }
    } else {
      const hours = Number(arg)
      if (!Number.isFinite(hours) || hours < 0.25 || hours > 720) return { kind: 'error', text: '间隔需为 0.25 到 720 小时，或 off' }
      next = { ...settings, intervalHours: hours, enabled: true }
    }
    const saved = await saveSettings({ home, profile, settings: next })
    log(`settings interval updated: ${saved.intervalHours}`)
    return { kind: 'success', text: saved.intervalHours > 0 ? `定时备份已设为每 ${saved.intervalHours} 小时` : '定时备份已关闭（仍可手动备份与更新前快照）' }
  }

  async function commandRetention({ cmd, settings, arg, backupDir }) {
    const key = cmd === 'keep' ? 'keep' : 'preKeep'
    const n = Number(arg)
    if (!Number.isInteger(n) || n < 1 || n > 200) return { kind: 'error', text: `用法：/backup-local ${cmd} <1-200 的整数>` }
    const next = { ...settings, [key]: n }
    const saved = await saveSettings({ home, profile, settings: next })
    let cleanup = null
    try {
      cleanup = await pruneBackups(backupDir, { keep: saved.keep, preKeep: saved.preKeep, maxTotalBytes: maxTotalBytesFor(saved) })
    } catch (error) {
      log(`command retention cleanup failed: ${error?.message || error}`)
      cleanup = { skipped: false, removed: [], freedBytes: 0, failed: [{ name: '', error: String(error?.message || error) }], overLimit: false, totalBytes: 0 }
    }
    log(`settings ${key} updated: ${saved[key]}`)
    let text = cmd === 'keep' ? `普通备份保留份数已设为 ${saved.keep}` : `更新前快照保留份数已设为 ${saved.preKeep}`
    if (cleanup.skipped) text += '\n旧归档暂未清理：当前有备份任务在进行，稍后会自动清理。'
    else if (cleanup.removed?.length) {
      text += `\n已立即清理 ${cleanup.removed.length} 份旧归档，释放 ${formatBytes(cleanup.freedBytes)}`
      if (cleanup.overLimit) text += '；已保留每类最新一份，但仍超出容量上限。'
    } else if (cleanup.failed?.length) text += `\n清理旧归档时 ${cleanup.failed.length} 份删除失败，可稍后重试。`
    else if (cleanup.overLimit) text += `\n当前占用 ${formatBytes(cleanup.totalBytes)} 仍超过容量上限；已保留每类最新一份。`
    return { kind: 'success', text }
  }

  async function commandDestination({ backupDir, settings, arg }) {
    if (!arg) return { kind: 'success', text: `当前备份目录: ${backupDir}` }
    const expanded = arg === '~' ? (env.USERPROFILE || env.HOME || '') : arg.startsWith('~/') || arg.startsWith('~\\') ? path.join(env.USERPROFILE || env.HOME || '', arg.slice(2)) : arg
    if (!expanded) return { kind: 'error', text: '无法解析目录' }
    const nextDir = path.resolve(expanded)
    if (nextDir.toLowerCase() === home.toLowerCase()) return { kind: 'error', text: '备份目录不能等于 DSH_HOME' }
    const oldDir = backupDir
    try {
      await fsp.mkdir(nextDir, { recursive: true })
      await fsp.access(nextDir, fs.constants.W_OK)
    } catch (error) {
      return { kind: 'error', text: `目录不可写或无法创建：${nextDir}\n${error?.message || error}` }
    }
    const saved = await saveSettings({ home, profile, settings: { ...settings, destination: nextDir } })
    if (oldDir.toLowerCase() !== nextDir.toLowerCase()) {
      const watcher = await watcherStatus(oldDir)
      if (watcher.alive) await stopWatcher(oldDir)
      try { await ensureWatcher(nextDir) } catch (error) { log(`watcher restart failed: ${error?.message || error}`) }
    }
    log(`destination updated: ${saved.destination}`)
    return { kind: 'success', text: `备份目录已改为: ${nextDir}\n下次备份会写入新目录；旧目录已有归档不会自动移动。` }
  }

  async function commandWatch({ cmd, backupDir }) {
    if (cmd === 'watch') {
      const status = await watcherStatus(backupDir)
      return { kind: 'success', text: status.alive ? `更新前守护进程运行中：pid ${status.pid}\n${status.lockPath}` : '更新前守护进程未运行。可用 /backup-local startwatch 启动。' }
    }
    if (cmd === 'startwatch') {
      const status = await ensureWatcher(backupDir)
      return { kind: 'success', text: status.alive ? `更新前守护进程运行中：pid ${status.pid}` : '已发出启动请求，但暂未确认守护进程就绪，请稍后再查看 /backup-local watch（日志：备份目录/watcher.log）' }
    }
    await stopWatcher(backupDir)
    return { kind: 'success', text: '已停止更新前守护进程。' }
  }

  const commandOpen = ({ backupDir }) => ({ kind: 'success', text: `备份目录: ${backupDir}` })

  const commandRoutes = {
    help: commandHelp,
    '?': commandHelp,
    '-h': commandHelp,
    '--help': commandHelp,
    status: commandStatus,
    config: commandStatus,
    list: commandList,
    ls: commandList,
    now: commandBackup,
    backup: commandBackup,
    full: commandBackup,
    pre: commandPre,
    snapshot: commandPre,
    verify: commandVerify,
    check: commandVerify,
    extract: commandExtract,
    restore: commandExtract,
    every: commandEvery,
    interval: commandEvery,
    keep: commandRetention,
    prekeep: commandRetention,
    destination: commandDestination,
    dest: commandDestination,
    watch: commandWatch,
    startwatch: commandWatch,
    stopwatch: commandWatch,
    open: commandOpen,
    dir: commandOpen,
  }

  async function handleCommand(rawInput) {
    try {
      const text = String(rawInput ?? '').trim()
      const parts = text ? text.split(/\s+/) : []
      const cmd = (parts.shift() || 'now').toLowerCase()
      const arg = parts.join(' ').trim()
      const handler = commandRoutes[cmd]
      if (!handler) {
        return { kind: 'error', text: `未知子命令: ${cmd}\n可运行 /backup-local help 查看用法。` }
      }
      const settings = await getSettings()
      const backupDir = resolveDestination(settings, home, env)
      const host = getHost()
      return await handler({ cmd, arg, settings, backupDir, host })
    } catch (error) {
      log(`command failed: ${error?.message || error}`)
      return { kind: 'error', text: `备份插件执行失败：${error?.message || error}` }
    }
  }

  try {
    ctx.inject(['commands'], (cctx) => {
      try {
        const commands = cctx?.commands || cctx?.get?.('commands')
        if (!commands?.register) {
          log('commands service unavailable; slash command not registered')
          return
        }
        commands.register({
          name: 'backup-local',
          description: '本地备份 DSH 数据：立即备份、查看状态、校验/解包归档；定时备份并在检测到更新时生成更新前快照',
          input: { hint: '[now|status|list|verify <归档>|extract <归档>|pre|every <小时|off>|keep <份数>|prekeep <份数>|destination <目录>|watch|help]' },
          handler: async (invocation) => await handleCommand(invocation?.rawInput),
        })
        log('slash command /backup-local registered')
      } catch (error) {
        log(`command registration failed: ${error?.message || error}`)
      }
    })
  } catch (error) {
    log(`ctx.inject(commands) failed: ${error?.message || error}`)
  }

  try {
    ctx.inject(['webServer'], (wctx) => {
      try {
        const webServer = wctx?.webServer || wctx?.get?.('webServer')
        if (!webServer?.register) {
          log('webServer service unavailable; settings API not registered')
          return
        }
        wctx.effect(() => webServer.register({
          kind: 'prefix',
          path: BACKUP_API_PATH,
          auth: 'required',
          handler: createBackupApiHandler(uiOperations),
        }), 'dsh-local-backup: settings API')
        log(`settings API registered at ${BACKUP_API_PATH}`)
      } catch (error) {
        log(`settings API registration failed: ${error?.message || error}`)
      }
    })
  } catch (error) {
    log(`ctx.inject(webServer) failed: ${error?.message || error}`)
  }

  try {
    ctx.effect(() => {
      const first = setTimeout(() => { void startup() }, 8000)
      const timer = setInterval(() => { void tick() }, MINUTE)
      return () => {
        clearTimeout(first)
        clearInterval(timer)
      }
    })
  } catch (error) {
    log(`scheduler setup failed: ${error?.message || error}`)
  }

  log(`plugin loaded v${VERSION} home=${home} profile=${profile}`)
}
