import { invoke } from "@tauri-apps/api/core";
import type { Strings } from "./main";

export type SnapshotInfo = { ts: number; size: number; preview: string | null };

interface HistoryDialog {
  session: AbortController;
  path: string;
  name: string;
  items: SnapshotInfo[];
  s: Strings;
  fmtTime: (ts: number) => string;
  isCurrent: () => boolean;
  getContent: () => string;
  apply: (text: string, ts: number) => void;
}

export function showHistoryDialog(options: HistoryDialog) {
  const { session, path, name, items, s, fmtTime, isCurrent } = options;
  const { signal } = session;
  const overlay = document.createElement("div");
  overlay.className = "picker-overlay";
  const box = document.createElement("div");
  box.className = "picker history-box";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", s.historyTitle);
  const title = document.createElement("div");
  title.className = "picker-title";
  title.textContent = `${s.historyTitle} · ${name}`;
  const body = document.createElement("div");
  body.className = "history-body";
  const list = document.createElement("div");
  list.className = "history-list";
  const preview = document.createElement("pre");
  preview.className = "history-preview";
  preview.setAttribute("aria-live", "polite");
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "picker-cancel";
  retry.textContent = s.btnRetry;
  body.append(list, preview);
  const footer = document.createElement("div");
  footer.className = "history-footer";
  const hint = document.createElement("span");
  hint.className = "history-hint";
  hint.textContent = s.historyHint;
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "picker-cancel";
  cancel.textContent = s.btnCancel;
  const restore = document.createElement("button");
  restore.type = "button";
  restore.className = "history-restore";
  restore.textContent = s.historyRestore;
  hint.setAttribute("role", "status");
  footer.append(hint, retry, cancel, restore);
  box.append(title, body, footer);
  overlay.appendChild(box);
  document.body.appendChild(overlay);

  let active = 0;
  let request = 0;
  let loaded: { ts: number; text: string } | null = null;
  let restoring = false;
  const buttons: HTMLButtonElement[] = [];
  const close = () => session.abort();
  signal.addEventListener("abort", () => {
    document.removeEventListener("keydown", onKey, true);
    overlay.remove();
  }, { once: true });

  const select = async (i: number) => {
    if (restoring || signal.aborted) return;
    // 即使在同一行来回选择，也只接受最后一次读取的结果。
    const id = ++request;
    active = i;
    loaded = null;
    restore.disabled = true;
    retry.hidden = true;
    hint.textContent = s.historyHint;
    buttons.forEach((b, j) => {
      b.classList.toggle("active", j === i);
      b.setAttribute("aria-pressed", String(j === i));
    });
    buttons[i].scrollIntoView({ block: "nearest" });
    preview.textContent = s.historyLoading;
    preview.scrollTop = 0;
    const ts = items[i].ts;
    try {
      const text = await invoke<string>("read_history", { path, ts });
      if (signal.aborted || id !== request) return;
      // 快照不会记录空文档。损坏或截断的快照不能用来清空正文。
      if (!text.trim()) throw new Error("Empty snapshot");
      loaded = { ts, text };
      preview.textContent = text;
      restore.disabled = false;
    } catch {
      if (signal.aborted || id !== request) return;
      preview.textContent = s.historyReadFailed;
      retry.hidden = false;
    }
  };
  items.forEach((it, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "history-item";
    const tm = document.createElement("span");
    tm.className = "recent-name";
    tm.textContent = fmtTime(it.ts);
    const meta = document.createElement("span");
    meta.className = "recent-path history-meta";
    meta.textContent = it.preview === null ? s.historyReadFailed : `${s.statChars.replace("{n}", it.size.toLocaleString())} · ${it.preview}`;
    b.append(tm, meta);
    b.addEventListener("click", () => select(i));
    list.appendChild(b);
    buttons.push(b);
  });
  const doRestore = async () => {
    const target = loaded;
    if (!target || restoring || signal.aborted) return;
    if (!isCurrent()) return close();
    restoring = true;
    restore.disabled = true;
    buttons.forEach(b => { b.disabled = true; });
    hint.textContent = s.historySaving;
    try {
      await invoke("snapshot_now", { path, contents: options.getContent() });
    } catch {
      if (signal.aborted) return;
      restoring = false;
      buttons.forEach(b => { b.disabled = false; });
      restore.disabled = false;
      hint.textContent = s.historyBackupFailed;
      restore.focus();
      return;
    }
    // 快照完成前仍可取消，或通过系统打开另一份文件。
    if (signal.aborted || !isCurrent()) return close();
    options.apply(target.text, target.ts);
    close();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      if (restoring) return;
      const next = Math.max(0, Math.min(items.length - 1, active + (e.key === "ArrowDown" ? 1 : -1)));
      if (next !== active) {
        buttons[next].focus();
        select(next);
      }
    }
  };
  retry.addEventListener("click", () => select(active));
  cancel.addEventListener("click", close);
  restore.addEventListener("click", doRestore);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  document.addEventListener("keydown", onKey, true);
  select(0);
  buttons[0]?.focus();
}
