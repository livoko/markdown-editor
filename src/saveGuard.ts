import { invoke } from "@tauri-apps/api/core";
import { message } from "@tauri-apps/plugin-dialog";

const zh = () => document.documentElement.lang.startsWith("zh");

export function isConflict(error: unknown) {
  return String(error) === "EXTERNAL_CHANGE";
}

export function conflictText() {
  return zh() ? "文件已被其他程序修改、移动或删除。已停止保存，当前改稿仍在编辑器中。" :
    "The file was changed, moved or deleted outside the editor. Saving stopped. Your edits are still here.";
}

// 仅在用户另选已存在的文件时，明确核对将替换的目标。确认期间文件再变也不能覆盖。
export async function writeDocument(path: string, contents: string, expected: string | null, manual = true) {
  const write = (base: string | null) => invoke("write_file", { path, contents, manual, expected: base });
  try {
    await write(expected);
  } catch (error) {
    if (expected !== null || String(error) !== "DESTINATION_EXISTS") throw error;
    const base = await invoke<string>("read_file", { path });
    const replace = zh() ? "替换文件" : "Replace file";
    const answer = await message((zh() ? "该文件已存在，替换后原内容会丢失。\n" :
      "This file exists. Replacing it will discard its contents.\n") + path, {
      title: replace, kind: "warning", buttons: { ok: replace, cancel: zh() ? "取消" : "Cancel" },
    });
    if (answer !== replace && answer !== "Ok") return false;
    await write(base);
  }
  return true;
}

export async function conflictChoice(path: string) {
  const yes = zh() ? "另存为" : "Save As";
  const no = zh() ? "重新读取" : "Reload";
  const cancel = zh() ? "取消" : "Cancel";
  const answer = await message(conflictText() + "\n" + path, {
    title: zh() ? "文件已在外部变更" : "File changed externally",
    buttons: { yes, no, cancel }, kind: "warning",
  });
  if (answer === yes || answer === "Yes") return "copy";
  if (answer === no || answer === "No") {
    const ok = zh() ? "放弃修改并读取" : "Discard edits and reload";
    const confirm = await message(zh() ? "重新读取成功后，当前未保存的修改将丢失。确定继续吗？" :
      "Reloading will discard your unsaved edits. Continue?", { kind: "warning", buttons: { ok, cancel } });
    if (confirm === ok || confirm === "Ok") return "reload";
  }
  return "cancel";
}
