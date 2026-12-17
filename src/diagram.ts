// mermaid 图表：阅读模式画成图，可逐张切回代码；导出与打印嵌入静态 SVG。
// mermaid 体积较大，只在文档里真有 ```mermaid 代码块时才加载。
import type { MarkdownIt } from "markdown-it";

type Mermaid = typeof import("mermaid").default;
type Lang = "zh" | "en";

const TEXT = {
  zh: { diagram: "图", code: "代码", label: "图表显示方式", error: "图表语法有误，下面显示的是代码：" },
  en: { diagram: "Diagram", code: "Code", label: "Diagram view", error: "Diagram syntax error. Showing the code below:" },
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

// 同一时间只跑一张图，避免主题初始化互相覆盖。
function renderSvg(source: string, dark: boolean): Promise<string> {
  const job = queue.then(async () => {
    const mermaid = await loadMermaid();
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: dark ? "dark" : "default",
      fontFamily: getComputedStyle(document.body).fontFamily,
    });
    const id = "mermaid-" + ++seq;
    try {
      const { svg } = await mermaid.render(id, source);
      return svg;
    } finally {
      document.getElementById(id)?.remove();
      document.getElementById("d" + id)?.remove();
    }
  });
  queue = job.catch(() => undefined);
  return job;
}

// 图保持原始宽度，放不下时在图内横向滚动，不缩小到看不清。
function svgElement(svg: string): SVGSVGElement {
  const box = document.createElement("div");
  box.innerHTML = svg;
  const el = box.querySelector("svg")!;
  const width = el.viewBox?.baseVal?.width;
  el.style.maxWidth = "none";
  if (width) el.setAttribute("width", String(Math.ceil(width)));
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

function setView(figure: HTMLElement, view: "diagram" | "code") {
  figure.dataset.view = view;
  figure.querySelectorAll<HTMLButtonElement>(".diagram-switch button").forEach(btn => {
    btn.setAttribute("aria-pressed", String(btn.dataset.view === view));
  });
}

function toolbar(figure: HTMLElement, lang: Lang): HTMLElement {
  const bar = document.createElement("div");
  bar.className = "diagram-switch";
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", TEXT[lang].label);
  for (const view of ["diagram", "code"] as const) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.view = view;
    btn.textContent = TEXT[lang][view];
    btn.addEventListener("click", () => setView(figure, view));
    bar.appendChild(btn);
  }
  return bar;
}

// 阅读视图：每张图加「图 / 代码」切换。换主题时重画，保留各自的切换状态。
export async function renderDiagrams(root: HTMLElement, dark: boolean, lang: Lang) {
  const figures = [...root.querySelectorAll<HTMLElement>("figure.diagram")];
  for (const figure of figures) {
    const source = figure.querySelector(".diagram-source code")?.textContent ?? "";
    const view = figure.querySelector(".diagram-switch") ? (figure.dataset.view as "diagram" | "code") : "diagram";
    let canvas: HTMLElement;
    try {
      const svg = svgElement(await renderSvg(source, dark));
      if (!figure.isConnected) return; // 预览已换成新内容，丢弃过期结果
      canvas = document.createElement("div");
      canvas.className = "diagram-canvas";
      canvas.appendChild(svg);
    } catch (e) {
      if (!figure.isConnected) return;
      figure.querySelectorAll(".diagram-switch, .diagram-canvas, .diagram-error").forEach(el => el.remove());
      figure.prepend(errorNote(lang, e));
      figure.dataset.view = "error";
      continue;
    }
    figure.querySelectorAll(".diagram-switch, .diagram-canvas, .diagram-error").forEach(el => el.remove());
    figure.prepend(toolbar(figure, lang), canvas);
    setView(figure, view);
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
      const svg = svgElement(await renderSvg(source, false));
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
