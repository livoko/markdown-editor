import { test, expect } from "./desktop.mjs";

const doc = `# 工具测试

段落一结尾是末尾

开头是段落二，提到审批两次：审批。

\`\`\`js
const ok = 1;
\`\`\`

\`\`\`mermaid
flowchart LR
  A[审批开始] --> B[审批结束]
\`\`\`

\`\`\`mermaid
flowchart LR
  A --> --> B
\`\`\`
${"\n填充段落\n".repeat(30)}
最后一次出现审批。
`;

// 记录系统复制和剪贴板写入，WebKit 下也能断言复制了什么
async function watchClipboard(page, { failImage = false } = {}) {
  await page.evaluate(failImage => {
    window.copied = [];
    document.addEventListener("copy", e => {
      const t = e.target;
      if (t instanceof HTMLTextAreaElement) window.copied.push(t.value.slice(t.selectionStart, t.selectionEnd));
    });
    navigator.clipboard.write = async items => {
      if (failImage) throw new Error("denied");
      const blob = await items[0].getType("image/png");
      const bitmap = await createImageBitmap(blob);
      window.png = { type: blob.type, size: blob.size, width: bitmap.width };
    };
  }, failImage);
}

test("代码块悬停出现复制按钮，复制原文并在按钮上反馈", async ({ page, openDocument }) => {
  await openDocument(doc);
  await watchClipboard(page);
  const block = page.locator("#preview .code-block").first();
  const btn = block.locator(".code-copy");
  await expect(btn).toHaveCSS("opacity", "0");
  await block.hover();
  await expect(btn).toHaveCSS("opacity", "1");
  await btn.click();
  await expect(btn).toHaveText("已复制");
  expect(await page.evaluate(() => window.copied.at(-1))).toBe("const ok = 1;\n");
  await expect(btn).toHaveText("复制代码", { timeout: 3000 });
  // 画不出的图退回代码，也能复制
  await expect(page.locator("#preview figure.diagram").nth(1).locator(".code-copy")).toHaveCount(1, { timeout: 15000 });
});

test("图表复制为 PNG 图片、看代码时复制代码、存为 PNG，失败时提示改用存为 PNG", async ({ page, openDocument }) => {
  await openDocument(doc);
  await watchClipboard(page);
  const figure = page.locator("#preview figure.diagram").first();
  await expect(figure.locator(".diagram-canvas svg")).toBeVisible({ timeout: 15000 });
  const copy = figure.locator(".diagram-copy");
  await expect(copy).toHaveText("复制图片");
  await copy.click();
  await expect(copy).toHaveText("已复制", { timeout: 10000 });
  const png = await page.evaluate(() => window.png);
  expect(png.type).toBe("image/png");
  expect(png.size).toBeGreaterThan(1000);
  const shown = await figure.locator("svg").evaluate(svg => svg.getBoundingClientRect().width);
  expect(png.width).toBeGreaterThan(shown * 1.5); // 2 倍清晰度

  await figure.getByRole("button", { name: "代码", exact: true }).click();
  await expect(copy).toHaveText("复制代码");
  await expect(figure.locator(".diagram-save")).toBeHidden();
  await copy.click();
  expect(await page.evaluate(() => window.copied.at(-1))).toContain("flowchart LR");
  await figure.getByRole("button", { name: "图", exact: true }).click();

  await page.evaluate(() => { window.desktop.savePath = "/demo/图表-1.png"; });
  await figure.locator(".diagram-save").click();
  await expect(figure.locator(".diagram-save")).toHaveText("已保存", { timeout: 10000 });
  expect(await page.evaluate(() => window.desktop.calls.find(c => c.cmd === "plugin:dialog|save").args.options.defaultPath)).toBe("图表-1.png");
  expect(await page.evaluate(() => window.desktop.files["/demo/图表-1.png"])).toMatch(/^base64:\d{4,}/);

  await watchClipboard(page, { failImage: true });
  await copy.click();
  await expect(copy).toHaveText("复制失败，可改用存为 PNG");
});

test("阅读模式 ⌘F 查找：高亮全部、跨代码高亮片段、不跨段落，回车跳转并滚到可见处", async ({ page, openDocument }) => {
  await page.setViewportSize({ width: 880, height: 480 });
  await openDocument(doc);
  await expect(page.locator("#preview figure.diagram svg").first()).toBeVisible({ timeout: 15000 });
  await page.keyboard.press("ControlOrMeta+f");
  const bar = page.locator(".read-find");
  const input = bar.locator("input");
  await expect(input).toBeFocused();
  await expect(page.locator("#find-popup")).toBeHidden();
  await input.fill("审批");
  await expect(bar.locator(".find-count")).toHaveText("1/3"); // 图里的「审批」不算
  expect(await page.evaluate(() => CSS.highlights.get("read-find").size)).toBe(3);
  await input.press("Shift+Enter");
  await expect(bar.locator(".find-count")).toHaveText("3/3");
  await expect(page.getByText("最后一次出现审批")).toBeInViewport();
  await input.press("Enter");
  await expect(bar.locator(".find-count")).toHaveText("1/3");
  await input.fill("const ok");
  await expect(bar.locator(".find-count")).toHaveText("1/1");
  await input.fill("末尾开头");
  await expect(bar.locator(".find-count")).toHaveText("无结果");
  await input.press("Escape");
  await expect(bar).toBeHidden();
  expect(await page.evaluate(() => CSS.highlights.has("read-find"))).toBe(false);

  // 编辑模式仍用原来的查找替换
  await page.keyboard.press("ControlOrMeta+f");
  await page.click("#mode-edit");
  await expect(bar).toBeHidden();
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+f");
  await expect(page.locator("#find-popup")).toBeVisible();
  await expect(bar).toBeHidden();
});
