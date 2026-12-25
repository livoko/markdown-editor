import { invoke } from "@tauri-apps/api/core";
import { message } from "@tauri-apps/plugin-dialog";
import { diskWrite } from "./disk";
import { showConflict } from "./conflict";

const zh = () => document.documentElement.lang.startsWith("zh");

export function isConflict(error: unknown) {
  return String(error) === "EXTERNAL_CHANGE";
}

// 编辑器内部统一用 \n。保存时按读入文件原来的主要换行写回，避免 Windows 文档整篇换行被改。
export function detectEol(text: string): "\r\n" | "\n" {
  const crlf = text.split("\r\n").length - 1;
  return crlf > 0 && crlf >= text.split("\n").length - 1 - crlf ? "\r\n" : "\n";
}

export function withEol(text: string, eol: string) {
  return eol === "\n" ? text : text.replace(/\r?\n/g, eol);
}

export function conflictText() {
  return zh() ? "文件已被其他程序修改、移动或删除。已停止保存，当前改稿仍在编辑器中。" :
    "The file was changed, moved or deleted outside the editor. Saving stopped. Your edits are still here.";
}

// 仅在用户另选已存在的文件时，明确核对将替换的目标。确认期间文件再变也不能覆盖。
export async function writeDocument(path: string, contents: string, expected: string | null, manual = true) {
  const write = (base: string | null) => diskWrite("write_file", { path, contents, manual, expected: base });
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

// 读磁盘上的当前版本：null 表示文件已不在原处，undefined 表示读不了（权限、编码等），不当作冲突。
export async function readDisk(path: string): Promise<string | null | undefined> {
  try {
    return await invoke<string>("read_file", { path });
  } catch (error) {
    return /os error [23]\b|No such file/i.test(String(error)) ? null : undefined;
  }
}

// 先让用户看清外部版本和改稿差在哪，再决定另存还是放弃。读不了磁盘时按文件已不在处理。
export async function conflictChoice(path: string, mine: string) {
  const disk = await readDisk(path);
  return showConflict(path, disk ?? null, mine, conflictText());
}
