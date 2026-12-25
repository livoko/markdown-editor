import { test, expect } from "./desktop.mjs";

// 让指定命令停住，直到 desktop.release()，模拟网络盘或云盘没有响应。
const hold = (page, cmd) => page.evaluate(cmd => {
  const api = window.__TAURI_INTERNALS__, original = api.invoke;
  const gate = new Promise(done => desktop.release = done);
  desktop.held = 0;
  api.invoke = async (name, args) => {
    if (name === cmd) { desktop.held++; await gate; }
    return original(name, args);
  };
}, cmd);
const calls = (page, cmd) => page.evaluate(cmd => desktop.calls.filter(c => c.cmd === cmd).length, cmd);
const held = page => page.evaluate(() => desktop.held);

for (const answer of ["Cancel", "Ok"]) {
  test("保存卡在磁盘上时仍能编辑，关窗可选择等待或强制关闭 " + answer, async ({ page, openDocument }) => {
    await page.clock.install();
    await openDocument("原文");
    await page.click("#mode-edit");
    await page.keyboard.insertText("一");
    await hold(page, "write_file");
    await page.click("#btn-save");
    await expect.poll(() => held(page)).toBe(1);
    await page.locator(".cm-content").click();
    await page.keyboard.insertText("二");
    await expect(page.locator(".cm-content")).toContainText("二");
    // 第一个答案给卡住提示。写完后还有新输入，第二个答案选择不保存。
    await page.evaluate(answer => { desktop.answers.push(answer, "No"); void desktop.close(); }, answer);
    await page.clock.runFor(3000);
    expect(await calls(page, "plugin:dialog|message")).toBe(0);
    await page.clock.runFor(4000);
    await expect.poll(() => calls(page, "plugin:dialog|message")).toBe(1);
    expect(await calls(page, "plugin:window|destroy")).toBe(0);
    expect(await calls(page, "force_close")).toBe(answer === "Ok" ? 1 : 0);
    if (answer === "Ok") return;
    await page.evaluate(() => desktop.release());
    await expect.poll(() => calls(page, "plugin:window|destroy")).toBe(1);
    expect(await page.evaluate(() => desktop.files["/demo/notes.md"])).toBe("一原文");
  });
}

test("页面准备好后先回执，再次双击时的检查也能回执", async ({ page, openDocument }) => {
  await openDocument();
  await expect.poll(() => calls(page, "close_ack")).toBe(1);
  await page.evaluate(() => desktop.ping());
  await expect.poll(() => calls(page, "close_ack")).toBe(2);
});

test("最近记录逐次写入，慢的旧结果不会盖掉新列表，关窗前写完", async ({ page, openDocument }) => {
  await openDocument();
  await page.evaluate(() => { desktop.files["/demo/B.md"] = "# B"; desktop.files["/demo/C.md"] = "# C"; });
  await hold(page, "save_recent");
  for (const name of ["B", "C"]) {
    await page.evaluate(name => desktop.openFile("/demo/" + name + ".md"), name);
    await expect(page.locator("#preview h1")).toHaveText(name);
  }
  expect(await held(page)).toBe(1);
  await page.evaluate(() => { desktop.closing = desktop.close(); });
  await page.waitForTimeout(200);
  expect(await calls(page, "plugin:window|destroy")).toBe(0);
  await page.evaluate(() => { desktop.release(); return desktop.closing; });
  expect(await page.evaluate(() => desktop.recent)).toEqual(["/demo/C.md", "/demo/B.md", "/demo/notes.md"]);
  expect(await calls(page, "plugin:window|destroy")).toBe(1);
});

test("最近记录读得慢时，先打开的文档不会冲掉旧列表", async ({ page, openDocument }) => {
  await openDocument("# 原文", { holdRecent: true, recent: ["/demo/old.md", "/demo/notes.md"] });
  expect(await calls(page, "save_recent")).toBe(0);
  await page.evaluate(() => desktop.resumeRecent());
  await expect.poll(() => page.evaluate(() => desktop.recent)).toEqual(["/demo/notes.md", "/demo/old.md"]);
});

test("换文档后释放旧图片，同一文档内来回切换不重复读取", async ({ page, openDocument }) => {
  await page.addInitScript(() => {
    window.live = new Set();
    const make = URL.createObjectURL, drop = URL.revokeObjectURL;
    URL.createObjectURL = blob => { const url = make.call(URL, blob); live.add(url); return url; };
    URL.revokeObjectURL = url => { live.delete(url); drop.call(URL, url); };
  });
  await openDocument("# 无图");
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__, original = api.invoke;
    desktop.images = 0;
    api.invoke = async (cmd, args) => {
      if (cmd !== "read_image") return original(cmd, args);
      desktop.images++;
      return new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>').buffer;
    };
    desktop.files["/demo/图.md"] = "# 有图\n\n![](a.svg)\n\n![](a.svg)\n\n![](b.svg)";
  });
  const live = () => page.evaluate(() => window.live.size);
  await page.evaluate(() => desktop.openFile("/demo/图.md"));
  await expect(page.locator('#preview img[src^="blob:"]')).toHaveCount(3);
  expect(await live()).toBe(2);
  const reads = await page.evaluate(() => desktop.images);
  await page.click("#mode-edit");
  await page.click("#mode-read");
  await expect(page.locator('#preview img[src^="blob:"]')).toHaveCount(3);
  expect(await page.evaluate(() => desktop.images)).toBe(reads);
  await page.evaluate(() => desktop.openFile("/demo/notes.md"));
  await expect(page.locator("#preview h1")).toHaveText("无图");
  expect(await live()).toBe(0);
});
