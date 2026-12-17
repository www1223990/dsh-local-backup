// dsh-skip-func-length: DSH Client modules must be delivered as one __ModuleLoader__ factory closure; all helper components and functions inside it are kept small and separated.
window.__ModuleLoader__.load({
  id: 'dsh-local-backup',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useState } = React
    const NS = 'dsh-local-backup'
    const API = '/__local_backup'
    const STYLE_ID = 'dsh-local-backup-settings-style'

    const zh = {
      title: '本地备份',
      intro: '管理 DSH 数据的本地备份。归档包含会话与凭据，请妥善保管。',
      refresh: '刷新',
      loading: '正在读取备份状态…',
      working: '正在处理…',
      statusHeading: '概览',
      labelBackupDir: '备份目录',
      labelSchedule: '定时备份',
      labelRetention: '保留份数',
      labelCounts: '已有归档',
      labelNextDue: '下次定时',
      labelLastBackup: '上次备份',
      labelLastError: '上次失败',
      labelHost: 'DSH 版本',
      labelStorage: '归档占用',
      storageUnlimited: '不限制',
      overLimit: '超出容量上限',
      normal: '普通',
      pre: '更新前',
      hoursUnit: '小时',
      scheduleOff: '已关闭',
      schedulePending: '即将执行首次备份',
      scheduleUnknown: '待计算',
      none: '无',
      unknown: '未知',
      actionsHeading: '操作',
      backupNow: '立即备份',
      preNow: '更新前快照',
      verifyLatest: '校验最新备份',
      actionsHint: '手动备份不会影响正在运行的 DSH 数据。',
      settingsHeading: '定时与保留',
      fieldInterval: '定时间隔（小时）',
      fieldIntervalHint: '0 表示关闭定时备份；否则为 0.25～720 小时。',
      fieldKeep: '普通备份保留份数',
      fieldPreKeep: '更新前快照保留份数',
      fieldMaxTotalGb: '总容量上限（GB）',
      fieldMaxTotalGbHint: '默认 8 GB；0 表示不限制。超限时从最旧的归档开始清理，但会保留最新普通备份和最新更新前快照。',
      fieldDestination: '备份目录',
      fieldDestinationHint: '修改后会重启更新前守护进程；已有归档不会自动移动。',
      retentionCleanupHint: '保存后会立即按新的保留规则清理旧归档，删除后无法恢复。',
      retentionConfirm: '保留规则已修改：保存后会立即清理超出新规则的旧归档，删除后无法恢复。确认保存并清理？',
      confirmSaveCleanup: '确认保存并清理',
      cancel: '取消',
      saveSettings: '保存设置',
      watcherHeading: '更新前守护进程',
      watcherRunning: '运行中',
      watcherStopped: '未运行',
      watcherStale: '版本或可执行文件已过时',
      watcherStaleHint: '点击启动会替换为使用安装目录之外 Node 运行的新守护进程。',
      watcherNoNode: '没有找到安装目录之外的安全 Node 可执行文件，守护进程会保持关闭，以免阻塞 DSH 更新。',
      watcherExecutable: 'Node',
      watcherStart: '启动',
      watcherStop: '停止',
      watcherHint: '检测到更新暂存时自动生成快照。它使用安装目录之外的 Node 运行，不会阻塞安装器。',
      archivesHeading: '备份归档',
      archiveSelect: '选择归档',
      latest: '最新备份',
      verifySelected: '校验所选',
      extractSelected: '解包所选',
      forceExtract: '覆盖已存在的解包目录',
      extractHint: '只解包到备份目录的 extracted/ 下，不会改动当前正在运行的 DSH 数据。',
      deleteArchive: '删除',
      confirmDelete: '确认删除',
      deleteConfirmHint: '永久删除此归档及其校验/元数据文件？无法恢复。',
      deletedDone: '已删除归档',
      noBackups: '还没有备份。',
      kindPre: '更新前快照',
      kindManual: '手动备份',
      kindScheduled: '定时备份',
      kindOther: '备份',
      backupDone: '备份完成',
      preDone: '更新前快照已创建',
      verifyDone: '校验通过',
      extractDone: '已解包',
      settingsSaved: '设置已保存',
      cleanupRemoved: '已清理旧归档',
      cleanupFreed: '释放空间',
      cleanupStillOver: '已保留每类最新一份，但仍超出容量上限',
      cleanupSkipped: '当前有备份任务在进行，暂未清理；会在下次备份后自动清理',
      cleanupFailed: '部分旧归档删除失败',
      watcherStarted: '守护进程已启动',
      watcherStopped: '守护进程已停止',
      requestFailed: '请求失败',
    }

    const en = {
      title: 'Local backups',
      intro: 'Manage local backups of DSH data. Archives contain sessions and credentials, so keep them private.',
      refresh: 'Refresh',
      loading: 'Loading backup status…',
      working: 'Working…',
      statusHeading: 'Overview',
      labelBackupDir: 'Backup directory',
      labelSchedule: 'Schedule',
      labelRetention: 'Retention',
      labelCounts: 'Archives',
      labelNextDue: 'Next backup',
      labelLastBackup: 'Last backup',
      labelLastError: 'Last error',
      labelHost: 'DSH version',
      labelStorage: 'Archive usage',
      storageUnlimited: 'Unlimited',
      overLimit: 'Over limit',
      normal: 'Normal',
      pre: 'Pre-upgrade',
      hoursUnit: 'h',
      scheduleOff: 'Off',
      schedulePending: 'First backup will run soon',
      scheduleUnknown: 'Unknown',
      none: 'None',
      unknown: 'Unknown',
      actionsHeading: 'Actions',
      backupNow: 'Back up now',
      preNow: 'Pre-upgrade snapshot',
      verifyLatest: 'Verify latest',
      actionsHint: 'Manual backups do not affect the running DSH data.',
      settingsHeading: 'Schedule and retention',
      fieldInterval: 'Interval (hours)',
      fieldIntervalHint: '0 disables scheduled backups; otherwise 0.25-720.',
      fieldKeep: 'Normal backups to keep',
      fieldPreKeep: 'Pre-upgrade snapshots to keep',
      fieldMaxTotalGb: 'Total size limit (GB)',
      fieldMaxTotalGbHint: 'Default 8 GB; 0 means unlimited. Over the limit, the oldest archives are removed while keeping the newest normal backup and newest pre-upgrade snapshot.',
      fieldDestination: 'Backup directory',
      fieldDestinationHint: 'Changing this restarts the pre-upgrade watcher; existing archives are not moved.',
      retentionCleanupHint: 'Saving applies the new retention rules immediately; deleted archives cannot be restored.',
      retentionConfirm: 'Retention rules changed. Saving immediately removes archives outside the new rules, which cannot be undone. Save and clean up?',
      confirmSaveCleanup: 'Save and clean up',
      cancel: 'Cancel',
      saveSettings: 'Save settings',
      watcherHeading: 'Pre-upgrade watcher',
      watcherRunning: 'Running',
      watcherStopped: 'Stopped',
      watcherStale: 'Outdated executable or version',
      watcherStaleHint: 'Start it to replace the old watcher with one that runs a Node binary outside the DSH install directory.',
      watcherNoNode: 'No safe Node executable was found outside the DSH install directory, so the watcher is kept off to avoid blocking DSH updates.',
      watcherExecutable: 'Node',
      watcherStart: 'Start',
      watcherStop: 'Stop',
      watcherHint: 'Generates a snapshot when an update is staged. It runs outside the DSH install directory and does not block the installer.',
      archivesHeading: 'Archives',
      archiveSelect: 'Archive',
      latest: 'Latest backup',
      verifySelected: 'Verify selected',
      extractSelected: 'Extract selected',
      forceExtract: 'Overwrite an existing extracted directory',
      extractHint: 'Extracts only under the backup directory\'s extracted/ folder; the running DSH data is not changed.',
      deleteArchive: 'Delete',
      confirmDelete: 'Confirm delete',
      deleteConfirmHint: 'Permanently delete this archive and its checksum/metadata files? This cannot be undone.',
      deletedDone: 'Archive deleted',
      noBackups: 'No backups yet.',
      kindPre: 'Pre-upgrade',
      kindManual: 'Manual',
      kindScheduled: 'Scheduled',
      kindOther: 'Backup',
      backupDone: 'Backup created',
      preDone: 'Pre-upgrade snapshot created',
      verifyDone: 'Verification passed',
      extractDone: 'Archive extracted',
      settingsSaved: 'Settings saved',
      cleanupRemoved: 'Removed old archives',
      cleanupFreed: 'Freed',
      cleanupStillOver: 'Still over the size limit after keeping the newest of each category',
      cleanupSkipped: 'Cleanup skipped while another backup task is running; it will run after the next backup',
      cleanupFailed: 'Some old archives could not be deleted',
      watcherStarted: 'Watcher started',
      watcherStopped: 'Watcher stopped',
      requestFailed: 'Request failed',
    }

    const CSS = `
      .dsh-lb { display:flex; flex-direction:column; gap:16px; max-width:820px; padding-bottom:24px; color:var(--dsw-alias-label-primary); font-size:14px; line-height:1.5; }
      .dsh-lb h2 { margin:0; font-size:20px; font-weight:600; }
      .dsh-lb h3 { margin:0 0 8px; font-size:15px; font-weight:600; }
      .dsh-lb p { margin:0; }
      .dsh-lb-muted { color:var(--dsw-alias-label-secondary); font-size:13px; }
      .dsh-lb-header { display:flex; justify-content:space-between; align-items:flex-start; gap:16px; }
      .dsh-lb-card { display:flex; flex-direction:column; gap:12px; padding:16px; border:1px solid var(--dsw-alias-border-l1); border-radius:12px; background:var(--dsw-alias-bg-layer-1); }
      .dsh-lb-actions { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
      .dsh-lb-btn { appearance:none; cursor:pointer; font:inherit; font-size:13px; line-height:1.4; padding:6px 12px; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); }
      .dsh-lb-btn:hover:not(:disabled) { background:var(--dsw-alias-bg-overlay); }
      .dsh-lb-btn:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
      .dsh-lb-btn:disabled { opacity:.5; cursor:default; }
      .dsh-lb-btn--primary { border-color:var(--dsw-alias-brand-primary); color:var(--dsw-alias-brand-primary); }
      .dsh-lb-btn--danger { border-color:var(--dsw-alias-state-error-primary); color:var(--dsw-alias-state-error-primary); }
      .dsh-lb-btn--small { padding:4px 10px; font-size:12px; }
      .dsh-lb-rows { display:grid; grid-template-columns:minmax(120px, max-content) 1fr; gap:6px 16px; align-items:start; }
      .dsh-lb-row-label { color:var(--dsw-alias-label-secondary); }
      .dsh-lb-value { overflow-wrap:anywhere; }
      .dsh-lb-form { display:grid; gap:12px; }
      .dsh-lb-field { display:grid; grid-template-columns:minmax(160px, 220px) 1fr; gap:12px; align-items:start; }
      .dsh-lb-field > label { padding-top:6px; color:var(--dsw-alias-label-secondary); font-size:13px; }
      .dsh-lb-control { display:flex; flex-direction:column; gap:4px; min-width:0; }
      .dsh-lb-hint { color:var(--dsw-alias-label-secondary); font-size:12px; }
      .dsh-lb-input, .dsh-lb-select { box-sizing:border-box; width:100%; min-width:0; font:inherit; font-size:13px; padding:6px 8px; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); }
      .dsh-lb-input:focus, .dsh-lb-select:focus { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:1px; }
      .dsh-lb-select--archive { width:auto; flex:1 1 240px; max-width:100%; }
      .dsh-lb-inline { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
      .dsh-lb-check { display:inline-flex; gap:6px; align-items:center; color:var(--dsw-alias-label-secondary); font-size:13px; }
      .dsh-lb-check input { accent-color:var(--dsw-alias-brand-primary); }
      .dsh-lb-notice { padding:10px 12px; border:1px solid var(--dsw-alias-border-l1); border-radius:8px; background:var(--dsw-alias-bg-layer-2); font-size:13px; white-space:pre-wrap; overflow-wrap:anywhere; }
      .dsh-lb-notice--error { border-color:var(--dsw-alias-state-error-primary); color:var(--dsw-alias-state-error-primary); }
      .dsh-lb-notice--success { border-color:var(--dsw-alias-state-success-primary); color:var(--dsw-alias-state-success-primary); }
      .dsh-lb-status { display:inline-flex; align-items:center; gap:6px; font-weight:500; }
      .dsh-lb-dot { width:8px; height:8px; flex:none; border-radius:50%; background:var(--dsw-alias-state-idle-primary); }
      .dsh-lb-dot--on { background:var(--dsw-alias-state-success-primary); }
      .dsh-lb-dot--warn { background:var(--dsw-alias-state-warn-primary); }
      .dsh-lb-list { display:flex; flex-direction:column; max-height:280px; overflow:auto; }
      .dsh-lb-archive { display:flex; flex-wrap:wrap; align-items:center; gap:4px 10px; padding:6px 0; border-bottom:1px solid var(--dsw-alias-border-l1); font-size:13px; }
      .dsh-lb-archive:last-child { border-bottom:0; }
      .dsh-lb-archive--confirm { gap:6px 10px; margin:4px 0; padding:8px 10px; border:1px solid var(--dsw-alias-state-error-primary); border-radius:8px; }
      .dsh-lb-confirm-row { flex:1 1 100%; display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
      .dsh-lb-confirm-text { flex:1 1 220px; color:var(--dsw-alias-state-error-primary); font-size:13px; }
      .dsh-lb-name { flex:1 1 240px; min-width:0; overflow-wrap:anywhere; }
      .dsh-lb-badge { white-space:nowrap; padding:1px 8px; border:1px solid var(--dsw-alias-border-l1); border-radius:999px; color:var(--dsw-alias-label-secondary); font-size:12px; }
      .dsh-lb-meta { margin-left:auto; white-space:nowrap; }
      @media (max-width:560px) {
        .dsh-lb-header { flex-direction:column; }
        .dsh-lb-field { grid-template-columns:1fr; gap:4px; }
        .dsh-lb-field > label { padding-top:0; }
      }
    `

    async function request(action, body, t) {
      let response
      try {
        response = await fetch(API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, ...(body || {}) }),
          cache: 'no-store',
          credentials: 'same-origin',
        })
      } catch (error) {
        throw new Error(t('requestFailed') + ': ' + (error && error.message ? error.message : String(error)))
      }
      let data = null
      try {
        data = await response.json()
      } catch {
        data = null
      }
      if (!response.ok || !data || data.ok !== true) {
        const message = data && data.error && data.error.message
          ? data.error.message
          : t('requestFailed') + ' (HTTP ' + response.status + ')'
        throw new Error(message)
      }
      return data.value
    }

    function formatBytes(size) {
      if (!Number.isFinite(size) || size <= 0) return '0 B'
      const units = ['B', 'KB', 'MB', 'GB', 'TB']
      let value = size
      let unit = 0
      while (value >= 1024 && unit < units.length - 1) {
        value /= 1024
        unit += 1
      }
      return (unit === 0 ? String(value) : value.toFixed(value >= 10 ? 1 : 2)) + ' ' + units[unit]
    }

    function formatTime(value, t) {
      if (!value) return t('none')
      const date = new Date(value)
      return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString()
    }

    function formatNextDue(overview, t) {
      const settings = overview.settings
      if (!settings.enabled || !(settings.intervalHours > 0)) return t('scheduleOff')
      if (!overview.nextDueAt) return t('schedulePending')
      const date = new Date(overview.nextDueAt)
      return Number.isNaN(date.getTime()) ? t('scheduleUnknown') : date.toLocaleString()
    }

    function kindLabel(t, kind) {
      if (kind === 'pre-upgrade') return t('kindPre')
      if (kind === 'manual') return t('kindManual')
      if (kind === 'scheduled') return t('kindScheduled')
      return t('kindOther')
    }

    function formatStorage(storage, t) {
      if (!storage) return t('unknown')
      const used = formatBytes(Number(storage.totalBytes) || 0)
      const limit = Number(storage.limitBytes) > 0 ? formatBytes(Number(storage.limitBytes)) : t('storageUnlimited')
      return used + ' / ' + limit + (storage.overLimit ? ' · ' + t('overLimit') : '')
    }

    function cleanupSummary(t, cleanup) {
      if (!cleanup) return ''
      if (cleanup.skipped) return t('cleanupSkipped')
      const parts = []
      if (cleanup.removed && cleanup.removed.length) parts.push(t('cleanupRemoved') + ' ' + cleanup.removed.length)
      if (Number(cleanup.freedBytes) > 0) parts.push(t('cleanupFreed') + ' ' + formatBytes(cleanup.freedBytes))
      if (cleanup.overLimit) parts.push(t('cleanupStillOver'))
      if (cleanup.failed && cleanup.failed.length) parts.push(t('cleanupFailed') + ' (' + cleanup.failed.length + ')')
      return parts.join(' · ')
    }

    function settingsSaveText(t, value) {
      const base = t('settingsSaved')
      const summary = cleanupSummary(t, value && value.cleanup)
      return summary ? base + ' · ' + summary : base
    }

    function deleteArchiveText(t, value) {
      const name = value && value.name ? value.name : ''
      const freed = value && Number(value.freedBytes) > 0 ? ' · ' + t('cleanupFreed') + ' ' + formatBytes(value.freedBytes) : ''
      return t('deletedDone') + ': ' + name + freed
    }

    function retentionChanged(form, settings) {
      if (!form || !settings) return false
      return ['keep', 'preKeep', 'maxTotalGb'].some((key) => {
        const previous = settings[key] ?? (key === 'maxTotalGb' ? 0 : '')
        return String(form[key] ?? '') !== String(previous)
      })
    }

    function formFromSettings(data) {
      return {
        intervalHours: String(data.settings.intervalHours ?? ''),
        keep: String(data.settings.keep ?? ''),
        preKeep: String(data.settings.preKeep ?? ''),
        maxTotalGb: String(data.settings.maxTotalGb ?? '8'),
        destination: data.backupDir || data.settings.destination || '',
      }
    }

    function formToPatch(form) {
      if (!form) return {}
      return {
        intervalHours: form.intervalHours,
        keep: form.keep,
        preKeep: form.preKeep,
        maxTotalGb: form.maxTotalGb,
        destination: form.destination,
      }
    }

    function useBackupController(t) {
      const [overview, setOverview] = useState(null)
      const [form, setForm] = useState(null)
      const [loading, setLoading] = useState(true)
      const [busy, setBusy] = useState('')
      const [notice, setNotice] = useState(null)

      const load = async (options) => {
        const resetForm = Boolean(options && options.resetForm)
        setLoading(true)
        try {
          const data = await request('status', {}, t)
          setOverview(data)
          if (resetForm || !form) setForm(formFromSettings(data))
        } catch (error) {
          setNotice({ type: 'error', text: error.message })
        } finally {
          setLoading(false)
        }
      }

      const perform = async (action, body, successText, options) => {
        setBusy(action)
        setNotice(null)
        try {
          const value = await request(action, body, t)
          setNotice({ type: 'success', text: typeof successText === 'function' ? successText(value) : successText })
          await load({ resetForm: Boolean(options && options.resetForm) })
          return value
        } catch (error) {
          setNotice({ type: 'error', text: error.message })
          return null
        } finally {
          setBusy('')
        }
      }

      useEffect(() => {
        void load({ resetForm: true })
      }, [])

      return { overview, form, setForm, loading, busy, notice, load, perform }
    }

    function StatusCard({ t, overview }) {
      const s = overview.settings
      const active = s.enabled && s.intervalHours > 0
      const rows = [
        [t('labelBackupDir'), overview.backupDir],
        [t('labelSchedule'), active ? `${s.intervalHours} ${t('hoursUnit')}` : t('scheduleOff')],
        [t('labelRetention'), `${t('normal')} ${s.keep} / ${t('pre')} ${s.preKeep}`],
        [t('labelCounts'), `${t('normal')} ${overview.counts.full} / ${t('pre')} ${overview.counts.pre}`],
        [t('labelStorage'), formatStorage(overview.storage, t)],
        [t('labelNextDue'), formatNextDue(overview, t)],
        [t('labelLastBackup'), formatTime(overview.state.lastBackupAt, t)],
        [t('labelLastError'), overview.state.lastAutoError || t('none')],
        [t('labelHost'), overview.host.version || t('unknown')],
      ]
      return h('section', { className: 'dsh-lb-card' },
        h('h3', null, t('statusHeading')),
        h('div', { className: 'dsh-lb-rows' }, rows.reduce((out, row, index) => out.concat([
          h('div', { key: 'label-' + index, className: 'dsh-lb-row-label' }, row[0]),
          h('div', { key: 'value-' + index, className: 'dsh-lb-value' }, row[1]),
        ]), []))
      )
    }

    function ActionBar({ t, busy, onBackup, onPre, onVerifyLatest }) {
      const disabled = Boolean(busy)
      return h('section', { className: 'dsh-lb-card' },
        h('h3', null, t('actionsHeading')),
        h('div', { className: 'dsh-lb-actions' },
          h('button', { type: 'button', className: 'dsh-lb-btn dsh-lb-btn--primary', onClick: onBackup, disabled }, t('backupNow')),
          h('button', { type: 'button', className: 'dsh-lb-btn', onClick: onPre, disabled }, t('preNow')),
          h('button', { type: 'button', className: 'dsh-lb-btn', onClick: onVerifyLatest, disabled }, t('verifyLatest'))
        ),
        h('p', { className: 'dsh-lb-muted' }, t('actionsHint'))
      )
    }

    function FormField({ id, label, hint, children }) {
      return h('div', { className: 'dsh-lb-field' },
        h('label', { htmlFor: id }, label),
        h('div', { className: 'dsh-lb-control' },
          children,
          hint ? h('p', { className: 'dsh-lb-hint' }, hint) : null
        )
      )
    }

    function SettingsForm({ t, form, onChange, onSave, busy, needsCleanupConfirm }) {
      const [confirming, setConfirming] = useState(false)
      if (!form) return null
      const update = (key) => (event) => {
        setConfirming(false)
        onChange({ ...form, [key]: event.target.value })
      }
      const handleSave = () => {
        if (needsCleanupConfirm && !confirming) {
          setConfirming(true)
          return
        }
        setConfirming(false)
        onSave()
      }
      const confirmingCleanup = confirming && needsCleanupConfirm
      return h('section', { className: 'dsh-lb-card' },
        h('h3', null, t('settingsHeading')),
        h('div', { className: 'dsh-lb-form' },
          h(FormField, { id: 'dsh-lb-interval', label: t('fieldInterval'), hint: t('fieldIntervalHint') },
            h('input', { id: 'dsh-lb-interval', className: 'dsh-lb-input', type: 'number', min: '0', max: '720', step: '0.25', value: form.intervalHours, onChange: update('intervalHours') })
          ),
          h(FormField, { id: 'dsh-lb-keep', label: t('fieldKeep') },
            h('input', { id: 'dsh-lb-keep', className: 'dsh-lb-input', type: 'number', min: '1', max: '200', step: '1', value: form.keep, onChange: update('keep') })
          ),
          h(FormField, { id: 'dsh-lb-prekeep', label: t('fieldPreKeep') },
            h('input', { id: 'dsh-lb-prekeep', className: 'dsh-lb-input', type: 'number', min: '1', max: '30', step: '1', value: form.preKeep, onChange: update('preKeep') })
          ),
          h(FormField, { id: 'dsh-lb-max-total-gb', label: t('fieldMaxTotalGb'), hint: t('fieldMaxTotalGbHint') },
            h('input', { id: 'dsh-lb-max-total-gb', className: 'dsh-lb-input', type: 'number', min: '0', max: '1024', step: '0.1', value: form.maxTotalGb, onChange: update('maxTotalGb') })
          ),
          h(FormField, { id: 'dsh-lb-destination', label: t('fieldDestination'), hint: t('fieldDestinationHint') },
            h('input', { id: 'dsh-lb-destination', className: 'dsh-lb-input', type: 'text', value: form.destination || '', spellCheck: false, onChange: update('destination') })
          )
        ),
        h('p', { className: 'dsh-lb-hint' }, t('retentionCleanupHint')),
        confirmingCleanup
          ? h('div', { className: 'dsh-lb-confirm-row' },
              h('span', { className: 'dsh-lb-confirm-text' }, t('retentionConfirm')),
              h('button', { type: 'button', className: 'dsh-lb-btn dsh-lb-btn--danger', onClick: handleSave, disabled: Boolean(busy) }, t('confirmSaveCleanup')),
              h('button', { type: 'button', className: 'dsh-lb-btn', onClick: () => setConfirming(false), disabled: Boolean(busy) }, t('cancel'))
            )
          : h('div', { className: 'dsh-lb-actions' },
              h('button', { type: 'button', className: 'dsh-lb-btn dsh-lb-btn--primary', onClick: handleSave, disabled: Boolean(busy) }, t('saveSettings'))
            )
      )
    }

    function WatcherCard({ t, overview, busy, onStart, onStop }) {
      const watcher = overview.watcher
      const current = watcher.alive && watcher.current
      const statusText = current ? t('watcherRunning') : watcher.alive ? t('watcherStale') : t('watcherStopped')
      const dotClass = 'dsh-lb-dot' + (current ? ' dsh-lb-dot--on' : (watcher.alive || !watcher.nodeAvailable) ? ' dsh-lb-dot--warn' : '')
      return h('section', { className: 'dsh-lb-card' },
        h('h3', null, t('watcherHeading')),
        h('div', { className: 'dsh-lb-inline' },
          h('span', { className: 'dsh-lb-status' },
            h('span', { className: dotClass }),
            statusText
          ),
          watcher.pid ? h('span', { className: 'dsh-lb-muted' }, 'PID ' + watcher.pid) : null
        ),
        watcher.executable ? h('p', { className: 'dsh-lb-muted dsh-lb-value' }, t('watcherExecutable') + ': ' + watcher.executable) : null,
        !watcher.nodeAvailable ? h('p', { className: 'dsh-lb-notice dsh-lb-notice--error' }, t('watcherNoNode')) : null,
        watcher.alive && !watcher.current ? h('p', { className: 'dsh-lb-muted' }, t('watcherStaleHint')) : null,
        h('div', { className: 'dsh-lb-actions' },
          h('button', { type: 'button', className: 'dsh-lb-btn', onClick: onStart, disabled: Boolean(busy) || current || !watcher.nodeAvailable }, t('watcherStart')),
          h('button', { type: 'button', className: 'dsh-lb-btn', onClick: onStop, disabled: Boolean(busy) || !watcher.alive }, t('watcherStop'))
        ),
        h('p', { className: 'dsh-lb-muted' }, t('watcherHint'))
      )
    }

    function ArchiveRow({ t, item, busy, pendingDelete, onAskDelete, onConfirmDelete, onCancelDelete }) {
      const meta = formatBytes(item.size) + ' · ' + formatTime(item.createdAt, t)
      if (pendingDelete) {
        return h('div', { className: 'dsh-lb-archive dsh-lb-archive--confirm', role: 'listitem' },
          h('span', { className: 'dsh-lb-name' }, item.name),
          h('span', { className: 'dsh-lb-badge' }, kindLabel(t, item.kind)),
          h('span', { className: 'dsh-lb-muted dsh-lb-meta' }, meta),
          h('div', { className: 'dsh-lb-confirm-row' },
            h('span', { className: 'dsh-lb-confirm-text' }, t('deleteConfirmHint')),
            h('button', { type: 'button', className: 'dsh-lb-btn dsh-lb-btn--danger', onClick: onConfirmDelete, disabled: Boolean(busy) }, t('confirmDelete')),
            h('button', { type: 'button', className: 'dsh-lb-btn', onClick: onCancelDelete, disabled: Boolean(busy) }, t('cancel'))
          )
        )
      }
      return h('div', { className: 'dsh-lb-archive', role: 'listitem' },
        h('span', { className: 'dsh-lb-name' }, item.name),
        h('span', { className: 'dsh-lb-badge' }, kindLabel(t, item.kind)),
        h('span', { className: 'dsh-lb-muted dsh-lb-meta' }, meta),
        item.managed === true
          ? h('button', {
              type: 'button',
              className: 'dsh-lb-btn dsh-lb-btn--danger dsh-lb-btn--small',
              onClick: onAskDelete,
              disabled: Boolean(busy),
              'aria-label': t('deleteArchive') + ': ' + item.name,
            }, t('deleteArchive'))
          : null
      )
    }

    function ArchiveSection({ t, backups, busy, onVerify, onExtract, onDelete }) {
      const [selection, setSelection] = useState('latest')
      const [force, setForce] = useState(false)
      const [pendingDelete, setPendingDelete] = useState(null)
      useEffect(() => {
        if (selection !== 'latest' && !backups.some((item) => item.name === selection)) setSelection('latest')
      }, [backups, selection])
      useEffect(() => {
        if (pendingDelete && !backups.some((item) => item.name === pendingDelete)) setPendingDelete(null)
      }, [backups, pendingDelete])
      const choices = [{ value: 'latest', label: t('latest') }, ...backups.map((item) => ({ value: item.name, label: item.name }))]
      const hasArchives = backups.length > 0
      return h('section', { className: 'dsh-lb-card' },
        h('h3', null, t('archivesHeading')),
        h('div', { className: 'dsh-lb-inline' },
          h('select', { className: 'dsh-lb-select dsh-lb-select--archive', value: selection, onChange: (event) => setSelection(event.target.value), 'aria-label': t('archiveSelect') },
            choices.map((choice) => h('option', { key: choice.value, value: choice.value }, choice.label))
          ),
          h('button', { type: 'button', className: 'dsh-lb-btn', onClick: () => onVerify(selection), disabled: Boolean(busy) || !hasArchives }, t('verifySelected')),
          h('button', { type: 'button', className: 'dsh-lb-btn', onClick: () => onExtract(selection, force), disabled: Boolean(busy) || !hasArchives }, t('extractSelected'))
        ),
        h('label', { className: 'dsh-lb-check' },
          h('input', { type: 'checkbox', checked: force, onChange: (event) => setForce(event.target.checked) }),
          t('forceExtract')
        ),
        h('p', { className: 'dsh-lb-muted' }, t('extractHint')),
        hasArchives
          ? h('div', { className: 'dsh-lb-list', role: 'list' }, backups.map((item) => h(ArchiveRow, {
              key: item.name,
              t,
              item,
              busy,
              pendingDelete: pendingDelete === item.name,
              onAskDelete: () => setPendingDelete(item.name),
              onConfirmDelete: () => { setPendingDelete(null); onDelete(item.name) },
              onCancelDelete: () => setPendingDelete(null),
            })))
          : h('p', { className: 'dsh-lb-muted' }, t('noBackups'))
      )
    }

    function createSectionActions(controller, t, form) {
      const completed = (key) => (value) => t(key) + ': ' + value.name
      return {
        refresh: () => controller.load({ resetForm: true }),
        backup: () => controller.perform('backup', {}, completed('backupDone')),
        pre: () => controller.perform('pre', {}, completed('preDone')),
        verifyLatest: () => controller.perform('verify', { query: 'latest' }, completed('verifyDone')),
        verify: (query) => controller.perform('verify', { query }, completed('verifyDone')),
        extract: (query, force) => controller.perform('extract', { query, force }, (value) => t('extractDone') + ': ' + value.name),
        deleteArchive: (name) => controller.perform('archive.delete', { name, confirm: true }, (value) => deleteArchiveText(t, value)),
        save: () => controller.perform('settings.save', { patch: formToPatch(form), cleanupNow: true }, (value) => settingsSaveText(t, value), { resetForm: true }),
        startWatcher: () => controller.perform('watcher.start', {}, t('watcherStarted')),
        stopWatcher: () => controller.perform('watcher.stop', {}, t('watcherStopped')),
      }
    }

    function BackupSettingsSection(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => zh[key] || en[key] || key
      const controller = useBackupController(t)
      const { overview, form, setForm, loading, busy, notice } = controller
      const actions = createSectionActions(controller, t, form)
      const noticeClass = notice ? 'dsh-lb-notice dsh-lb-notice--' + notice.type : ''
      return h('section', { className: 'dsh-lb' },
        h('header', { className: 'dsh-lb-header' },
          h('div', null,
            h('h2', null, t('title')),
            h('p', { className: 'dsh-lb-muted' }, t('intro'))
          ),
          h('button', { type: 'button', className: 'dsh-lb-btn', onClick: actions.refresh, disabled: loading || Boolean(busy) }, t('refresh'))
        ),
        notice ? h('div', { className: noticeClass, role: notice.type === 'error' ? 'alert' : 'status' }, notice.text) : null,
        busy ? h('p', { className: 'dsh-lb-muted', role: 'status' }, t('working')) : null,
        loading && !overview ? h('p', { className: 'dsh-lb-muted' }, t('loading')) : null,
        overview ? h(React.Fragment, null,
          h(StatusCard, { t, overview }),
          h(ActionBar, { t, busy, onBackup: actions.backup, onPre: actions.pre, onVerifyLatest: actions.verifyLatest }),
          h(SettingsForm, { t, form, onChange: setForm, onSave: actions.save, busy, needsCleanupConfirm: retentionChanged(form, overview.settings) }),
          h(WatcherCard, { t, overview, busy, onStart: actions.startWatcher, onStop: actions.stopWatcher }),
          h(ArchiveSection, { t, backups: overview.backups, busy, onVerify: actions.verify, onExtract: actions.extract, onDelete: actions.deleteArchive })
        ) : null
      )
    }

    function BackupSectionIcon(props) {
      const size = Number(props && props.size) || 16
      return h('svg', { width: size, height: size, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': true, focusable: false },
        h('path', { d: 'M7 11.2 18 5.5l11 5.7v13.6L18 30.5 7 24.8z', stroke: 'currentColor', strokeWidth: 1.7, strokeLinejoin: 'round' }),
        h('path', { d: 'M7 11.2 18 16.8l11-5.6M18 16.8v13.7', stroke: 'currentColor', strokeWidth: 1.7, strokeLinejoin: 'round' }),
        h('path', { d: 'M18 20.2v4.6m0 0-2.1-2.1M18 24.8l2.1-2.1', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' })
      )
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-local-backup: settings dictionaries')
      ctx.effect(() => {
        if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return
        const style = document.createElement('style')
        style.id = STYLE_ID
        style.dataset.plugin = 'dsh-local-backup'
        style.textContent = CSS
        document.head.appendChild(style)
        return () => { style.remove() }
      }, 'dsh-local-backup: settings styles')
      const t = typeof ctx.locale.bind === 'function'
        ? ctx.locale.bind(NS)
        : (key) => zh[key] || en[key] || key
      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'dsh-local-backup',
        order: 70,
        label: () => t('title'),
        locale: NS,
      }, BackupSettingsSection))
      ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
        name: 'settings.section.icon',
        id: 'dsh-local-backup',
        order: 0,
      }, BackupSectionIcon))
    }

    return { inject: ['slots', 'locale'], apply }
  },
})
