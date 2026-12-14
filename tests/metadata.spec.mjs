import { test, expect } from "./desktop.mjs";

const source = "https://example.org/" + "a".repeat(95);
const fields = ["title: 示例", "scope: 业务说明与交互流程", "source: " + source];
const header = ["---", ...fields, "---", ""].join("\n");

test("文档信息默认展开、灰色小字逐行换行，不挤占章节或改变原文", async ({ page, openDocument }) => {
  await page.setViewportSize({ width: 880, height: 480 });
  await openDocument(header + "# 总标题\n\n## 一\n\n## 二");
  const info = page.locator("#outline .document-info");
  await expect(info.locator("summary")).toHaveText("文档信息", { timeout: 2000 });
  await expect(info.locator(".info-fields > div")).toHaveText(fields);
  await expect(info.locator(".info-fields")).toHaveCSS("font-size", "12px");
  await expect(info.locator(".info-fields")).toHaveCSS("color", "rgb(98, 98, 108)");
  expect(await info.evaluate(el => {
    const body = el.querySelector(".info-fields");
    const rows = Array.from(body.children, row => row.getBoundingClientRect());
    return el.open && body.scrollWidth <= body.clientWidth && rows[1].top >= rows[0].bottom
      && rows[2].top >= rows[1].bottom && rows[2].height > 2 * rows[0].height;
  })).toBe(true);
  await expect(page.locator("#outline a")).toHaveText(["一", "二"]);
  await info.locator("summary").click();
  await expect(info.locator(".info-fields")).toBeHidden();
  await page.click("#outline a:last-child");
  await expect(page.locator("#outline a.active")).toHaveText("二");
  await page.click("#mode-edit");
  await expect(page.locator("#edit-outline .info-fields > div")).toHaveText(fields);
  await page.click("#lang-toggle");
  await expect(page.locator("#edit-outline summary")).toHaveText("Document info");
  await page.click("#mode-read");
  await page.click("#size-toggle");
  await page.click("#layout-compact");
  await expect(info.locator(".info-fields")).toBeHidden();
  await info.locator("summary").click();
  await expect(info.locator(".info-fields")).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(info.locator(".info-fields")).toBeHidden();
  await page.click("#size-toggle");
  await page.click("#layout-classic");
  await page.evaluate(async () => {
    window.desktop.files["/demo/other.md"] = "# 无信息\n\n## 章节";
    await window.desktop.openFile("/demo/other.md");
  });
  await expect(info).toHaveCount(0);
});

test("只有文档信息也能查阅，多行和类似标签的文本原样显示", async ({ page, openDocument }) => {
  await openDocument("---\ntitle: <b>字面量</b>\nscope: |\n  第一项\n  第二项\n...\n");
  await expect(page.locator("#outline .info-fields")).toBeVisible();
  await expect(page.locator("#outline .info-fields > div")).toHaveText(["title: <b>字面量</b>", "scope: |\n  第一项\n  第二项"]);
  await expect(page.locator("#outline a, #outline b")).toHaveCount(0);
  await expect(page.locator("#preview")).toContainText("还没有正文");
});

test("记住紧凑审阅后重开，横排信息按需显示，编辑侧栏默认展开", async ({ page, openDocument }) => {
  await page.addInitScript(() => localStorage.setItem("readingLayout", "compact"));
  await openDocument(header + "# 文档\n\n## 正文");
  await expect(page.locator("#outline summary")).toBeVisible();
  await expect(page.locator("#outline .info-fields")).toBeHidden();
  await page.click("#outline summary");
  await expect(page.locator("#outline .info-fields")).toBeVisible();
  await page.click("#outline a");
  await expect(page.locator("#outline .info-fields")).toBeHidden();
  await page.click("#mode-edit");
  await expect(page.locator("#edit-outline .info-fields")).toBeVisible();
});
