import type { OpenRequest } from "./fileOpen";

export type Position = {
  scroll: number;
  index: number;
  href?: string;
  offset: number;
  left: number;
};
type Visit = { path: string; position: Position };
type SwitchFile = (path: string, request: OpenRequest, done: (from: string | null) => void) => Promise<boolean | undefined>;
const blocks = "p,li,tr,pre,h1,h2,h3,h4,h5,h6,blockquote";

// 有具体链接时记录它在视窗中的位置。用键盘或侧键离开时，记录视窗上方的正文块。
export function capture(preview: HTMLElement, link?: HTMLAnchorElement): Position {
  const rect = preview.getBoundingClientRect();
  const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + 24);
  const anchor = link ?? hit?.closest(blocks);
  const href = link?.getAttribute("href") ?? undefined;
  const items = preview.querySelectorAll(link ? "a[href]" : blocks);
  const index = anchor && preview.contains(anchor) ? Array.prototype.indexOf.call(items, anchor) : -1;
  return {
    scroll: preview.scrollTop, index, href,
    offset: anchor ? anchor.getBoundingClientRect().top - rect.top : 0,
    left: anchor?.closest(".table-scroll")?.scrollLeft ?? 0,
  };
}

export function restore(preview: HTMLElement, position: Position) {
  const { index, href, scroll, offset, left } = position;
  const nodes = preview.querySelectorAll(href ? "a[href]" : blocks);
  let anchor: Element | undefined = nodes[index];
  if (href && anchor?.getAttribute("href") !== href) {
    anchor = [...nodes].find(a => a.getAttribute("href") === href);
  }
  if (!anchor || (!href && !scroll)) {
    preview.scrollTop = scroll;
    return;
  }
  const table = anchor.closest(".table-scroll");
  if (table) table.scrollLeft = left;
  // 图片和图表可能稍后才撑开正文。只在用户尚未操作的短时间内修正偏移。
  const target = anchor;
  const controller = new AbortController();
  const stop = () => controller.abort();
  const align = () => {
    if (!preview.contains(target) || !preview.clientHeight) return stop();
    const y = target.getBoundingClientRect().top - preview.getBoundingClientRect().top;
    preview.scrollTop += y - Math.min(offset, preview.clientHeight - 32);
  };
  align();
  const observer = new MutationObserver(align);
  observer.observe(preview, { childList: true, subtree: true });
  const options = { signal: controller.signal, capture: true };
  preview.addEventListener("load", align, options);
  for (const event of ["wheel", "pointerdown", "touchstart", "keydown"]) {
    window.addEventListener(event, stop, options);
  }
  const timer = window.setTimeout(stop, 4000);
  controller.signal.addEventListener("abort", () => {
    clearTimeout(timer);
    observer.disconnect();
  });
}

export function initLinkNavigation(
  preview: HTMLElement, mac: boolean, begin: () => OpenRequest, open: SwitchFile,
) {
  const bar = document.querySelector<HTMLElement>(".link-navigation")!;
  const back = bar.querySelector<HTMLButtonElement>("#link-back")!;
  const forward = bar.querySelector<HTMLButtonElement>("#link-forward")!;
  const past: Visit[] = [], future: Visit[] = [];
  let reading: Position | undefined;
  function render() {
    const zh = document.documentElement.lang.startsWith("zh");
    bar.hidden = !past.length && !future.length;
    function label(button: HTMLButtonElement, visit: Visit | undefined, action: string, shortcut: string) {
      button.hidden = !visit;
      const path = visit?.path ?? "";
      const name = path.split(/[\\/]/).pop();
      button.querySelector("span")!.textContent = visit ? action + " " + name : "";
      button.title = visit ? path + " (" + shortcut + ")" : "";
    }
    label(back, past[past.length - 1], zh ? "返回" : "Back to", mac ? "⌘[" : "Alt+←");
    label(forward, future[future.length - 1], zh ? "前进" : "Forward to", mac ? "⌘]" : "Alt+→");
  }
  // 只有文件读取成功、通过未保存检查且仍是最新请求时，才移动记录。
  function move(next: boolean) {
    const source = next ? future : past;
    const target = source[source.length - 1];
    if (!target || document.querySelector(".picker-overlay, dialog[open]")) return;
    const position = preview.clientHeight ? capture(preview) : reading;
    void open(target.path, begin(), from => {
      source.pop();
      if (from && position) (next ? past : future).push({ path: from, position });
      render();
      restore(preview, target.position);
    });
  }
  back.onclick = () => move(false);
  forward.onclick = () => move(true);
  window.addEventListener("keydown", e => {
    if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.shiftKey) return;
    if (mac ? !e.metaKey || e.altKey : !e.altKey || e.metaKey) return;
    const key = mac ? e.code : e.key;
    const next = key === (mac ? "BracketRight" : "ArrowRight");
    if (!next && key !== (mac ? "BracketLeft" : "ArrowLeft")) return;
    if (bar.hidden || document.querySelector(".picker-overlay, dialog[open]")) return;
    e.preventDefault();
    if (!e.repeat) move(next);
  });
  // 同一次侧键点击会收到按下、释放和 auxclick，只在按下时导航一次。
  for (const type of ["mousedown", "mouseup", "auxclick"] as const) {
    window.addEventListener(type, e => {
      if (e.button !== 3 && e.button !== 4) return;
      e.preventDefault();
      if (type === "mousedown") move(e.button === 4);
    }, true);
  }

  return {
    render,
    remember() { reading = capture(preview); },
    clear() {
      past.length = future.length = 0;
      reading = undefined;
      render();
    },
    rename(from: string, to: string) {
      for (const visit of [...past, ...future]) if (visit.path === from) visit.path = to;
      render();
    },
    follow(link: HTMLAnchorElement, path: string, request: OpenRequest) {
      const position = capture(preview, link);
      return open(path, request, from => {
        future.length = 0;
        if (from) past.push({ path: from, position });
        render();
      });
    },
  };
}
