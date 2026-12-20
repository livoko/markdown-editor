import { invoke } from "@tauri-apps/api/core";
import type { Strings } from "./main";

function baseName(path: string) { return path.split(/[\\/]/).pop() ?? path; }

// ⌘P 快速切换文件
// =====================================================================
let quickOpen: (() => void) | null = null;

// 模糊匹配打分（越小越靠前，null = 不匹配）：文件名包含 > 文件名按顺序含这些字 > 路径包含
function matchScore(path: string, q: string): number | null {
  if (!q) return 0;
  const name = baseName(path).toLowerCase();
  const idx = name.indexOf(q);
  if (idx >= 0) return idx;
  let gaps = 0;
  let j = 0;
  for (let i = 0; i < name.length && j < q.length; i++) {
    if (name[i] === q[j]) j++;
    else if (j > 0) gaps++;
  }
  if (j === q.length) return 100 + gaps;
  if (path.toLowerCase().includes(q)) return 500;
  return null;
}

export async function openQuickSwitch(context: {
  recent: string[]; currentFilePath: string | null; lastDir: string | null; missing: Set<string>;
  s: Strings; outline: HTMLElement; openRecent: (path: string) => void; focus: () => void;
  dirOf: (path: string) => string; parentDir: (path: string) => string;
}, headings: boolean) {
  const { recent, currentFilePath, lastDir, missing, s, outline, openRecent, focus, dirOf, parentDir } = context;
  const zh = document.documentElement.lang.startsWith("zh");
  if (quickOpen) {
    quickOpen(); // 再按一次 ⌘P 关闭
    return;
  }

  const overlay = document.createElement("div");
  overlay.className = "picker-overlay quick-overlay";
  const box = document.createElement("div");
  box.className = "picker quick-box";
  box.setAttribute("role", "dialog");
  const input = document.createElement("input");
  input.className = "quick-input";
  input.placeholder = s.quickPlaceholder + (zh ? " · @ 搜标题" : " · @ headings");
  if (headings) input.value = "@";
  input.spellcheck = false;
  const list = document.createElement("div");
  list.className = "picker-list quick-list";
  box.append(input, list);
  overlay.appendChild(box);
  document.body.appendChild(overlay);

  let candidates: string[] = recent.filter((p) => p !== currentFilePath && !missing.has(p));
  const scanDir = headings ? null : currentFilePath ? dirOf(currentFilePath) : lastDir ?? (recent[0] ? dirOf(recent[0]) : null);
  let scanning = !!scanDir; // 正在扫描文件夹时，列表里给出"正在查找"
  let shown: string[] = [];
  let active = 0;

  const close = () => {
    quickOpen = null;
    document.removeEventListener("keydown", onKey, true);
    overlay.remove();
    focus();
  };
  quickOpen = close;

  const parents: string[] = [];
  const entries = [...outline.querySelectorAll<HTMLAnchorElement>("a")].map(link => {
    const level = Number(link.className.match(/lvl-(\d+)/)?.[1] ?? 1);
    parents.length = level - 1;
    const label = link.textContent ?? "";
    const parent = parents.filter(Boolean).join(" / ");
    parents.push(label);
    return { label, parent, href: link.getAttribute("href") };
  });
  const render = () => {
    const sections = input.value.startsWith("@");
    const q = input.value.slice(sections ? 1 : 0).trim().toLowerCase();
    shown = sections ? entries.flatMap((entry, i) => entry.label.toLowerCase().includes(q) ? [String(i)] : []) : candidates
      .map((p, i) => ({ p, sc: matchScore(p, q), i }))
      .filter((x) => x.sc !== null)
      .sort((a, b) => a.sc! - b.sc! || a.i - b.i)
      .slice(0, 50)
      .map((x) => x.p);
    active = Math.min(active, Math.max(0, shown.length - 1));
    list.innerHTML = "";
    const scanNote = () => {
      const note = document.createElement("div");
      note.className = "recent-empty quick-scanning";
      note.textContent = s.quickScanning;
      list.appendChild(note);
    };
    if (!shown.length) {
      if (!sections && scanning) return scanNote();
      const empty = document.createElement("div");
      empty.className = "recent-empty";
      empty.textContent = sections ? (zh ? "没有匹配的章节" : "No matching headings") : s.quickEmpty;
      list.appendChild(empty);
      return;
    }
    shown.forEach((p, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "picker-item" + (i === active ? " active" : "");
      const entry = sections ? entries[Number(p)] : undefined;
      b.title = entry?.label ?? p;
      b.tabIndex = -1;
      const n = document.createElement("span");
      n.className = "recent-name";
      n.textContent = entry?.label ?? baseName(p);
      const d = document.createElement("span");
      d.className = "recent-path";
      d.textContent = entry?.parent ?? parentDir(p);
      b.append(n, d);
      b.addEventListener("mousemove", () => {
        if (active !== i) {
          active = i;
          list.querySelectorAll(".picker-item").forEach((el, j) => el.classList.toggle("active", j === i));
        }
      });
      b.addEventListener("click", () => choose(p));
      list.appendChild(b);
    });
    if (!sections && scanning) scanNote();
    list.children[active]?.scrollIntoView({ block: "nearest" });
  };
  const choose = (p: string) => {
    close();
    if (input.value.startsWith("@")) {
      // 编辑区统计刷新时会重建大纲，确认时重新定位当前链接。
      const entry = entries[Number(p)];
      const link = [...outline.querySelectorAll("a")].find(a =>
        a.getAttribute("href") === entry?.href && a.textContent === entry.label);
      link?.click();
    } else openRecent(p);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      if (!shown.length) return;
      active = (active + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length;
      render();
    } else if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      if (shown[active]) choose(shown[active]);
    }
  };
  input.addEventListener("input", () => {
    active = 0;
    render();
  });
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  document.addEventListener("keydown", onKey, true);
  render();
  input.focus();

  // 当前文件夹（向下两层）里的 .md 文件，读到后补进候选
  if (scanDir) {
    const files = await invoke<string[]>("list_md_files", { dir: scanDir }).catch(() => [] as string[]);
    if (quickOpen !== close) return;
    scanning = false;
    const seen = new Set(candidates);
    candidates = candidates.concat(files.filter((f) => f !== currentFilePath && !seen.has(f)));
    render();
  }
}
