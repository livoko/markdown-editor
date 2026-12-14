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

export function initReadingSize(preview: HTMLElement, notify: (message: string) => void) {
  const group = document.getElementById("reading-size")!;
  const down = document.querySelector<HTMLButtonElement>("#size-down")!;
  const reset = document.querySelector<HTMLButtonElement>("#size-reset")!;
  const up = document.querySelector<HTMLButtonElement>("#size-up")!;
  const toggle = document.querySelector<HTMLButtonElement>("#size-toggle")!;
  const picker = document.getElementById("size-picker")!;
  const heading = document.getElementById("size-label")!;
  const layoutLabel = document.getElementById("layout-label")!;
  const options = picker.querySelector(".size-options")!;
  const classic = document.getElementById("layout-classic")!;
  const compact = document.getElementById("layout-compact")!;
  const app = document.querySelector(".app")!;
  let wide = false;
  try { wide = localStorage.getItem("readingLayout") === "compact"; } catch { /* 默认三栏 */ }
  function layout() {
    const active = wide && !group.classList.contains("hidden");
    const info = app.querySelector<HTMLDetailsElement>("#outline .document-info");
    if (info && active !== app.classList.contains("compact")) info.open = !active;
    app.classList.toggle("compact", active);
    classic.setAttribute("aria-pressed", String(!wide));
    compact.setAttribute("aria-pressed", String(wide));
  }
  for (const button of [classic, compact]) {
    button.addEventListener("click", () => {
      wide = button === compact;
      layout();
      setOpen(false);
      toggle.focus();
      try { localStorage.setItem("readingLayout", wide ? "compact" : "classic"); }
      catch { notify(language === "zh" ? "无法保存布局偏好，本次切换仍有效。" : "Layout changed for this session only."); }
    });
  }
  const choices = sizes.map((_, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.level = String(index + 1);
    button.addEventListener("click", () => selectLevel(index + 1));
    options.appendChild(button);
    return button;
  });
  let level = loadLevel();
  let language: "zh" | "en" = "zh";

  function render() {
    const zh = language === "zh";
    const label = zh ? "阅读字号" : "Reading font size";
    const names = zh ? ["最小", "较小", "默认", "较大", "最大"] : ["Smallest", "Small", "Default", "Large", "Largest"];
    const settings = zh ? "阅读字号与布局" : "Reading font size and layout";
    group.setAttribute("aria-label", settings);
    layoutLabel.textContent = zh ? "阅读布局" : "Reading layout";
    preview.style.setProperty("--reading-size", sizes[level - 1] + "px");
    down.disabled = level === 1;
    up.disabled = level === sizes.length;
    down.title = down.disabled ? (zh ? "已是最小字号" : "Minimum font size") : (zh ? "缩小阅读字号" : "Decrease font size");
    up.title = up.disabled ? (zh ? "已是最大字号" : "Maximum font size") : (zh ? "放大阅读字号" : "Increase font size");
    toggle.title = settings + " · " + names[level - 1] + " (" + level + "/" + sizes.length + ")";
    for (const button of [down, up, toggle]) button.setAttribute("aria-label", button.title);
    heading.textContent = label;
    classic.textContent = zh ? "经典三栏" : "Classic";
    compact.textContent = zh ? "紧凑审阅" : "Compact";
    reset.textContent = zh ? "恢复默认" : "Reset to default";
    choices.forEach((button, index) => {
      button.textContent = zh ? "字" : "A";
      button.title = names[index] + " · " + sizes[index] + "px";
      button.setAttribute("aria-label", button.title);
      button.setAttribute("aria-pressed", String(index + 1 === level));
    });
  }

  function setOpen(open: boolean) {
    picker.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    if (open) choices[level - 1].focus({ preventScroll: true });
  }

  function selectLevel(next: number) {
    change(next);
    setOpen(false);
    toggle.focus({ preventScroll: true });
  }

  function change(next: number, persist = true) {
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
    if (!persist) return;
    try {
      localStorage.setItem(storageKey, String(level));
    } catch {
      notify(language === "zh" ? "字号已调整，但无法保存偏好，重开后可能需要重新选择。" :
        "Font size changed, but the preference could not be saved.");
    }
  }

  down.addEventListener("click", () => change(level - 1));
  up.addEventListener("click", () => change(level + 1));
  toggle.addEventListener("click", () => setOpen(picker.hidden));
  reset.addEventListener("click", () => selectLevel(defaultLevel));
  group.addEventListener("keydown", event => {
    if (picker.hidden) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      toggle.focus();
      return;
    }
    const index = choices.indexOf(event.target as HTMLButtonElement);
    if (index >= 0 && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      choices[index + (event.key === "ArrowRight" ? 1 : -1)]?.focus();
    }
  });
  function dismissOutside(event: Event) {
    if (!picker.hidden && !group.contains(event.target as Node)) setOpen(false);
  }
  document.addEventListener("pointerdown", dismissOutside);
  document.addEventListener("focusin", dismissOutside);
  window.addEventListener("storage", event => {
    if (event.key === storageKey || event.key === null) change(loadLevel(), false);
  });
  render();
  return {
    setVisible(visible: boolean) {
      setOpen(false);
      group.classList.toggle("hidden", !visible);
      layout();
    },
    setLanguage(lang: "zh" | "en") { language = lang; render(); },
  };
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
  if (preview.querySelector(":scope > table")) {
    const column = document.createElement("div");
    column.className = "reading-column";
    while (preview.firstChild) column.appendChild(preview.firstChild);
    preview.appendChild(column);
  }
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
