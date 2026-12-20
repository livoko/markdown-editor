import "./conflict.css";

type Line = { kind: "same" | "disk" | "mine"; text: string };
type Choice = "copy" | "reload" | "cancel";

const zh = () => document.documentElement.lang.startsWith("zh");

// 按行对照。先去掉首尾相同的行，中间部分太大时不做逐行匹配，直接列出两边，避免卡住界面。
export function diffLines(disk: string, mine: string): Line[] {
  const a = disk.split(/\r?\n/), b = mine.split(/\r?\n/);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const x = a.slice(head, a.length - tail), y = b.slice(head, b.length - tail);
  const middle: Line[] = [];
  if (x.length * y.length > 4_000_000) {
    middle.push(...x.map(text => ({ kind: "disk" as const, text })), ...y.map(text => ({ kind: "mine" as const, text })));
  } else {
    const n = x.length, m = y.length;
    const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i][j] = x[i] === y[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
      }
    }
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && x[i] === y[j]) { middle.push({ kind: "same", text: x[i] }); i++; j++; }
      else if (i < n && (j === m || lcs[i + 1][j] >= lcs[i][j + 1])) middle.push({ kind: "disk", text: x[i++] });
      else middle.push({ kind: "mine", text: y[j++] });
    }
  }
  const same = (text: string) => ({ kind: "same" as const, text });
  return [...a.slice(0, head).map(same), ...middle, ...a.slice(a.length - tail).map(same)];
}

// 只显示改动附近的两行上下文，其余相同内容折叠成一行说明。
function renderDiff(lines: Line[], box: HTMLElement) {
  const keep = lines.map(() => false);
  lines.forEach((line, i) => {
    if (line.kind === "same") return;
    for (let k = Math.max(0, i - 2); k <= Math.min(lines.length - 1, i + 2); k++) keep[k] = true;
  });
  let skipped = 0;
  const fold = () => {
    if (!skipped) return;
    const note = document.createElement("div");
    note.className = "conflict-fold";
    note.textContent = zh() ? `… ${skipped} 行相同` : `… ${skipped} unchanged lines`;
    box.append(note);
    skipped = 0;
  };
  lines.forEach((line, i) => {
    if (!keep[i]) { skipped++; return; }
    fold();
    const row = document.createElement("div");
    row.className = "conflict-line " + line.kind;
    row.textContent = (line.kind === "disk" ? "− " : line.kind === "mine" ? "+ " : "  ") + line.text;
    box.append(row);
  });
  fold();
}

// disk 为 null 表示文件已被移动或删除，此时只能另存。
export function showConflict(path: string, disk: string | null, mine: string, intro: string): Promise<Choice> {
  const cn = zh();
  const dialog = document.createElement("dialog");
  dialog.className = "conflict-view";
  dialog.setAttribute("aria-labelledby", "conflict-heading");
  const title = document.createElement("h2");
  title.id = "conflict-heading";
  title.textContent = cn ? "文件已在外部变更" : "File changed externally";
  const text = document.createElement("p");
  text.textContent = intro;
  const where = document.createElement("p");
  where.className = "conflict-path";
  where.textContent = path;
  const legend = document.createElement("p");
  legend.className = "conflict-legend";
  const box = document.createElement("div");
  box.className = "conflict-diff";
  box.tabIndex = 0;
  if (disk === null) {
    legend.textContent = cn ? "原位置已找不到这个文件，无法对照。可以把改稿另存到新位置。" :
      "The file is no longer at this location. Save your edits somewhere else.";
  } else {
    const left = document.createElement("span");
    left.className = "disk";
    left.textContent = cn ? "− 外部版本" : "− External version";
    const right = document.createElement("span");
    right.className = "mine";
    right.textContent = cn ? "+ 我的改稿" : "+ My edits";
    legend.append(left, right);
    renderDiff(diffLines(disk, mine), box);
  }
  const actions = document.createElement("footer");
  return new Promise(resolve => {
    let result: Choice = "cancel";
    const button = (label: string, choice: Choice, primary = false) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      if (primary) b.className = "primary";
      b.onclick = () => { result = choice; dialog.close(); };
      actions.append(b);
      return b;
    };
    button(cn ? "取消" : "Cancel", "cancel");
    if (disk !== null) button(cn ? "放弃我的改稿，载入外部版本" : "Discard my edits and load external version", "reload");
    const save = button(cn ? "把我的改稿另存为…" : "Save my edits as…", "copy", true);
    dialog.append(title, text, where, legend, ...(disk === null ? [] : [box]), actions);
    dialog.onclose = () => { dialog.remove(); resolve(result); };
    document.querySelector(".app")!.append(dialog);
    dialog.showModal();
    save.focus();
  });
}
