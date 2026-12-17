// 阅读模式查找（⌘F）：只查找不替换，不区分大小写。
// 用 CSS 自定义高亮标出全部匹配，不改动正文 DOM；不支持的系统退回只用选区标出当前一处。
type Lang = "zh" | "en";

const TEXT = {
  zh: { placeholder: "在阅读视图中查找", none: "无结果", prev: "上一个", next: "下一个", close: "关闭" },
  en: { placeholder: "Find in reading view", none: "No results", prev: "Previous", next: "Next", close: "Close" },
};
const ICONS = {
  prev: '<path d="M4 10l4-4 4 4" />',
  next: '<path d="M4 6l4 4 4-4" />',
  close: '<path d="M4 4l8 8M12 4l-8 8" />',
};
// 图表、公式、工具按钮里的文字不参与查找
const SKIP = ".code-copy, .diagram-tools, figure.diagram, .math, button, svg";
const BLOCK = "p, li, td, th, pre, h1, h2, h3, h4, h5, h6, blockquote, dt, dd, div, figcaption";

type Highlights = { set(name: string, value: unknown): void; delete(name: string): void };
const highlights = (globalThis.CSS as unknown as { highlights?: Highlights })?.highlights;
const HighlightCtor = (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;

function iconButton(kind: keyof typeof ICONS): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "find-icon-btn";
  btn.dataset.kind = kind;
  btn.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[kind]}</svg>`;
  return btn;
}

function scrollerOf(el: HTMLElement): HTMLElement {
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight) return node;
  }
  return document.scrollingElement as HTMLElement;
}

// 把正文文字拼起来查找，记住每段文字在原文中的位置，好换算回 Range。不同段落之间插入换行，避免跨段误配。
function findRanges(root: HTMLElement, query: string): Range[] {
  const nodes: Text[] = [];
  const starts: number[] = [];
  let text = "";
  let lastBlock: Element | null = null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: node => node.parentElement?.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const block = node.parentElement?.closest(BLOCK) ?? null;
    if (lastBlock && block !== lastBlock) text += "\n";
    lastBlock = block;
    nodes.push(node);
    starts.push(text.length);
    text += node.data;
  }
  const locate = (pos: number, end: boolean) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] < pos || (!end && starts[mid] === pos)) lo = mid;
      else hi = mid - 1;
    }
    return { node: nodes[lo], offset: pos - starts[lo] };
  };
  const ranges: Range[] = [];
  const haystack = text.toLocaleLowerCase();
  const needle = query.toLocaleLowerCase();
  for (let at = haystack.indexOf(needle); at >= 0 && needle; at = haystack.indexOf(needle, at + needle.length)) {
    const a = locate(at, false);
    const b = locate(at + needle.length, true);
    const range = document.createRange();
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
    ranges.push(range);
  }
  return ranges;
}

export function initReadFind(preview: HTMLElement, host: HTMLElement, getLang: () => Lang) {
  const bar = document.createElement("div");
  bar.className = "find-popup read-find hidden";
  bar.setAttribute("role", "search");
  const row = document.createElement("div");
  row.className = "find-row";
  const input = document.createElement("input");
  input.className = "find-input";
  input.type = "text";
  input.spellcheck = false;
  const count = document.createElement("span");
  count.className = "find-count";
  count.setAttribute("aria-live", "polite");
  const sep = document.createElement("span");
  sep.className = "find-sep";
  const [prev, next, close] = (["prev", "next", "close"] as const).map(iconButton);
  row.append(input, count, sep, prev, next, close);
  bar.appendChild(row);
  host.appendChild(bar);

  let ranges: Range[] = [];
  let current = -1;

  function paint() {
    if (!highlights || !HighlightCtor) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      if (ranges[current]) sel?.addRange(ranges[current]);
      return;
    }
    highlights.set("read-find", new HighlightCtor(...ranges));
    if (ranges[current]) highlights.set("read-find-current", new HighlightCtor(ranges[current]));
    else highlights.delete("read-find-current");
  }

  function show() {
    const s = TEXT[getLang()];
    count.textContent = !input.value ? "" : ranges.length ? `${current + 1}/${ranges.length}` : s.none;
    paint();
    const range = ranges[current];
    if (!range) return;
    const holder = range.startContainer.parentElement!;
    holder.scrollIntoView({ block: "nearest", inline: "nearest" });
    const scroller = scrollerOf(preview);
    const rect = range.getBoundingClientRect();
    const box = scroller.getBoundingClientRect();
    if (rect.top < box.top + 48 || rect.bottom > box.bottom - 24) {
      scroller.scrollTop += rect.top - box.top - scroller.clientHeight / 2;
    }
  }

  // 重新查找时尽量停在原来那一处附近
  function search() {
    const before = ranges[current];
    ranges = input.value ? findRanges(preview, input.value) : [];
    current = ranges.length ? 0 : -1;
    if (before?.startContainer.isConnected && ranges.length) {
      const at = ranges.findIndex(r => r.compareBoundaryPoints(Range.START_TO_START, before) >= 0);
      if (at >= 0) current = at;
    }
    show();
  }

  function step(delta: number) {
    if (!ranges.length) return;
    current = (current + delta + ranges.length) % ranges.length;
    show();
  }

  function open() {
    const s = TEXT[getLang()];
    input.placeholder = s.placeholder;
    prev.title = s.prev;
    next.title = s.next;
    close.title = s.close;
    prev.setAttribute("aria-label", s.prev);
    next.setAttribute("aria-label", s.next);
    close.setAttribute("aria-label", s.close);
    const picked = window.getSelection()?.toString() ?? "";
    if (picked && !picked.includes("\n") && preview.contains(window.getSelection()!.anchorNode)) input.value = picked;
    bar.classList.remove("hidden");
    input.focus();
    input.select();
    search();
  }

  function hide() {
    if (bar.classList.contains("hidden")) return;
    bar.classList.add("hidden");
    ranges = [];
    current = -1;
    highlights?.delete("read-find");
    highlights?.delete("read-find-current");
  }

  input.addEventListener("input", search);
  input.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      e.preventDefault();
      step(e.shiftKey ? -1 : 1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      hide();
    }
  });
  prev.addEventListener("click", () => step(-1));
  next.addEventListener("click", () => step(1));
  close.addEventListener("click", hide);

  return {
    open,
    close: hide,
    // 预览重新渲染后（换文档、改语言）在新内容里重查
    refresh: () => { if (!bar.classList.contains("hidden")) search(); },
  };
}
