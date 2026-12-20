import { initPins, readingProgress, sourceLines } from "./library";
import { initTools, tableActions, toggleFormat } from "./editorTools";
import { conflictChoice, conflictText, detectEol, isConflict, readDisk, withEol, writeDocument } from "./saveGuard";
import { openQuickSwitch } from "./quickSwitch";
import { showHistoryDialog, type SnapshotInfo } from "./history";
import { copyDocument } from "./clipboard";
import { initThemePicker, type Palette } from "./theme";
import { chapters, frontMatterLines, initOutline, markChapter, prepareOutline } from "./outline";
import "./workspace.css";
import { initPaneWidths } from "./paneWidths";
import { initReadingSize, formatTables, enableTableBreaks } from "./reading";
import { EditorView, basicSetup } from "codemirror";
import { EditorState, Compartment, Prec } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { oneDark } from "@codemirror/theme-one-dark";
import {
  search,
  SearchQuery,
  setSearchQuery,
  findNext,
  findPrevious,
  replaceNext,
  replaceAll,
} from "@codemirror/search";

import MarkdownIt from "markdown-it";
import taskLists from "markdown-it-task-lists";
import hljs from "highlight.js";
import { enableExtras, renderExtras, staticExtras, EXTRAS_EXPORT_CSS } from "./extras";
import { initReadFind } from "./readFind";
import githubLight from "highlight.js/styles/github.css?inline";
import githubDark from "highlight.js/styles/github-dark.css?inline";

import { invoke } from "@tauri-apps/api/core";
import { open, save, message } from "@tauri-apps/plugin-dialog";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { fileRequests, startFileDelivery, type OpenRequest } from "./fileOpen";
import { documentTarget, jumpToFragment, renderReading } from "./documentLinks";
import { initLinkNavigation } from "./linkNavigation";
import { getCurrentWebview } from "@tauri-apps/api/webview";

// ---------- 应用状态 ----------
let historySession: AbortController | undefined;
let currentFilePath: string | null = null; // 当前文件绝对路径，null = 未保存的新文件
let diskText = ""; // 读入或成功写入时的原文，包括 CRLF，供原生端核对
let diskEol = "\n"; // 当前文件原来的换行，保存时沿用
let isDirty = false; // 是否有未保存的修改
let loadingContent = false; // 程序化写入内容时置 true，避免误判为"用户修改"
let mode: "edit" | "read" = "edit";
let untitledSeq = 1; // 未命名文档序号："未命名 1"、"未命名 2"…
let lastDir: string | null = null; // 最近一次打开/保存的文件所在目录，新建文件默认放这里
// 当前文件是"新建"出来的：打字自动保存；autoRename 为 true 时还会按标题/首行自动改文件名
let isAutoFile = false;
let autoRename = false;
let lastAutoStem: string | null = null; // 上次按内容算出的文件名（不含 .md），没变就不重复改名

const RECENT_MAX = 10;
let recent: string[] = []; // 最近打开的文件路径列表（最新在前）
const missing = new Set<string>(); // 最近列表里已找不到的路径（变灰显示，不自动删除）

// ---------- 国际化 ----------
type Lang = "zh" | "en";
const I18N = {
  zh: {
    new: "新建文档",
    open: "打开文件",
    save: "保存",
    recentTitle: "最近打开",
    manage: "管理", done: "完成", clearAll: "清空最近打开记录", clearAction: "清空记录",
    clearPrompt: "将从列表移除全部 {n} 条记录。不会删除本地文件，当前文档仍然打开。",
    clearError: "未能确认清空操作，记录已保留。请重试。",
    clearTip: "仅清除最近打开记录，不会删除文件",
    collapse: "收起最近文件",
    expand: "展开最近文件",
    edit: "编辑",
    read: "阅读",
    editMode: "编辑模式",
    readMode: "阅读模式",
    outline: "大纲",
    untitled: "未命名",
    emptyRecent: "暂无记录。点左上角的文件夹打开文档。",
    removeRecent: "从列表移除，保留文件",
    appName: "Markdown 编辑器",
    unsavedTitle: "未保存的修改",
    unsavedPrompt: "“{name}”有未保存的修改，要先保存吗？",
    unsavedHint: "不保存的话，这些修改会丢失。",
    btnSave: "保存",
    btnDontSave: "不保存",
    btnCancel: "取消",
    unsavedTag: "未保存",
    missingTag: "找不到",
    missingTitle: "找不到文件",
    missingPrompt: "“{name}”已不在原来的位置，也没有搜到同名文件。\n\n原位置：{dir}",
    btnRelocate: "重新定位…",
    btnRemoveRecent: "从列表移除",
    pickTitle: "找到 {n} 个同名文件，选择要打开的一个",
    pickOneTitle: "搜到一个同名文件，请确认是不是原来那个",
    dirtyKeepTitle: "当前修改还没保存",
    dirtyKeepPrompt: "列表已改为指向找到的文件，但它不一定是原来那个，所以编辑器里的内容不会写进去。\n\n请先用「另存为」把当前内容存到别处。",
    foundMoved: "文件已移动，已在新位置找到：{dir}",
    searching: "正在查找文件…",
    saveAs: "另存为…",
    draftTitle: "恢复草稿",
    draftPrompt: "发现上次没有保存的草稿“{name}”（{time}），要恢复吗？",
    btnRestore: "恢复",
    btnDiscard: "丢弃",
    errorTitle: "错误",
    openFail: "打开文件失败：",
    listenerFail: "暂时无法接收双击打开的文件。请用 ⌘O 打开，或保存后重启应用。",
    startupFail: "无法获取启动时选择的文件。请用 ⌘O 重新打开。",
    pickerFail: "文件选择窗口未能打开。请重试，或将文件拖入编辑器。",
    keptChanges: "已保留刚才的修改。请保存后再打开文件。",
    saveFail: "保存文件失败：",
    createFail: "新建文件失败：",
    mdFilter: "Markdown",
    switchTo: "界面语言：切到英文 / Switch to English",
    langLabel: "EN",
    findPlaceholder: "查找",
    replacePlaceholder: "替换",
    findPrev: "上一个",
    findNext: "下一个",
    findClose: "关闭",
    replaceOne: "替换",
    replaceAll: "全部替换",
    optCase: "区分大小写",
    optWord: "全字匹配",
    optRegex: "正则表达式",
    noResults: "无结果",
    exportLabel: "更多",
    exportHtml: "导出 HTML",
    exportPdf: "导出 PDF",
    copyAll: "复制全文",
    history: "历史版本…",
    historyTitle: "历史版本",
    historyNone: "这个文件还没有历史版本。保存过之后才会有。",
    historyRestore: "恢复此版本",
    historyRestored: "已恢复到 {time} 的版本，在编辑模式按 ⌘Z 可撤销",
    historyHint: "恢复前会先备份当前内容",
    historyLoading: "正在读取版本…",
    historyListFailed: "无法读取历史版本列表，请检查文件权限后重试",
    historyReadFailed: "无法读取此版本，请重试或选择其他版本。",
    historySaving: "正在备份当前内容…",
    historyBackupFailed: "无法备份当前内容，未恢复。请检查磁盘空间和写入权限后重试。",
    statChars: "{n} 字",
    statMinutes: "约 {m} 分钟读完",
    statSelected: "已选 {n} 字",
    imgNeedSave: "请先保存文档，再插入图片",
    imgFail: "图片保存失败：",
    imgInserted: "已插入 {n} 张图片，存放在 assets 文件夹",
    dropOnlyImages: "只能拖入图片，其他文件已忽略",
    quickPlaceholder: "输入文件名查找…（↑↓ 选择，回车打开）",
    quickEmpty: "没有匹配的文件",
    copied: "已复制全文",
    copyFailed: "复制失败，请检查剪贴板权限后重试",
    // 保存状态（标题旁）
    statusAuto: "已自动保存",
    statusSaving: "保存中…",
    statusUnsaved: "未保存",
    statusSaved: "已保存",
    statusFailed: "保存失败",
    statusOpening: "正在打开…",
    statusAutoTip: "新建的文件会自动保存，不用按 ⌘S",
    statusLastSaved: "最后保存：{time}",
    statusManualTip: "这个文件要按 ⌘S 保存",
    statusFailTip: "自动保存失败，点击查看原因并处理",
    autoSaveFailToast: "最近的修改尚未保存。请重试或另存为。",
    btnView: "查看",
    btnRetry: "重试",
    autoSaveFailPrompt: "“{name}”的修改没能写进文件。",
    autoSaveLeavePrompt: "“{name}”自动保存失败，最近的修改还没写进文件。",
    autoSaveLeaveHint: "可以另存到别的文件夹；选「不保存」会丢掉这些修改。",
    // 文件位置
    newFileAt: "新文件存在「{dir}」文件夹，写下标题后会自动改名",
    reveal: "在 Finder 中显示",
    filenameTip: "{path}\n点击在 Finder 中显示",
    // 导出
    exportedHtml: "已导出「{name}」",
    pdfHintMac: "在打印窗口左下角点「PDF」→「存储为 PDF」",
    pdfHintWin: "打印机选「Microsoft Print to PDF」，再点「打印」",
    // 最近列表撤销
    undo: "撤销",
    clearedRecent: "已清空 {n} 条最近记录（文件本身没删）",
    removedRecent: "已从列表移除「{name}」（文件本身没删）",
    // 空状态、加载
    readEmpty: "还没有内容",
    readEmptyAction: "去编辑 (⌘E)",
    imgMissing: "找不到图片：{src}",
    quickScanning: "正在查找文件夹里的文档…",
    dropOneMd: "一次只能打开一个文件，已打开「{name}」",
    // 报错说明
    errPerm: "没有权限读写这个位置。",
    errNotFound: "文件或文件夹不存在，可能已被移动或删除。",
    errEncoding: "这个文件不是 UTF-8 编码的文本，暂时打不开。",
    errDiskFull: "磁盘空间不足。",
    errReadOnly: "这个位置是只读的，不能写入。",
    errUnknown: "出了点问题。",
    hintSave: "可以用「更多 → 另存为」存到别的文件夹。",
    hintOpen: "确认文件还在原处，并且是 Markdown 或纯文本文件。",
    hintCreate: "可以先打开一个文件，新文件会建在它所在的文件夹。",
    errDetail: "详细信息：",
  },
  en: {
    new: "New document",
    open: "Open file",
    save: "Save",
    recentTitle: "Recent",
    manage: "Manage", done: "Done", clearAll: "Clear recent list", clearAction: "Clear list",
    clearPrompt: "Remove all {n} entries from the list? Local files will not be deleted. The current document will stay open.",
    clearError: "Could not confirm. Your recent list is unchanged. Please try again.",
    clearTip: "Clear the recent list without deleting any files",
    collapse: "Hide recent files",
    expand: "Show recent files",
    edit: "Edit",
    read: "Read",
    editMode: "Edit mode",
    readMode: "Reading mode",
    outline: "Outline",
    untitled: "Untitled",
    emptyRecent: "No recent files. Use the folder button to open a document.",
    removeRecent: "Remove from list, keep file",
    appName: "Markdown Editor",
    unsavedTitle: "Unsaved changes",
    unsavedPrompt: "Do you want to save the changes to “{name}”?",
    unsavedHint: "Your changes will be lost if you don't save them.",
    btnSave: "Save",
    btnDontSave: "Don't Save",
    btnCancel: "Cancel",
    unsavedTag: "Unsaved",
    missingTag: "Not found",
    missingTitle: "File not found",
    missingPrompt: "“{name}” is no longer at its original location, and no file with the same name was found.\n\nOriginal location: {dir}",
    btnRelocate: "Locate…",
    btnRemoveRecent: "Remove from list",
    pickTitle: "Found {n} files with this name. Choose one to open",
    pickOneTitle: "Found one file with this name. Confirm it is the original",
    dirtyKeepTitle: "You have unsaved changes",
    dirtyKeepPrompt: "The list now points to the file that was found, but it may not be the original, so your edits will not be written into it.\n\nUse Save As to keep your current text somewhere else first.",
    foundMoved: "File was moved. Found it at: {dir}",
    searching: "Looking for the file…",
    saveAs: "Save As…",
    draftTitle: "Restore draft",
    draftPrompt: "An unsaved draft “{name}” from {time} was found. Restore it?",
    btnRestore: "Restore",
    btnDiscard: "Discard",
    errorTitle: "Error",
    openFail: "Failed to open file: ",
    listenerFail: "Double-click opening is unavailable. Use ⌘O or save and restart the app.",
    startupFail: "Could not get the startup file. Use ⌘O to open it again.",
    pickerFail: "The file picker could not open. Try again or drag the file into the editor.",
    keptChanges: "Your latest edits were kept. Save them before reopening the file.",
    saveFail: "Failed to save file: ",
    createFail: "Failed to create file: ",
    mdFilter: "Markdown",
    switchTo: "Interface language: switch to Chinese / 切换为中文",
    langLabel: "中",
    findPlaceholder: "Find",
    replacePlaceholder: "Replace",
    findPrev: "Previous",
    findNext: "Next",
    findClose: "Close",
    replaceOne: "Replace",
    replaceAll: "Replace all",
    optCase: "Match case",
    optWord: "Whole word",
    optRegex: "Regular expression",
    noResults: "No results",
    exportLabel: "More",
    exportHtml: "Export HTML",
    exportPdf: "Export PDF",
    copyAll: "Copy all",
    history: "Version History…",
    historyTitle: "Version History",
    historyNone: "No history for this file yet. Versions are kept after you save.",
    historyRestore: "Restore this version",
    historyRestored: "Restored the version from {time}. Press ⌘Z in edit mode to undo.",
    historyHint: "Current content is backed up before restoring.",
    historyLoading: "Loading version…",
    historyListFailed: "Could not load version history. Check file permissions and retry.",
    historyReadFailed: "Could not read this version. Retry or select another version.",
    historySaving: "Backing up current content…",
    historyBackupFailed: "Could not back up this document. Nothing was restored. Check disk space and permissions, then retry.",
    statChars: "{n} words",
    statMinutes: "~{m} min read",
    statSelected: "{n} selected",
    imgNeedSave: "Save the document before inserting images",
    imgFail: "Failed to save image: ",
    imgInserted: "Inserted {n} image(s) into the assets folder",
    dropOnlyImages: "Only images can be dropped; other files were ignored",
    quickPlaceholder: "Type a file name… (↑↓ to select, Enter to open)",
    quickEmpty: "No matching files",
    copied: "Copied",
    copyFailed: "Copy failed. Check clipboard access and try again.",
    statusAuto: "Saved automatically",
    statusSaving: "Saving…",
    statusUnsaved: "Unsaved",
    statusSaved: "Saved",
    statusFailed: "Save failed",
    statusOpening: "Opening…",
    statusAutoTip: "New files save automatically — no need to press ⌘S",
    statusLastSaved: "Last saved: {time}",
    statusManualTip: "Press ⌘S to save this file",
    statusFailTip: "Autosave failed. Click to see why and fix it",
    autoSaveFailToast: "Changes not saved. Retry or save as a new file.",
    btnView: "View",
    btnRetry: "Retry",
    autoSaveFailPrompt: "Changes to “{name}” could not be written to the file.",
    autoSaveLeavePrompt: "Autosave of “{name}” failed; recent changes are not in the file yet.",
    autoSaveLeaveHint: "You can save it to another folder. “Don't Save” discards these changes.",
    newFileAt: "New file saved in the “{dir}” folder. It renames itself after your title",
    reveal: "Show in Finder",
    filenameTip: "{path}\nClick to show in Finder",
    exportedHtml: "Exported “{name}”",
    pdfHintMac: "In the print dialog, click “PDF” (bottom left) → “Save as PDF”",
    pdfHintWin: "Choose “Microsoft Print to PDF” as the printer, then click Print",
    undo: "Undo",
    clearedRecent: "Cleared {n} recent item(s). The files were not deleted",
    removedRecent: "Removed “{name}” from the list. The file was not deleted",
    readEmpty: "Nothing here yet",
    readEmptyAction: "Start editing (⌘E)",
    imgMissing: "Image not found: {src}",
    quickScanning: "Looking for documents in this folder…",
    dropOneMd: "Only one file can be opened at a time. Opened “{name}”",
    errPerm: "No permission to read or write this location.",
    errNotFound: "The file or folder doesn't exist. It may have been moved or deleted.",
    errEncoding: "This file isn't UTF-8 text, so it can't be opened yet.",
    errDiskFull: "The disk is full.",
    errReadOnly: "This location is read-only.",
    errUnknown: "Something went wrong.",
    hintSave: "Try More → Save As to save it to another folder.",
    hintOpen: "Check that the file still exists and is a Markdown or plain-text file.",
    hintCreate: "Open a file first; new files are created in its folder.",
    errDetail: "Details: ",
  },
} as const;

function detectLang(): Lang {
  try {
    const saved = localStorage.getItem("lang");
    if (saved === "zh" || saved === "en") return saved;
  } catch {
    /* 忽略 */
  }
  return (navigator.language || "en").toLowerCase().startsWith("zh") ? "zh" : "en";
}

let lang: Lang = detectLang();

// ---------- 平台差异 ----------
const PLATFORM = (navigator.platform || navigator.userAgent || "").toLowerCase();
const IS_MAC = PLATFORM.includes("mac");
// 快捷键文案：macOS 用 ⌘ / ⌘⇧，Windows 等显示为 Ctrl+ / Ctrl+Shift+
function keyLabel(text: string): string {
  return IS_MAC ? text : text.replace(/⌘⇧/g, "Ctrl+Shift+").replace(/⌘/g, "Ctrl+");
}
// 快捷键之外，Windows 上把"Finder"换成资源管理器
function platformText(text: string, explorer: string): string {
  return IS_MAC ? text : keyLabel(text).replace(/Finder/g, explorer);
}
export type Strings = { [K in keyof (typeof I18N)["zh"]]: string };
const I18N_PLATFORM: Record<Lang, Strings> = {
  zh: Object.fromEntries(Object.entries(I18N.zh).map(([k, v]) => [k, platformText(v, "资源管理器")])) as Strings,
  en: Object.fromEntries(Object.entries(I18N.en).map(([k, v]) => [k, platformText(v, "File Explorer")])) as Strings,
};
const t = () => I18N_PLATFORM[lang];

// ---------- Markdown 渲染器 ----------
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const md = new MarkdownIt({
  html: false, // 出于安全，禁用原始 HTML
  linkify: true,
  typographer: true,
  highlight(str: string, lang: string): string {
    if (lang && hljs.getLanguage(lang)) {
      try {
        return (
          '<pre class="hljs"><code>' +
          hljs.highlight(str, { language: lang }).value +
          "</code></pre>"
        );
      } catch {
        /* 回退到转义 */
      }
    }
    return '<pre class="hljs"><code>' + escapeHtml(str) + "</code></pre>";
  },
}).use(taskLists, { label: true }).use(enableTableBreaks).use(enableExtras).use(sourceLines);

// ---------- CodeMirror 编辑器 ----------
const themeCompartment = new Compartment();

const editorParent = document.getElementById("editor")!;
const readViewEl = document.getElementById("read-view")!;
const editViewEl = document.getElementById("edit-view")!;
const editOutlineEl = document.getElementById("edit-outline")!;
const statusWordsEl = document.getElementById("stat-words")!;
const statusSelEl = document.getElementById("stat-sel")!;
const previewEl = document.getElementById("preview")!;
const outlineEl = document.getElementById("outline")!;
const recentListEl = document.getElementById("recent-list")!;
const recentClearBtn = document.getElementById("recent-clear")!;
const appEl = document.querySelector<HTMLElement>(".app")!;
const sidebarToggle = document.getElementById("sidebar-toggle")!;
const saveBtn = document.getElementById("btn-save")!;
const langToggle = document.getElementById("lang-toggle")!;
const sidebarTitle = document.getElementById("sidebar-title")!;
const findPopup = document.getElementById("find-popup")!;
const findInput = document.getElementById("find-input") as HTMLInputElement;
const replaceInput = document.getElementById("replace-input") as HTMLInputElement;
const findCountEl = document.getElementById("find-count")!;
const optCaseBtn = document.getElementById("opt-case")!;
const optWordBtn = document.getElementById("opt-word")!;
const optRegexBtn = document.getElementById("opt-regex")!;
const exportBtn = document.getElementById("btn-export")!;
const exportMenu = document.getElementById("export-menu")!;
const printArea = document.getElementById("print-area")!;
const copyBtn = document.getElementById("btn-copy")!;

// 安全获取当前窗口：非 Tauri 环境（浏览器预览）下 getCurrentWindow() 会同步抛错
let appWindow: ReturnType<typeof getCurrentWindow> | null = null;
try {
  appWindow = getCurrentWindow();
} catch {
  appWindow = null;
}

const editorExtensions = [
      basicSetup,
      markdown({ codeLanguages: languages }),
      EditorView.lineWrapping,
      search(), // 提供搜索状态与匹配高亮（UI 用自定义右上角弹窗，见 find-popup）
      // 拦截 ⌘F：打开自定义弹窗，而不是 CodeMirror 自带的丑面板（高优先级压过默认）
      Prec.highest(
        keymap.of([
          { key: "Mod-b", run: view => toggleFormat(view, "**") },
          { key: "Mod-i", run: view => toggleFormat(view, "*") },
          {
            key: "Mod-f",
            run: () => {
              openFind();
              return true;
            },
          },
        ])
      ),
      themeCompartment.of([]), // 主题由 applyTheme 动态注入
      // 粘贴图片：存到文档旁 assets/ 并插入链接
      EditorView.domEventHandlers({
        paste: (e) => handlePasteImages(e),
      }),
      // 编辑模式大纲与底部字数：内容变了重建，光标/选区变了更新
      EditorView.updateListener.of((update) => {
        if (update.docChanged) scheduleDocMeta();
        else if (update.selectionSet) updateStats();
      }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !loadingContent) {
          setDirty(true);
        }
      }),
      // 让 ⌘S 在编辑器聚焦时也能触发保存
      keymap.of([
        {
          key: "Shift-Mod-s",
          run: () => {
            saveFileAs();
            return true;
          },
        },
        {
          key: "Mod-s",
          run: () => {
            saveFile();
            return true;
          },
        },
      ]),
];

const editor = new EditorView({
  parent: editorParent,
  state: EditorState.create({ doc: "", extensions: editorExtensions }),
});
let isDarkTheme = false;

// ---------- 内容读写 ----------
function getContent(): string {
  return editor.state.doc.toString();
}

function setContent(text: string) {
  for (const nav of [outlineEl, editOutlineEl]) {
    nav.querySelector(".document-info")?.remove();
    nav.scrollTop = nav.scrollLeft = 0;
  }
  historySession?.abort(); // 换文档或重新载入时丢弃旧文档的历史请求
  loadingContent = true;
  // 换成全新的 EditorState：撤销历史一并清空，避免 ⌘Z 退回到上一个文件的内容
  editor.setState(EditorState.create({ doc: text, extensions: editorExtensions }));
  editor.dispatch({ effects: themeCompartment.reconfigure(isDarkTheme ? oneDark : []) });
  if (!findPopup.classList.contains("hidden")) syncQuery(); // 查找弹窗开着时，在新内容里重新匹配
  loadingContent = false;
  scheduleDocMeta(0);
}

// ---------- 脏标记 ----------
function setDirty(dirty: boolean) {
  isDirty = dirty;
  // 保存按钮随未保存状态点亮；从没存过的新文档也算未保存
  saveBtn.classList.toggle("is-dirty", dirty || !currentFilePath);
  updateWindowTitle();
  if (!dirty || loadingContent) return;
  if (isAutoFile) scheduleAutoSave();
  else if (!currentFilePath) materializeUntitled();
}

// 正文里第一个标题（只看前 100 行），用来给未命名文档起名
function firstHeading(): string | null {
  const doc = editor.state.doc;
  const max = Math.min(doc.lines, 100);
  for (let i = 1; i <= max; i++) {
    const m = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(doc.line(i).text);
    if (m) {
      const text = m[1].replace(/[*_`~]|!?\[([^\]]*)\]\([^)]*\)/g, (_, link) => link ?? "").trim();
      if (text) return text;
    }
  }
  return null;
}

function todayStamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

// 什么都没写时的默认名：未命名_20261130
function untitledName(): string {
  return `${t().untitled}_${todayStamp()}`;
}

// 第一行非空文字的前 20 个字（去掉 #、>、-、1. 、[ ] 等 Markdown 标记）
function firstLineSnippet(): string | null {
  const doc = editor.state.doc;
  const max = Math.min(doc.lines, 100);
  for (let i = 1; i <= max; i++) {
    const text = doc
      .line(i)
      .text.replace(/^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)*/, "")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[*_`~<>]/g, "")
      .trim();
    if (text) return Array.from(text).slice(0, 20).join("").trim();
  }
  return null;
}

// 按内容起的文件名（不含 .md）：有标题用标题，否则用首行前几个字，都没有用"未命名_日期"
function contentStem(): string {
  const raw = firstHeading() ?? firstLineSnippet();
  const clean = (raw ?? "").replace(/[\/\\:*?"<>|\n\r\t]/g, "-").replace(/^\.+/, "").trim();
  return Array.from(clean).slice(0, 60).join("").trim() || untitledName();
}

function fileDisplayName(): string {
  if (currentFilePath) return baseName(currentFilePath);
  return contentStem();
}

// 保存对话框里的默认文件名：去掉文件名里不能用的字符，过长截断
function suggestedFileName(): string {
  return `${contentStem()}.md`;
}

// 路径分隔符：macOS 是 /，Windows 是 \（两种都认）
function lastSep(path: string): number {
  return Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
}

function dirOf(path: string): string {
  const i = lastSep(path);
  if (i > 0) {
    const dir = path.slice(0, i);
    return /^[A-Za-z]:$/.test(dir) ? dir + "\\" : dir; // C:\a.md 的目录是 C:\（单写 C: 指当前目录）
  }
  return i === 0 ? path[0] : path;
}

// 拼路径：沿用目录本身的分隔符
function joinPath(dir: string, name: string): string {
  const sep = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
  return dir.endsWith(sep) ? dir + name : dir + sep + name;
}

// ---------- 保存状态（标题旁的小字） ----------
const filenameEl = document.getElementById("filename")!;
const saveStatusEl = document.getElementById("save-status") as HTMLButtonElement;
let saveFailed = false; // 自动保存失败，等用户处理
let lastSaveError = "";
let lastSavedAt = 0; // 最近一次写入成功的时间
let savedFlashUntil = 0; // 手动保存后短暂显示"已保存"
let opening = false;
const requests = fileRequests(value => {
  if (opening === value) return;
  opening = value;
  renderSaveStatus();
});

function clockTime(ts: number): string {
  return new Date(ts).toLocaleTimeString(lang === "zh" ? "zh-CN" : "en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function renderSaveStatus() {
  const s = t();
  let text = "";
  let cls = "";
  let tip = "";
  if (opening) {
    text = s.statusOpening;
  } else if (saveFailed) {
    text = s.statusFailed;
    cls = "fail";
    tip = s.statusFailTip;
  } else if (isAutoFile && currentFilePath) {
    text = isDirty || autoSaving || autoSaveTimer !== undefined ? s.statusSaving : s.statusAuto;
    tip = s.statusAutoTip + (lastSavedAt ? "\n" + s.statusLastSaved.replace("{time}", clockTime(lastSavedAt)) : "");
  } else if (isDirty && currentFilePath) {
    text = s.statusUnsaved;
    cls = "dirty";
    tip = s.statusManualTip;
  } else if (Date.now() < savedFlashUntil) {
    text = s.statusSaved;
    cls = "ok";
  }
  saveStatusEl.textContent = text;
  saveStatusEl.className = "save-status" + (cls ? " " + cls : "") + (text ? "" : " hidden");
  saveStatusEl.title = tip;
  saveStatusEl.dataset.action = s.btnView;
  saveStatusEl.tabIndex = saveFailed ? 0 : -1;
  // 有路径时点文件名可在 Finder 中定位
  filenameEl.classList.toggle("has-path", !!currentFilePath);
  filenameEl.title = currentFilePath ? s.filenameTip.replace("{path}", currentFilePath) : "";
}

// 自动保存失败：说明原因，给「重试 / 另存为」
async function resolveConflict() {
  const path = currentFilePath;
  if (!path) return;
  const doc = editor.state.doc;
  const answer = await conflictChoice(path, getContent());
  if (currentFilePath !== path || editor.state.doc !== doc) return;
  if (answer === "copy") await saveFileAs();
  if (answer === "reload") await loadPath(path, requests.begin(), true, undefined, true);
}

async function showSaveFailDialog() {
  if (isConflict(lastSaveError)) return resolveConflict();
  const s = t();
  const res = await message(errorText("save", lastSaveError, s.autoSaveFailPrompt.replace("{name}", fileDisplayName())), {
    title: s.statusFailed,
    kind: "error",
    buttons: { yes: s.btnRetry, no: s.saveAs, cancel: s.btnCancel },
  });
  if (res === s.btnRetry || res === "Yes") await flushAutoSave();
  else if (res === s.saveAs || res === "No") await saveFileAs();
}

function flashFilename() {
  filenameEl.classList.remove("flash");
  void filenameEl.offsetWidth;
  filenameEl.classList.add("flash");
}

function updateWindowTitle() {
  const name = fileDisplayName();
  filenameEl.textContent = name;
  renderSaveStatus();
  const title = `${isDirty ? "• " : ""}${name} — ${t().appName}`;
  document.title = title;
  appWindow?.setTitle(title).catch(() => {});
  // 侧边栏里的未命名条目跟着标题实时改名
  const draftName = recentListEl.querySelector(".recent-item.draft .recent-name");
  if (draftName) draftName.textContent = name;
}

// ---------- 阅读预览 ----------
const pins = initPins(message => showToast(message), () => {
  recent = recent.filter(p => !pins.has(p));
  renderRecent();
});
const progress = readingProgress(previewEl, editor, () => currentFilePath, () => documentHeader().start);
const buildOutline = initOutline(previewEl, outlineEl);
const navigation = initLinkNavigation(previewEl, IS_MAC, requests.begin,
  (path, request, done) => loadPath(path, request, false, done));
const readingSize = initReadingSize(previewEl, showToast);
const readFind = initReadFind(previewEl, findPopup.parentElement!, () => lang);
function documentHeader() {
  const doc = editor.state.doc;
  const end = frontMatterLines(n => n <= doc.lines ? doc.line(n).text : undefined);
  return { start: 1 + end, metadata: end ? doc.sliceString(doc.line(2).from, doc.line(end - 1).to) : "" };
}
function renderPreview() {
  const doc = editor.state.doc;
  const { start: first, metadata } = documentHeader();
  const text = first > doc.lines ? "" : doc.sliceString(doc.line(first).from);
  if (!text.trim()) {
    // 空文档：别留一片白，给出下一步
    const s = t();
    previewEl.innerHTML = "";
    const box = document.createElement("div");
    box.className = "read-empty";
    const p = document.createElement("p");
    p.textContent = metadata ? (lang === "zh" ? "这份文档只有文档信息，还没有正文" : "This document has metadata but no body yet.") : s.readEmpty;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "read-empty-btn";
    btn.textContent = s.readEmptyAction;
    btn.addEventListener("click", () => switchMode("edit"));
    box.append(p, btn);
    previewEl.appendChild(box);
    buildOutline(t().outline, metadata);
    return;
  }
  previewEl.innerHTML = renderReading(md, text, lang);
  formatTables(previewEl);
  tableActions(previewEl);
  buildOutline(t().outline, metadata);
  loadLocalImages(previewEl);
  renderExtras(previewEl, isDarkTheme, lang);
  readFind.refresh();
}

// ---------- 模式切换 ----------
function switchMode(next: "edit" | "read", replacing = false) {
  const sync = !replacing && mode !== next;
  const line = sync ? (mode === "read" ? progress.readLine() : progress.editLine()) : 1;
  if (sync && mode === "read") { navigation.remember(); progress.remember(); }
  mode = next;
  const isRead = next === "read";
  if (isRead) renderPreview();

  readingSize.setVisible(isRead);
  readViewEl.classList.toggle("hidden", !isRead);
  editViewEl.classList.toggle("hidden", isRead);
  if (isRead) findPopup.classList.add("hidden"); // 阅读模式关闭查找弹窗
  else readFind.close();

  // 新显示的面板淡入（重启动画：先移除再强制重排再加）
  const showEl = isRead ? readViewEl : editViewEl;
  showEl.classList.remove("pane-enter");
  void showEl.offsetWidth;
  showEl.classList.add("pane-enter");

  for (const button of document.querySelectorAll(".mode-switch button")) {
    const active = button.id === "mode-" + mode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  }

  if (!isRead) { editor.focus(); scheduleDocMeta(0); }
  if (sync) {
    if (isRead) progress.showPreview(line);
    else progress.showSource(line);
  }
}

function toggleMode() {
  switchMode(mode === "edit" ? "read" : "edit");
}

// ---------- 未保存守卫 ----------
// 返回 true 表示可以继续（已保存或选择不保存），false 表示取消
async function guardUnsaved(current: OpenRequest = () => true): Promise<boolean> {
  // 首次输入时可能还在生成自动保存文件。等路径确定后再选择保存方式。
  if (materializing) await materializing;
  while (autoSaving) await autoSaving;
  if (!current()) return false;
  const s = t();
  const doc = editor.state.doc;
  const unchanged = () => current() && doc === editor.state.doc;
  if (isAutoFile) {
    await flushAutoSave();
    if (!unchanged()) return false;
    if (!isDirty) return true;
    if (isConflict(lastSaveError)) {
      await resolveConflict();
      return current() && !isDirty;
    }
    // 自动保存失败：不能悄悄停住，问用户怎么处理
    const res = await message(
      `${s.autoSaveLeavePrompt.replace("{name}", fileDisplayName())}\n${explainError(lastSaveError) ?? ""}\n\n${s.autoSaveLeaveHint}`,
      { title: s.statusFailed, kind: "warning", buttons: { yes: s.saveAs, no: s.btnDontSave, cancel: s.btnCancel } }
    );
    if (!unchanged()) return false;
    if (res === s.saveAs || res === "Yes") {
      await saveFileAs();
      return !isDirty;
    }
    if (res === s.btnDontSave || res === "No") {
      saveFailed = false;
      return true;
    }
    return false;
  }
  if (!isDirty) return true;
  const result = await message(
    `${s.unsavedPrompt.replace("{name}", fileDisplayName())}\n\n${s.unsavedHint}`,
    {
      title: s.unsavedTitle,
      kind: "warning",
      buttons: { yes: s.btnSave, no: s.btnDontSave, cancel: s.btnCancel },
    }
  );
  if (!unchanged()) return false;
  if (result === s.btnSave || result === "Yes") {
    await saveFile();
    return !isDirty; // 保存对话框被取消或写入失败时，不继续
  }
  if (result === s.btnDontSave || result === "No") {
    if (!currentFilePath) await clearDraft(); // 主动放弃的草稿不再提示恢复
    return unchanged();
  }
  return false;
}

// ---------- 文件操作 ----------
// 新建：直接在上一个文件所在的文件夹里建好"未命名_日期.md"，之后打字自动保存、按标题自动改名
async function newFile() {
  const current = requests.begin();
  // 当前就是刚新建、还没写字的文件：不再重复建，光标放回编辑区即可
  if (isAutoFile && currentFilePath && editor.state.doc.length === 0) {
    switchMode("edit");
    return;
  }
  if (!(await guardUnsaved(current)) || !current()) return;
  const previous = editor.state.doc;
  const hadFile = !!currentFilePath; // 有当前文件时新文件就建在它旁边，位置不言自明
  const dir = defaultDir();
  let path: string;
  try {
    path = await invoke<string>("create_new_file", { dir, stem: untitledName() });
  } catch (e) {
    if (current()) await showError("create", e);
    return;
  }
  if (!current() || previous !== editor.state.doc) {
    if (current()) showToast(t().keptChanges);
    await invoke("remove_if_empty", { path }).catch(() => false);
    return;
  }
  progress.remember();
  void leaveAutoFile(path);
  currentFilePath = path;
  diskText = "";
  diskEol = "\n";
  isAutoFile = true;
  autoRename = true;
  lastAutoStem = untitledName();
  lastDir = dirOf(path);
  lastSavedAt = 0;
  setContent("");
  setDirty(false);
  addRecent(path); // 新文件出现在左侧列表顶部并高亮
  switchMode("edit", true); // 进入编辑模式并把光标放进编辑区
  navigation.clear();
  if (!hadFile) showNewFileLocation(path);
}

// 告诉用户新文件建在哪，可一键在 Finder 中定位
function showNewFileLocation(path: string) {
  let dir = baseName(dirOf(path));
  if (lang === "zh" && dir === "Documents") dir = "文稿"; // 中文系统的 Finder 里显示为"文稿"
  showToast(t().newFileAt.replace("{dir}", dir), { action: revealAction(path) });
}

// 新文件放哪：当前文件所在文件夹 → 上次用过的文件夹 → 最近列表第一个文件的文件夹；都没有时由后端用"文稿"
function defaultDir(): string | null {
  if (currentFilePath) return dirOf(currentFilePath);
  if (lastDir) return lastDir;
  return recent[0] ? dirOf(recent[0]) : null;
}

// 启动时的空白文档开始打字：在默认文件夹里落盘成文件，之后和新建的文件一样自动保存
let materializing: Promise<void> | null = null;
function materializeUntitled() {
  if (currentFilePath) return;
  materializing ??= createUntitled().finally(() => { materializing = null; });
  return materializing;
}

async function createUntitled() {
  try {
    const stem = contentStem();
    const path = await invoke<string>("create_new_file", { dir: defaultDir(), stem });
    currentFilePath = path;
    diskText = "";
    diskEol = "\n";
    isAutoFile = true;
    autoRename = true;
    lastAutoStem = stem;
    lastDir = dirOf(path);
    lastSavedAt = 0;
    addRecent(path);
    clearDraft();
    scheduleAutoSave();
    showNewFileLocation(path);
  } catch {
    scheduleDraftSave(); // 建不了文件（如非 Tauri 环境）就退回草稿暂存
  }
}

// 离开一个新建的文件时：一个字没写就把空文件清掉，免得文件夹里堆满空的"未命名"
async function leaveAutoFile(nextPath: string | null) {
  if (!isAutoFile || !currentFilePath || currentFilePath === nextPath) return;
  cancelAutoSave();
  const old = currentFilePath;
  isAutoFile = false;
  autoRename = false;
  saveFailed = false;
  if (editor.state.doc.length === 0) {
    const removed = await invoke<boolean>("remove_if_empty", { path: old }).catch(() => false);
    if (removed) removeRecent(old);
  }
}

// ---------- 新建文件的自动保存与自动改名 ----------
let autoSaveTimer: number | undefined;
let autoSaving: Promise<void> | null = null;

function cancelAutoSave() {
  if (autoSaveTimer !== undefined) clearTimeout(autoSaveTimer);
  autoSaveTimer = undefined;
}

function scheduleAutoSave() {
  cancelAutoSave();
  autoSaveTimer = window.setTimeout(() => {
    autoSaveTimer = undefined;
    flushAutoSave();
  }, 600);
  renderSaveStatus();
}

async function flushAutoSave(): Promise<void> {
  cancelAutoSave();
  while (autoSaving) await autoSaving; // 等上一次写完，避免两次写入/改名交错
  if (!isAutoFile || !currentFilePath || !isDirty) return;
  autoSaving = (async () => {
    // 1. 内容决定的文件名变了就先改名（只在还没手动命名时）
    if (autoRename) {
      const stem = contentStem();
      if (stem !== lastAutoStem) {
        try {
          const from = currentFilePath!;
          const to = await invoke<string>("rename_file", { from, stem, expected: diskText });
          lastAutoStem = stem;
          if (to !== from) {
            replaceRecentPath(from, to);
            flashFilename();
          }
        } catch {
          /* 改名失败不影响保存，下次再试 */
        }
      }
    }
    // 2. 写入内容；写的过程中又有新输入就保持未保存并再排一次
    const content = getContent();
    try {
      const saved = withEol(content, diskEol);
      await writeDocument(currentFilePath!, saved, diskText, false);
      diskText = saved;
      lastSavedAt = Date.now();
      if (saveFailed) {
        saveFailed = false;
        hideToast(); // 恢复了：收起"自动保存失败"的提示
      }
      if (getContent() === content) setDirty(false);
      else scheduleAutoSave();
    } catch (e) {
      // 不弹窗打断打字：标题旁标红，只在第一次失败时提示一下
      lastSaveError = String(e);
      if (!saveFailed) {
        saveFailed = true;
        showToast(isConflict(e) ? conflictText() : t().autoSaveFailToast, { action: { label: t().btnView, run: showSaveFailDialog } });
      }
    }
  })();
  renderSaveStatus();
  try {
    await autoSaving;
  } finally {
    autoSaving = null;
    renderSaveStatus();
  }
}

async function openFile() {
  const current = requests.begin();
  let selected;
  try {
    selected = await open({
      multiple: false,
      filters: [{ name: t().mdFilter, extensions: ["md", "markdown", "txt"] }],
    });
  } catch {
    if (current()) showToast(t().pickerFail, { duration: 9000 });
    return;
  }
  if (typeof selected === "string" && current()) await loadPath(selected, current);
}

async function loadPath(path: string, current: OpenRequest, keepMode = false, onLink?: (from: string | null) => void, discard = false) {
  if (!current()) return;
  try {
    if (!discard && (!(await guardUnsaved(current)) || !current())) return;
    if (discard) cancelAutoSave();
    const previous = editor.state.doc;
    requests.reading(current);
    const text = await invoke<string>("read_file", { path });
    if (!current()) return;
    requests.finish(current);
    while (autoSaving) await autoSaving;
    if (!current()) return;
    if (previous !== editor.state.doc) {
      // 读取期间可能又有输入。同一路径的旧结果也可能早于最近的保存。
      if (path === currentFilePath) {
        showToast(t().keptChanges);
        return;
      }
      if (!(await guardUnsaved(current)) || !current() || path === currentFilePath) return;
    }
    // 最后一次校验与替换正文之间不让出执行权。只在后台清理已离开的空文件。
    if (!currentFilePath) cancelDraftSave(); // 离开未命名文档：停掉还没落盘的草稿写入
    const from = currentFilePath;
    progress.remember();
    void leaveAutoFile(path);
    currentFilePath = path;
    diskText = text;
    diskEol = detectEol(text);
    if (discard) {
      isAutoFile = autoRename = saveFailed = false;
      hideToast();
    }
    lastDir = dirOf(path);
    setContent(text);
    setDirty(false);
    switchMode(keepMode ? mode : "read", true); // 打开文件默认进入阅读模式；重新读取时保持当前模式
    addRecent(path);
    if (onLink) onLink(from);
    else {
      if (from !== path) navigation.clear();
      if (mode === "read") progress.resume(path);
    }
    return true;
  } catch (e) {
    if (!current()) return;
    // 读取失败不从列表删除；确实不在了才标"找不到"（编码、权限问题不算），之后点它可以再找回
    if ((pins.has(path) || recent.includes(path)) && explainError(String(e)) === t().errNotFound) {
      missing.add(path);
      renderRecent();
    }
    await showError("open", e).catch(() => showToast(t().openFail + " " + t().hintOpen));
  } finally {
    requests.finish(current);
  }
}

async function saveFile() {
  // 自动改名进行中时等它完成，否则会写到改名前的旧路径、多出一份文件
  while (autoSaving) await autoSaving;
  if (!currentFilePath) {
    await saveFileAs();
    return;
  }
  await writePath(currentFilePath);
}

async function saveFileAs() {
  while (autoSaving) await autoSaving; // 同上：等自动改名结束，默认文件名和位置才是最新的
  const dir = currentFilePath ? dirOf(currentFilePath) : lastDir ?? (recent[0] ? dirOf(recent[0]) : null);
  const name = currentFilePath ? baseName(currentFilePath) : suggestedFileName();
  const path = await save({
    defaultPath: dir ? joinPath(dir, name) : name,
    filters: [{ name: t().mdFilter, extensions: ["md", "markdown"] }],
  });
  if (!path) return; // 用户取消
  await writePath(path);
}

// 写入成功后才切换当前文件路径，失败时标题仍显示原来的文件
async function writePath(path: string): Promise<boolean> {
  // 手动保存期间占住自动保存的锁，避免写到一半时自动改名把文件挪走
  while (autoSaving) await autoSaving;
  cancelAutoSave();
  let release!: () => void;
  const contents = getContent();
  const lock = new Promise<void>((r) => (release = r));
  autoSaving = lock;
  let error: unknown = null;
  try {
    const saved = withEol(contents, diskEol);
    if (!await writeDocument(path, saved, path === currentFilePath ? diskText : null)) return false;
    diskText = saved;
  } catch (e) {
    error = e;
  } finally {
    release();
    if (autoSaving === lock) autoSaving = null;
    renderSaveStatus();
  }
  if (error !== null) {
    renderSaveStatus();
    if (isConflict(error) && path === currentFilePath) await resolveConflict();
    else if (isConflict(error)) showToast(conflictText());
    else await showError("save", error);
    return false;
  }
  const wasUntitled = !currentFilePath;
  if (path !== currentFilePath) {
    // 另存为 = 手动命名：不再自动改名、自动保存，按普通文件处理
    cancelAutoSave();
    isAutoFile = false;
    autoRename = false;
  }
  currentFilePath = path;
  lastDir = dirOf(path);
  saveFailed = false;
  lastSavedAt = Date.now();
  // 只确认这次写出的内容，写入期间继续输入的修改仍需保存。
  const changed = getContent() !== contents;
  savedFlashUntil = changed ? 0 : lastSavedAt + 2000;
  setDirty(changed);
  window.setTimeout(renderSaveStatus, 2100);
  addRecent(path);
  if (wasUntitled) clearDraft();
  return true;
}

// ---------- 未命名草稿：自动暂存，防误关/崩溃丢内容 ----------
type Draft = { content: string; seq: number; savedAt: number };
let draftTimer: number | undefined;

function cancelDraftSave() {
  if (draftTimer !== undefined) clearTimeout(draftTimer);
  draftTimer = undefined;
}

function scheduleDraftSave() {
  cancelDraftSave();
  draftTimer = window.setTimeout(() => {
    draftTimer = undefined;
    if (currentFilePath || !isDirty) return;
    const content = getContent();
    if (!content.trim()) {
      clearDraft();
      return;
    }
    const draft: Draft = { content, seq: untitledSeq, savedAt: Date.now() };
    invoke("save_draft", { json: JSON.stringify(draft) }).catch(() => {
      try {
        localStorage.setItem("draft", JSON.stringify(draft));
      } catch {
        /* 忽略 */
      }
    });
  }, 800);
}

async function clearDraft() {
  cancelDraftSave();
  await invoke("clear_draft").catch(() => {});
  try {
    localStorage.removeItem("draft");
  } catch {
    /* 忽略 */
  }
}

async function loadDraft(): Promise<Draft | null> {
  let raw: string | null = null;
  try {
    raw = await invoke<string | null>("load_draft");
  } catch {
    raw = localStorage.getItem("draft"); // 非 Tauri 环境回退
  }
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Draft;
    return typeof d.content === "string" && d.content.trim() ? d : null;
  } catch {
    return null;
  }
}

// 启动时有草稿就询问是否恢复；返回 true 表示已恢复
async function offerDraftRestore(current: OpenRequest): Promise<boolean> {
  const draft = await loadDraft();
  if (!draft || !current() || isDirty || currentFilePath) return false;
  const s = t();
  const firstLine = /^\s{0,3}#{1,6}\s+(.+)$/m.exec(draft.content)?.[1]?.trim();
  const name = firstLine || `${s.untitled} ${draft.seq}`;
  const time = new Date(draft.savedAt).toLocaleString(lang === "zh" ? "zh-CN" : "en-US", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const result = await message(s.draftPrompt.replace("{name}", name).replace("{time}", time), {
    title: s.draftTitle,
    kind: "info",
    buttons: { ok: s.btnRestore, cancel: s.btnDiscard },
  });
  if (!current() || isDirty || currentFilePath) return false;
  if (result === s.btnRestore || result === "Ok") {
    untitledSeq = draft.seq || 1;
    currentFilePath = null;
    setContent(draft.content);
    setDirty(true);
    renderRecent();
    switchMode("edit");
    return true;
  }
  clearDraft();
  return false;
}

// ---------- 最近打开 ----------
async function loadRecent() {
  try {
    recent = await invoke<string[]>("load_recent");
  } catch {
    // 非 Tauri 环境（如浏览器预览）回退到 localStorage，方便调试
    recent = JSON.parse(localStorage.getItem("recent") || "[]");
  }
  recent = recent.filter(p => !pins.has(p));
  renderRecent();
  refreshRecent(); // 启动时检查一遍：被移动的自动跟上，找不到的标出来
}

// ---------- 文件移动后的找回 ----------
type RecentStatus = { path: string; newPath: string | null; exists: boolean };

async function resolvePaths(list: string[]): Promise<RecentStatus[] | null> {
  try {
    return await invoke<RecentStatus[]>("resolve_recent", { list });
  } catch {
    return null; // 非 Tauri 环境
  }
}

// 把列表里的旧路径换成新路径；当前打开的就是它时一并更新，避免自动保存在旧位置重新建出文件。
// keepCurrent：找到的不一定是同一个文件（搜索/手动定位）且当前有未保存修改时，不切换当前路径，免得把内容写进别的文件
function replaceRecentPath(from: string, to: string, keepCurrent = false) {
  navigation.rename(from, to);
  pins.rename(from, to);
  progress.rename(from, to);
  invoke("move_history", { from, to }).catch(() => {}); // 历史版本跟着文件走
  recent = recent.filter((p) => p !== to).map((p) => (p === from ? to : p)).filter(p => !pins.has(p));
  missing.delete(from);
  missing.delete(to);
  if (currentFilePath === from && !keepCurrent) {
    currentFilePath = to;
    lastDir = dirOf(to);
    updateWindowTitle();
  }
  persistRecent();
  renderRecent();
}

// 检查整个最近列表（启动时、切回窗口时）
let refreshing = false;
async function refreshRecent() {
  const paths = [...pins.list(), ...recent];
  if (refreshing || paths.length === 0) return;
  refreshing = true;
  try {
    const result = await resolvePaths(paths);
    if (!result) return;
    missing.clear();
    let moved: string | null = null;
    for (const r of result) {
      if (r.newPath) {
        replaceRecentPath(r.path, r.newPath);
        if (r.path === currentFilePath || r.newPath === currentFilePath) moved = r.newPath;
      } else if (!r.exists) {
        missing.add(r.path);
      }
    }
    renderRecent();
    if (moved) showToast(t().foundMoved.replace("{dir}", parentDir(moved)));
  } finally {
    refreshing = false;
  }
}

// 为失效路径找新位置：书签 → Spotlight 同名搜索（多个让用户选）→ 重新定位 / 移除。返回找到的新路径
async function findMoved(path: string, status: RecentStatus, current: OpenRequest): Promise<string | null> {
  const s = t();
  // 书签以外找到的可能是另一个同名文件：当前文件有未保存修改时不切换当前路径
  const keepCurrent = path === currentFilePath && isDirty;
  // 1. 书签：同一磁盘上的移动、改名
  if (status?.newPath) {
    replaceRecentPath(path, status.newPath);
    showToast(s.foundMoved.replace("{dir}", parentDir(status.newPath)));
    return status.newPath;
  }
  // 2. Spotlight 按文件名搜
  showToast(s.searching);
  let candidates: string[] = [];
  try {
    candidates = await invoke<string[]>("search_by_name", { name: baseName(path) });
  } catch {
    /* 非 Tauri 环境 */
  }
  if (!current()) return null;
  hideToast();
  let found: string | null = null;
  // 只有一个结果也要用户确认：同名不等于同一个文件，直接采用可能把内容存进别人的文件
  if (candidates.length > 0) {
    found = await pickCandidate(candidates);
    if (!found || !current()) return null;
  }
  if (found) {
    replaceRecentPath(path, found, keepCurrent);
    if (keepCurrent) await warnDirtyKept();
    else showToast(s.foundMoved.replace("{dir}", parentDir(found)));
    return found;
  }
  // 3. 都没找到：重新定位 / 从列表移除 / 取消
  missing.add(path);
  renderRecent();
  const result = await message(
    s.missingPrompt.replace("{name}", baseName(path)).replace("{dir}", dirOf(path)),
    {
      title: s.missingTitle,
      kind: "warning",
      buttons: { yes: s.btnRelocate, no: s.btnRemoveRecent, cancel: s.btnCancel },
    }
  );
  if (!current()) return null;
  if (result === s.btnRelocate || result === "Yes") {
    const selected = await open({
      multiple: false,
      defaultPath: lastDir ?? undefined,
      filters: [{ name: t().mdFilter, extensions: ["md", "markdown", "txt"] }],
    });
    if (typeof selected !== "string" || !current()) return null;
    replaceRecentPath(path, selected, keepCurrent);
    if (keepCurrent) await warnDirtyKept();
    return selected;
  }
  if (result === s.btnRemoveRecent || result === "No") {
    missing.delete(path);
    removeRecent(path);
  }
  return null;
}

// 找回的文件没接管当前内容时，提醒用户另存，可直接打开「另存为」
async function warnDirtyKept() {
  const s = t();
  const result = await message(s.dirtyKeepPrompt, {
    title: s.dirtyKeepTitle,
    kind: "warning",
    buttons: { ok: s.saveAs, cancel: s.btnCancel },
  });
  if (result === s.saveAs || result === "Ok") await saveFileAs();
}

// 同名文件的候选列表（自制弹窗，一个结果时用来确认）；返回选中的路径，取消返回 null
function pickCandidate(paths: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "picker-overlay";
    const box = document.createElement("div");
    box.className = "picker";
    box.setAttribute("role", "dialog");
    const title = document.createElement("div");
    title.className = "picker-title";
    title.textContent = paths.length === 1 ? t().pickOneTitle : t().pickTitle.replace("{n}", String(paths.length));
    const list = document.createElement("div");
    list.className = "picker-list";
    const done = (v: string | null) => {
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
      resolve(v);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        done(null);
      }
    };
    paths.forEach((p) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "picker-item";
      btn.title = p;
      const n = document.createElement("span");
      n.className = "recent-name";
      n.textContent = baseName(p);
      const d = document.createElement("span");
      d.className = "recent-path";
      d.textContent = parentDir(p);
      btn.append(n, d);
      btn.addEventListener("click", () => done(p));
      list.appendChild(btn);
    });
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "picker-cancel";
    cancel.textContent = t().btnCancel;
    cancel.addEventListener("click", () => done(null));
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) done(null);
    });
    box.append(title, list, cancel);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    document.addEventListener("keydown", onKey, true);
    (list.firstElementChild as HTMLElement | null)?.focus();
  });
}

// 轻提示：底部居中，几秒后自动消失
let toastEl: HTMLElement | null = null;
let toastTimer: number | undefined;
type ToastAction = { label: string; run: () => void };
// 底部提示条；可带一个操作按钮（撤销、在 Finder 中显示等），带按钮时多停留一会儿
function showToast(text: string, opts: { action?: ToastAction; duration?: number } = {}) {
  if (!toastEl) {
    toastEl = document.createElement("div");
    toastEl.className = "toast";
    toastEl.setAttribute("role", "status");
    document.body.appendChild(toastEl);
  }
  toastEl.innerHTML = "";
  const msg = document.createElement("span");
  msg.textContent = text;
  toastEl.appendChild(msg);
  toastEl.classList.toggle("has-action", !!opts.action);
  if (opts.action) {
    const { label, run } = opts.action;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toast-action";
    btn.textContent = label;
    btn.addEventListener("click", () => {
      hideToast();
      run();
    });
    toastEl.appendChild(btn);
  }
  toastEl.classList.add("show");
  if (toastTimer !== undefined) clearTimeout(toastTimer);
  toastTimer = window.setTimeout(hideToast, opts.duration ?? (opts.action ? 6000 : 3500));
}
function hideToast() {
  toastEl?.classList.remove("show");
}

// 在 Finder / 资源管理器里选中文件
function revealFile(path: string) {
  revealItemInDir(path).catch(() => {});
}
function revealAction(path: string): ToastAction {
  return { label: t().reveal, run: () => revealFile(path) };
}

// 把系统报错翻译成人话，并给出下一步；原文放最后，方便反馈问题
function explainError(raw: string): string | null {
  const s = t();
  const r = raw.toLowerCase();
  if (/permission denied|access is denied|operation not permitted|os error (13|5|1)\b/.test(r)) return s.errPerm;
  if (/read-only|os error 30\b/.test(r)) return s.errReadOnly;
  if (/no space|disk full|os error (28|112)\b/.test(r)) return s.errDiskFull;
  if (/utf-8|utf8/.test(r)) return s.errEncoding;
  if (/no such file|cannot find the (file|path)|os error (2|3)\b/.test(r)) return s.errNotFound;
  return null;
}
function errorText(op: "open" | "save" | "create" | "img", e: unknown, lead = ""): string {
  const s = t();
  const raw = String(e);
  const hint = op === "open" ? s.hintOpen : op === "create" ? s.hintCreate : s.hintSave;
  const reason = explainError(raw) ?? s.errUnknown;
  return `${lead ? lead + "\n" : ""}${reason}\n${hint}\n\n${s.errDetail}${raw}`;
}
async function showError(op: "open" | "save" | "create" | "img", e: unknown) {
  const s = t();
  const head = { open: s.openFail, save: s.saveFail, create: s.createFail, img: s.imgFail }[op];
  await message(errorText(op, e), { title: head.replace(/[：:]\s*$/, ""), kind: "error" });
}

async function persistRecent() {
  try {
    await invoke("save_recent", { list: recent, pinned: pins.list() });
  } catch {
    localStorage.setItem("recent", JSON.stringify(recent));
  }
}

function addRecent(path: string) {
  if (!pins.has(path)) recent = [path, ...recent.filter((p) => p !== path)].slice(0, RECENT_MAX);
  persistRecent();
  renderRecent();
}

function removeRecent(path: string) {
  progress.forget([path]);
  if (pins.has(path)) { pins.toggle(path); renderRecent(); return; }
  const before = recent.length;
  recent = recent.filter((p) => p !== path);
  if (recent.length !== before) {
    persistRecent();
    renderRecent();
  }
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

// 文件所在目录（去掉文件名和开头的 /，配合 rtl 左省略保留最深目录）
function parentDir(path: string): string {
  const i = lastSep(path);
  const dir = i > 0 ? path.slice(0, i) : path;
  return dir.replace(/^\//, "");
}

const recentManage = document.getElementById("recent-manage")!;
let managing = false;
function setManaging(next: boolean) {
  const any = recent.length + pins.list().length > 0;
  managing = next && any;
  recentManage.textContent = managing ? t().done : t().manage;
  recentManage.setAttribute("aria-pressed", String(managing));
  recentManage.classList.toggle("hidden", !any);
  recentListEl.classList.toggle("managing", managing);
  recentClearBtn.classList.toggle("hidden", !managing || !recent.length);
}
recentManage.addEventListener("click", () => setManaging(!managing));
document.getElementById("recent-sidebar")!.addEventListener("keydown", event => {
  if (managing && event.key === "Escape") {
    setManaging(false);
    recentManage.focus();
  }
});

function renderRecent() {
  recentListEl.innerHTML = "";
  const fixed = pins.list();
  sidebarTitle.textContent = fixed.length ? (lang === "zh" ? "常用文档" : "Pinned") : t().recentTitle;
  setManaging(managing);

  // 当前是没存过的新文档：在列表顶部放一个高亮的未命名条目，标明正在编辑什么
  if (!currentFilePath) {
    const item = document.createElement("div");
    item.className = "recent-item draft active";
    const name = document.createElement("span");
    name.className = "recent-name";
    name.textContent = fileDisplayName();
    const tag = document.createElement("span");
    tag.className = "recent-path";
    tag.textContent = t().unsavedTag;
    item.append(name, tag);
    item.addEventListener("click", () => switchMode("edit"));
    recentListEl.appendChild(item);
    if (!recent.length && !fixed.length) return;
  }

  if (!recent.length && !fixed.length) {
    const empty = document.createElement("div");
    empty.className = "recent-empty";
    empty.textContent = t().emptyRecent;
    recentListEl.appendChild(empty);
    return;
  }

  [...fixed, ...recent].forEach((path, index) => {
    const pinned = pins.has(path);
    if (fixed.length && index === fixed.length) {
      const title = document.createElement("div");
      title.className = "sidebar-title recent-section";
      title.textContent = t().recentTitle;
      recentListEl.appendChild(title);
    }
    const item = document.createElement("div");
    item.className = "recent-item";
    if (path === currentFilePath) item.classList.add("active");
    const isMissing = missing.has(path);
    if (isMissing) item.classList.add("missing");
    item.title = path; // 悬停显示完整路径

    const name = document.createElement("span");
    name.className = "recent-name";
    name.textContent = baseName(path);

    const dir = document.createElement("span");
    dir.className = "recent-path";
    dir.textContent = isMissing ? `${t().missingTag} · ${parentDir(path)}` : parentDir(path);

    const remove = document.createElement("button");
    remove.className = "recent-remove";
    remove.textContent = "×";
    remove.title = t().removeRecent;
    remove.setAttribute("aria-label", `${t().removeRecent} · ${baseName(path)}`);
    remove.addEventListener("click", (e) => {
      e.stopPropagation(); // 不要触发打开
      const at = recent.indexOf(path);
      removeRecent(path);
      showToast(t().removedRecent.replace("{name}", baseName(path)), {
        action: {
          label: t().undo,
          run: () => {
            if (recent.includes(path) || pins.has(path)) return;
            recent.splice(Math.min(at, recent.length), 0, path);
            recent = recent.slice(0, RECENT_MAX);
            if (isMissing) missing.add(path);
            persistRecent();
            renderRecent();
          },
        },
      });
    });

    const icon = document.querySelector(".toolbar-title svg")!.cloneNode(true);
    const pin = document.createElement("button");
    pin.className = "pin-file";
    pin.textContent = lang === "zh" ? (pinned ? "取消置顶" : "置顶") : (pinned ? "Unpin" : "Pin");
    pin.setAttribute("aria-label", pin.textContent + " · " + baseName(path));
    pin.onclick = e => {
      e.stopPropagation();
      pins.toggle(path);
      if (pinned) addRecent(path);
      else {
        recent = recent.filter(p => p !== path);
        persistRecent();
        renderRecent();
      }
    };
    item.append(icon, name, dir, pin);
    item.classList.toggle("pinned", pinned);
    if (!pinned) item.append(remove);
    item.addEventListener("click", () => openRecent(path));
    recentListEl.appendChild(item);
  });
}

// 从最近列表打开：先做未保存守卫，再加载
async function openRecent(path: string) {
  const current = requests.begin();
  try {
    await resolveAndOpen(path, current);
  } catch {
    if (current()) showToast(t().openFail + " " + t().hintOpen, { duration: 9000 });
  }
}

async function resolveAndOpen(path: string, current: OpenRequest) {
  // 先确认文件还在原处；不在就找回（书签 → Spotlight → 重新定位），找不到则停下
  const [status] = (await resolvePaths([path])) ?? [];
  if (!current()) return;
  if (status && (status.newPath || !status.exists)) {
    const wasCurrent = path === currentFilePath;
    const found = await findMoved(path, status, current);
    if (!found || !current()) return;
    if (wasCurrent) {
      // 当前路径已切到找到的文件（没有未保存修改时）才从磁盘重新读取；内容被保留、另存到别处时不动
      if (currentFilePath === found && !isDirty) await loadPath(found, current, true);
      return;
    }
    path = found;
  } else if (status?.exists && missing.delete(path)) {
    renderRecent();
  }
  if (path === currentFilePath) {
    // 再次点击当前文件：没有未保存修改时从磁盘重新读取（文件可能在外部被改过），保持当前模式
    if (!isDirty) await loadPath(path, current, true);
    return;
  }
  await loadPath(path, current);
}

// ---------- 侧边栏收起/展开 ----------
function setSidebarCollapsed(collapsed: boolean) {
  if (collapsed) setManaging(false);
  appEl.classList.toggle("sidebar-collapsed", collapsed);
  document.getElementById("recent-sidebar")!.inert = collapsed;
  sidebarToggle.setAttribute("aria-expanded", String(!collapsed));
  const label = collapsed ? t().expand : t().collapse;
  sidebarToggle.dataset.tip = keyLabel(`${label} (⌘\\)`);
  sidebarToggle.setAttribute("aria-label", label);
  try {
    localStorage.setItem("sidebarCollapsed", collapsed ? "1" : "0");
  } catch {
    /* 忽略存储不可用 */
  }
}

function toggleSidebar() {
  setSidebarCollapsed(!appEl.classList.contains("sidebar-collapsed"));
}

// ---------- 查找/替换弹窗 ----------
let findCase = false;
let findWord = false;
let findRegex = false;

function buildQuery(): SearchQuery {
  return new SearchQuery({
    search: findInput.value,
    replace: replaceInput.value,
    caseSensitive: findCase,
    regexp: findRegex,
    wholeWord: findWord,
  });
}

// 把当前查找+替换值同步进搜索查询（替换操作前必须调用）
function syncQuery() {
  editor.dispatch({ effects: setSearchQuery.of(buildQuery()) });
}

// 设置查询（触发高亮）；可选跳到下一个匹配；刷新计数
function refreshFind(jump: boolean) {
  const q = buildQuery();
  editor.dispatch({ effects: setSearchQuery.of(q) });
  if (jump && findInput.value && q.valid) findNext(editor);
  updateFindCount(q);
}

function updateFindCount(q?: SearchQuery) {
  const query = q ?? buildQuery();
  if (!findInput.value || !query.valid) {
    findCountEl.textContent = "";
    return;
  }
  let total = 0;
  let current = 0;
  const sel = editor.state.selection.main;
  try {
    const cursor = query.getCursor(editor.state);
    for (let it = cursor.next(); !it.done; it = cursor.next()) {
      total++;
      if (it.value.from === sel.from && it.value.to === sel.to) current = total;
    }
  } catch {
    findCountEl.textContent = "";
    return;
  }
  findCountEl.textContent = total === 0 ? t().noResults : `${current}/${total}`;
}

function openFind() {
  if (mode === "read") switchMode("edit");
  const sel = editor.state.sliceDoc(
    editor.state.selection.main.from,
    editor.state.selection.main.to
  );
  if (sel && !sel.includes("\n")) findInput.value = sel; // 用选中文本预填
  findPopup.classList.remove("hidden");
  refreshFind(false);
  findInput.focus();
  findInput.select();
}

function closeFind() {
  findPopup.classList.add("hidden");
  // 清空查询以移除高亮
  editor.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: "" })) });
  editor.focus();
}

function toggleFindOption(which: "case" | "word" | "regex") {
  if (which === "case") findCase = !findCase;
  else if (which === "word") findWord = !findWord;
  else findRegex = !findRegex;
  optCaseBtn.classList.toggle("active", findCase);
  optWordBtn.classList.toggle("active", findWord);
  optRegexBtn.classList.toggle("active", findRegex);
  refreshFind(true);
}

// ---------- 导出 HTML / PDF ----------
// 导出用的独立样式（浅色，任何地方打开都好看）
const EXPORT_CSS = `
body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Helvetica Neue", sans-serif; color: #1d1d1f; background: #fff; line-height: 1.75; font-size: 16px; max-width: 820px; margin: 40px auto; padding: 0 24px; -webkit-font-smoothing: antialiased; }
h1,h2,h3,h4 { font-weight: 600; line-height: 1.3; margin: 1.6em 0 .6em; }
h1 { font-size: 1.9em; padding-bottom:.3em; border-bottom:1px solid #e2e2e6; }
h2 { font-size: 1.5em; padding-bottom:.3em; border-bottom:1px solid #e2e2e6; }
h3 { font-size: 1.25em; }
p { margin: .8em 0; }
a { color: #1f5cff; text-decoration: none; }
ul,ol { padding-left: 1.6em; margin:.6em 0; }
li { margin:.25em 0; }
blockquote { margin:.9em 0; padding:.2em 1em; color:#6e6e73; border-left:3px solid #e2e2e6; }
code { font-family: "SF Mono", "Cascadia Code", Consolas, ui-monospace, monospace; font-size:.88em; background:#f6f8fa; padding:.15em .4em; border-radius:4px; }
pre { margin:1em 0; padding:14px 16px; background:#f6f8fa; border-radius:8px; overflow-x:auto; }
pre code { background:none; padding:0; font-size:.86em; line-height:1.5; }
table { border-collapse: collapse; margin:1em 0; }
th,td { border:1px solid #e2e2e6; padding:7px 13px; }
th { background:#f5f5f7; font-weight:600; }
img { max-width:100%; }
hr { border:none; border-top:1px solid #e2e2e6; margin:1.6em 0; }
input[type=checkbox]{ margin-right:.5em; }
ul.contains-task-list { list-style:none; padding-left:.4em; }
`;

async function buildStandaloneHtml(): Promise<string> {
  const title = fileDisplayName();
  return `<!doctype html>
<html lang="${lang === "zh" ? "zh-CN" : "en"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${EXPORT_CSS}
${githubLight}${EXTRAS_EXPORT_CSS}</style>
</head>
<body>
${await staticExtras(md.render(getContent(), { lang }), lang, "file")}
</body>
</html>`;
}

function exportBaseName(): string {
  return currentFilePath
    ? baseName(currentFilePath).replace(/\.(md|markdown|txt)$/i, "")
    : suggestedFileName().replace(/\.md$/, "");
}

async function exportHtml() {
  closeExportMenu();
  const path = await save({
    defaultPath: `${exportBaseName()}.html`,
    filters: [{ name: "HTML", extensions: ["html"] }],
  });
  if (!path) return;
  try {
    if (path === currentFilePath) return showToast(lang === "zh" ? "请另选导出路径" : "Choose a different export path");
    if (!await writeDocument(path, await buildStandaloneHtml(), null)) return;
    showToast(t().exportedHtml.replace("{name}", baseName(path)), { action: revealAction(path) });
  } catch (e) {
    await showError("save", e);
  }
}

// PDF：把渲染内容放进打印容器，用系统打印（对话框里选"存储为 PDF"）
async function exportPdf() {
  closeExportMenu();
  const shown = Date.now(); // 先出提示，图画完再弹打印框，避免打出空白
  showToast(IS_MAC ? t().pdfHintMac : t().pdfHintWin, { duration: 9000 });
  printArea.innerHTML = await staticExtras(md.render(getContent(), { lang }), lang, "print");
  const prev = hljsStyle.textContent; // 打印时强制浅色代码高亮
  hljsStyle.textContent = githubLight;
  const restore = () => {
    hljsStyle.textContent = prev;
    window.removeEventListener("afterprint", restore);
  };
  window.addEventListener("afterprint", restore);
  // 系统打印框里不容易找到"存成 PDF"，提示至少停留 0.4 秒再弹打印框
  window.setTimeout(() => window.print(), Math.max(0, 400 - (Date.now() - shown)));
}

function toggleExportMenu(e: Event) {
  refreshTools();
  e.stopPropagation();
  themePicker.close();
  exportBtn.setAttribute("aria-expanded", String(!exportMenu.classList.toggle("hidden")));
}

function closeExportMenu() {
  themePicker.close();
  exportMenu.classList.add("hidden");
  exportBtn.setAttribute("aria-expanded", "false");
}

// ---------- 复制全文（Markdown 源码，两种模式都可用） ----------
let copiedTimer: number | undefined;

// 复制时剪贴板里同时放两份：text/html（带格式，贴到钉钉文档/邮件保留排版）和 text/plain（Markdown 原文）
async function copyAll() {
  const text = getContent();
  const html = buildRichHtml(text);
  if (copiedTimer) clearTimeout(copiedTimer);
  copyBtn.classList.remove("copied");
  copyBtn.dataset.tip = t().copyAll;
  try {
    await copyDocument(text, html);
  } catch {
    showToast(t().copyFailed);
    return;
  }
  // 成功反馈：切绿色对勾 + tooltip，1.5s 后还原
  copyBtn.classList.add("copied");
  copyBtn.dataset.tip = t().copied;
  copiedTimer = window.setTimeout(() => {
    copyBtn.classList.remove("copied");
    copyBtn.dataset.tip = t().copyAll;
  }, 1500);
}

// ---------- 语言应用 ----------
function applyLang() {
  const s = t();
  const setText = (id: string, text: string, title?: string) => {
    const el = document.getElementById(id)!;
    el.textContent = text;
    if (title) el.title = title;
  };
  for (const [id, label, key] of [["btn-new", s.new, "N"], ["btn-open", s.open, "O"]]) {
    const button = document.getElementById(id)!;
    button.setAttribute("aria-label", label);
    button.dataset.tip = keyLabel(`${label} (⌘${key})`);
  }
  saveBtn.setAttribute("aria-label", s.save);
  saveBtn.dataset.tip = keyLabel(`${s.save} (⌘S)`);
  setText("mode-edit", s.edit, keyLabel(`${s.editMode} (⌘E)`));
  setText("mode-read", s.read, keyLabel(`${s.readMode} (⌘E)`));
  sidebarTitle.textContent = s.recentTitle;
  recentClearBtn.textContent = s.clearAll + "…";
  recentClearBtn.title = s.clearTip;
  recentClearBtn.setAttribute("aria-label", s.clearAll);
  readingSize.setLanguage(lang);
  themePicker.setLanguage(lang);
  langToggle.textContent = s.langLabel;
  langToggle.title = s.switchTo;
  // 查找/替换弹窗文案
  findInput.placeholder = s.findPlaceholder;
  replaceInput.placeholder = s.replacePlaceholder;
  document.getElementById("find-prev")!.title = s.findPrev;
  document.getElementById("find-next")!.title = s.findNext;
  document.getElementById("find-close")!.title = s.findClose;
  document.getElementById("replace-one")!.textContent = s.replaceOne;
  document.getElementById("replace-all")!.textContent = s.replaceAll;
  optCaseBtn.title = s.optCase;
  optWordBtn.title = s.optWord;
  optRegexBtn.title = s.optRegex;
  // 文件菜单（另存为、历史版本、导出）
  exportBtn.setAttribute("aria-label", s.exportLabel);
  exportBtn.dataset.tip = s.exportLabel;
  document.getElementById("save-as")!.textContent = s.saveAs;
  document.getElementById("btn-history")!.textContent = s.history;
  updateStats();
  document.getElementById("save-as")!.title = keyLabel(`${s.saveAs} (⌘⇧S)`);
  document.getElementById("export-html")!.textContent = s.exportHtml;
  document.getElementById("export-pdf")!.textContent = s.exportPdf;
  copyBtn.setAttribute("aria-label", s.copyAll);
  copyBtn.dataset.tip = copyBtn.classList.contains("copied") ? s.copied : s.copyAll;
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  navigation.render();
  refreshTools();
  refreshWidths(lang === "zh");
  // 依赖语言的动态区一并刷新
  setSidebarCollapsed(appEl.classList.contains("sidebar-collapsed")); // 刷新收起按钮 title
  updateWindowTitle();
  renderRecent();
  if (mode === "read") renderPreview();
  if (editOutlineEl.firstElementChild) buildEditOutline();
}

function setLang(next: Lang) {
  lang = next;
  try {
    localStorage.setItem("lang", next);
  } catch {
    /* 忽略 */
  }
  applyLang();
}

function toggleLang() {
  setLang(lang === "zh" ? "en" : "zh");
}

// ---------- 明暗主题 ----------
const hljsStyle = document.createElement("style");
document.head.appendChild(hljsStyle);

function applyTheme(palette: Palette) {
  const dark = palette === "dark";
  isDarkTheme = dark;
  editor.dispatch({
    effects: themeCompartment.reconfigure(dark ? oneDark : []),
  });
  hljsStyle.textContent = dark ? githubDark : githubLight;
  document.documentElement.dataset.theme = palette;
  renderExtras(previewEl, dark, lang);
  if (PLATFORM.includes("win")) {
    invoke("set_caption", { palette }).catch(error => console.warn("Window caption", error));
  }
}

const themePicker = initThemePicker(applyTheme, closeExportMenu, showToast);
const refreshWidths = initPaneWidths(closeExportMenu, showToast);
const refreshTools = initTools({
  mac: IS_MAC, path: () => currentFilePath, close: closeExportMenu, notify: showToast,
  search: () => quickSwitch(true),
  headings(editing) {
    if (!editing) return previewEl;
    const root = document.createElement("div");
    const { start } = documentHeader();
    const doc = editor.state.doc;
    root.innerHTML = renderReading(md, doc.sliceString(doc.line(start).from), lang);
    const all = [...root.querySelectorAll<HTMLElement>("h1,h2,h3,h4")];
    const skip = root.firstElementChild === all[0] && all[0]?.tagName === "H1" && root.querySelectorAll("h1").length === 1;
    all.forEach((h, i) => {
      h.dataset.sourceLine = String(start + Number(h.dataset.sourceLine));
      if (i || !skip) h.id = "heading-" + (i - Number(skip));
    });
    return root;
  },
});

// ---------- 事件绑定 ----------
document.getElementById("btn-new")!.addEventListener("click", newFile);
filenameEl.addEventListener("click", () => {
  if (currentFilePath) revealFile(currentFilePath);
});
saveStatusEl.addEventListener("click", () => {
  if (saveFailed) showSaveFailDialog();
});
document.getElementById("btn-open")!.addEventListener("click", openFile);
saveBtn.addEventListener("click", saveFile);
document.getElementById("mode-edit")!.addEventListener("click", () => switchMode("edit"));
document.getElementById("mode-read")!.addEventListener("click", () => switchMode("read"));

// 清空全部最近记录
recentClearBtn.addEventListener("click", async () => {
  const before = recent.slice();
  if (!managing || !before.length || recentClearBtn.hasAttribute("disabled")) return;
  const s = t();
  recentClearBtn.setAttribute("disabled", "");
  try {
    const answer = await message(s.clearPrompt.replace("{n}", String(before.length)), {
      title: s.clearAll, buttons: { ok: s.clearAction, cancel: s.btnCancel },
    });
    if (answer !== s.clearAction && answer !== "Ok") return;
  } catch {
    showToast(s.clearError);
    return;
  } finally {
    recentClearBtn.removeAttribute("disabled");
  }
  // 确认期间新打开的文件不在本次清空范围。
  progress.forget(before);
  recent = recent.filter(path => !before.includes(path));
  setManaging(false);
  persistRecent();
  renderRecent();
  showToast(t().clearedRecent.replace("{n}", String(before.length)), {
    action: {
      label: t().undo,
      run: () => {
        // 撤销时保留清空后新加的记录，旧的接在后面
        recent = recent.concat(before.filter((p) => !recent.includes(p) && !pins.has(p))).slice(0, RECENT_MAX);
        persistRecent();
        renderRecent();
      },
    },
  });
});

// 侧边栏收起/展开
sidebarToggle.addEventListener("click", toggleSidebar);

// 查找/替换弹窗
findInput.addEventListener("input", () => refreshFind(true));
findInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    if (e.shiftKey) findPrevious(editor);
    else findNext(editor);
    updateFindCount();
  } else if (e.key === "Escape") {
    e.preventDefault();
    closeFind();
  }
});
replaceInput.addEventListener("input", syncQuery); // 替换值改动即时同步进查询
replaceInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    syncQuery();
    replaceNext(editor);
    updateFindCount();
  } else if (e.key === "Escape") {
    e.preventDefault();
    closeFind();
  }
});
document.getElementById("find-prev")!.addEventListener("click", () => {
  findPrevious(editor);
  updateFindCount();
});
document.getElementById("find-next")!.addEventListener("click", () => {
  findNext(editor);
  updateFindCount();
});
document.getElementById("find-close")!.addEventListener("click", closeFind);
document.getElementById("replace-one")!.addEventListener("click", () => {
  syncQuery();
  replaceNext(editor);
  updateFindCount();
});
document.getElementById("replace-all")!.addEventListener("click", () => {
  syncQuery();
  replaceAll(editor);
  updateFindCount();
});
optCaseBtn.addEventListener("click", () => toggleFindOption("case"));
optWordBtn.addEventListener("click", () => toggleFindOption("word"));
optRegexBtn.addEventListener("click", () => toggleFindOption("regex"));

// 复制全文
copyBtn.addEventListener("click", copyAll);

// 导出菜单
exportBtn.addEventListener("click", toggleExportMenu);
exportBtn.parentElement!.addEventListener("keydown", e => {
  if (e.key === "Escape" && !exportMenu.classList.contains("hidden")) {
    closeExportMenu();
    exportBtn.focus();
  }
});
document.getElementById("btn-history")!.addEventListener("click", () => {
  closeExportMenu();
  openHistory();
});
document.getElementById("save-as")!.addEventListener("click", () => {
  closeExportMenu();
  saveFileAs();
});
document.getElementById("export-html")!.addEventListener("click", exportHtml);
document.getElementById("export-pdf")!.addEventListener("click", exportPdf);
document.addEventListener("click", (e) => {
  if (!exportMenu.classList.contains("hidden") && !exportMenu.contains(e.target as Node)) {
    closeExportMenu();
  }
});

// 语言切换（中 / EN）
langToggle.addEventListener("click", toggleLang);

// 全局快捷键
window.addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey)) return;
  if (e.defaultPrevented) return; // 编辑器快捷键已处理（如 ⌘S），避免重复保存
  // 弹窗（同名候选、历史版本、快速切换）开着时不响应全局快捷键，免得在弹窗背后新建、打开文件
  // （不拦默认行为：快速切换输入框里的 ⌘V、⌘A 还要能用）
  if (document.querySelector(".picker-overlay, dialog[open]")) return;
  const k = e.key.toLowerCase();
  if (k === "s" && e.shiftKey) {
    e.preventDefault();
    saveFileAs();
  } else if (k === "n") {
    e.preventDefault();
    newFile();
  } else if (k === "o" && e.shiftKey) {
    e.preventDefault();
    quickSwitch(true);
  } else if (k === "o") {
    e.preventDefault();
    openFile();
  } else if (k === "s") {
    e.preventDefault();
    saveFile();
  } else if (k === "e") {
    e.preventDefault();
    toggleMode();
  } else if (k === "f" && mode === "read") {
    e.preventDefault();
    readFind.open();
  } else if (k === "\\") {
    e.preventDefault();
    toggleSidebar();
  } else if (k === "p" && !e.shiftKey) {
    e.preventDefault();
    quickSwitch();
  }
});

// 关闭窗口时提醒未保存
appWindow
  ?.onCloseRequested(async (event) => {
    // 先回执，原生端据此判断页面还活着；没收到回执才提示强制关闭。
    invoke("close_ack").catch(() => {});
    progress.remember();
    requests.begin(); // 关闭或取消关闭时，不再应用之前的读取结果。
    if (isAutoFile) {
      // 新建的文件：把最后几个字存好（存不进去会询问）；空文件清掉
      if (!(await guardUnsaved())) return event.preventDefault();
      await leaveAutoFile(null);
      return;
    }
    if (!isDirty) return;
    if (!(await guardUnsaved())) event.preventDefault(); // 保存 / 不保存 / 取消
  })
  .catch(() => {});

// 关联打开与手动打开共用请求顺序。启动路径晚到时，不打断用户后来的选择。
async function loadPendingFileOnStartup() {
  const current = requests.begin();
  const delivery = startFileDelivery(openRecent, stage => {
    showToast(stage === "listener" ? t().listenerFail : t().startupFail, { duration: 12000 });
  });
  try {
    const restored = await offerDraftRestore(current);
    const pending = await delivery;
    if (!pending || !current()) return;
    if (restored) addRecent(pending);
    else await loadPath(pending, current);
  } catch {
    if (current()) showToast(t().startupFail, { duration: 12000 });
  }
}

// 本地文档与双击打开共用切换保护。外部链接仍交给系统浏览器。
previewEl.addEventListener("click", async (e) => {
  const anchor = (e.target as HTMLElement).closest("a");
  if (!anchor) return;
  e.preventDefault(); // 阻止 webview 自身跳转
  const href = anchor.getAttribute("href");
  if (!href) return;
  if (!/^(https?:|mailto:)/i.test(href)) {
    const target = documentTarget(href, currentFilePath);
    if (!target) return;
    if (target === "invalid") return showToast(lang === "zh" ? "链接格式有误，请检查路径。" : "Invalid link. Check the path.");
    if (target === "needsPath") return showToast(lang === "zh" ? "请先保存当前文档，再打开相对链接。" : "Save this document before opening a relative link.");
    const current = requests.begin();
    const same = target.path === currentFilePath || (PLATFORM.includes("win") &&
      target.path.toLowerCase() === currentFilePath?.replace(/\//g, "\\").toLowerCase());
    if (target.path && !same && !(await navigation.follow(anchor, target.path, current))) return;
    if (current() && !jumpToFragment(previewEl, target.fragment)) {
      showToast(lang === "zh" ? "未找到章节「" + target.fragment + "」" : "Section not found — " + target.fragment);
    }
    return;
  }
  try {
    openUrl(href).catch(() => window.open(href, "_blank", "noopener"));
  } catch {
    window.open(href, "_blank", "noopener"); // 非 Tauri 环境回退
  }
});

// 初始化
try {
  setSidebarCollapsed(localStorage.getItem("sidebarCollapsed") === "1");
} catch {
  /* 忽略 */
}
// 初始状态就位后再开启过渡动画，避免启动闪动
setTimeout(() => appEl.classList.add("anim-ready"), 60);
applyLang(); // 应用语言（内部会刷新标题/最近列表/收起按钮）
setDirty(false); // 启动时是未命名新文档：保存按钮点亮
editor.focus();
loadRecent();
loadPendingFileOnStartup();

// 切回窗口时检查最近列表（文件常在 Finder 里被移动）；2 秒内只查一次
let lastFocusCheck = 0;
window.addEventListener("focus", () => {
  const now = Date.now();
  if (now - lastFocusCheck < 2000) return;
  lastFocusCheck = now;
  refreshRecent();
  void checkDisk();
});

// 切回窗口时核对当前文档：没改过就载入外部版本并留在原处，有改稿就立即提示冲突，不等到保存才发现。
let diskNotice = "";
async function checkDisk() {
  const path = currentFilePath, base = diskText, doc = editor.state.doc;
  if (!path || autoSaving || opening) return;
  const disk = await readDisk(path);
  if (disk === undefined || disk === base || currentFilePath !== path || diskText !== base || editor.state.doc !== doc) return;
  if (!isDirty && autoSaveTimer === undefined) {
    if (disk === null) return; // 文件不在了由最近列表标出，等真正保存时再处理
    const line = mode === "edit" ? progress.editLine() : 0;
    if (!(await loadPath(path, requests.begin(), true, undefined, true))) return;
    if (line) progress.showSource(line);
    return showToast(lang === "zh" ? "已载入外部修改" : "Loaded external changes");
  }
  if (diskNotice === path + "\0" + disk) return; // 同一次外部修改只提醒一次
  diskNotice = path + "\0" + disk;
  cancelAutoSave();
  lastSaveError = "EXTERNAL_CHANGE";
  saveFailed = true;
  renderSaveStatus();
  showToast(conflictText(), { action: { label: t().btnView, run: showSaveFailDialog } });
}


// =====================================================================
// 编辑模式大纲 + 底部字数统计
// =====================================================================
let docMetaTimer: number | undefined;
function scheduleDocMeta(delay = 250) {
  if (docMetaTimer !== undefined) clearTimeout(docMetaTimer);
  docMetaTimer = window.setTimeout(() => {
    docMetaTimer = undefined;
    buildEditOutline();
    updateStats();
  }, delay);
}

type EditHeading = { line: number; level: number; text: string };
let editHeadings: EditHeading[] = [];

// 扫描 ATX 标题（# ~ ####），跳过代码块里的 #
function scanHeadings(start: number): EditHeading[] {
  const doc = editor.state.doc;
  const out: EditHeading[] = [];
  let fence: string | null = null;
  for (let i = start; i <= doc.lines; i++) {
    const text = doc.line(i).text;
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(text);
    if (f) {
      if (!fence) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
      continue;
    }
    if (fence) continue;
    const m = /^\s{0,3}(#{1,4})\s+(.+?)\s*#*\s*$/.exec(text);
    if (m) {
      const clean = m[2].replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`~]/g, "").trim();
      if (clean) out.push({ line: i, level: m[1].length, text: clean });
    }
  }
  return out;
}

function buildEditOutline() {
  const { start, metadata } = documentHeader();
  const scanned = scanHeadings(start);
  const firstLine = scanned[0]?.line;
  const doc = editor.state.doc;
  editHeadings = chapters(scanned, !!firstLine && !doc.sliceString(doc.line(start).from, doc.line(firstLine).from).trim());
  prepareOutline(editOutlineEl, t().outline, !!editHeadings.length, metadata);
  editHeadings.forEach((h) => {
    const a = document.createElement("a");
    a.textContent = a.title = h.text;
    a.href = "#line-" + h.line;
    a.className = `lvl-${h.level}`;
    a.dataset.line = String(h.line);
    a.addEventListener("click", event => {
      event.preventDefault();
      const ln = Math.min(h.line, editor.state.doc.lines);
      const from = editor.state.doc.line(ln).from;
      editor.dispatch({
        selection: { anchor: from },
        effects: EditorView.scrollIntoView(from, { y: "start", yMargin: 16 }),
      });
      editor.focus();
      markChapter(editOutlineEl, a);
    });
    editOutlineEl.appendChild(a);
  });
  markEditOutlineActive();
}

// 高亮编辑区当前可见位置所在的标题
function markEditOutlineActive() {
  if (!editHeadings.length) return;
  const top = editor.lineBlockAtHeight(editor.scrollDOM.scrollTop + 24).from;
  const topLine = editor.state.doc.lineAt(top).number;
  let current: EditHeading | null = null;
  for (const h of editHeadings) {
    if (h.line <= topLine) current = h;
    else break;
  }
  const scroller = editor.scrollDOM;
  const atEnd = scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
  const line = (atEnd ? editHeadings[editHeadings.length - 1] : current ?? editHeadings[0]).line;
  markChapter(editOutlineEl, editOutlineEl.querySelector<HTMLElement>(`a[data-line="${line}"]`) ?? undefined);
}
editor.scrollDOM.addEventListener("scroll", () => markEditOutlineActive(), { passive: true });

// 字数：中日韩文字每个算 1 字，英文/数字按词计；去掉 Markdown 标记和链接地址
function countWords(text: string): { total: number; minutes: number } {
  const plain = text
    .replace(/```[^\n]*\n/g, "\n")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[#>*_`~|=\-]+/g, " ");
  const cjkRe = /[㐀-鿿豈-﫿぀-ヿ가-힯]/g;
  const cjk = (plain.match(cjkRe) || []).length;
  const words = (plain.replace(cjkRe, " ").match(/[A-Za-z0-9]+(?:['’.][A-Za-z0-9]+)*/g) || []).length;
  const total = cjk + words;
  const minutes = total === 0 ? 0 : Math.max(1, Math.round(cjk / 400 + words / 200));
  return { total, minutes };
}

function updateStats() {
  const s = t();
  const fmt = (n: number) => n.toLocaleString(lang === "zh" ? "zh-CN" : "en-US");
  const { total, minutes } = countWords(getContent());
  statusWordsEl.textContent =
    s.statChars.replace("{n}", fmt(total)) + (minutes ? ` · ${s.statMinutes.replace("{m}", String(minutes))}` : "");
  const sel = editor.state.selection.main;
  if (!sel.empty && mode === "edit") {
    const n = countWords(editor.state.sliceDoc(sel.from, sel.to)).total;
    statusSelEl.textContent = s.statSelected.replace("{n}", fmt(n));
    statusSelEl.classList.remove("hidden");
  } else {
    statusSelEl.classList.add("hidden");
  }
}

// =====================================================================
// 复制为富文本：给 HTML 加内联样式，贴到其他编辑器里表格、代码块也有样子
// =====================================================================
function buildRichHtml(text: string): string {
  const box = document.createElement("div");
  box.innerHTML = md.render(text, { lang });
  const style = (sel: string, css: string) =>
    box.querySelectorAll<HTMLElement>(sel).forEach((el) => el.setAttribute("style", css));
  style("table", "border-collapse:collapse;margin:8px 0;");
  style("th", "border:1px solid #d0d7de;padding:6px 12px;background:#f6f8fa;font-weight:600;text-align:left;");
  style("td", "border:1px solid #d0d7de;padding:6px 12px;");
  style("pre", "background:#f6f8fa;padding:12px;border-radius:6px;white-space:pre-wrap;font-family:Menlo,monospace;font-size:13px;");
  box.querySelectorAll<HTMLElement>("code").forEach((el) => {
    if (el.parentElement?.tagName !== "PRE")
      el.setAttribute("style", "background:#f0f1f3;padding:1px 4px;border-radius:4px;font-family:Menlo,monospace;font-size:0.9em;");
  });
  style("blockquote", "margin:8px 0;padding:0 12px;border-left:4px solid #d0d7de;color:#57606a;");
  // 代码高亮的 class 在别处没有样式，去掉避免干扰
  box.querySelectorAll("pre code span").forEach((el) => el.removeAttribute("class"));
  return `<meta charset="utf-8"><div>${box.innerHTML}</div>`;
}

// =====================================================================
// 图片：粘贴 / 拖入时存到文档旁 assets/；阅读模式加载本地图片
// =====================================================================
async function ensureDocPath(): Promise<string | null> {
  if (!currentFilePath) await materializeUntitled();
  if (!currentFilePath) {
    showToast(t().imgNeedSave);
    return null;
  }
  return currentFilePath;
}

function imageStamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function mdImageLink(rel: string): string {
  return /[\s()<>]/.test(rel) ? `![](<${rel}>)` : `![](${rel})`;
}

function fileToBase64(f: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });
}

function insertAt(pos: number, text: string) {
  editor.dispatch({
    changes: { from: pos, insert: text },
    selection: { anchor: pos + text.length },
    scrollIntoView: true,
  });
  if (mode === "read") renderPreview();
}

function handlePasteImages(e: ClipboardEvent): boolean {
  const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
  if (files.length === 0) return false; // 不是图片，交给编辑器默认粘贴
  e.preventDefault();
  (async () => {
    const doc = await ensureDocPath();
    if (!doc) return;
    const stem = baseName(doc).replace(/\.(md|markdown|txt)$/i, "");
    const links: string[] = [];
    for (const [i, f] of files.entries()) {
      const ext = (f.type.split("/")[1] || "png").replace("jpeg", "jpg").replace("svg+xml", "svg");
      const name = `${stem}-${imageStamp()}${files.length > 1 ? `-${i + 1}` : ""}.${ext}`;
      try {
        const rel = await invoke<string>("save_image", { docPath: doc, fileName: name, dataBase64: await fileToBase64(f) });
        links.push(mdImageLink(rel));
      } catch (err) {
        await showError("img", err);
      }
    }
    if (links.length) {
      insertAt(editor.state.selection.main.head, links.join("\n"));
      showToast(t().imgInserted.replace("{n}", String(links.length)));
    }
  })();
  return true;
}

// 从 Finder 拖入：Tauri 在窗口层拦截拖放，给的是文件路径
const mainColEl = document.querySelector<HTMLElement>(".main-col")!;
try {
  getCurrentWebview()
    .onDragDropEvent(async (event) => {
      const p = event.payload;
      if (p.type === "enter" || p.type === "over") {
        mainColEl.classList.add("drop-hover");
        return;
      }
      mainColEl.classList.remove("drop-hover");
      if (p.type !== "drop" || !p.paths.length) return;
      // 拖入 Markdown / 文本文件：打开它（和点最近列表同一套逻辑，有未保存修改会先问）
      const docs = p.paths.filter((f) => /\.(md|markdown|txt)$/i.test(f));
      if (docs.length) {
        await openRecent(docs[0]);
        if (p.paths.length > 1 && currentFilePath === docs[0]) showToast(t().dropOneMd.replace("{name}", baseName(docs[0])));
        return;
      }
      const doc = await ensureDocPath();
      if (!doc) return;
      // 落点换算成编辑器位置；阅读模式或落在编辑区外就插在光标处
      let pos = editor.state.selection.main.head;
      if (mode === "edit") {
        const ratio = window.devicePixelRatio || 1;
        const at = editor.posAtCoords({ x: p.position.x / ratio, y: p.position.y / ratio });
        if (at !== null) pos = editor.state.doc.lineAt(at).to;
      }
      const links: string[] = [];
      let skipped = 0;
      for (const src of p.paths) {
        try {
          links.push(mdImageLink(await invoke<string>("copy_image", { docPath: doc, src })));
        } catch (err) {
          if (String(err) === "not-image") skipped++;
          else await showError("img", err);
        }
      }
      if (links.length) {
        const prefix = pos > 0 && editor.state.sliceDoc(pos - 1, pos) !== "\n" ? "\n" : "";
        insertAt(pos, prefix + links.join("\n"));
      }
      if (skipped) showToast(t().dropOnlyImages);
      else if (links.length) showToast(t().imgInserted.replace("{n}", String(links.length)));
    })
    .catch(() => {});
} catch {
  /* 非 Tauri 环境 */
}

// 阅读模式：本地图片（相对路径 / 绝对路径 / file://）从磁盘读出来再显示
const imageCache = new Map<string, string>();
function resolveLocalSrc(src: string): string | null {
  if (/^(https?:|data:|blob:|mailto:)/i.test(src)) return null;
  let p: string;
  try {
    p = decodeURI(src.replace(/^file:\/\//i, ""));
  } catch {
    p = src;
  }
  p = p.split(/[?#]/)[0].replace(/^\/([A-Za-z]:)/, "$1"); // file:///C:/… → C:/…
  const isAbs = p.startsWith("/") || /^[A-Za-z]:[\\/]/.test(p) || p.startsWith("\\\\");
  if (!isAbs) {
    if (!currentFilePath) return null;
    p = joinPath(dirOf(currentFilePath), p);
  }
  // 规范化 . 和 ..；Windows 路径（盘符 / 网络共享）用 \ 拼回去
  const drive = /^[A-Za-z]:/.exec(p)?.[0] ?? (p.startsWith("\\\\") ? "\\" : "");
  const parts: string[] = [];
  for (const seg of p.slice(drive.length).split(/[\\/]/)) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return drive ? `${drive}\\${parts.join("\\")}` : "/" + parts.join("/");
}

function imageMime(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "svg") return "image/svg+xml";
  if (ext === "jpg") return "image/jpeg";
  return `image/${ext}`;
}

function loadLocalImages(root: HTMLElement) {
  root.querySelectorAll<HTMLImageElement>("img").forEach((img) => {
    const src = img.getAttribute("src") || "";
    const path = resolveLocalSrc(src);
    if (!path) return;
    const cached = imageCache.get(path);
    if (cached) {
      img.src = cached;
      return;
    }
    img.removeAttribute("src"); // 避免 WebView 去 App 内部找这张图
    img.classList.add("img-loading");
    invoke<ArrayBuffer>("read_image", { path })
      .then((buf) => {
        const url = URL.createObjectURL(new Blob([buf], { type: imageMime(path) }));
        imageCache.set(path, url);
        img.src = url;
      })
      .catch(() => {
        // 裂图看不出是什么：换成一行说明，写出找不到的图片路径
        const note = document.createElement("span");
        note.className = "img-missing-note";
        note.textContent = t().imgMissing.replace("{src}", src);
        note.title = path;
        img.replaceWith(note);
      })
      .finally(() => img.classList.remove("img-loading"));
  });
}

// =====================================================================
// 历史版本
// =====================================================================
function fmtTime(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  if (lang === "zh") return `${d.getMonth() + 1}月${d.getDate()}日 ${p(d.getHours())}:${p(d.getMinutes())}`;
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

async function openHistory() {
  historySession?.abort();
  const session = new AbortController();
  historySession = session;
  if (isAutoFile) await flushAutoSave(); // 自动保存可能重命名文件，完成后再取路径
  if (session.signal.aborted) return;
  const path = currentFilePath;
  const s = t();
  if (!path) return showToast(s.historyNone);
  let items: SnapshotInfo[];
  try {
    items = await invoke<SnapshotInfo[]>("list_history", { path });
  } catch {
    if (!session.signal.aborted && path === currentFilePath) {
      showToast(s.historyListFailed, { action: { label: s.btnRetry, run: () => { if (!session.signal.aborted) openHistory(); } } });
    }
    return;
  }
  if (session.signal.aborted || path !== currentFilePath) return;
  if (!items.length) return showToast(s.historyNone);

  const doc = editor.state.doc;
  appEl.inert = true;
  session.signal.addEventListener("abort", () => {
    appEl.inert = false;
    if (mode === "edit") editor.focus();
    else exportBtn.focus();
  }, { once: true });
  showHistoryDialog({
    session, path, name: baseName(path), items, s, fmtTime,
    isCurrent: () => currentFilePath === path && editor.state.doc === doc,
    getContent,
    apply(text, ts) {
      // 一次普通编辑替换全文，保留撤销历史。
      editor.dispatch({ changes: { from: 0, to: doc.length, insert: text } });
      if (mode === "read") renderPreview();
      showToast(s.historyRestored.replace("{time}", fmtTime(ts)));
    },
  });
}

// =====================================================================
function quickSwitch(headings = false) {
  if (mode === "edit") buildEditOutline();
  return openQuickSwitch({
    recent: [...pins.list(), ...recent], currentFilePath, lastDir, missing, s: t(), dirOf, parentDir, openRecent,
    outline: mode === "edit" ? editOutlineEl : outlineEl,
    focus: () => { if (mode === "edit") editor.focus(); },
  }, headings);
}

scheduleDocMeta(0);
