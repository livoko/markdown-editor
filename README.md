[English](README.en.md) | **简体中文**

# Markdown 编辑器

供 macOS 和 Windows 用户在桌面上阅读、编辑和管理本地 Markdown 文档。基于 [Tauri 2](https://tauri.app/) + TypeScript 构建。

- **范围**　读写本地文件、管理图片和版本、导出 HTML 或 PDF。没有账户、云同步和多人协作功能。
- **验收**　打开文件能阅读，编辑保存后重开内容一致，写入失败能保留修改，取消关闭能继续编辑。具体见下方桌面验收。
- **启动与检查**　装好开发依赖后用 `npm run tauri dev` 启动，`npm run check` 快检，`npm run check:full` 完整检查。

**[⬇️ 下载 macOS 版（Apple Silicon）](https://github.com/livoko/markdown-editor/releases/latest/download/Markdown-Editor-macos-arm64.zip)** · **[⬇️ 下载 Windows 版（64 位）](https://github.com/livoko/markdown-editor/releases/latest/download/Markdown-Editor-windows-x64-setup.exe)**

![阅读模式：左侧最近文件、中间大纲导航、右侧渲染预览](docs/screenshot-read.png)

<details>
<summary>编辑模式（语法高亮）</summary>

![编辑模式：CodeMirror 语法高亮](docs/screenshot-edit.png)

</details>

## 功能

- **阅读 / 编辑**　`⌘E` 跟随正文切换，默认阅读。本机记忆最近 50 份文档的阅读位置。
- **阅读字号**　− / + 调一档，Aa 直选或重置。13、14、15.5（默认）、17.5、20px，全局记忆，仅阅读生效。
- **宽表格**　表内横向滚动，悬停或键盘聚焦可复制单表到 Excel。
- **GFM 渲染**　另支持 `$公式$`、脚注、`> [!NOTE]` 提示框，mermaid 图随正文字号，可放大、复制，代码块可复制
- **语法高亮编辑器**（CodeMirror 6），撤销、查找
- **工具栏**　「更多」可另存、导出、复制路径和查看快捷键。单击文件名定位，右键复制路径。
- **最近打开**　保留 10 条。「管理」可独立置顶或清空最近。移除和清空可撤销，不删文件。
- **阅读布局**　「Aa → 阅读布局」切换经典三栏或紧凑审阅。紧凑时大纲横排在正文上方，适合宽表格。`readingLayout` 记忆布局。文首唯一一级标题从大纲省略，多个一级标题保留，当前章节用蓝字标识。
- **栏宽**　拖动最近文件或大纲右侧的分隔线，正文使用剩余空间。阅读和编辑共用本机设置，缩小窗口只临时限宽。双击分隔线恢复单栏，「更多 → 恢复默认栏宽」恢复两栏。分隔线获得焦点后可用 ← / → 调节，Home 还原，拖动时 Esc 取消。
- **文档信息**　文首 YAML（`---` 开始，`---` 或 `...` 闭合）分行显示，可折叠，不进大纲，保留原文。
- **文件关联**　双击失败可用 `⌘O`（Windows 用 `Ctrl+O`）。最后一次选择优先，未保存时可保存、放弃或取消。
- **文档链接**　同窗打开 `../说明.md#安装`，底部或鼠标侧键可进退，另开文件重置。右键大纲复制本文或同目录章节链接。
- **导出 HTML / PDF**（HTML 为自带样式的独立文件；PDF 走系统打印）
- **主题配色**　「更多」选中性灰、原生蓝白、暖纸或深色，默认跟随系统。偏好独立记忆。
- 新建文档自动保存和命名，打开已有文档手动保存，支持另存为、未保存提醒与历史版本恢复
- 粘贴图片到文档旁的 `assets/`，支持快速切换文档、查找替换、中英文界面和字数统计

## 快捷键

Windows 除另注外将 ⌘ 换为 Ctrl、⇧ 换为 Shift。

| 快捷键 | 功能 |
| --- | --- |
| `⌘N` | 新建 |
| `⌘O` | 打开 |
| `⌘S` | 保存 |
| `⌘⇧S` | 另存为 |
| `⌘P` | 快速切换文件，输入 @ 搜标题（或 `⌘⇧O`） |
| `⌘B` / `⌘I` | 编辑时切换加粗 / 斜体 |
| `⌘[` / `⌘]` | 返回 / 前进（Windows 用 Alt+← / Alt+→） |
| `⌘F` | 查找；阅读模式只查找不替换 |
| `⌘E` | 阅读 / 编辑 切换 |
| `⌘\` | 收起 / 展开侧边栏 |

## 技术栈

- **框架**：Tauri 2（Rust 壳 + 系统 WebView）
- **前端**：TypeScript + Vite（无框架）
- **编辑器**：CodeMirror 6
- **渲染**：markdown-it + highlight.js + task-lists、footnote、texmath，KaTeX 与 mermaid 按需加载

## 开发

建议使用 Node.js 22.20+ 或 24.12+、稳定版 Rust 及对应平台的 Tauri 2 构建环境。浏览器测试需要 WebKit 和 Chromium。在 macOS 上已安装 Google Chrome 时，优先用它运行 Chromium 测试。

```bash
npm ci             # 按锁文件安装依赖
npx playwright install chromium webkit  # 首次准备测试浏览器
npm run check      # 文档、代码规模、重复定义、TypeScript
npm test           # 两种浏览器，使用本机 14320 端口
npm run test:rust  # Rust 单元测试
npm run check:full # 快检、Vite 构建、Rust、浏览器
npm run tauri dev  # 本地开发（编译 Rust + 起前端）
npm run tauri build -- --bundles app  # 打包 .app
```

macOS 打包产物在 `src-tauri/target/release/bundle/macos/`；Windows 安装包由 GitHub Actions 自动打包（`.github/workflows/windows.yml`）。

推送分支会触发 Windows 构建。推送 `v*` 标签还会上传安装包，可能覆盖同名附件。发布前核对 package.json、Cargo.toml、tauri.conf.json 和锁文件的版本，并分别验证两端安装包。构建通过不能证明已经发布。

## 数据流与维护约定

- [前端](src/main.ts) 用 CodeMirror 保存当前编辑状态。阅读模式从当前文本重新渲染，大纲由标题生成。禁用 Markdown 原始 HTML，避免文档直接注入页面。切换文件重建编辑状态，防止撤销回到上一份文档。
- [阅读排版](src/reading.ts) 和 [阅读样式](src/reading.css) 只作用于预览。字号存储键为 `readingSizeLevel`。仅阅读视图的表格单元格把无属性的 `<br>` 识别为换行。复制、HTML 导出和 PDF 打印沿用各自的排版。
- [原生层](src-tauri/src/lib.rs) 在当前、最近或文稿目录新建。停输约 600ms 自动保存并按标题或首行改名，重名加后缀。另存转手动保存。[写入保护](src-tauri/src/save_guard.rs) 在保存、自动改名前核对原文，经临时文件整体替换，沿用原换行。切回窗口即核对：未改则载入新版，有改稿即提示，可[对照](src/conflict.ts)后另存或放弃。
- [读写入口](src-tauri/src/commands.rs)都在后台线程，磁盘不响应时窗口仍可用，新增命令照此写。同一配置由[页面排队](src/disk.ts)写入。页面或保存卡住时可强制关闭。配置目录的 `runtime.log` 只记时间、操作和耗时。
- `guardUnsaved` 负责切换和关闭时的保存确认。创建文件失败时，无路径内容尝试暂存草稿。草稿不能替代普通文件的手动保存。移动文件后，macOS 可用书签和 Spotlight 辅助找回，其他平台需要手动定位。
- 应用配置目录存放 `recent.json`（最多 10 个路径）、`bookmarks.json`、`draft.json` 和 `history/`。这些文件可能含原文和私人路径。不要把应用配置复制进仓库。
- [历史版本](src/history.ts) 只恢复当前选中且已预览的版本。备份失败或切换文件会中止恢复。恢复后可在编辑模式撤销。
- Markdown 快照按路径分组，自动保存通常间隔至少 5 分钟，每个文件最多保留 50 份。手动保存不限时，空白和重复跳过。快照失败不影响主文件。
- 图片跟随同级 `assets/`。WebView 本机保存语言和侧栏。[置顶与阅读位置](src-tauri/src/library_store.rs)存于配置目录 `pinned.json`、`positions.json`，旧数据自动迁移。移除或清空最近时清对应位置。

## 验证与桌面验收

[检查脚本](scripts/check.mjs) 限每份 README 10 KiB、每行 500 字符、新代码文件 400 行。另查大文件、重名函数和改动量。交接快照仅本机保留，见 [AGENTS.md](AGENTS.md)。

[浏览器测试](tests/files.spec.mjs) 操作真实页面，在 [Tauri 边界](tests/desktop.mjs) 模拟对话框和内存文件。Rust 测试只用临时目录。发布或修改原生交互时，在 macOS 和 Windows 用隔离账户及临时样本补测以下流程。

| 场景 | 应看到的结果 |
| --- | --- |
| 双击打开，修改后取消关窗，再保存重开 | 首次进入阅读模式，取消保留输入，重开内容一致 |
| [切换文件](tests/opening.spec.mjs) | 慢请求不覆盖新选择，保存失败不切换，启动和双击故障有提示 |
| 新建同名文件、修改标题、另存为 | 原文件不被替换，路径与最近列表一致，另存到新路径后手动保存 |
| 模拟不可写目录，取消离开后重试 | 显示失败，未保存内容保留，成功后状态恢复 |
| [历史版本回归](tests/history.spec.mjs) | 快速切换版本后预览与恢复一致，读取失败可重试，取消后正文不变，恢复可撤销 |
| 粘贴同名图片 | 两张图片都能找到，原图不变 |
| [工具栏回归](tests/toolbar.spec.mjs) | 收起侧栏仍可新建和打开，窄窗保存失败可见，复制失败不显示成功，保存时继续输入仍标记未保存 |
| [顶部与标题回归](tests/header.spec.mjs) | 文件名与操作同排，文首元数据不变成章节。另在 Windows 11 检查原生标题栏与工具栏同灰、明暗切换和高对比度回退 |
| [主题](tests/theme.spec.mjs)与[文档信息](tests/metadata.spec.mjs) | 配色重开保留，跟随系统可恢复。长链接不撑宽大纲，信息可折叠，切换文件不残留旧字段 |
| [工作区回归](tests/workspace.spec.mjs) | 大纲与正文同步，布局跨重启保留，清空和单条移除可撤销，当前文档不受影响 |
| [栏宽回归](tests/widths.spec.mjs) | 拖动后退出重开保留宽度，窄窗可读，双击和菜单分别恢复单栏和全部默认宽度 |
| [阅读回归](tests/reading.spec.mjs) | 5 档字号可调，回到编辑模式源文不变，长说明列不逐字堆叠，窄窗口仅表格横向滚动 |
| 中英文、明暗主题、HTML 与 PDF | 按键提示符合平台，导出内容和打印预览可读 |

## 许可

MIT
