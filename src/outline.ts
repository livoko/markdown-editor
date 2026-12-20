// 只识别文首有键值且闭合的 YAML 信息块，避免末尾的 --- 被当成二级标题下划线。
// 返回行数，让编辑器仍以原始文档的行号跳转。无法确认时原样显示。
export function frontMatterLines(line: (number: number) => string | undefined) {
  if (!/^\uFEFF?---[ \t]*$/.test(line(1) ?? "")) return 0;
  let hasField = false;
  for (let i = 2; ; i++) {
    const text = line(i);
    if (text === undefined) return 0;
    if (/^(?:---|\.\.\.)[ \t]*$/.test(text)) return hasField ? i : 0;
    if (/^\s*$|^#/.test(text)) continue;
    if (hasField && /^(?:[ \t]|- )/.test(text)) continue;
    if (!/^[\p{L}_][\p{L}\p{N}_. -]*:(?:\s|$)/u.test(text)) return 0;
    hasField = true;
  }
}

// 保留原字段顺序及多行值。不解析或执行字段中的 Markdown、链接和 HTML。
export function prepareOutline(nav: HTMLElement, label: string, hasChapters: boolean, metadata: string) {
  const previous = nav.querySelector("details");
  const expanded = previous?.open ?? !nav.matches(".compact #outline");
  nav.replaceChildren();
  nav.setAttribute("aria-label", label);
  nav.classList.toggle("empty", !hasChapters && !metadata);
  if (metadata) {
    const info = document.createElement("details");
    info.className = "document-info";
    info.open = expanded;
    const summary = document.createElement("summary");
    summary.textContent = document.documentElement.lang === "en" ? "Document info" : "文档信息";
    const body = document.createElement("div");
    body.className = "info-fields";
    let field: HTMLElement | undefined;
    for (const line of metadata.split("\n")) {
      if (!line.trim() || line.startsWith("#")) continue;
      if (field && /^(?:[ \t]|- )/.test(line)) {
        field.append("\n" + line);
      } else {
        field = document.createElement("div");
        field.textContent = line;
        body.append(field);
      }
    }
    info.append(summary, body);
    nav.append(info);
  }
  if (hasChapters) {
    const title = document.createElement("div");
    title.className = "outline-title";
    title.textContent = label;
    const search = document.createElement("button");
    search.className = "heading-search";
    search.type = "button";
    search.title = document.documentElement.lang.startsWith("zh") ? "搜索章节标题" : "Find a heading";
    search.setAttribute("aria-label", search.title);
    search.innerHTML = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="6.5" cy="6.5" r="4.5"/><path d="m10 10 4 4"/></svg>';
    title.append(search);
    nav.append(title);
  }
}

// 只有文首唯一的一级标题才是文档名。多个同级章节要完整保留。
export function chapters<T extends { level: number }>(items: T[], startsWithTitle: boolean) {
  if (!startsWithTitle || items[0]?.level !== 1 || items.slice(1).some(h => h.level === 1)) return items;
  return items.slice(1).map(h => ({ ...h, level: h.level - 1 }));
}

export function markChapter(nav: HTMLElement, next: HTMLElement | undefined) {
  const previous = nav.querySelector("a.active");
  if (!next || previous === next) return;
  previous?.classList.remove("active");
  previous?.removeAttribute("aria-current");
  next.classList.add("active");
  next.setAttribute("aria-current", "location");
  const item = next.getBoundingClientRect(), box = nav.getBoundingClientRect();
  if (item.top < box.top || item.bottom > box.bottom || item.left < box.left || item.right > box.right) {
    next.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

export function initOutline(preview: HTMLElement, nav: HTMLElement) {
  let items: { heading: HTMLElement; link: HTMLElement }[] = [];
  let frame = 0;
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
  }
  // 点击时保持所选章，尤其是页尾几节都贴着同一个滚动终点的情况。
  function jump(heading: HTMLElement, link: HTMLElement) {
    stop();
    markChapter(nav, link);
    const start = preview.scrollTop;
    const offset = heading.getBoundingClientRect().top - preview.getBoundingClientRect().top;
    const target = Math.max(0, Math.min(start + offset - 16, preview.scrollHeight - preview.clientHeight));
    const time = performance.now();
    const instant = matchMedia("(prefers-reduced-motion: reduce)").matches;
    function step(now: number) {
      const p = instant ? 1 : Math.min(1, Math.max(0, (now - time) / 260));
      preview.scrollTop = start + (target - start) * (1 - (1 - p) ** 3);
      frame = requestAnimationFrame(p < 1 ? step : stop);
    }
    step(time);
  }
  function sync() {
    if (frame || !items.length || !preview.clientHeight) return;
    const top = preview.getBoundingClientRect().top;
    let current = items[0];
    if (preview.scrollTop > 0 && preview.scrollTop + preview.clientHeight >= preview.scrollHeight - 1) {
      current = items[items.length - 1];
    } else {
      for (const item of items) {
        if (item.heading.getBoundingClientRect().top - top > 24) break;
        current = item;
      }
    }
    markChapter(nav, current.link);
  }
  for (const event of ["wheel", "touchstart", "pointerdown", "keydown"]) {
    preview.addEventListener(event, stop, { passive: true });
  }
  preview.addEventListener("scroll", sync, { passive: true });
  function dismissInfo(event: Event) {
    const info = nav.querySelector<HTMLDetailsElement>(".compact .document-info[open]");
    if (!info) return;
    if (event instanceof KeyboardEvent) {
      if (event.key !== "Escape") return;
      info.querySelector("summary")?.focus();
    } else if (info.contains(event.target as Node)) return;
    info.open = false;
  }
  document.addEventListener("click", dismissInfo);
  document.addEventListener("keydown", dismissInfo);
  return (label: string, metadata: string) => {
    stop();
    const root = preview.querySelector(":scope > .reading-column") ?? preview;
    const all = Array.from(root.querySelectorAll<HTMLElement>("h1,h2,h3,h4"),
      heading => ({ heading, level: Number(heading.tagName[1]) }));
    const list = chapters(all, root.firstElementChild === all[0]?.heading);
    prepareOutline(nav, label, !!list.length, metadata);
    items = list.map(({ heading, level }, i) => {
      const link = document.createElement("a");
      heading.id = "heading-" + i;
      link.href = "#" + heading.id;
      link.textContent = link.title = heading.textContent ?? "";
      link.className = "lvl-" + level;
      link.addEventListener("click", event => {
        event.preventDefault();
        jump(heading, link);
      });
      nav.append(link);
      return { heading, link };
    });
    markChapter(nav, items[0]?.link);
    requestAnimationFrame(sync);
  };
}
