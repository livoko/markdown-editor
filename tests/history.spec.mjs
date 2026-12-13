import { test, expect } from "./desktop.mjs";

async function openHistory(page) {
  await page.click("#btn-export");
  await page.click("#btn-history");
}

// 可控的读取顺序和保存时机，不依赖网络、磁盘或定时延迟。
async function mockHistory(page, options = {}) {
  await page.evaluate(options => {
    const api = window.__TAURI_INTERNALS__, invoke = api.invoke;
    const items = ["版本甲", "版本乙", "版本丙"].map((preview, i) => ({
      preview, size: 3, ts: 1700000000000 - i * 60000,
    }));
    const state = window.historyTest = { ...options, reads: [], snapshots: [], pending: [] };
    api.invoke = async (cmd, args) => {
      if (cmd === "list_history") {
        if (state.listError) throw Error("Permission denied");
        return state.empty ? [] : items;
      }
      if (cmd === "read_history") {
        const i = items.findIndex(item => item.ts === args.ts);
        state.reads.push(i);
        if (i === state.delay) return new Promise(resolve => state.pending.push(resolve));
        if (i === state.readError) throw Error("Not found");
        return items[i].preview;
      }
      if (cmd === "snapshot_now") {
        state.snapshots.push(args);
        if (state.snapshotError) throw Error("Disk full");
        if (state.wait) await new Promise(resolve => { state.release = resolve; });
        return true;
      }
      return invoke(cmd, args);
    };
  }, options);
}

test("切到乙后立即恢复不能写入甲，预览就绪后恢复乙并能撤销", async ({ page, openDocument }) => {
  await openDocument("当前稿");
  await page.click("#mode-edit");
  await mockHistory(page, { delay: 1 });
  await openHistory(page);
  const preview = page.locator(".history-preview"), restore = page.locator(".history-restore");
  await expect(preview).toHaveText("版本甲");
  await page.locator(".history-item").nth(1).click();
  await page.waitForFunction(() => window.historyTest.pending.length === 1);
  await restore.evaluate(button => button.click());
  expect(await page.evaluate(() => window.historyTest.snapshots)).toEqual([]);
  await expect(restore).toBeDisabled();
  await expect(preview).not.toContainText("版本甲");
  await page.evaluate(() => window.historyTest.pending[0]("版本乙"));
  await expect(preview).toHaveText("版本乙");
  await restore.click();
  await expect(page.locator(".cm-content")).toHaveText("版本乙");
  expect(await page.evaluate(() => window.historyTest.snapshots)).toEqual([{ path: "/demo/notes.md", contents: "当前稿" }]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.locator(".cm-content")).toHaveText("当前稿");
});

test("方向键往返同一版本，较早的请求最后返回也不改预览和恢复内容", async ({ page, openDocument }) => {
  await openDocument("当前稿");
  await mockHistory(page, { delay: 0 });
  await openHistory(page);
  await page.waitForFunction(() => window.historyTest.pending.length === 1);
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".history-preview")).toHaveText("版本乙");
  await page.keyboard.press("ArrowUp");
  await page.waitForFunction(() => window.historyTest.pending.length === 2);
  await page.evaluate(() => window.historyTest.pending[1]("版本甲"));
  await expect(page.locator(".history-preview")).toHaveText("版本甲");
  await page.evaluate(() => window.historyTest.pending[0]("迟到的旧响应"));
  await expect(page.locator(".history-preview")).toHaveText("版本甲");
  await page.click(".history-restore");
  await expect(page.locator("#preview")).toHaveText("版本甲");
});

test("版本读取失败不能恢复，重试成功后只恢复选中项", async ({ page, openDocument }) => {
  await page.setViewportSize({ width: 880, height: 480 });
  await openDocument("当前稿");
  await mockHistory(page, { readError: 1 });
  await openHistory(page);
  await expect(page.locator(".history-preview")).toHaveText("版本甲");
  await page.locator(".history-item").nth(1).click();
  await expect(page.locator(".history-preview")).toContainText("无法读取");
  await expect(page.locator(".history-restore")).toBeDisabled();
  await page.evaluate(() => { window.historyTest.readError = null; });
  await page.getByRole("button", { name: "重试" }).click();
  await expect(page.locator(".history-preview")).toHaveText("版本乙");
  await page.click(".history-restore");
  await expect(page.locator("#preview")).toHaveText("版本乙");
});

test("恢复期间不能切换目标或重复提交，取消后迟到的快照不会修改正文", async ({ page, openDocument }) => {
  await openDocument("当前稿");
  await mockHistory(page, { wait: true });
  await openHistory(page);
  await expect(page.locator(".history-preview")).toHaveText("版本甲");
  await page.click(".history-restore");
  await page.waitForFunction(() => window.historyTest.release);
  await page.keyboard.press("ArrowDown");
  await page.locator(".history-restore").evaluate(button => button.click());
  await expect(page.locator(".history-restore")).toBeDisabled();
  await expect(page.locator(".history-preview")).toHaveText("版本甲");
  expect(await page.evaluate(() => window.historyTest.snapshots.length)).toBe(1);
  await page.keyboard.press("Escape");
  await page.evaluate(() => window.historyTest.release());
  await expect(page.locator("#preview")).toHaveText("当前稿");
  await expect(page.locator("#btn-save")).not.toHaveClass(/is-dirty/);
});

test("无法备份当前稿时中止恢复，重试后只应用预览版本", async ({ page, openDocument }) => {
  await openDocument("当前稿");
  await page.click("#lang-toggle");
  await mockHistory(page, { snapshotError: true });
  await openHistory(page);
  await expect(page.locator(".history-preview")).toHaveText("版本甲");
  await page.click(".history-restore");
  await expect(page.locator("#preview")).toHaveText("当前稿");
  await expect(page.locator(".history-hint")).toContainText("Could not back up");
  await page.evaluate(() => { window.historyTest.snapshotError = false; });
  await page.click(".history-restore");
  await expect(page.locator("#preview")).toHaveText("版本甲");
});

test("历史列表读取失败给出重试，确实为空才提示没有历史", async ({ page, openDocument }) => {
  await openDocument("当前稿");
  await mockHistory(page, { listError: true });
  await openHistory(page);
  await expect(page.locator(".toast")).toContainText("无法读取历史版本列表");
  await page.evaluate(() => { window.historyTest.listError = false; window.historyTest.empty = true; });
  await page.click(".toast-action");
  await expect(page.locator(".toast")).toContainText("还没有历史版本");
  await expect(page.locator("#preview")).toHaveText("当前稿");
});

test("备份期间从系统打开新文件，原文件的恢复请求失效", async ({ page, openDocument }) => {
  await openDocument("当前稿");
  await mockHistory(page, { wait: true });
  await openHistory(page);
  await expect(page.locator(".history-preview")).toHaveText("版本甲");
  await page.click(".history-restore");
  await page.waitForFunction(() => window.historyTest.release);
  await page.evaluate(async () => {
    window.desktop.files["/demo/another.md"] = "另一份文档";
    await window.desktop.openFile("/demo/another.md");
  });
  await expect(page.locator(".history-box")).toBeHidden();
  await page.evaluate(() => window.historyTest.release());
  await expect(page.locator("#filename")).toHaveText("another.md");
  await expect(page.locator("#preview")).toHaveText("另一份文档");
  await expect(page.locator("#btn-save")).not.toHaveClass(/is-dirty/);
});

test("恢复时选定的预览、实际正文和完成提示的版本时间一致", async ({ page, openDocument }) => {
  await openDocument("当前稿");
  await mockHistory(page, { wait: true });
  await openHistory(page);
  await page.locator(".history-item").nth(1).click();
  await expect(page.locator(".history-preview")).toHaveText("版本乙");
  const time = await page.locator(".history-item.active .recent-name").innerText();
  await page.click(".history-restore");
  await page.waitForFunction(() => window.historyTest.release);
  await page.keyboard.press("ArrowUp");
  await page.locator(".history-item").first().evaluate(button => button.click());
  await page.evaluate(() => window.historyTest.release());
  await expect(page.locator("#preview")).toHaveText("版本乙");
  await expect(page.locator(".toast")).toContainText(time);
  await page.click("#mode-edit");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.locator(".cm-content")).toHaveText("当前稿");
});
