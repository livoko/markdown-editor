import { test, expect } from "./desktop.mjs";

const sample = "# 文档\n\n## 第一章\n\n| 编号 | 内容 |\n|---|---|\n| 1 | 例子 |\n\n## 第二章";
const files = '[role="separator"][aria-controls="recent-sidebar"]';
const outline = '[role="separator"][aria-controls="outline"]';
// 普通文章有排版宽度上限，第三项量正文可用空间。
const widths = page => page.evaluate(() => {
  const nav = document.querySelector("#outline").offsetWidth;
  return [document.querySelector("#recent-sidebar").offsetWidth, nav, document.querySelector("#read-view").offsetWidth - nav];
});

async function drag(page, selector, dx, cancel = false) {
  const { x, y, width } = await page.locator(selector).boundingBox();
  const start = Math.round(x + width / 2);
  await page.mouse.move(start, y + 70);
  await page.mouse.down();
  await page.mouse.move(start + dx, y + 100, { steps: 5 });
  if (cancel) await page.keyboard.press("Escape");
  await page.mouse.up();
}

test("两条分隔线共享阅读与编辑栏宽，重启恢复，菜单一键重置", async ({ page, openDocument }) => {
  await openDocument(sample);
  const original = await widths(page);
  expect(original).toEqual([240, 208, 832]);
  await drag(page, files, 64);
  await drag(page, outline, 40);
  expect(await widths(page)).toEqual([304, 248, 728]);
  await page.click("#mode-edit");
  await expect(page.locator("#edit-outline")).toHaveCSS("width", "248px");
  await drag(page, '[aria-controls="edit-outline"][role="separator"]', -24);
  await page.click("#mode-read");
  await page.reload();
  await expect.poll(() => widths(page)).toEqual([304, 224, 752]);
  await page.click("#btn-export");
  await page.getByRole("button", { name: "恢复默认栏宽" }).click();
  await expect.poll(() => widths(page)).toEqual(original);
  await page.reload();
  await expect.poll(() => widths(page)).toEqual(original);
  expect(await page.evaluate(() => localStorage.getItem("paneWidths"))).toBeNull();
});

test("窄窗宽表保留正文空间，放大恢复偏好，双击仅重置一栏", async ({ page, openDocument }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openDocument(sample);
  await drag(page, files, 160);
  await drag(page, outline, 160);
  expect(await widths(page)).toEqual([400, 368, 512]);
  await page.setViewportSize({ width: 880, height: 480 });
  await expect.poll(async () => (await widths(page))[2]).toBeGreaterThanOrEqual(400);
  expect((await page.locator("#preview").boundingBox()).width).toBeGreaterThanOrEqual(400);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect.poll(() => widths(page)).toEqual([400, 368, 512]);
  await page.locator(files).dblclick();
  await expect.poll(() => widths(page)).toEqual([240, 368, 672]);
  await page.reload();
  await expect.poll(() => widths(page)).toEqual([240, 368, 672]);
});

test("取消拖动、键盘调节、语言切换和紧凑布局不破坏偏好", async ({ page, openDocument }) => {
  await openDocument(sample);
  await drag(page, files, -120, true);
  expect(await widths(page)).toEqual([240, 208, 832]);
  await page.locator(outline).press("ArrowRight");
  expect(await widths(page)).toEqual([240, 216, 824]);
  await page.click("#size-toggle");
  await page.click("#layout-compact");
  await expect(page.locator(outline)).toBeHidden();
  await page.click("#sidebar-toggle");
  await expect(page.locator(files)).toBeHidden();
  await page.click("#lang-toggle");
  await page.click("#btn-export");
  await page.getByRole("button", { name: "Reset column widths" }).click();
  await page.click("#mode-edit");
  await expect(page.locator("#edit-outline")).toHaveCSS("width", "208px");
  await expect(page.locator(files)).toBeHidden();
});

test("损坏的配置回退到默认，无大纲时仍可调最近文件", async ({ page, openDocument }) => {
  await page.addInitScript(() => localStorage.setItem("paneWidths", "{oops"));
  await openDocument("没有章节");
  await expect(page.locator(outline)).toBeHidden();
  expect(await widths(page)).toEqual([240, 0, 1040]);
  await drag(page, files, -150);
  expect(await widths(page)).toEqual([160, 0, 1120]);
  await page.locator(files).press("Home");
  await expect.poll(() => widths(page)).toEqual([240, 0, 1040]);
});

test("窄窗恢复原有的自适应和宽表规则，取消不写偏好", async ({ page, openDocument }) => {
  await page.setViewportSize({ width: 880, height: 480 });
  await openDocument(sample);
  const original = await widths(page);
  expect(original.slice(0, 2)).toEqual([185, 180]);
  await drag(page, outline, 64);
  await drag(page, outline, -60, true);
  await page.reload();
  await expect.poll(() => widths(page)).toEqual([185, 244, 451]);
  await page.locator(outline).dblclick();
  await expect.poll(() => widths(page)).toEqual(original);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect.poll(() => widths(page)).toEqual([240, 208, 832]);
});

test("存储不可写时仍能调整，并说明偏好无法保存", async ({ page, openDocument }) => {
  await openDocument(sample);
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "paneWidths") throw new DOMException("Quota", "QuotaExceededError");
      return write.call(this, key, value);
    };
  });
  await drag(page, outline, -40);
  await expect(page.locator(".toast")).toContainText("无法保存栏宽");
  expect(await widths(page)).toEqual([240, 168, 872]);
  await page.reload();
  await expect.poll(() => widths(page)).toEqual([240, 208, 832]);
});
