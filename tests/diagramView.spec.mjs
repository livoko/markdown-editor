import { test, expect } from "./desktop.mjs";

const f = "```";
const long = `正文\n\n${f}mermaid\nflowchart LR\n  A[提交申请] --> B[部门审核] --> C[财务审核] --> D[总经理审批] --> E[归档] --> F[通知申请人] --> G[同步财务系统] --> H[结束]\n${f}\n`;
const svgWidth = page => page.locator(".zoom-stage svg").evaluate(el => el.getBoundingClientRect().width);

test("长图截断的一侧有渐隐，滑到头后消失", async ({ page, openDocument }) => {
  await page.setViewportSize({ width: 880, height: 480 });
  await openDocument(long + `\n${f}mermaid\nflowchart TD\n  A --> B\n${f}\n`);
  const wide = page.locator("figure.diagram").first();
  await expect(wide).toHaveClass(/more-right/, { timeout: 15000 });
  await expect(wide).not.toHaveClass(/more-left/);
  await wide.locator(".diagram-canvas").evaluate(el => { el.scrollLeft = el.scrollWidth; });
  await expect(wide).toHaveClass(/more-left/);
  await expect(wide).not.toHaveClass(/more-right/);
  await expect(page.locator("figure.diagram").last().locator("svg")).toBeVisible();
  await expect(page.locator("figure.diagram").last()).not.toHaveClass(/more-/);
});

test("点图或按钮放大看，可缩放、拖动、适应窗口，关闭后正文不变", async ({ page, openDocument }) => {
  await page.setViewportSize({ width: 880, height: 480 });
  await openDocument(long);
  const figure = page.locator("figure.diagram");
  await figure.locator("svg").click({ timeout: 15000, position: { x: 60, y: 30 } });
  const view = page.locator(".diagram-zoom"), stage = page.locator(".zoom-stage");
  await expect(view).toBeVisible();
  const fits = () => stage.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight);
  expect(await fits()).toBe(true);
  const first = await svgWidth(page);
  await view.getByRole("button", { name: "放大", exact: true }).click();
  expect(await svgWidth(page)).toBeCloseTo(first * 1.25, 0);

  await view.getByRole("button", { name: "恢复 100%" }).click();
  await expect(view.locator(".zoom-value")).toHaveText("100%");
  expect(await svgWidth(page)).toBeCloseTo(await figure.locator("svg").evaluate(el => el.getBoundingClientRect().width), 0);
  const left = await stage.evaluate(el => el.scrollLeft);
  await page.mouse.move(600, 300);
  await page.mouse.down();
  await page.mouse.move(560, 300, { steps: 4 });
  await page.mouse.up();
  expect(await stage.evaluate(el => el.scrollLeft)).toBeCloseTo(left + 40, 0);

  const before = await svgWidth(page);
  await stage.evaluate(el => el.dispatchEvent(new WheelEvent("wheel", { deltaY: -40, ctrlKey: true, bubbles: true, cancelable: true, clientX: 400, clientY: 250 })));
  expect(await svgWidth(page)).toBeGreaterThan(before);
  await page.keyboard.press("0");
  expect(await fits()).toBe(true);
  await page.keyboard.press("Escape");
  await expect(view).toHaveCount(0);
  await expect(page.locator("#mode-read")).toHaveClass(/active/);

  await figure.getByRole("button", { name: "放大", exact: true }).click();
  await view.getByRole("button", { name: "关闭" }).click();
  await expect(view).toHaveCount(0);
});

test("长判断自动分行，菱形变小，短判断和代码视图不变", async ({ page, openDocument }) => {
  await openDocument(`${f}mermaid\nflowchart TD\n  A[提交] --> B{金额超过一万元且属于跨部门的采购申请}\n  B -->|是| C{通过？}\n  B -->|否| D{"Is the amount over 10000 and urgent?"}\n${f}\n`);
  await expect(page.locator("figure.diagram svg")).toBeVisible({ timeout: 15000 });
  const sizes = await page.evaluate(() => [...document.querySelectorAll("figure.diagram .node")].map(el =>
    ({ text: el.textContent.trim(), height: el.getBoundingClientRect().height, lines: el.querySelectorAll("br").length + 1 })));
  const by = part => sizes.find(item => item.text.includes(part));
  expect(by("跨部门").text).toBe("金额超过一万元且属于跨部门的采购申请");
  expect(by("跨部门").lines).toBe(3);
  expect(by("跨部门").height).toBeLessThan(200);
  expect(by("通过").lines).toBe(1);
  expect(by("10000").lines).toBeGreaterThan(1);
  await page.locator("figure.diagram").getByRole("button", { name: "代码", exact: true }).click();
  await expect(page.locator(".diagram-source")).toContainText("{金额超过一万元且属于跨部门的采购申请}");
});

test("图的颜色随四套主题变化，导出始终用浅色", async ({ page, openDocument }) => {
  await openDocument(`${f}mermaid\nflowchart TD\n  A[提交] --> B[结束]\n${f}\n`);
  await expect(page.locator("figure.diagram svg")).toBeVisible({ timeout: 15000 });
  const fill = () => page.locator("figure.diagram .node rect").first().evaluate(el => getComputedStyle(el).fill);
  const expected = { light: "rgb(243, 244, 247)", blue: "rgb(232, 240, 252)", paper: "rgb(246, 235, 218)", dark: "rgb(43, 48, 58)" };
  for (const [palette, color] of Object.entries(expected)) {
    await page.click("#btn-export");
    await page.click("#theme-toggle");
    await page.click(`[data-palette="${palette}"]`);
    await expect.poll(fill).toBe(color);
  }
  await page.evaluate(() => { desktop.savePath = "/demo/out.html"; });
  await page.click("#btn-export");
  await page.click("#export-html");
  await expect.poll(() => page.evaluate(() => desktop.files["/demo/out.html"] ?? ""), { timeout: 15000 }).toContain("#f3f4f7");
  expect(await page.evaluate(() => desktop.files["/demo/out.html"])).not.toContain("#2b303a");
});

test("分组标题不被下方的框压住，饼图各块颜色能区分", async ({ page, openDocument }) => {
  await openDocument(`${f}mermaid\nflowchart TD\n  A[提交] --> B{是否通过}\n  subgraph 审批\n  B --> C[归档]\n  end\n${f}\n\n${f}mermaid\npie\n  "甲" : 40\n  "乙" : 35\n  "丙" : 25\n${f}\n`);
  await expect(page.locator("figure.diagram svg")).toHaveCount(2, { timeout: 15000 });
  const gap = await page.evaluate(() => {
    const title = document.querySelector(".cluster-label p, .cluster-label text").getBoundingClientRect();
    return [...document.querySelectorAll(".node")].find(el => el.textContent.includes("是否")).getBoundingClientRect().top - title.bottom;
  });
  expect(gap).toBeGreaterThan(4);
  const colors = await page.locator(".pieCircle").evaluateAll(list => list.map(el => getComputedStyle(el).fill));
  expect(new Set(colors).size).toBe(3);
});
