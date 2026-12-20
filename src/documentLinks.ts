import type { MarkdownIt } from "markdown-it";

type DocumentTarget = { path: string; fragment: string } | "needsPath" | "invalid" | null;

// 先分离片段再解码。文件名中的 %23 是井号，不能被当作标题分隔符。
export function documentTarget(href: string, source: string | null): DocumentTarget {
  const hash = href.indexOf("#");
  const raw = (hash < 0 ? href : href.slice(0, hash)).split("?")[0];
  let path: string, fragment: string;
  try {
    path = decodeURIComponent(raw).replace(/\\/g, "/");
    fragment = hash < 0 ? "" : decodeURIComponent(href.slice(hash + 1));
  } catch {
    return "invalid";
  }
  if (!path && href.startsWith("#")) return { path: source ?? "", fragment };
  if (!/\.(md|markdown)$/i.test(path)) return null;
  if (/^file:\/\/\/(?!\/)/i.test(path)) path = path.slice(7);
  if (/^\/\/|[\u0000-\u001f]/.test(path)) return null;
  path = path.replace(/^\/([a-z]:\/)/i, "$1");
  const drive = /^[a-z]:\//i;
  if (!drive.test(path) && /^[a-z][\w+.-]*:/i.test(path)) return null;

  const base = source?.replace(/\\/g, "/");
  if (!path.startsWith("/") && !drive.test(path)) {
    if (!base) return "needsPath";
    path = base.slice(0, base.lastIndexOf("/") + 1) + path;
  } else if (path.startsWith("/") && base && drive.test(base)) {
    path = base.slice(0, 2) + path;
  }
  const windows = drive.test(path);
  const share = path.startsWith("//"); // 仅可能继承自当前文件所在的共享目录
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (parts.length > (windows ? 1 : share ? 2 : 0)) parts.pop();
    } else {
      parts.push(part);
    }
  }
  const resolved = windows || share ? (share ? "\\\\" : "") + parts.join("\\") : "/" + parts.join("/");
  return { path: resolved, fragment };
}

// 仅阅读预览接受本地 Markdown 的 file:/// URL。导出、复制仍沿用默认校验。
export function renderReading(md: MarkdownIt, text: string, lang: string) {
  const validate = md.validateLink;
  md.validateLink = url => {
    if (validate(url)) return true;
    if (!/^file:\/\/\//i.test(url)) return false;
    const target = documentTarget(url, null);
    return !!target && typeof target === "object";
  };
  try {
    return md.render(text, { reading: true, lang });
  } finally {
    md.validateLink = validate;
  }
}

function slug(text: string) {
  return text.trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "").replace(/\s+/g, "-");
}

export function jumpToFragment(preview: HTMLElement, fragment: string) {
  if (!fragment) {
    preview.scrollTop = 0;
    return true;
  }
  // 脚注编号、脚注返回和大纲生成的 ID 优先，其次按标题或常见的连字符锚点定位。
  let target = preview.querySelector<HTMLElement>("#" + CSS.escape(fragment));
  if (!target) {
    const headings = [...preview.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6")];
    target = headings.find(h => h.textContent?.trim() === fragment) ?? null;
    if (!target) {
      target = headings[headingFragments(headings).indexOf(slug(fragment))] ?? null;
    }
  }
  target?.scrollIntoView({ block: "start" });
  return !!target;
}

// 复制和打开使用同一份重复标题编号。遇到与原文或大纲 ID 冲突的锚点，使用本节 ID。
export function headingFragments(headings: HTMLElement[]) {
  const seen = new Set<string>();
  const literal = new Map<string, HTMLElement>();
  for (const h of headings) if (!literal.has(h.textContent ?? "")) literal.set(h.textContent ?? "", h);
  return headings.map(h => {
    const base = slug(h.textContent ?? "");
    let id = base, index = 0;
    while (seen.has(id)) id = base + "-" + ++index;
    seen.add(id);
    if (h.id && (!base || /^heading-\d+$/.test(id) || (literal.has(id) && literal.get(id) !== h))) return h.id;
    return id;
  });
}
