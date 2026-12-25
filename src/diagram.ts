// mermaid 图表：阅读模式画成图，可逐张切回代码；导出与打印嵌入静态 SVG。
// mermaid 体积较大，只在文档里真有 ```mermaid 代码块时才加载。
import type { MarkdownIt } from "markdown-it";
import { currentPalette, diagramColors } from "./diagramTheme";
import { openDiagram, watchEdges, zoomLabel } from "./diagramView";
import type { Palette } from "./theme";
import { TOOL_TEXT, toolButton, flash, copyPlain, copyPng, savePng, svgToPng, wrapCodeCopy } from "./blockTools";

type Mermaid = typeof import("mermaid").default;
type Lang = "zh" | "en";

const TEXT = {
  zh: { diagram: "图", code: "代码", label: "图表显示方式", error: "图表语法有误，下面显示的是代码：" },
  en: { diagram: "Diagram", code: "Code", label: "Diagram view", error: "Diagram syntax error. Showing the code below:" },
};

// 图内文字统一按 16px 排版，阅读视图再按正文字号等比缩放。间距比 mermaid 默认值紧凑，文档里自带的 init 设置仍优先。
const BASE_SIZE = 16;
const COMPACT = {
  flowchart: { padding: 8, nodeSpacing: 32, rankSpacing: 32, subGraphTitleMargin: { top: 4, bottom: 16 } }, // 分组标题下留出箭头的位置
  state: { nodeSpacing: 32, rankSpacing: 32 },
  sequence: { width: 120, height: 40, actorMargin: 40, messageMargin: 28 },
};

let loader: Promise<Mermaid> | null = null;
let seq = 0;
let queue: Promise<unknown> = Promise.resolve();

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// 只认 info 第一个词为 mermaid 的代码块，其余交给原来的渲染。
export function enableDiagrams(md: MarkdownIt) {
  const fallback = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    if (token.info.trim().split(/\s+/)[0].toLowerCase() !== "mermaid") return fallback(tokens, idx, options, env, self);
    return `<figure class="diagram" data-view="diagram"><pre class="hljs diagram-source"><code>${escapeHtml(token.content)}</code></pre></figure>\n`;
  };
}

function loadMermaid(): Promise<Mermaid> {
  loader ??= import("mermaid").then(m => m.default);
  loader.catch(() => { loader = null; });
  return loader;
}

// 菱形的边长随文字宽加高增长，长判断写成一行会撑得很大。流程图里超过 8 个字宽的判断分成几行。
// 只处理纯文字，已有换行、公式或转义的保持原样。只影响画图，不改文档和「代码」视图。
export function wrapDecisions(source: string): string {
  if (!/^\s*(?:flowchart|graph)\b/m.test(source)) return source;
  return source.replace(/([\p{L}\p{N}_])\{("?)([^{}"\n]+)\2\}(?!\})/gu, (all, id: string, quote: string, label: string) => {
    if (/[<>&#`\\$]/.test(label)) return all;
    const parts = label.trim().match(/[\x21-\x7e]+\s*|[^\x21-\x7e][，。、；：？！）》」』”]*/gu) ?? [];
    const widths = parts.map(part => [...part].reduce((n, ch) => n + (ch.charCodeAt(0) < 128 ? 0.55 : 1), 0));
    const total = widths.reduce((a, b) => a + b, 0);
    if (total <= 8) return all;
    // 行高约 1.5 个字，宽加高最小时的行宽约为 √(1.5 × 总宽)，再按行数均分，避免末行只剩一个字
    const width = total / Math.ceil(total / Math.max(6, Math.sqrt(1.5 * total)));
    const lines = [""];
    let used = 0;
    parts.forEach((part, i) => {
      if (used && used + widths[i] / 2 > width) { lines.push(""); used = 0; }
      lines[lines.length - 1] += part;
      used += widths[i];
    });
    return `${id}{${quote}${lines.map(line => line.trim()).join("<br/>")}${quote}}`;
  });
}

// 同一时间只跑一张图，避免主题初始化互相覆盖。
// plain：文字用 SVG 原生文本而不是 HTML，转 PNG 时画布才不会被浏览器判为不安全。
function renderSvg(source: string, palette: Palette, plain = false): Promise<string> {
  const job = queue.then(async () => {
    const mermaid = await loadMermaid();
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      ...diagramColors(source, palette),
      fontFamily: getComputedStyle(document.body).fontFamily,
      htmlLabels: !plain,
      ...COMPACT,
      flowchart: { ...COMPACT.flowchart, htmlLabels: !plain },
    });
    const id = "mermaid-" + ++seq;
    try {
      const { svg } = await mermaid.render(id, wrapDecisions(source));
      return svg;
    } finally {
      document.getElementById(id)?.remove();
      document.getElementById("d" + id)?.remove();
    }
  });
  queue = job.catch(() => undefined);
  return job;
}

// 图中文字与正文同大，调阅读字号时由 CSS 直接缩放，不用重画。放不下时在图内横向滚动，不压缩到看不清。
// 导出的 HTML 没有 --reading-size，按 16px 输出，与导出正文一致。
function svgElement(svg: string): SVGSVGElement {
  const box = document.createElement("div");
  box.innerHTML = svg;
  const el = box.querySelector("svg")!;
  const width = el.viewBox?.baseVal?.width;
  el.style.maxWidth = "none";
  if (width) {
    el.setAttribute("width", String(Math.ceil(width)));
    el.style.width = `calc(var(--reading-size, ${BASE_SIZE}px) * ${width / BASE_SIZE})`;
  }
  el.removeAttribute("height");
  return el;
}

function errorNote(lang: Lang, e: unknown): HTMLElement {
  const p = document.createElement("p");
  p.className = "diagram-error";
  const reason = (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 200);
  p.textContent = TEXT[lang].error + (reason ? " " + reason : "");
  return p;
}

function setView(figure: HTMLElement, view: "diagram" | "code", lang: Lang) {
  figure.dataset.view = view;
  figure.querySelectorAll<HTMLButtonElement>(".diagram-switch button").forEach(btn => {
    btn.setAttribute("aria-pressed", String(btn.dataset.view === view));
  });
  const copy = figure.querySelector<HTMLButtonElement>(".diagram-copy");
  if (copy && !copy.classList.contains("is-failed")) {
    copy.textContent = copy.dataset.label = TOOL_TEXT[lang][view === "code" ? "copyCode" : "copyImage"];
  }
}

const sourceOf = (figure: HTMLElement) => figure.querySelector(".diagram-source code")?.textContent ?? "";
const pngOf = (figure: HTMLElement) => renderSvg(sourceOf(figure), "light", true).then(svgToPng);

// 右上角工具条：「图 / 代码」切换，复制（看图时复制图片，看代码时复制代码），存为 PNG。
function tools(figure: HTMLElement, lang: Lang): HTMLElement {
  const box = document.createElement("div");
  box.className = "diagram-tools";
  const text = TOOL_TEXT[lang];
  const copy = toolButton(text.copyCode, "diagram-action diagram-copy", async btn => {
    if (figure.dataset.view !== "diagram") {
      const ok = await copyPlain(sourceOf(figure));
      return flash(btn, ok ? text.copied : text.copyFailed, ok);
    }
    const ok = await copyPng(pngOf(figure));
    flash(btn, ok ? text.copied : text.imageFailed, ok);
  });
  const savePngBtn = toolButton(text.savePng, "diagram-action diagram-save", async btn => {
    const figures = [...(figure.parentElement?.querySelectorAll("figure.diagram") ?? [])];
    const ok = await savePng(pngOf(figure), lang, figures.indexOf(figure) + 1);
    if (ok !== null) flash(btn, ok ? text.saved : text.saveFailed, ok);
  });
  const enlarge = toolButton(zoomLabel(lang), "diagram-action diagram-enlarge", () => {
    const svg = figure.querySelector<SVGSVGElement>(".diagram-canvas svg");
    if (svg) openDiagram(svg, lang);
  });
  box.append(switcher(figure, lang), enlarge, copy, savePngBtn);
  return box;
}

function switcher(figure: HTMLElement, lang: Lang): HTMLElement {
  const bar = document.createElement("div");
  bar.className = "diagram-switch";
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", TEXT[lang].label);
  for (const view of ["diagram", "code"] as const) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.view = view;
    btn.textContent = TEXT[lang][view];
    btn.addEventListener("click", () => setView(figure, view, lang));
    bar.appendChild(btn);
  }
  return bar;
}

// 阅读视图：每张图加「图 / 代码」切换。换主题时重画，保留各自的切换状态。
export async function renderDiagrams(root: HTMLElement, lang: Lang) {
  const palette = currentPalette();
  const figures = [...root.querySelectorAll<HTMLElement>("figure.diagram")];
  for (const figure of figures) {
    const view = figure.querySelector(".diagram-switch") ? (figure.dataset.view as "diagram" | "code") : "diagram";
    const source = sourceOf(figure);
    let canvas: HTMLElement;
    try {
      const svg = svgElement(await renderSvg(source, palette));
      if (!figure.isConnected) return; // 预览已换成新内容，丢弃过期结果
      canvas = document.createElement("div");
      canvas.className = "diagram-canvas";
      canvas.appendChild(svg);
      svg.addEventListener("click", e => {
        if (getSelection()?.isCollapsed !== false && !(e.target as Element).closest("a")) openDiagram(svg, lang);
      });
    } catch (e) {
      if (!figure.isConnected) return;
      figure.querySelectorAll(".diagram-tools, .diagram-canvas, .diagram-error").forEach(el => el.remove());
      figure.prepend(errorNote(lang, e));
      const pre = figure.querySelector<HTMLElement>(".diagram-source");
      if (pre) wrapCodeCopy(pre, lang);
      figure.dataset.view = "error";
      continue;
    }
    figure.querySelectorAll(".diagram-tools, .diagram-canvas, .diagram-error").forEach(el => el.remove());
    figure.prepend(tools(figure, lang), canvas);
    setView(figure, view, lang);
    watchEdges(figure, canvas);
  }
}

// 导出 HTML / 打印：图换成静态 SVG，固定浅色；画不出的保留代码并注明原因。
export async function staticDiagrams(html: string, lang: Lang): Promise<string> {
  if (!html.includes('class="diagram"')) return html;
  const root = document.createElement("div");
  root.innerHTML = html;
  for (const figure of root.querySelectorAll<HTMLElement>("figure.diagram")) {
    const source = figure.querySelector(".diagram-source code")?.textContent ?? "";
    try {
      const svg = svgElement(await renderSvg(source, "light"));
      svg.style.maxWidth = "100%";
      svg.style.height = "auto";
      figure.replaceChildren(svg);
    } catch (e) {
      figure.prepend(errorNote(lang, e));
    }
  }
  return root.innerHTML;
}

export const DIAGRAM_EXPORT_CSS = `
figure.diagram { margin: 0 0 16px; text-align: center; overflow-x: auto; }
.diagram-error { color: #b42318; font-size: 13px; text-align: left; }`;
