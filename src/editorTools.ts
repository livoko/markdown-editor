import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { copyPlain, flash, toolButton } from "./blockTools";
import { copyDocument } from "./clipboard";
import { headingFragments } from "./documentLinks";
import "./editorTools.css";

const zh = () => document.documentElement.lang.startsWith("zh");

// 一次事务可整体撤销。选区保持在标记内部，再按相同快捷键即可撤掉对应标记。
export function toggleFormat(view: EditorView, marker: string) {
  const state = view.state;
  const update = state.changeByRange(range => {
    const { from, to } = range;
    const size = marker.length;
    const selected = state.sliceDoc(from, to);
    const wrapped = size === 2 ? /^\*\*[^*][\s\S]*\*\*$/.test(selected) :
      /^\*[^*](?:[\s\S]*[^*])?\*$/.test(selected);
    if (wrapped) {
      return {
        changes: [{ from, to: from + size }, { from: to - size, to }],
        range: EditorSelection.range(from, to - 2 * size),
      };
    }
    const left = state.sliceDoc(Math.max(0, from - 3), from).match(/\*+$/)?.[0].length ?? 0;
    const right = state.sliceDoc(to, Math.min(state.doc.length, to + 3)).match(/^\*+/)?.[0].length ?? 0;
    const count = Math.min(left, right);
    const remove = size === 2 ? count >= 2 : count % 2 === 1;
    const delta = remove ? -size : size;
    return {
      range: EditorSelection.range(range.anchor + delta, range.head + delta),
      changes: remove ? [{ from: from - size, to: from }, { from: to, to: to + size }] :
        [{ from, insert: marker }, { from: to, insert: marker }],
    };
  });
  view.dispatch(update, { scrollIntoView: true, userEvent: "input.format" });
  return true;
}

function spreadsheet(table: HTMLTableElement) {
  const clean = document.createElement("table");
  const lines = Array.from(table.rows, row => {
    const output = clean.insertRow();
    return Array.from(row.cells, cell => {
      const clone = cell.cloneNode(true) as HTMLElement;
      for (const br of clone.querySelectorAll("br")) {
        // markdown-it 在 <br> 后还会输出一个源码换行，剪贴板只保留一次。
        if (br.nextSibling instanceof Text) br.nextSibling.data = br.nextSibling.data.replace(/^\r?\n/, "");
        br.replaceWith("\n");
      }
      for (const img of clone.querySelectorAll("img")) img.replaceWith(img.alt);
      const value = (clone.textContent ?? "").replace(/\r\n?/g, "\n");
      const item = output.insertCell();
      item.setAttribute("style", 'mso-number-format:"\\@";white-space:pre-wrap');
      value.split("\n").forEach((line, i) => {
        if (i) {
          const br = document.createElement("br");
          br.setAttribute("style", "mso-data-placement:same-cell");
          item.append(br);
        }
        item.append(line);
      });
      // 纯文本回退用 TSV，避免把外部文档中的公式直接送给电子表格执行。
      const text = /^\s*[=+@-]/.test(value) && !/^-\d+(?:\.\d+)?$/.test(value) ? "'" + value : value;
      return /[\t\n"]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    }).join("\t");
  });
  return copyDocument(lines.join("\r\n"), clean.outerHTML);
}

export function tableActions(preview: HTMLElement) {
  for (const table of preview.querySelectorAll<HTMLTableElement>(".table-scroll > table")) {
    const scroll = table.parentElement!;
    const group = document.createElement("div");
    group.className = "table-group";
    const copy = toolButton(zh() ? "复制表格" : "Copy table", "table-copy", async button => {
      try {
        await spreadsheet(table);
        flash(button, zh() ? "已复制" : "Copied", true);
      } catch { flash(button, zh() ? "复制失败" : "Copy failed", false); }
    });
    copy.title = zh() ? "复制到 Excel 或其他电子表格" : "Copy to Excel or another spreadsheet";
    scroll.replaceWith(group);
    group.append(copy, scroll);
  }
}

function showHelp(mac: boolean) {
  const cn = zh();
  const mod = mac ? "⌘" : "Ctrl+";
  const shift = mac ? "⇧" : "Shift+";
  const rows = [
    [mod + "N / " + mod + "O", "新建 / 打开文件", "New / Open file"],
    [mod + "S / " + mod + shift + "S", "保存 / 另存为", "Save / Save as"],
    [mod + "P", "快速切换文件，输入 @ 搜标题", "Quick switch. Type @ for headings"],
    [mod + shift + "O", "搜索当前文档标题", "Find a heading"],
    [mod + "E", "切换阅读和编辑，跟随正文位置", "Switch reading and editing at this section"],
    [mod + "F", "查找，编辑模式可替换", "Find, or replace when editing"],
    [mod + "B / " + mod + "I", "编辑时加粗 / 斜体，再按取消", "Toggle bold / italic when editing"],
    [mod + "Z", "撤销编辑", "Undo edit"],
    ["← / → · Home", "聚焦分隔线后调宽或还原。也可拖动或双击分隔线。", "Focus a divider to resize or reset. Drag to resize or double-click to reset."],
    [mod + "\\", "收起或展开最近文件", "Toggle recent files"],
    [mac ? "⌘[ / ⌘]" : "Alt+← / Alt+→", "阅读时后退 / 前进，也可用鼠标侧键", "Back / forward in reading mode or use mouse side buttons"],
    ["", "右键文件名复制路径，单击定位文件。右键大纲条目复制章节链接。", "Right-click the filename to copy its path or click to reveal it. Right-click an outline entry to copy its link."],
    ["", "点「管理」置顶文件。悬停表格可复制到 Excel。选中文字再粘贴网址可生成链接。", "Pin files under Manage. Hover a table to copy to Excel. Paste a URL over selected text to make a link."],
  ];
  const dialog = document.createElement("dialog");
  dialog.className = "shortcut-guide";
  dialog.setAttribute("aria-labelledby", "guide-heading");
  const title = document.createElement("h2");
  title.id = "guide-heading";
  title.textContent = cn ? "快捷键与使用技巧" : "Shortcuts and tips";
  const close = toolButton(cn ? "关闭" : "Close", "guide-close", () => dialog.close());
  const header = document.createElement("header");
  header.append(title, close);
  const list = document.createElement("div");
  list.className = "guide-list";
  dialog.append(header, list);
  for (const [key, label, english] of rows) {
    const line = document.createElement("p");
    if (key) {
      const keys = document.createElement("kbd");
      keys.textContent = key;
      line.append(keys);
    }
    line.append(cn ? label : english);
    list.append(line);
  }
  dialog.onclose = () => dialog.remove();
  document.querySelector(".app")!.append(dialog);
  dialog.showModal();
}

export function initTools(options: {
  mac: boolean; path: () => string | null; notify: (text: string) => void; close: () => void;
  headings: (editing: boolean) => HTMLElement; search: () => void;
}) {
  const copyPath = document.querySelector<HTMLButtonElement>("#copy-path")!;
  const help = document.querySelector<HTMLButtonElement>("#shortcuts")!;
  async function copy(text: string) {
    const ok = await copyPlain(text);
    options.notify(ok ? (zh() ? "已复制" : "Copied") : (zh() ? "复制失败" : "Copy failed"));
  }
  copyPath.onclick = () => {
    options.close();
    const path = options.path();
    if (path) void copy(path);
  };
  document.getElementById("filename")!.oncontextmenu = e => {
    e.preventDefault();
    if (options.path()) copyPath.click();
    else options.notify(zh() ? "请先保存文档" : "Save the document first");
  };
  help.onclick = () => { options.close(); showHelp(options.mac); };

  function chapters(link: HTMLAnchorElement) {
    const root = options.headings(!!link.dataset.line);
    const all = [...root.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6")];
    const index = all.findIndex(h => link.dataset.line ? h.dataset.sourceLine === link.dataset.line : h.id === link.hash.slice(1));
    if (index < 0) return options.notify(zh() ? "请在阅读模式复制此章节" : "Copy this heading from reading mode");
    const fragment = headingFragments(all)[index];
    const caption = (link.textContent ?? "").replace(/[\\[\]]/g, "\\$&");
    const file = options.path()?.split(/[\\/]/).pop();
    const menu = document.createElement("dialog");
    menu.className = "section-actions";
    menu.setAttribute("aria-label", zh() ? "复制章节链接" : "Copy section link");
    const button = (label: string, prefix: string) => toolButton(label, "chapter-copy", () => {
      menu.close();
      void copy("[" + caption + "](" + prefix + "#" + fragment + ")");
    });
    menu.append(button(zh() ? "复制本文档章节链接" : "Copy link within document", ""));
    if (file) menu.append(button(zh() ? "复制同目录章节链接" : "Copy link for same folder",
      "./" + encodeURIComponent(file).replace(/\(/g, "%28").replace(/\)/g, "%29")));
    const rect = link.getBoundingClientRect();
    menu.onclose = () => menu.remove();
    menu.onclick = e => { if (e.target === menu) menu.close(); };
    document.querySelector(".app")!.append(menu);
    menu.showModal();
    menu.style.left = Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8) + "px";
    menu.style.top = Math.min(rect.bottom, window.innerHeight - menu.offsetHeight - 8) + "px";
  }
  for (const nav of document.querySelectorAll<HTMLElement>(".outline")) {
    nav.oncontextmenu = event => {
      const link = (event.target as HTMLElement).closest("a");
      if (link) { event.preventDefault(); chapters(link); }
    };
    nav.onkeydown = event => {
      const link = (event.target as HTMLElement).closest("a");
      if (link && event.shiftKey && event.key === "F10") { event.preventDefault(); chapters(link); }
    };
    nav.addEventListener("click", event => {
      if ((event.target as HTMLElement).closest(".heading-search")) options.search();
    });
  }
  return () => {
    copyPath.textContent = zh() ? "复制文件路径" : "Copy file path";
    copyPath.disabled = !options.path();
    help.textContent = zh() ? "快捷键与使用技巧" : "Shortcuts and tips";
  };
}
