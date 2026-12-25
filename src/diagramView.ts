// 图放不下时的边缘渐隐提示，以及铺满窗口的「放大看」：缩放、拖动、适应窗口。
import "./diagramView.css";

type Lang = "zh" | "en";

const TEXT = {
  zh: { open: "放大", title: "放大查看图表", out: "缩小", in: "放大", fit: "适应窗口", actual: "恢复 100%", close: "关闭", tip: "拖动可移动，按住 {mod} 滚动可缩放" },
  en: { open: "Enlarge", title: "Enlarged diagram", out: "Zoom out", in: "Zoom in", fit: "Fit window", actual: "Reset to 100%", close: "Close", tip: "Drag to move. Hold {mod} and scroll to zoom" },
};
const MIN = 0.2, MAX = 4, STEP = 1.25;

export const zoomLabel = (lang: Lang) => TEXT[lang].open;

// 哪一侧还有内容就在哪一侧渐隐，滑到头即消失。
export function watchEdges(figure: HTMLElement, canvas: HTMLElement) {
  const update = () => {
    const rest = canvas.scrollWidth - canvas.clientWidth - canvas.scrollLeft;
    figure.classList.toggle("more-left", canvas.scrollLeft > 1);
    figure.classList.toggle("more-right", rest > 1);
  };
  canvas.addEventListener("scroll", update, { passive: true });
  const size = new ResizeObserver(update);
  size.observe(canvas);
  size.observe(canvas.firstElementChild!);
}

export function openDiagram(source: SVGSVGElement, lang: Lang) {
  const text = TEXT[lang];
  const mac = /mac/i.test(navigator.platform);
  const dialog = document.createElement("dialog");
  dialog.className = "diagram-zoom";
  dialog.setAttribute("aria-label", text.title);
  const stage = document.createElement("div");
  stage.className = "zoom-stage";
  stage.tabIndex = 0;
  const svg = source.cloneNode(true) as SVGSVGElement;
  // 100% 即图中文字与正文同大
  const base = source.getBoundingClientRect();
  const ratio = base.height / base.width;
  stage.append(svg);

  let scale = 1;
  const value = document.createElement("button");
  // 以指定点为中心缩放，该点下的内容保持不动
  function zoom(next: number, x = stage.clientWidth / 2, y = stage.clientHeight / 2) {
    const box = stage.getBoundingClientRect();
    const before = svg.getBoundingClientRect();
    const px = (box.left + x - before.left) / before.width, py = (box.top + y - before.top) / before.height;
    scale = Math.min(MAX, Math.max(MIN, next));
    svg.style.width = base.width * scale + "px";
    svg.style.height = base.width * ratio * scale + "px";
    const after = svg.getBoundingClientRect();
    stage.scrollLeft += after.left + px * after.width - box.left - x;
    stage.scrollTop += after.top + py * after.height - box.top - y;
    value.textContent = Math.round(scale * 100) + "%";
    smaller.disabled = scale <= MIN;
    larger.disabled = scale >= MAX;
  }
  function fit() {
    const pad = 48;
    zoom(Math.min((stage.clientWidth - pad) / base.width, (stage.clientHeight - pad) / base.height, 2));
  }
  const button = (label: string, title: string, run: () => void, el = document.createElement("button")) => {
    el.type = "button";
    el.textContent = label;
    el.title = title;
    el.setAttribute("aria-label", title);
    el.onclick = run;
    return el;
  };
  const smaller = button("−", text.out, () => zoom(scale / STEP));
  const larger = button("+", text.in, () => zoom(scale * STEP));
  button("100%", text.actual, () => zoom(1), value);
  value.className = "zoom-value";
  const tip = document.createElement("span");
  tip.textContent = text.tip.replace("{mod}", mac ? "⌘" : "Ctrl");
  const bar = document.createElement("header");
  bar.append(tip, smaller, value, larger, button(text.fit, text.fit, fit), button(text.close, text.close, () => dialog.close()));
  dialog.append(bar, stage);

  const at = (e: { clientX: number; clientY: number }) => {
    const box = stage.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top] as const;
  };
  // 触控板双指开合：Windows 的 WebView 发来带 ctrlKey 的滚轮，macOS 的发 gesture 事件
  dialog.addEventListener("wheel", e => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoom(scale * Math.exp(-Math.max(-60, Math.min(60, delta)) / 200), ...at(e));
  }, { passive: false });
  let start = 1;
  dialog.addEventListener("gesturestart", e => { e.preventDefault(); start = scale; });
  dialog.addEventListener("gesturechange", e => {
    e.preventDefault();
    const g = e as Event & { scale: number; clientX: number; clientY: number };
    zoom(start * g.scale, ...at(g));
  });
  let drag: { x: number; y: number; left: number; top: number } | null = null;
  stage.addEventListener("pointerdown", e => {
    if (e.button !== 0 || e.pointerType === "touch") return;
    // 点在滚动条上时交给系统处理
    const [x, y] = at(e);
    if (x > stage.clientWidth || y > stage.clientHeight) return;
    e.preventDefault();
    stage.focus();
    stage.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, left: stage.scrollLeft, top: stage.scrollTop };
    stage.classList.add("dragging");
  });
  stage.addEventListener("pointermove", e => {
    if (!drag) return;
    stage.scrollLeft = drag.left - (e.clientX - drag.x);
    stage.scrollTop = drag.top - (e.clientY - drag.y);
  });
  const drop = () => { drag = null; stage.classList.remove("dragging"); };
  stage.addEventListener("pointerup", drop);
  stage.addEventListener("pointercancel", drop);
  dialog.addEventListener("keydown", e => {
    const run = e.key === "+" || e.key === "=" ? () => zoom(scale * STEP) : e.key === "-" ? () => zoom(scale / STEP) : e.key === "0" ? fit : null;
    if (!run) return;
    e.preventDefault();
    run();
  });
  dialog.onclose = () => dialog.remove();
  document.querySelector(".app")!.append(dialog);
  dialog.showModal();
  fit();
  stage.focus();
}
