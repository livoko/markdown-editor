import { test, expect } from "./desktop.mjs";

test("普通文件关闭时取消保留修改，保存后再关闭", async ({ page, openDocument }) => {
  await openDocument("原文");
  await page.click("#mode-edit");
  await page.keyboard.insertText("新增");
  await expect(page.locator("#btn-save")).toHaveClass(/is-dirty/);
  await page.evaluate(() => window.desktop.close());
  await expect(page.locator(".cm-content")).toHaveText("新增原文");
  expect(await page.evaluate(() => window.desktop.calls.some(c => c.cmd === "plugin:window|destroy"))).toBe(false);
  // 弹出未保存询问前先回执，原生端不会误判为页面卡死。
  const calls = await page.evaluate(() => window.desktop.calls.map(c => c.cmd));
  expect(calls.indexOf("close_ack")).toBeGreaterThan(-1);
  expect(calls.indexOf("close_ack")).toBeLessThan(calls.lastIndexOf("plugin:dialog|message"));
  await page.evaluate(() => { window.desktop.answers.push("Yes"); return window.desktop.close(); });
  expect(await page.evaluate(() => window.desktop.files["/demo/notes.md"])).toBe("新增原文");
  expect(await page.evaluate(() => window.desktop.calls.at(-1).cmd)).toBe("plugin:window|destroy");
});

test("新建后自动改名，同步最近文件和历史路径", async ({ page, openDocument }) => {
  await openDocument();
  await page.click("#btn-new");
  await page.keyboard.insertText("# 周报");
  await expect(page.locator("#save-status")).toHaveText("已自动保存");
  await expect.poll(() => page.evaluate(() => window.desktop.files["/demo/周报.md"])).toBe("# 周报");
  expect(await page.evaluate(() => window.desktop.recent)).toEqual(["/demo/周报.md", "/demo/notes.md"]);
  expect(await page.evaluate(() => window.desktop.calls.find(c => c.cmd === "move_history").args))
    .toEqual({ from: "/demo/new.md", to: "/demo/周报.md" });
});

test("自动保存被拒后保留内容，取消关闭，再重试写入", async ({ page, openDocument }) => {
  await openDocument();
  await page.evaluate(() => { window.desktop.failWrite = true; });
  await page.click("#btn-new");
  await page.keyboard.insertText("正文");
  await expect(page.locator("#save-status")).toHaveText("保存失败");
  await page.evaluate(() => window.desktop.close());
  expect(await page.evaluate(() => window.desktop.calls.some(c => c.cmd === "plugin:window|destroy"))).toBe(false);
  await expect(page.locator(".cm-content")).toHaveText("正文");
  await page.evaluate(() => { window.desktop.failWrite = false; window.desktop.answers.push("Yes"); });
  await page.click("#save-status");
  await expect(page.locator("#save-status")).toHaveText("已自动保存");
  expect(await page.evaluate(() => window.desktop.files["/demo/正文.md"])).toBe("正文");
});

test("恢复历史前请求快照，恢复后可撤销", async ({ page, openDocument }) => {
  await openDocument("最新稿");
  await page.click("#mode-edit");
  await page.click("#btn-export");
  await page.click("#btn-history");
  await expect(page.locator(".history-preview")).toHaveText("旧稿");
  await page.click(".history-restore");
  await expect(page.locator(".cm-content")).toHaveText("旧稿");
  expect(await page.evaluate(() => window.desktop.calls.find(c => c.cmd === "snapshot_now").args.contents)).toBe("最新稿");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.locator(".cm-content")).toHaveText("最新稿");
});

test("粘贴图片按当前文档写入，插入带空格的相对链接", async ({ page, openDocument }) => {
  await openDocument("");
  await page.click("#mode-edit");
  await page.locator(".cm-content").evaluate(el => {
    const data = new DataTransfer();
    data.items.add(new File(["demo"], "demo.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(page.locator(".cm-content")).toHaveText("![](<assets/demo image.png>)");
  expect(await page.evaluate(() => window.desktop.calls.find(c => c.cmd === "save_image").args))
    .toMatchObject({ docPath: "/demo/notes.md", dataBase64: "ZGVtbw==" });
});
