import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

// 在路径解析、文件选择或读盘之前分配顺序，较早的结果不再改变界面。
export type OpenRequest = () => boolean;

export function fileRequests(setLoading: (value: boolean) => void) {
  let generation = 0;
  let timer: number | undefined;
  function finish(current: OpenRequest) {
    if (!current()) return;
    clearTimeout(timer);
    setLoading(false);
  }
  return {
    begin(): OpenRequest {
      const id = ++generation;
      const current = () => id === generation;
      finish(current);
      return current;
    },
    reading(current: OpenRequest) {
      if (!current()) return;
      timer = window.setTimeout(() => {
        if (current()) setLoading(true);
      }, 300);
    },
    finish,
  };
}

// 先注册运行中事件，再领取启动文件。两者有独立的失败反馈和恢复途径。
export async function startFileDelivery(
  open: (path: string) => Promise<void>,
  report: (stage: "listener" | "startup") => void,
) {
  if (!("__TAURI_INTERNALS__" in window)) return null;
  const subscribe = () => listen<string>("open-file", async event => {
    if (event.payload) await open(event.payload);
  });
  let listening = true;
  try {
    await subscribe();
  } catch {
    try {
      await subscribe();
    } catch {
      listening = false;
      report("listener");
    }
  }
  try {
    return await invoke<string | null>("take_pending_file", { listening });
  } catch {
    report("startup");
    return null;
  }
}
