import { queued } from "./disk";
import { EditorView } from "@codemirror/view";
import type { MarkdownIt } from "markdown-it";
import { capture, restore, type Position } from "./linkNavigation";

function stored(key: string): unknown[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch { return []; }
}

// 应用配置目录为准，WebView 存储只作启动前的缓存和浏览器预览的回退。
// 原生端还没有文件时，把旧版存在 WebView 里的内容迁移过去。
function nativeStore(key: string, local: string, apply: (value: unknown) => void, current: () => unknown) {
  let touched = false;
  async function save(value: unknown) {
    let cached = true;
    try { localStorage.setItem(local, JSON.stringify(value)); } catch { cached = false; }
    try {
      await queued("library:" + key, "save_library", () => ({ key, value }));
      return true;
    } catch { return cached; }
  }
  queued<unknown>("library:" + key, "load_library", () => ({ key })).then(value => {
    if (touched) return;
    if (value === null) void save(current());
    else apply(value);
  }, () => {});
  return (value: unknown) => { touched = true; return save(value); };
}

export function initPins(notify: (message: string) => void, changed: () => void) {
  const key = "pinnedFiles";
  const valid = (list: unknown[]) => list.filter((p): p is string => typeof p === "string" && !!p);
  const paths = new Set(valid(stored(key)));
  const write = nativeStore("pinned", key, value => {
    if (!Array.isArray(value)) return;
    paths.clear();
    for (const path of valid(value)) paths.add(path);
    changed();
  }, () => [...paths]);
  async function save() {
    if (!await write([...paths])) {
      notify(document.documentElement.lang.startsWith("zh") ? "置顶仅在本次使用中有效" : "Pins saved for this session only");
    }
  }
  return {
    list: () => [...paths],
    has: (path: string) => paths.has(path),
    toggle(path: string) {
      if (!paths.delete(path)) paths.add(path);
      save();
    },
    rename(from: string, to: string) {
      if (paths.delete(from)) { paths.add(to); save(); }
    },
  };
}

// 仅在阅读渲染时保留源行。标题、段落、表格行与列表项均能映射到编辑区。
export function sourceLines(md: MarkdownIt) {
  md.core.ruler.push("reading_lines", state => {
    if (!state.env?.reading) return;
    for (const token of state.tokens) {
      if (token.map && !token.hidden && token.nesting === 1) {
        token.attrSet("data-source-line", String(token.map[0]));
      }
    }
  });
}

export function readingProgress(
  preview: HTMLElement, editor: EditorView, path: () => string | null, firstLine: () => number,
) {
  const key = "readingPositions";
  const positions = new Map<string, Position>();
  function load(list: unknown[]) {
    positions.clear();
    for (const pair of list) {
      if (!Array.isArray(pair)) continue;
      const [file, pos] = pair;
      if (typeof file === "string" && pos && [pos.scroll, pos.index, pos.offset, pos.left].every(Number.isFinite)) {
        positions.set(file, { scroll: pos.scroll, index: pos.index, offset: pos.offset, left: pos.left });
      }
    }
  }
  load(stored(key));
  // 配置读到时文档可能已打开：还停在顶部就补一次续读。
  const write = nativeStore("positions", key, value => {
    if (!Array.isArray(value)) return;
    load(value);
    const file = path(), position = file ? positions.get(file) : undefined;
    if (position && preview.clientHeight && preview.scrollTop < 1) restore(preview, position);
  }, () => [...positions]);
  let timer: number | undefined;
  let paused = false;
  function persist() { void write([...positions].slice(-50)); }
  function remember() {
    clearTimeout(timer);
    const file = path();
    if (paused || !file || !preview.clientHeight) return;
    positions.delete(file);
    positions.set(file, capture(preview));
    if (positions.size > 50) positions.delete(positions.keys().next().value!);
    persist();
  }
  preview.addEventListener("scroll", () => {
    clearTimeout(timer);
    paused = false;
    timer = window.setTimeout(remember, 250);
  }, { passive: true });
  window.addEventListener("pagehide", remember);
  function blocks() { return preview.querySelectorAll<HTMLElement>("[data-source-line]"); }
  return {
    remember,
    resume(file: string) {
      paused = false;
      const position = positions.get(file);
      if (position) restore(preview, position);
      else preview.scrollTop = 0;
    },
    forget(files: string[]) {
      if (files.includes(path() ?? "")) paused = true;
      for (const file of files) positions.delete(file);
      persist();
    },
    rename(from: string, to: string) {
      const pos = positions.get(from);
      if (pos) { positions.delete(from); positions.set(to, pos); persist(); }
    },
    readLine() {
      if (preview.scrollTop < 1) return 1;
      const y = preview.getBoundingClientRect().top + 24;
      const first = firstLine();
      let line = 1;
      for (const block of blocks()) {
        if (block.getBoundingClientRect().top > y) break;
        line = Number(block.dataset.sourceLine) + first;
      }
      return line;
    },
    editLine() {
      if (editor.scrollDOM.scrollTop < 1) return 1;
      return editor.state.doc.lineAt(editor.lineBlockAtHeight(editor.scrollDOM.scrollTop + 24).from).number;
    },
    showSource(line: number) {
      const from = editor.state.doc.line(Math.min(line, editor.state.doc.lines)).from;
      editor.dispatch({
        ...(line > 1 ? { selection: { anchor: from } } : {}),
        effects: EditorView.scrollIntoView(from, { y: "start", yMargin: 12 }),
      });
    },
    showPreview(line: number) {
      const first = firstLine();
      let target: HTMLElement | undefined;
      for (const block of blocks()) {
        if (Number(block.dataset.sourceLine) + first > line) break;
        target = block;
      }
      if (line <= 1 || !target) preview.scrollTop = 0;
      else preview.scrollTop += target.getBoundingClientRect().top - preview.getBoundingClientRect().top - 16;
    },
  };
}
