import type { MarkdownIt } from "markdown-it";
import "./reading.css";

const sizes = [13, 14, 15.5, 17.5, 20];
const defaultLevel = 3;
const storageKey = "readingSizeLevel";

function loadLevel(): number {
  try {
    const value = Number(localStorage.getItem(storageKey));
    if (Number.isInteger(value) && value >= 1 && value <= sizes.length) return value;
  } catch {
    // 无持久化权限时，本次打开仍可调整字号。
  }
  return defaultLevel;
}

export function initReadingSize(preview: HTMLElement) {
  const group = document.getElementById("reading-size")!;
  const down = document.querySelector<HTMLButtonElement>("#size-down")!;
  const reset = document.querySelector<HTMLButtonElement>("#size-reset")!;
  const up = document.querySelector<HTMLButtonElement>("#size-up")!;
  let level = loadLevel();
  let language: "zh" | "en" = "zh";

  function render() {
    const zh = language === "zh";
    const label = zh ? "阅读字号" : "Reading font size";
    const current = level + "/" + sizes.length;
    group.setAttribute("aria-label", label);
    preview.style.setProperty("--reading-size", sizes[level - 1] + "px");
    reset.textContent = current;
    down.disabled = level === 1;
    up.disabled = level === sizes.length;
    down.title = zh ? "缩小字号" : "Decrease font size";
    up.title = zh ? "放大字号" : "Increase font size";
    reset.title = label + " " + current + (zh ? "，恢复默认字号" : ", reset to default");
    for (const button of [down, up, reset]) button.setAttribute("aria-label", button.title);
  }

  function change(next: number) {
    if (next === level || next < 1 || next > sizes.length) return;
    // 以视口顶部的段落或表格行为锚，避免长文调字号后丢失阅读位置。
    const rect = preview.getBoundingClientRect();
    const y = rect.top + 24;
    const anchor = document.elementFromPoint(rect.left + rect.width / 2, y)?.closest("p,li,tr,pre,h1,h2,h3,h4,blockquote");
    const before = anchor?.getBoundingClientRect();
    const fraction = before?.height ? (y - before.top) / before.height : 0;
    const atTop = preview.scrollTop === 0;
    level = next;
    render();
    if (!atTop && anchor && preview.contains(anchor)) {
      const after = anchor.getBoundingClientRect();
      preview.scrollTop += after.top + fraction * after.height - y;
    }
    try {
      localStorage.setItem(storageKey, String(level));
    } catch {
      // 当前窗口保留选择。
    }
  }

  down.addEventListener("click", () => change(level - 1));
  up.addEventListener("click", () => change(level + 1));
  reset.addEventListener("click", () => change(defaultLevel));
  render();
  return { group, setLanguage(lang: "zh" | "en") { language = lang; render(); } };
}

// 标记表格单元格的行内 token 列表。只有阅读预览识别无属性的 br，
// 代码、转义文本和其他 HTML 仍按 markdown-it 的默认安全规则处理。
export function enableTableBreaks(md: MarkdownIt) {
  md.core.ruler.before("inline", "reading_cells", state => {
    if (!state.env?.reading) return;
    const cells = new WeakSet();
    state.env.readingCells = cells;
    state.tokens.forEach((token, index) => {
      if (token.type === "inline" && token.children && /^(th|td)_open$/.test(state.tokens[index - 1]?.type)) {
        cells.add(token.children);
      }
    });
  });
  md.inline.ruler.before("html_inline", "reading_break", (state, silent) => {
    if (state.src[state.pos] !== "<" || !(state.env.readingCells instanceof WeakSet && state.env.readingCells.has(state.tokens))) return false;
    const match = /^<br[ \t]*\/?>/i.exec(state.src.slice(state.pos, state.posMax));
    if (!match) return false;
    if (!silent) state.push("hardbreak", "br", 0);
    state.pos += match[0].length;
    return true;
  });
}

// 只改变阅读视图。保留原生表格布局和 Markdown 中指定的列对齐方式。
export function formatTables(preview: HTMLElement) {
  for (const table of preview.querySelectorAll("table")) {
    const scroll = document.createElement("div");
    scroll.className = "table-scroll";
    table.replaceWith(scroll);
    scroll.appendChild(table);
    for (const cell of table.querySelectorAll("th,td")) {
      const text = cell.textContent?.trim() || "";
      if (cell.querySelector("img")) continue;
      if (text.length <= 12 && /^[a-z0-9]+(?:[-/._][a-z0-9]+)+%?$/i.test(text)) {
        cell.classList.add("table-id");
      } else if (text.length <= 2) {
        cell.classList.add("table-short");
      } else if (text.length >= 9 || cell.querySelector("br")) {
        cell.classList.add("table-long");
      }
    }
  }
}
