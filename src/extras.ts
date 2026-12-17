// 公式、提示框、脚注，以及汇总 mermaid 图表的入口。
// 公式先输出带原文的占位（$…$），阅读视图再按需加载 KaTeX 替换；导出 HTML 用 MathML，不依赖字体和脚本。
import type { MarkdownIt } from "markdown-it";
import type { Token } from "markdown-it";
import texmath from "markdown-it-texmath";
import footnote from "markdown-it-footnote";
import { enableDiagrams, renderDiagrams, staticDiagrams, DIAGRAM_EXPORT_CSS } from "./diagram";
import { addCodeCopy } from "./blockTools";

type Lang = "zh" | "en";
type Katex = typeof import("katex").default;

const ALERTS = {
  zh: { note: "说明", tip: "提示", important: "重要", warning: "警告", caution: "注意" },
  en: { note: "Note", tip: "Tip", important: "Important", warning: "Warning", caution: "Caution" },
};
type AlertType = keyof typeof ALERTS.zh;

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// ---------- 提示框：> [!NOTE] 等五种，写法与 GitHub 一致 ----------
const ALERT_MARK = /^\[!(note|tip|important|warning|caution)\][ \t]*(?:\n|$)/i;

function markAlerts(tokens: Token[]) {
  for (let i = 0; i + 2 < tokens.length; i++) {
    const [open, para, inline] = [tokens[i], tokens[i + 1], tokens[i + 2]];
    if (open.type !== "blockquote_open" || para.type !== "paragraph_open" || inline.type !== "inline") continue;
    const match = inline.content.match(ALERT_MARK);
    if (!match) continue;
    const type = match[1].toLowerCase() as AlertType;
    // 此时行内内容尚未解析，改 content 即可
    inline.content = inline.content.slice(match[0].length);
    if (!inline.content.trim()) {
      para.hidden = true;
      tokens[i + 3].hidden = true; // 只有标记的一行不留空段落
    }
    let depth = 0;
    for (let j = i; j < tokens.length; j++) {
      if (tokens[j].type === "blockquote_open") depth++;
      if (tokens[j].type === "blockquote_close" && --depth === 0) {
        tokens[j].meta = { alert: type };
        break;
      }
    }
    open.meta = { alert: type };
  }
}

function enableAlerts(md: MarkdownIt) {
  md.core.ruler.after("block", "alerts", state => markAlerts(state.tokens));
  const open = md.renderer.rules.blockquote_open;
  const close = md.renderer.rules.blockquote_close;
  md.renderer.rules.blockquote_open = (tokens, idx, options, env, self) => {
    const type = tokens[idx].meta?.alert as AlertType | undefined;
    if (!type) return open ? open(tokens, idx, options, env, self) : self.renderToken(tokens, idx, options);
    const title = ALERTS[(env?.lang as Lang) ?? "zh"]?.[type] ?? ALERTS.zh[type];
    return `<div class="markdown-alert markdown-alert-${type}"><p class="markdown-alert-title">${title}</p>\n`;
  };
  md.renderer.rules.blockquote_close = (tokens, idx, options, env, self) => {
    if (tokens[idx].meta?.alert) return "</div>\n";
    return close ? close(tokens, idx, options, env, self) : self.renderToken(tokens, idx, options);
  };
}

// ---------- 公式：$…$ 行内，$$…$$ 独立成行 ----------
function mathHolder(tex: string, display: boolean, eqno = ""): string {
  const text = escapeHtml(tex);
  if (!display) return `<span class="math" data-tex="${text}">$${text}$</span>`;
  const no = eqno ? ` data-eqno="${escapeHtml(eqno)}"` : "";
  return `<div class="math math-display" data-tex="${text}"${no}>$$${text}$$</div>\n`;
}

// 行内 $…$ 比插件更严，避免「价格 $5 和 $10」这类货币被当成公式：
// 到下一个未转义的 $ 为止；内容首尾不能是空白、不能含反引号；开头 $ 前和结尾 $ 后不能紧挨数字。
const isDigit = (c: string | undefined) => !!c && c >= "0" && c <= "9";
type InlineRule = Parameters<MarkdownIt["inline"]["ruler"]["at"]>[1];
const inlineDollar: InlineRule = (state, silent) => {
  const src = state.src;
  const start = state.pos;
  if (src[start] !== "$" || src[start + 1] === "$") return false;
  if (src[start - 1] === "\\" || isDigit(src[start - 1])) return false;
  let end = start + 1;
  while (end < state.posMax && (src[end] !== "$" || src[end - 1] === "\\")) end++;
  if (end >= state.posMax) return false;
  const tex = src.slice(start + 1, end);
  if (!tex || /^\s|\s$|`/.test(tex) || isDigit(src[end + 1])) return false;
  if (!silent) state.push("math_inline", "math", 0).content = tex;
  state.pos = end + 1;
  return true;
};

function enableMath(md: MarkdownIt) {
  md.use(texmath, { engine: { renderToString: () => "" }, delimiters: "dollars" });
  md.inline.ruler.at("math_inline", inlineDollar);
  const rules = md.renderer.rules;
  rules.math_inline = (tokens, idx) => mathHolder(tokens[idx].content, false);
  rules.math_inline_double = (tokens, idx) => mathHolder(tokens[idx].content, true);
  rules.math_block = (tokens, idx) => mathHolder(tokens[idx].content, true);
  rules.math_block_eqno = (tokens, idx) => mathHolder(tokens[idx].content, true, tokens[idx].info);
}

let katexLoader: Promise<Katex> | null = null;
function loadKatex(): Promise<Katex> {
  katexLoader ??= Promise.all([import("katex"), import("katex/dist/katex.min.css")]).then(([m]) => m.default);
  katexLoader.catch(() => { katexLoader = null; });
  return katexLoader;
}

// 写错的公式由 KaTeX 标红显示原文，鼠标悬停可看原因；KaTeX 加载失败则保留 $…$ 原文。
async function renderMath(root: HTMLElement, output: "html" | "mathml") {
  const items = [...root.querySelectorAll<HTMLElement>(".math[data-tex]")];
  if (!items.length) return;
  let katex: Katex;
  try {
    katex = await loadKatex();
  } catch {
    return;
  }
  for (const el of items) {
    const display = el.classList.contains("math-display");
    el.innerHTML = katex.renderToString(el.dataset.tex ?? "", { displayMode: display, throwOnError: false, output, strict: "ignore" });
    if (el.dataset.eqno) el.insertAdjacentHTML("beforeend", `<span class="math-eqno">(${escapeHtml(el.dataset.eqno)})</span>`);
    el.removeAttribute("data-tex");
  }
}

// ---------- 汇总入口 ----------
export function enableExtras(md: MarkdownIt) {
  md.use(footnote).use(enableAlerts).use(enableMath).use(enableDiagrams);
}

// 阅读视图：公式和图表各自异步替换，互不阻塞。
export function renderExtras(root: HTMLElement, dark: boolean, lang: Lang) {
  addCodeCopy(root, lang);
  void renderMath(root, "html");
  void renderDiagrams(root, dark, lang);
}

// 导出 HTML 用 MathML（独立文件里没有 KaTeX 字体）；打印在本窗口内，用与阅读一致的 HTML 排版。
export async function staticExtras(html: string, lang: Lang, target: "file" | "print"): Promise<string> {
  const root = document.createElement("div");
  root.innerHTML = await staticDiagrams(html, lang);
  await renderMath(root, target === "file" ? "mathml" : "html");
  return root.innerHTML;
}

export const EXTRAS_EXPORT_CSS = DIAGRAM_EXPORT_CSS + `
.math-display { margin: 1em 0; overflow-x: auto; text-align: center; }
.math-display math { font-size: 1.15em; }
.math-eqno { float: right; }
.markdown-alert { margin: .9em 0; padding: .4em 1em; border-left: 3px solid var(--alert, #1f5cff); }
.markdown-alert > :last-child { margin-bottom: .4em; }
.markdown-alert-title { margin: .2em 0; font-weight: 600; color: var(--alert, #1f5cff); }
.markdown-alert-note { --alert: #1f5cff; } .markdown-alert-tip { --alert: #248a3d; }
.markdown-alert-important { --alert: #8250df; } .markdown-alert-warning { --alert: #9a6700; }
.markdown-alert-caution { --alert: #d70015; }
.footnotes-sep { margin-top: 2em; } .footnotes { font-size: .9em; color: #555; }
.footnote-ref a, .footnote-backref { text-decoration: none; }`;
