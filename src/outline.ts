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
  return (label: string) => {
    stop();
    nav.replaceChildren();
    nav.setAttribute("aria-label", label);
    const root = preview.querySelector(":scope > .reading-column") ?? preview;
    const all = Array.from(root.querySelectorAll<HTMLElement>("h1,h2,h3,h4"),
      heading => ({ heading, level: Number(heading.tagName[1]) }));
    const list = chapters(all, root.firstElementChild === all[0]?.heading);
    nav.classList.toggle("empty", !list.length);
    const title = document.createElement("div");
    title.className = "outline-title";
    title.textContent = label;
    if (list.length) nav.append(title);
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
