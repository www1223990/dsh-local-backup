# dsh-local-backup

DeepSeek Harness 的本地备份插件：定时备份 DSH_HOME，并在检测到更新前创建一份独立快照。

- GitHub 仓库：<https://github.com/www1223990/dsh-local-backup>
- npm 包：<https://www.npmjs.com/package/dsh-local-backup>
- 当前版本安装包：<https://github.com/www1223990/dsh-local-backup/releases/download/v0.4.0/dsh-local-backup-0.4.0.tgz>

## 安装到另一台 DSH

要求：DSH `^0.3.0-rc.2`。v0.4.0 已在 Windows 桌面版的 DSH `0.3.0-rc.3` 实测；它使用的设置页/命令接口与 v0.3.0 相同（v0.3.0 已在 `0.3.0-rc.2` 验证），但 v0.4.0 未在 rc.2 上单独复测；Linux / macOS 未验证。插件没有第三方 npm 依赖，也不需要构建。

1. 打开 DSH 的 **Plugins** 页面。
2. 点 **Add plugin**。
3. 在包地址里填下面任意一个：
   - npm 包名：`dsh-local-backup`
   - Git 仓库地址：`https://github.com/www1223990/dsh-local-backup`
   - Release 安装包：上面的 `dsh-local-backup-0.4.0.tgz` 下载地址
   - 或者下载仓库 ZIP 并解压，填解压目录的绝对路径
4. 安装完成后启用插件，在对话输入 `/backup-local help` 确认命令注册成功。

> 命令行方式：`dsh plugin --profile <profile> add dsh-local-backup`（或替换为 Git 地址、本地路径）。桌面版的 `desktop` profile 建议直接用插件页面安装。

## 设置页

打开 DSH 设置，在左侧选择 **本地备份**，可以：

- 查看备份目录、定时策略、保留份数、总容量上限、归档占用、归档数量、上次备份和下次计划；
- 立即备份、生成更新前快照、校验最新备份；
- 修改定时间隔、普通/更新前保留份数、总容量上限（GB，默认 8 GB，0 表示不限制）和备份目录；修改保留规则后保存会先弹出确认，确认后立即清理超限旧归档；
- 启动或停止更新前守护进程；
- 选择一个归档并校验或解包；
- 在归档列表中永久删除单份归档（需二次确认）。

设置页和 `/backup-local` 命令使用同一套核心操作与设置文件。

## 功能

- **手动备份**：`/backup-local now`
- **定时备份**：默认每 12 小时一次；首次启用后自动建立基线备份
- **更新前快照**：
  - 插件后台守护进程每 10 秒检查安装目录旁的 `*.new / *.update / *.staging` 暂存目录，以及安装包 `resources/app.asar` 的版本/指纹变化；
  - 检测到更新过程时，在更新启动前抓取 `dsh-pre-upgrade-<时间>` 快照；
  - 守护进程使用安装目录之外的 Node 运行（优先使用 `<DSH_HOME>/dsh-runtimes/.../node.exe`，也可用环境变量 `DSH_LOCAL_BACKUP_NODE` 指定），不会以 `DeepSeek Harness.exe` 的身份阻塞 Windows 更新安装器；
  - 插件启动时会自动替换旧版或可执行文件不安全的守护进程；如果找不到安全的 Node，会跳过守护进程以避免阻塞更新；
  - 插件宿主每次加载时也会做一次版本变化检查作为兜底。
- **归档校验与解包**：SHA-256 校验 + tar 可读性检查；`extract` 只解包到备份目录下的 `extracted/`，不会覆盖正在运行的 DSH 数据。
- **自动清理与容量保护**：
  - 普通备份默认保留 14 份，更新前快照默认保留 3 份；每次新备份或更新前快照完成后，超出份数的旧归档按时间从最旧开始删除；
  - 默认总容量上限为 8 GB（可修改，0 表示不限制）；超限时在所有受管理归档中从最旧的开始清理，直到降到上限以内；
  - 容量清理始终保留最新一份普通备份和最新一份更新前快照；如果只剩这两份仍超过上限，会停止删除并在界面提示，不会为了凑上限把备份清空；
  - 只删除本插件创建的归档（`dsh-local-backup-<时间>.tar.gz`、`dsh-pre-upgrade-<时间>.tar.gz`）及其 `.sha256` / `.meta.json`；用户自己放进备份目录的其他文件、`extracted/` 解包目录、日志和配置不会被清理；
  - 清理/删除与新建备份共用 `<备份目录>/.backup.lock`：有备份或清理任务正在进行时不会并发删除；自动清理会推迟，手动删除会提示稍后再试；
  - 在设置页修改保留份数或容量上限后，确认保存即立即按新规则清理；`/backup-local keep` 与 `prekeep` 修改后也会立即清理。单个归档的删除同样在设置页归档列表中进行，按钮标注“删除”，需要再次点击“确认删除”。

## 工作目录

- 备份目录：默认 `<DSH_HOME>/backups`；可用环境变量 `DSH_BACKUP_DIR`、配置或命令修改。
- 插件状态/日志：`<DSH_HOME>/profiles/<profile>/.dsh-local-backup/`（`plugin.log`、`settings.json`）；更新前守护进程的 `watcher.log` 与 `.watcher.json` 在备份目录中。
- 缓存目录：若 DSH 的缓存被重定向到 `<DSH_HOME>/cache`（例如 Electron 用户数据、ego 浏览器、pnpm store），它们不会被归档。
- 归档排除：`node_modules`、`dsh-runtimes`、`cache`、`backups`（含备份目录自身以及配置在 DSH_HOME 内的自定义备份目录）、`c-relocated`（重定向的 Windows 用户数据目录，其中 Chromium 的 Cookies 等数据库在 DSH 运行时被占用，tar 会因权限拒绝而失败）、锁文件与临时文件，避免体积过大、递归备份或打包失败。

## 命令

在 DSH 对话输入框使用：

```text
/backup-local                  立即备份
/backup-local status           查看状态、上次备份和下次计划
/backup-local list             列出归档
/backup-local verify latest    校验最新归档（也可写归档名）
/backup-local extract latest   解包最新归档到备份目录的 extracted/（不覆盖当前数据）
/backup-local pre              立即生成更新前快照
/backup-local every 12         每 12 小时定时备份；every off 关闭
/backup-local keep 14          普通备份保留份数（立即清理超限旧归档）
/backup-local prekeep 3        更新前快照保留份数（立即清理超限旧归档）
/backup-local destination D:\backups   查看/修改备份目录
/backup-local watch            查看更新前守护进程
/backup-local startwatch       启动更新前守护进程
/backup-local stopwatch        停止更新前守护进程
```

## 恢复备份（手动）

1. `/backup-local extract <归档>` 解包到备份目录的 `extracted/<归档名>/`，先确认内容。
2. 完全退出 DSH。
3. 建议先复制一份当前 `DSH_HOME`。
4. 按需将解包目录中的 `sessions/`、`profiles/` 等目录复制回 `DSH_HOME`。不要直接整体覆盖正在运行的 DSH。
5. 重新启动 DSH。

## 更新前快照的限制

更新前守护进程能在安装器暂存新版本、或替换 `app.asar` 后立刻抓取快照，但无法阻止安装器已经开始的清理动作；因此它最重要的价值是**在旧数据被清理前保存一份完整归档**。如果更新非常快，仍建议重要操作前手动执行 `/backup-local pre`。

## 安全提示

归档里包含 profile 配置、会话等敏感文件（可能含访问令牌），请妥善保管备份目录，不要上传到公开位置。

## 版本记录

- 0.4.0：新增单份归档删除（二次确认）、备份总容量上限（默认 8 GB）与设置保存后立即清理；清理只操作本插件创建的归档，保留最新普通备份和最新更新前快照，并与新建备份共用锁避免并发删除。旧版设置缺少容量字段时自动采用默认上限；旧版客户端保存设置仍兼容。
- 0.3.0：修复 Windows 更新安装被守护进程占用 DSH 主程序阻塞的问题：watcher 改用安装目录外的 Node 运行，插件启动时自动替换旧版 watcher；新增设置页「本地备份」，提供备份操作、设置表单、归档列表和守护进程控制。
- 0.2.2：包名改为 `dsh-local-backup` 并发布到 npm（此前为本地/Release 专用的 `@local/dsh-local-backup`）。
- 0.2.1：归档排除 `<DSH_HOME>/c-relocated`，修复 Windows 上因 Chromium 锁定的 Cookies 等数据库导致 tar 报 `Permission denied`、备份失败的问题。注意该目录里的重定向用户数据不再进入备份。
- 0.2.0：默认备份目录改为 `<DSH_HOME>/backups`；归档排除 `<DSH_HOME>/cache`、`<DSH_HOME>/backups`，以及配置在 DSH_HOME 内的自定义备份目录。
- 0.1.0：首个版本：手动/定时备份、更新前快照、校验与解包、自动清理。

## 发布

推送 `v*` tag 时，`.github/workflows/release.yml` 会自动执行 `npm pack`，并把生成的 `.tgz` 挂到 GitHub Release。

## 文件结构

```text
dsh-local-backup/
  package.json
  cordis.patch.yml
  client.js      设置页（Client 插件）
  README.md
  LICENSE
  .github/workflows/release.yml
  lib/
    index.js     Host 插件：命令、定时调度、版本变化检查、设置页 API
    core.mjs     归档、校验、设置、状态、锁、宿主检测
    watch.mjs    独立更新前守护进程
    ui-api.mjs   设置页 JSON 接口与请求校验
```
