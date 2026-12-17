// 阅读模式里代码块和图表的小工具：复制代码、复制图片、存为 PNG。
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";

type Lang = "zh" | "en";

export const TOOL_TEXT = {
  zh: {
    copyCode: "复制代码", copyImage: "复制图片", savePng: "存为 PNG", copied: "已复制", saved: "已保存",
    copyFailed: "复制失败", imageFailed: "复制失败，可改用存为 PNG", saveFailed: "保存失败", fileName: "图表",
  },
  en: {
    copyCode: "Copy code", copyImage: "Copy image", savePng: "Save PNG", copied: "Copied", saved: "Saved",
    copyFailed: "Copy failed", imageFailed: "Copy failed. Try Save PNG.", saveFailed: "Save failed", fileName: "diagram",
  },
};

// 按钮上直接反馈结果，1.6 秒后恢复原文字；失败多停一会儿。
export function flash(btn: HTMLButtonElement, text: string, ok: boolean) {
  const label = btn.dataset.label ?? btn.textContent ?? "";
  btn.dataset.label = label;
  btn.textContent = text;
  btn.classList.toggle("is-failed", !ok);
  window.clearTimeout(Number(btn.dataset.timer));
  btn.dataset.timer = String(window.setTimeout(() => {
    btn.textContent = label;
    btn.classList.remove("is-failed");
  }, ok ? 1600 : 4000));
}

export function toolButton(text: string, className: string, onClick: (btn: HTMLButtonElement) => void): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = className;
  btn.textContent = text;
  btn.addEventListener("click", () => onClick(btn));
  return btn;
}

// 纯文本复制：先走临时选区 + 系统复制（WKWebView 下最稳），不行再用剪贴板接口。
export async function copyPlain(text: string): Promise<boolean> {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  const previous = document.activeElement;
  ta.select();
  let done = false;
  try {
    done = document.execCommand("copy");
  } catch {
    done = false;
  }
  ta.remove();
  if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
  if (done) return true;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// 代码块右上角放「复制代码」，悬停或键盘聚焦时出现。
export function wrapCodeCopy(pre: HTMLElement, lang: Lang) {
  if (pre.parentElement?.classList.contains("code-block")) return;
  const wrap = document.createElement("div");
  wrap.className = "code-block";
  pre.replaceWith(wrap);
  const btn = toolButton(TOOL_TEXT[lang].copyCode, "code-copy", async b => {
    const ok = await copyPlain(pre.querySelector("code")?.textContent ?? pre.textContent ?? "");
    flash(b, ok ? TOOL_TEXT[lang].copied : TOOL_TEXT[lang].copyFailed, ok);
  });
  wrap.append(btn, pre);
}

// 图表里的代码由图表自己的工具条负责；画不出的图退回代码时再单独加。
export function addCodeCopy(root: HTMLElement, lang: Lang) {
  root.querySelectorAll<HTMLElement>("pre").forEach(pre => { if (!pre.closest("figure.diagram")) wrapCodeCopy(pre, lang); });
}

// ---------- 图表转 PNG ----------
// 传入不含 HTML 标签的 SVG（mermaid 关掉 htmlLabels 后的结果），画到 2 倍画布上，白底。
export async function svgToPng(svg: string): Promise<Blob> {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const el = doc.documentElement;
  const box = el.getAttribute("viewBox")?.split(/[\s,]+/).map(Number) ?? [];
  const width = Math.ceil(box[2] || Number.parseFloat(el.getAttribute("width") ?? "") || 800);
  const height = Math.ceil(box[3] || Number.parseFloat(el.getAttribute("height") ?? "") || 600);
  el.setAttribute("width", String(width));
  el.setAttribute("height", String(height));
  el.removeAttribute("style");
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(el)], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error("toBlob"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Safari 要求在点击当下就调用 clipboard.write，所以把还没生成好的图片以 Promise 交进去。
export async function copyPng(png: Promise<Blob>): Promise<boolean> {
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    return true;
  } catch {
    return false;
  }
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

// 返回 null 表示用户取消了保存框。
export async function savePng(png: Promise<Blob>, lang: Lang, index: number): Promise<boolean | null> {
  const path = await save({
    defaultPath: `${TOOL_TEXT[lang].fileName}-${index}.png`,
    filters: [{ name: "PNG", extensions: ["png"] }],
  });
  if (!path) return null;
  try {
    await invoke("write_binary", { path, dataBase64: await blobToBase64(await png) });
    return true;
  } catch {
    return false;
  }
}
