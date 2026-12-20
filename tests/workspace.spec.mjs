import { test, expect } from "./desktop.mjs";

test("窄窗口含表格的紧凑审阅，大纲用满整行", async ({ page, openDocument }) => {
  await page.setViewportSize({ width: 880, height: 480 });
  await page.emulateMedia({ colorScheme: "dark" });
  await openDocument("# 总标题\n\n## 场景与处理方式\n\n|编号|选项|\n|---|---|\n|1|思考|\n\n## 待确认问题\n\n## 复核清单");
  await page.click("#size-toggle");
  await page.click("#layout-compact");
  const outline = await page.locator("#outline").boundingBox();
  const content = await page.locator(".content").boundingBox();
  expect(Math.abs(outline.width - content.width)).toBeLessThanOrEqual(1);
  await expect(page.locator("#outline a").last()).toBeInViewport({ ratio: 1 });
  await expect(page.locator("#btn-copy")).toBeInViewport({ ratio: 1 });
});

const sample = "# 文档标题\n\n## 开始\n\n" + "第一节内容。\n\n".repeat(40) + "## 结束\n\n最后一行。";

test("确认窗口出错时保留记录，重试期间新打开的文档不被清空，撤销按顺序合并", async ({ page, openDocument }) => {
  await openDocument(sample);
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__, invoke = api.invoke;
    let failed = false;
    api.invoke = async (cmd, args) => {
      if (cmd !== "plugin:dialog|message") return invoke(cmd, args);
      if (!failed) { failed = true; throw new Error("Unavailable"); }
      return new Promise(resolve => { window.resumeDialog = resolve; });
    };
  });
  await page.click("#recent-manage");
  await page.click("#recent-clear");
  await expect(page.locator(".toast")).toContainText("记录已保留");
  await expect(page.locator(".recent-name")).toHaveText("notes.md");
  await page.click("#recent-clear");
  await expect(page.locator("#recent-clear")).toBeDisabled();
  await page.evaluate(() => {
    window.desktop.files["/demo/extra.md"] = "新文件";
    return window.desktop.openFile("/demo/extra.md");
  });
  await expect(page.locator(".recent-name")).toHaveCount(2);
  await page.evaluate(() => window.resumeDialog("Ok"));
  await expect(page.locator(".recent-name")).toHaveText("extra.md");
  await page.click(".toast-action");
  expect(await page.evaluate(() => window.desktop.recent)).toEqual(["/demo/extra.md", "/demo/notes.md"]);
});

test("Windows 快捷键，连续点击大纲后手动回滚，紧凑布局无章节时仍可操作", async ({ page, openDocument }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "platform", { value: "Win32" }));
  await openDocument(sample);
  await expect(page.locator("#btn-save")).toHaveAttribute("data-tip", "保存 (Ctrl+S)");
  await expect(page.locator("#btn-new")).toHaveAttribute("data-tip", "新建文档 (Ctrl+N)");
  await page.locator("#outline a").last().click();
  await page.locator("#outline a").first().click();
  await expect(page.locator("#preview h2").first()).toBeInViewport();
  await page.locator("#preview").evaluate(el => {
    el.dispatchEvent(new WheelEvent("wheel"));
    el.scrollTop = el.scrollHeight;
  });
  await expect(page.locator("#outline a.active")).toHaveText("结束");
  await page.locator("#preview").evaluate(el => el.scrollTop = 0);
  await expect(page.locator("#outline a.active")).toHaveText("开始");
  await page.click("#size-toggle");
  await page.click("#layout-compact");
  await page.evaluate(() => {
    window.desktop.files["/demo/plain.md"] = "纯文本";
    return window.desktop.openFile("/demo/plain.md");
  });
  await expect(page.locator("#preview")).toHaveText("纯文本");
  await expect(page.locator("#outline")).toBeHidden();
  await expect(page.locator("#btn-save")).toBeInViewport({ ratio: 1 });
});

test("通栏图标和固定文档操作，当前章节用蓝字，阅读按钮和文件使用中性色", async ({ page, openDocument }) => {
  await openDocument(sample);
  for (const id of ["btn-new", "btn-open", "btn-export"]) {
    await expect(page.locator("#" + id)).toHaveText("");
    await expect(page.locator("#" + id + " svg")).toBeVisible();
  }
  await expect(page.locator("#btn-new")).toHaveAccessibleName(/新建/);
  await expect(page.locator("#outline a")).toHaveText(["开始", "结束"]);
  await expect(page.locator("#outline .active")).toHaveText("开始");
  const before = await page.locator("#btn-save").boundingBox();
  await page.click("#outline a:last-child");
  await expect(page.locator("#preview h2").last()).toBeInViewport();
  await expect(page.locator("#outline .active")).toHaveText("结束");
  expect(await page.locator("#btn-save").boundingBox()).toEqual(before);
  const styles = await page.evaluate(() => {
    const color = s => getComputedStyle(document.querySelector(s)).color;
    const lefts = ["sidebar-toggle", "btn-new", "btn-open", "btn-export"]
      .map(id => document.getElementById(id).getBoundingClientRect().left);
    return [lefts.slice(1).map((x, i) => x - lefts[i]), color("#outline .active"),
      color("#mode-read"), color(".recent-item.active .recent-name")];
  });
  expect(styles[0]).toEqual([36, 36, 36]);
  expect(styles[1]).toBe("rgb(51, 100, 171)");
  expect(styles[2]).not.toBe(styles[1]);
  expect(styles[3]).not.toBe(styles[1]);
  await page.click("#mode-edit");
  await expect(page.locator("#edit-outline a")).toHaveText(["开始", "结束"]);
  // 阅读区在末章，编辑区也应显示末章。CodeMirror 只挂载视口附近的行，回到顶部后再核对原文。
  await expect(page.locator(".cm-content")).toContainText("## 结束");
  await page.keyboard.press("ControlOrMeta+Home");
  await expect(page.locator(".cm-content")).toContainText("# 文档标题");
});

test("只有文档标题时隐藏大纲，多个一级标题不误删，短文也可定位", async ({ page, openDocument }) => {
  await openDocument("# 标题\n\n正文");
  await expect(page.locator("#outline")).toBeHidden();
  await page.evaluate(() => {
    window.desktop.files["/demo/multi.md"] = "# 第一章\n\n# 第二章";
    return window.desktop.openFile("/demo/multi.md");
  });
  await expect(page.locator("#outline a")).toHaveText(["第一章", "第二章"]);
  await page.locator("#outline a").last().press("Enter");
  await expect(page.locator("#outline a.active")).toHaveText("第二章");
});

test("紧凑审阅横向大纲与字号独立记忆，切回三栏，编辑仍可保存", async ({ page, openDocument }) => {
  await page.setViewportSize({ width: 880, height: 480 });
  await openDocument(sample);
  await page.click("#size-up");
  await expect(page.locator("#size-toggle")).toHaveAttribute("title", /阅读字号与布局/);
  await page.click("#size-toggle");
  await expect(page.locator("#layout-label")).toHaveText("阅读布局");
  await page.getByRole("button", { name: "紧凑审阅" }).click();
  await page.reload();
  await expect(page.locator("#preview")).toHaveCSS("font-size", "17.5px");
  await expect(page.locator(".toolbar #filename")).toBeVisible();
  const bar = await page.locator("#outline").boundingBox();
  expect(bar.height).toBeLessThanOrEqual(48);
  expect(bar.width).toBeGreaterThan(400);
  await page.click("#mode-edit");
  await expect(page.locator(".toolbar #btn-save")).toBeInViewport();
  await page.click("#mode-read");
  await page.click("#lang-toggle");
  await page.click("#size-toggle");
  await expect(page.locator("#layout-label")).toHaveText("Reading layout");
  await page.getByRole("button", { name: "Classic" }).click();
  await expect(page.locator(".toolbar #filename")).toBeVisible();
  await expect(page.locator("#outline")).toContainText("Outline");
  expect((await page.locator("#outline").boundingBox()).height).toBeGreaterThan(200);
});

test("管理记录支持单条移除、撤销、取消清空、确认数量，原文与文件不变", async ({ page, openDocument }) => {
  await openDocument(sample);
  await page.evaluate(() => {
    window.desktop.files["/demo/extra.md"] = "第二份文档";
    return window.desktop.openFile("/demo/extra.md");
  });
  await expect(page.locator(".recent-item")).toHaveCount(2);
  await expect(page.locator("#recent-clear")).toBeHidden();
  const manage = page.locator("#recent-manage");
  await manage.click();
  await expect(manage).toHaveText("完成");
  await expect(page.locator(".recent-remove").last()).toHaveCSS("opacity", "1");
  await page.locator(".recent-remove").last().click();
  await expect(page.locator(".recent-item")).toHaveCount(1);
  await page.click(".toast-action");
  await expect(page.locator(".recent-item")).toHaveCount(2);
  await page.click("#recent-clear");
  await expect(page.locator(".recent-item")).toHaveCount(2);
  const confirm = await page.evaluate(() => window.desktop.calls.filter(c => c.cmd === "plugin:dialog|message").at(-1));
  expect(confirm.args.message).toMatch(/2.*不会删除/);
  await page.evaluate(() => window.desktop.answers.push("清空记录"));
  await page.click("#recent-clear");
  await expect(manage).toBeHidden();
  await expect(page.locator(".recent-empty")).toBeVisible();
  await expect(page.locator("#preview")).toHaveText("第二份文档");
  expect(await page.evaluate(() => window.desktop.files)).toEqual({ "/demo/notes.md": sample, "/demo/extra.md": "第二份文档" });
  await page.click(".toast-action");
  await expect(page.locator(".recent-name")).toHaveText(["extra.md", "notes.md"]);
  await expect(manage).toHaveText("管理");
  await page.click("#lang-toggle");
  await expect(manage).toHaveText("Manage");
  await manage.press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.locator("#recent-clear")).toBeHidden();
});
