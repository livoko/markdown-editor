import { test as base, expect } from "@playwright/test";

// 只模拟 Tauri 边界，页面使用真实的 CodeMirror、markdown-it 和事件处理程序。
export const test = base.extend({
  openDocument: async ({ page }, use) => {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await use(async (content = "# 初稿", options = {}) => {
      await page.addInitScript(({ content, options }) => {
        const callbacks = [];
        const handlers = {};
        const path = "/demo/notes.md";
        const state = window.desktop = {
          calls: [], files: { [path]: content }, recent: [], answers: [], failWrite: false,
          openFile: path => handlers["open-file"]({ event: "open-file", payload: path }),
          ping: () => handlers["page-ping"]({ event: "page-ping" }),
          close: () => handlers["tauri://close-requested"]({ event: "tauri://close-requested" }),
        };
        window.__TAURI_INTERNALS__ = {
          metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
          transformCallback: callback => callbacks.push(callback) - 1,
          async invoke(cmd, args = {}) {
            state.calls.push({ cmd, args });
            switch (cmd) {
              case "plugin:event|listen":
                if (options.listenerError && args.event === "open-file") throw new Error("listen failed");
                handlers[args.event] = callbacks[args.handler]; return args.handler;
              case "plugin:window|set_title":
              case "set_caption":
              case "plugin:window|destroy":
              case "move_history":
              case "clear_draft":
              case "snapshot_now": return;
              case "plugin:dialog|message": return state.answers.shift() ?? "Cancel";
              case "load_recent":
                if (options.holdRecent) await new Promise(done => state.resumeRecent = done);
                return options.recent ?? [];
              case "save_recent": state.recent = args.list; return;
              case "resolve_recent": return args.list.map(path => ({ path, exists: path in state.files }));
              case "load_draft": return null;
              // 用 sessionStorage 模拟应用配置目录，刷新页面后仍在，清 localStorage 不影响
              case "load_library": return JSON.parse(sessionStorage.getItem("library:" + args.key) ?? "null");
              case "save_library": sessionStorage.setItem("library:" + args.key, JSON.stringify(args.value)); return;
              case "take_pending_file":
                if (options.pendingError) throw new Error("startup failed");
                if (options.holdPending) await new Promise(done => state.resumeStartup = done);
                return options.blank ? null : path;
              case "plugin:dialog|save": return state.savePath ?? null;
              case "write_binary": state.files[args.path] = "base64:" + args.dataBase64.length; return;
              case "plugin:dialog|open":
                if (options.pickerError) throw new Error("file picker failed");
                return state.selected ?? null;
              case "read_file":
                if (!(args.path in state.files)) throw new Error("No such file or directory");
                return state.files[args.path];
              case "create_new_file": {
                const next = options.useStem ? "/demo/" + args.stem + ".md" : "/demo/new.md";
                state.files[next] = "";
                return next;
              }
              case "rename_file": {
                if (args.expected != null && state.files[args.from] !== args.expected) throw "EXTERNAL_CHANGE";
                const to = "/demo/" + args.stem + ".md";
                state.files[to] = state.files[args.from];
                delete state.files[args.from];
                return to;
              }
              case "write_file":
                if (state.failWrite) throw new Error("Permission denied");
                if ("expected" in args) {
                  if (args.expected == null && args.path in state.files) throw "DESTINATION_EXISTS";
                  if (args.expected != null && state.files[args.path] !== args.expected) throw "EXTERNAL_CHANGE";
                }
                state.files[args.path] = args.contents;
                return;
              case "list_history": return [{ ts: 1700000000000, size: 2, preview: "旧稿" }];
              case "read_history": return "旧稿";
              case "save_image": return "assets/demo image.png";
              case "close_ack":
              case "force_close": return;
              default: throw new Error("未模拟的 Tauri 命令 " + cmd);
            }
          },
        };
      }, { content, options });
      await page.goto("/");
      await expect(page.locator(options.blank || options.holdPending || options.pendingError ? ".cm-content" : "#preview")).toBeVisible();
    });
    expect(errors).toEqual([]);
  },
});
export { expect };
