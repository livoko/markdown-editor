import { test, expect } from "./desktop.mjs";

const doc = `# 计算说明

质能方程 $E=mc^2$ 写在行内，价格 $5 和 $10 不是公式，代码 \`$x$\` 保持原样。

$$
\\int_0^1 x^2\\,dx = \\frac{1}{3}
$$

写错的公式 $\\frac{1$ 不影响后文。

> [!NOTE]
> 先读这一段。

> [!WARNING] 
> 删除后不能恢复。

> [!TIP]
> 提示
> [!CAUTION]
> 小心
> [!IMPORTANT]
> 重要

> 普通引用

正文引用了脚注[^a]，还有第二个[^b]。

${"\n占位段落\n".repeat(40)}

[^a]: 第一条脚注。
[^b]: 第二条脚注。
`;

test("公式按需渲染，货币和代码里的 $ 不误判，写错的公式不影响后文", async ({ page, openDocument }) => {
  await openDocument(doc);
  await expect(page.locator("#preview .math .katex").first()).toBeVisible({ timeout: 10000 });
  await expect(page.locator("#preview .math")).toHaveCount(3);
  await expect(page.locator("#preview .math-display .katex-display")).toHaveCount(1);
  await expect(page.locator("#preview p").nth(0)).toContainText("价格 $5 和 $10 不是公式");
  await expect(page.locator("#preview p code").first()).toHaveText("$x$");
  await expect(page.locator("#preview .katex-error")).toHaveCount(1);
  await expect(page.locator("#preview p").nth(1)).toContainText("不影响后文");
  await page.click("#mode-edit");
  await expect(page.locator(".cm-content")).toContainText("$E=mc^2$");
});

test("五种提示框带中英文标题，普通引用不变，只有标记的一行不留空段落", async ({ page, openDocument }) => {
  await openDocument(doc);
  const alerts = page.locator("#preview .markdown-alert");
  await expect(alerts).toHaveCount(3);
  await expect(page.locator("#preview .markdown-alert-note .markdown-alert-title")).toHaveText("说明");
  await expect(page.locator("#preview .markdown-alert-warning")).toContainText("删除后不能恢复");
  await expect(page.locator("#preview .markdown-alert-tip")).toContainText("[!CAUTION]"); // 只认第一行的标记
  await expect(page.locator("#preview .markdown-alert-note p")).toHaveCount(2);
  await expect(page.locator("#preview blockquote")).toHaveText("普通引用");
  const colors = await alerts.evaluateAll(list => list.map(el => getComputedStyle(el).borderLeftColor));
  expect(new Set(colors).size).toBe(3);
  await page.click("#lang-toggle");
  await expect(page.locator("#preview .markdown-alert-warning .markdown-alert-title")).toHaveText("Warning");
});

test("脚注编号和返回箭头在正文内跳转，不离开应用", async ({ page, openDocument }) => {
  await page.setViewportSize({ width: 880, height: 480 });
  await openDocument(doc);
  await page.locator("#preview .footnote-ref a").first().click();
  await expect(page.locator("#preview #fn1")).toBeInViewport();
  await page.locator("#preview #fn1 .footnote-backref").click();
  await expect(page.locator("#preview #fnref1")).toBeInViewport();
  expect(page.url()).not.toContain("#");
});

test("导出 HTML 公式用 MathML，带提示框和脚注样式，不带脚本", async ({ page, openDocument }) => {
  await openDocument(doc);
  await page.evaluate(() => { window.desktop.savePath = "/demo/out.html"; });
  await page.click("#btn-export");
  await page.click("#export-html");
  await expect.poll(() => page.evaluate(() => window.desktop.files["/demo/out.html"] ?? ""), { timeout: 15000 }).toContain("<math");
  const html = await page.evaluate(() => window.desktop.files["/demo/out.html"]);
  expect(html).not.toContain("katex-html");
  expect(html).toContain('class="markdown-alert markdown-alert-note"');
  expect(html).toContain(".markdown-alert-note");
  expect(html).toContain('class="footnotes"');
  expect(html).not.toMatch(/<script/i);
});
