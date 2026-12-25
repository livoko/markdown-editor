import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { message } from "@tauri-apps/plugin-dialog";

// 原生端在后台线程读写，同时发出的请求不保证先后。同一份配置按 key 排队，前一次结束才发下一次，
// 参数在真正发出时才取，排队期间的新变化不会被旧值盖掉。
const tails = new Map<string, Promise<void>>();
export function queued<T>(key: string, cmd: string, args?: () => Record<string, unknown>): Promise<T> {
  const run = () => invoke<T>(cmd, args?.());
  const before = tails.get(key);
  const result = before ? before.then(run) : run();
  const tail: Promise<void> = result.then(() => {}, () => {}).then(() => {
    if (tails.get(key) === tail) tails.delete(key);
  });
  tails.set(key, tail);
  return result;
}

// 退出前等配置写完，磁盘没有响应时最多等 limit 毫秒。
async function settle(limit: number) {
  await Promise.race([Promise.all(tails.values()), new Promise(done => setTimeout(done, limit))]);
}

// 会改动文档的操作，记下开始时间，关窗时据此判断是不是卡在磁盘上。
const writing = new Set<{ since: number }>();
export async function diskWrite<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  const entry = { since: Date.now() };
  writing.add(entry);
  try {
    return await invoke<T>(cmd, args);
  } finally {
    writing.delete(entry);
  }
}

const STALL = 5000;
let asking = false;
async function offerForceClose() {
  if (asking || ![...writing].some(w => Date.now() - w.since >= STALL)) return;
  asking = true;
  const zh = document.documentElement.lang.startsWith("zh");
  const force = zh ? "强制关闭" : "Force Close";
  try {
    const answer = await message(zh ? "磁盘一直没有响应，文件还没有保存完。\n强制关闭可能丢失最近的修改。"
      : "The disk is not responding and the file is not saved yet.\nForcing it to close may lose recent changes.", {
      title: zh ? "正在等待保存" : "Waiting to save", kind: "warning",
      buttons: { ok: force, cancel: zh ? "继续等待" : "Wait" },
    });
    if (answer === force || answer === "Ok") await invoke("force_close");
    for (const w of writing) w.since = Date.now(); // 选择继续等待，过一段时间再问
  } catch { /* 弹窗失败时下一轮再试 */ } finally { asking = false; }
}

// 执行关窗前的保存确认，返回是否可以关闭。保存卡在磁盘上时给出强制关闭，不会一直关不掉。
export async function closeSafely(confirm: () => Promise<boolean>): Promise<boolean> {
  const timer = setInterval(() => void offerForceClose(), 1000);
  try {
    if (!(await confirm())) return false;
    await settle(1000);
    return true;
  } finally {
    clearInterval(timer);
  }
}

// 再次双击文件时，原生端用 page-ping 确认页面还活着。先回执一次，表示页面已准备好。
export async function answerPings() {
  const ack = () => { invoke("close_ack").catch(() => {}); };
  try {
    await listen("page-ping", ack);
    ack();
  } catch { /* 非 Tauri 环境，或监听失败时原生端不做检查 */ }
}
