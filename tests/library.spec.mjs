import { test, expect } from "./desktop.mjs";

const main = "/demo/notes.md";
const focus = page => page.evaluate(() => window.dispatchEvent(new Event("focus")));

test("切回窗口时，没改过的文档直接载入外部版本并保持编辑模式", async ({ page, openDocument }) => {
  await openDocument("# 原稿\n\n第一段");
  await page.click("#mode-edit");
  await page.evaluate(path => { desktop.files[path] = "# 原稿\n\n外部补了一段"; }, main);
  await focus(page);
  await expect(page.locator(".cm-content")).toContainText("外部补了一段");
  await expect(page.locator(".toast")).toContainText("已载入外部修改");
  await expect(page.locator("#mode-edit")).toHaveClass(/active/);
  await expect(page.locator("#btn-save")).not.toHaveClass(/is-dirty/);
  await page.keyboard.insertText("继续");
  await page.click("#btn-save");
  expect(await page.evaluate(path => desktop.files[path], main)).toContain("继续");
});

test("切回窗口时，有改稿就立即提示冲突，可对照后另存，磁盘版本不被覆盖", async ({ page, openDocument }) => {
  await openDocument("原稿");
  await page.click("#mode-edit");
  await page.keyboard.insertText("本地");
  await page.evaluate(path => { desktop.files[path] = "外部"; }, main);
  await focus(page);
  await expect(page.locator(".toast")).toContainText("停止保存");
  await expect(page.locator("#save-status")).toHaveText("保存失败");
  await page.locator(".toast-action").click();
  const view = page.locator(".conflict-view");
  await expect(view.locator(".conflict-line.disk")).toHaveText("− 外部");
  await expect(view.locator(".conflict-line.mine")).toHaveText("+ 本地原稿");
  await page.evaluate(() => { desktop.savePath = "/demo/副本.md"; });
  await view.getByRole("button", { name: "把我的改稿另存为…" }).click();
  await expect(page.locator("#filename")).toHaveText("副本.md");
  expect(await page.evaluate(() => desktop.files)).toEqual({ [main]: "外部", "/demo/副本.md": "本地原稿" });
});

test("外部文件没变或读不了时，切回窗口不打扰", async ({ page, openDocument }) => {
  await openDocument("原稿");
  await page.click("#mode-edit");
  await page.keyboard.insertText("本地");
  await focus(page);
  await page.waitForTimeout(200);
  await expect(page.locator(".conflict-view")).toHaveCount(0);
  await expect(page.locator("#save-status")).not.toHaveText("保存失败");
  await expect(page.locator(".cm-content")).toHaveText("本地原稿");
});

test("置顶存进应用配置，清掉网页存储后仍在；旧版网页存储会迁移过去", async ({ page, openDocument }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("seeded")) {
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("pinnedFiles", JSON.stringify(["/demo/notes.md"]));
    }
  });
  await openDocument("原文");
  await expect(page.locator(".recent-item.pinned")).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("library:pinned"))).toBe('["/demo/notes.md"]');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator(".recent-item.pinned")).toHaveCount(1);
  await page.click("#recent-manage");
  await page.click(".pin-file");
  await expect(page.locator(".recent-item.pinned")).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem("library:pinned"))).toBe("[]");
});

test("阅读位置存进应用配置，清掉网页存储后重开仍能续读", async ({ page, openDocument }) => {
  const sample = "# 目录\n\n" + Array.from({ length: 30 }, (_, i) => "## 第 " + i + " 节\n\n" + "本节内容。\n\n".repeat(8)).join("");
  await openDocument(sample);
  const target = page.locator("#preview h2").nth(20);
  await target.evaluate(el => el.scrollIntoView({ block: "start" }));
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("library:positions") ?? "")).toContain("notes.md");
  await page.evaluate(() => localStorage.removeItem("readingPositions"));
  await page.reload();
  await expect(target).toBeInViewport();
});

test("Windows 换行的文档保存后仍是 Windows 换行，普通文档和新建文档不变", async ({ page, openDocument }) => {
  await openDocument("# 标题\r\n\r\n第一段\r\n");
  await page.click("#mode-edit");
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("新增一行");
  await page.click("#btn-save");
  expect(await page.evaluate(path => desktop.files[path], main)).toBe("# 标题\r\n\r\n第一段\r\n新增一行");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("再加");
  await page.click("#btn-save");
  expect(await page.evaluate(path => desktop.files[path], main)).toBe("# 标题\r\n\r\n第一段\r\n新增一行\r\n再加");
  await page.evaluate(async () => { desktop.files["/demo/lf.md"] = "甲\n乙"; await desktop.openFile("/demo/lf.md"); });
  await page.click("#mode-edit");
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("丙");
  await page.click("#btn-save");
  expect(await page.evaluate(() => desktop.files["/demo/lf.md"])).toBe("甲\n乙\n丙");
});
