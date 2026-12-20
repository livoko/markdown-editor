import "./paneWidths.css";

type Pane = "files" | "outline";
type Widths = Partial<Record<Pane, number>>;
const key = "paneWidths";
const minimum = { files: 160, outline: 144 };
const bodyMin = 400;

function readWidths(): Widths {
  const result: Widths = {};
  try {
    const stored = JSON.parse(localStorage.getItem(key) || "{}");
    for (const pane of ["files", "outline"] as const) {
      const width = stored?.[pane];
      if (Number.isSafeInteger(width) && width >= minimum[pane]) result[pane] = width;
    }
  } catch { /* 首次使用或配置损坏时沿用原来的响应式宽度 */ }
  return result;
}

export function initPaneWidths(closeMenu: () => void, notify: (text: string) => void) {
  const app = document.querySelector<HTMLElement>(".app")!;
  const sidebar = document.getElementById("recent-sidebar")!;
  const main = document.querySelector<HTMLElement>(".main-col")!;
  app.style.setProperty("--body-min", bodyMin + "px");
  const reset = document.getElementById("reset-widths")!;
  const widths = readWidths();
  let chinese = true;
  const handles = new Map<HTMLElement, { pane: Pane; panel: HTMLElement }>();

  // 侧栏给默认大纲预留空间。窄窗口只限制显示值，保留大屏上的设置。
  function maximum(pane: Pane) {
    const limit = pane === "files"
      ? Math.min(app.clientWidth * 0.4, app.clientWidth - bodyMin - 208)
      : main.getBoundingClientRect().width - bodyMin;
    return Math.max(minimum[pane], Math.floor(limit));
  }

  function render(pane: Pane, value = widths[pane]) {
    const property = "--" + pane + "-width";
    if (value === undefined) app.style.removeProperty(property);
    else app.style.setProperty(property, (pane === "files" ? Math.min(value, maximum(pane)) : value) + "px");
  }

  function save() {
    try {
      if (Object.keys(widths).length) localStorage.setItem(key, JSON.stringify(widths));
      else localStorage.removeItem(key);
      return true;
    } catch {
      notify(chinese ? "无法保存栏宽，本次使用仍有效" : "Could not save column widths. Changes apply to this session.");
      return false;
    }
  }

  function change(pane: Pane, value?: number) {
    if (value === undefined) delete widths[pane];
    else widths[pane] = value;
    render(pane);
    save();
  }

  function attach(panel: HTMLElement, pane: Pane) {
    const handle = document.createElement("div");
    handle.className = "pane-divider " + pane + "-divider";
    handle.tabIndex = 0;
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-orientation", "vertical");
    handle.setAttribute("aria-controls", panel.id);
    handle.setAttribute("aria-valuemin", String(minimum[pane]));
    if (pane === "files") main.prepend(handle);
    else panel.after(handle);
    handles.set(handle, { pane, panel });

    const clamp = (x: number) => Math.max(minimum[pane], Math.min(maximum(pane), Math.round(x)));
    let drag: { id: number; x: number; width: number } | undefined;

    function finish(commit: boolean) {
      if (!drag) return;
      const { id, width } = drag;
      drag = undefined;
      handle.releasePointerCapture(id);
      const current = panel.offsetWidth;
      if (commit && current !== width) change(pane, current);
      else {
        render(pane);
        // 在恢复侧栏的折叠动画前，先让取消后的布局生效。
        void panel.offsetWidth;
      }
      app.classList.remove("resizing-panes");
    }

    handle.onpointerdown = event => {
      if (event.button !== 0 || !event.isPrimary || app.classList.contains("resizing-panes")) return;
      event.preventDefault();
      handle.focus({ preventScroll: true });
      handle.setPointerCapture(event.pointerId);
      app.classList.add("resizing-panes");
      drag = { id: event.pointerId, x: event.clientX, width: panel.offsetWidth };
    };
    handle.onpointermove = event => {
      if (drag?.id === event.pointerId) render(pane, clamp(drag.width + event.clientX - drag.x));
    };
    handle.onpointerup = event => { if (drag?.id === event.pointerId) finish(true); };
    handle.onlostpointercapture = handle.onpointercancel = () => finish(false);
    handle.ondblclick = () => change(pane);
    handle.onkeydown = event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "Escape" && drag) finish(false);
      else if (drag) return;
      else if (event.key === "Home") change(pane);
      else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        change(pane, clamp(panel.offsetWidth + (event.key === "ArrowRight" ? 8 : -8)));
      } else return;
      event.preventDefault();
      event.stopPropagation();
    };
  }

  attach(sidebar, "files");
  for (const nav of app.querySelectorAll<HTMLElement>(".outline")) attach(nav, "outline");
  render("files");
  render("outline");
  const observer = new ResizeObserver(entries => {
    if (entries.some(entry => entry.target === app)) render("files");
    for (const [handle, { pane, panel }] of handles) {
      if (!handle.offsetWidth) continue;
      handle.setAttribute("aria-valuemax", String(maximum(pane)));
      handle.setAttribute("aria-valuenow", String(panel.offsetWidth));
      handle.setAttribute("aria-valuetext", panel.offsetWidth + " px");
    }
  });
  for (const { panel } of handles.values()) observer.observe(panel);
  observer.observe(app);
  observer.observe(main);

  reset.onclick = () => {
    closeMenu();
    delete widths.files;
    delete widths.outline;
    render("files");
    render("outline");
    if (save()) notify(chinese ? "已恢复默认栏宽" : "Default column widths restored");
  };

  return (zh: boolean) => {
    chinese = zh;
    reset.textContent = zh ? "恢复默认栏宽" : "Reset column widths";
    for (const [handle, { pane }] of handles) {
      const label = pane === "files" ? (zh ? "最近文件" : "Recent files") : (zh ? "大纲" : "Outline");
      handle.setAttribute("aria-label", label);
      handle.title = zh ? "拖动调整" + label + "栏宽，双击恢复默认" : label + " · Drag to resize, double-click to reset";
    }
  };
}
