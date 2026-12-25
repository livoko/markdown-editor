import { invoke } from "@tauri-apps/api/core";

// 阅读模式里的本地图片：WebView 不能直接读本地路径，由原生端读出后显示。
type Join = (dir: string, name: string) => string;

function resolveLocalSrc(src: string, dir: string | null, join: Join): string | null {
  if (/^(https?:|data:|blob:|mailto:)/i.test(src)) return null;
  let p: string;
  try {
    p = decodeURI(src.replace(/^file:\/\//i, ""));
  } catch {
    p = src;
  }
  p = p.split(/[?#]/)[0].replace(/^\/([A-Za-z]:)/, "$1"); // file:///C:/… → C:/…
  const isAbs = p.startsWith("/") || /^[A-Za-z]:[\\/]/.test(p) || p.startsWith("\\\\");
  if (!isAbs) {
    if (!dir) return null;
    p = join(dir, p);
  }
  // 规范化 . 和 ..；Windows 路径（盘符 / 网络共享）用 \ 拼回去
  const drive = /^[A-Za-z]:/.exec(p)?.[0] ?? (p.startsWith("\\\\") ? "\\" : "");
  const parts: string[] = [];
  for (const seg of p.slice(drive.length).split(/[\\/]/)) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return drive ? `${drive}\\${parts.join("\\")}` : "/" + parts.join("/");
}

function imageMime(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "svg") return "image/svg+xml";
  if (ext === "jpg") return "image/jpeg";
  return `image/${ext}`;
}

export function localImages(missing: (src: string) => string, dir: () => string | null, join: Join) {
  // 同一份文档内反复切换阅读和编辑时复用，换文档或重新载入时全部释放。
  const cache = new Map<string, string>();
  let generation = 0;

  function show(root: HTMLElement) {
    const mine = generation;
    root.querySelectorAll<HTMLImageElement>("img").forEach((img) => {
      const src = img.getAttribute("src") || "";
      const path = resolveLocalSrc(src, dir(), join);
      if (!path) return;
      const cached = cache.get(path);
      if (cached) {
        img.src = cached;
        return;
      }
      img.removeAttribute("src"); // 避免 WebView 去 App 内部找这张图
      img.classList.add("img-loading");
      invoke<ArrayBuffer>("read_image", { path })
        .then((buf) => {
          if (mine !== generation) return; // 读完时已换到别的文档
          // 同一张图在文中出现多次时共用一份
          const url = cache.get(path) ?? URL.createObjectURL(new Blob([buf], { type: imageMime(path) }));
          cache.set(path, url);
          img.src = url;
        })
        .catch(() => {
          // 裂图看不出是什么：换成一行说明，写出找不到的图片路径
          const note = document.createElement("span");
          note.className = "img-missing-note";
          note.textContent = missing(src);
          note.title = path;
          img.replaceWith(note);
        })
        .finally(() => img.classList.remove("img-loading"));
    });
  }

  function release() {
    generation++;
    for (const url of cache.values()) URL.revokeObjectURL(url);
    cache.clear();
  }
  return { show, release };
}
