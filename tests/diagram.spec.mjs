import { test, expect } from "./desktop.mjs";

const chart = `# 审批流程

\`\`\`mermaid
stateDiagram-v2
  state "待审核" as PENDING
  state "已通过" as APPROVED
  state "已驳回" as REJECTED
  [*] --> PENDING: 套餐、订单、加购单、收款单提交，生成审批中心待办
  PENDING --> APPROVED: 审批人通过，回写对应业务对象〔K4：财务审核是否独立角色〕
  PENDING --> REJECTED: 审批人驳回，必填原因〔K4〕
  PENDING --> [*]: 加购单提交人在通过前撤回，待办同步取消〔未编号：撤回后审核单状态〕
  APPROVED --> [*]
  REJECTED --> [*]
\`\`\`

\`\`\`mermaid
stateDiagram-v2
  A --> --> B
\`\`\`

\`\`\`js
const ok = 1;
\`\`\`
`;

test("mermaid 代码块画成图，可逐张切回代码，语法错误退回代码并说明", async ({ page, openDocument }) => {
  await openDocument(chart);
  const [good, bad] = [page.locator("figure.diagram").nth(0), page.locator("figure.diagram").nth(1)];
  await expect(good.locator(".diagram-canvas svg")).toBeVisible({ timeout: 15000 });
  await expect(good.locator(".diagram-canvas svg")).toContainText("待审核");
  await expect(good.locator(".diagram-source")).toBeHidden();
  await expect(page.locator("pre.hljs code.language-js, pre.hljs").last()).toContainText("const ok");

  await good.getByRole("button", { name: "代码", exact: true }).click();
  await expect(good.locator(".diagram-source")).toContainText("stateDiagram-v2");
  await expect(good.locator(".diagram-canvas")).toBeHidden();
  await expect(good.getByRole("button", { name: "代码", exact: true })).toHaveAttribute("aria-pressed", "true");
  await good.getByRole("button", { name: "图", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(good.locator(".diagram-canvas")).toBeVisible();

  await expect(bad.locator(".diagram-error")).toContainText("图表语法有误");
  await expect(bad.locator(".diagram-source")).toBeVisible();
  await expect(bad.locator(".diagram-switch")).toHaveCount(0);

  // 编辑模式仍是源码
  await page.click("#mode-edit");
  await expect(page.locator(".cm-content")).toContainText("```mermaid");
});

test("880 宽时长图在图内横向滚动，深色主题重画并保留切换状态", async ({ page, openDocument }) => {
  await page.setViewportSize({ width: 880, height: 480 });
  await openDocument(chart + "\n```mermaid\nflowchart LR\n  A[提交申请] --> B[部门审核] --> C[财务审核] --> D[总经理审批] --> E[归档] --> F[通知申请人] --> G[结束]\n```\n");
  const good = page.locator("figure.diagram").first();
  const wide = page.locator("figure.diagram").last();
  await expect(wide.locator(".diagram-canvas svg")).toBeVisible({ timeout: 15000 });
  const sizes = await wide.locator(".diagram-canvas").evaluate(el => ({ scroll: el.scrollWidth, client: el.clientWidth, page: document.documentElement.scrollWidth, win: innerWidth }));
  expect(sizes.scroll).toBeGreaterThan(sizes.client);
  expect(sizes.page).toBeLessThanOrEqual(sizes.win);

  const fill = () => wide.locator(".node rect").first().evaluate(el => getComputedStyle(el).fill);
  const lightFill = await fill();
  await good.getByRole("button", { name: "代码", exact: true }).click();
  await page.click("#btn-export");
  await page.click("#theme-toggle");
  await page.click('[data-palette="dark"]');
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(good.getByRole("button", { name: "代码", exact: true })).toHaveAttribute("aria-pressed", "true");
  await good.getByRole("button", { name: "图", exact: true }).click();
  await expect(good.locator(".diagram-canvas")).toBeVisible();
  await expect.poll(fill).not.toBe(lightFill);
});

test("导出 HTML 内嵌静态图，不带切换按钮和脚本", async ({ page, openDocument }) => {
  await openDocument(chart);
  await expect(page.locator("figure.diagram svg").first()).toBeVisible({ timeout: 15000 });
  await page.evaluate(() => { window.desktop.savePath = "/demo/out.html"; });
  await page.click("#btn-export");
  await page.click("#export-html");
  await expect.poll(() => page.evaluate(() => window.desktop.files["/demo/out.html"] ?? ""), { timeout: 15000 }).toContain("<svg");
  const html = await page.evaluate(() => window.desktop.files["/demo/out.html"]);
  expect(html).toContain("待审核");
  expect(html).toContain("图表语法有误");
  expect(html).not.toContain("diagram-switch");
  expect(html).not.toMatch(/<script/i);
});

test("图中文字始终与正文同大，调字号立即跟随，时序图文字在方框内居中", async ({ page, openDocument }) => {
  const fence = "```";
  await openDocument(`正文\n\n${fence}mermaid\nflowchart TD\n  A[提交申请] -->|通过| B[归档]\n${fence}\n\n${fence}mermaid\nstateDiagram-v2\n  [*] --> 待审核: 提交\n${fence}\n\n${fence}mermaid\nsequenceDiagram\n  用户->>系统: 提交\n${fence}\n`);
  await expect(page.locator("figure.diagram svg")).toHaveCount(3, { timeout: 15000 });
  for (const level of [1, 3, 5]) {
    await page.click("#size-toggle");
    await page.click(`[data-level="${level}"]`);
    await page.keyboard.press("Escape");
    const { body, texts } = await page.evaluate(() => ({
      body: parseFloat(getComputedStyle(document.querySelector("#preview p")).fontSize),
      texts: [...document.querySelectorAll("figure.diagram svg")].map(svg => {
        const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
        return [...svg.querySelectorAll("p, text")].filter(el => el.textContent.trim())
          .map(el => parseFloat(getComputedStyle(el).fontSize) * scale);
      }),
    }));
    for (const sizes of texts) {
      expect(sizes.length).toBeGreaterThan(0);
      for (const size of sizes) expect(Math.abs(size - body)).toBeLessThan(0.3);
    }
  }
  const offset = await page.locator("figure.diagram").last().evaluate(figure => {
    const text = figure.querySelector("text.actor"), box = text.parentElement.querySelector("rect.actor");
    const [a, b] = [text, box].map(el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; });
    return Math.abs(a - b);
  });
  expect(offset).toBeLessThan(3);
});
