import { test, expect } from "./desktop.mjs";

const sample = `# 项目周报

本周跟进事项，按日期排序。

| 项目名称 | 负责人 | 截止日期 | 完成比例 | 进展说明 | 参考资料 |
| :--- | :---: | :--- | ---: | :--- | :--- |
| 客户访谈 | 王晨 | 2026-12-15 | 82.5% | 已完成第一轮访谈，整理反馈后将安排下一次讨论。 | https://example.org/documentation/weeklyreport12345678901234567890 |
| 需求评审 | 林可 | 2026-12-18 | 60% | 等待复核 | 会议纪要 |

## 下一步

在下周一之前同步进度。`;

test("长网址可断行，中文列可读，窄窗口仅表格横向滚动", async ({ page, openDocument }) => {
  await openDocument(sample);
  for (const width of [1280, 880]) {
    await page.setViewportSize({ width, height: 720 });
    const metrics = await page.locator(".table-scroll").evaluate(scroll => {
      const table = scroll.querySelector("table");
      return {
        overflow: scroll.scrollWidth > scroll.clientWidth,
        header: table.rows[0].clientHeight,
        row: table.rows[1].clientHeight,
        align: getComputedStyle(table.rows[1].cells[3]).textAlign,
        lastColumn: table.rows[1].cells[5].clientWidth,
      };
    });
    expect(metrics.header).toBeLessThan(60);
    expect(metrics.row).toBeLessThan(160);
    expect(metrics.lastColumn).toBeLessThan(300);
    expect(metrics.align).toBe("right");
    expect(metrics.overflow).toBe(width === 880);
  }
  await expect(page.locator("table")).toBeVisible();
});

test("五档字号保留原始默认值、限制上下界并支持恢复", async ({ page, openDocument }) => {
  await openDocument(sample);
  const preview = page.locator("#preview");
  const up = page.locator("#size-up");
  const down = page.locator("#size-down");
  await expect(preview).toHaveCSS("font-size", "15.5px");
  for (const size of [14, 13]) {
    await down.click();
    await expect(preview).toHaveCSS("font-size", size + "px");
  }
  await expect(down).toBeDisabled();
  for (const size of [14, 15.5, 17.5, 20]) {
    await up.click();
    await expect(preview).toHaveCSS("font-size", size + "px");
  }
  await expect(up).toBeDisabled();
  await expect(page.locator("#size-toggle")).toHaveAccessibleName(/5\/5/);
  await expect(page.locator("#size-picker")).toBeHidden();
  await expect(page.locator("#preview h1")).toHaveCSS("font-size", "38px");
  await expect(page.locator("#preview td").first()).toHaveCSS("font-size", "20px");
  await page.click("#mode-edit");
  await expect(page.locator("#reading-size")).toBeHidden();
  await expect(page.locator(".cm-editor")).toHaveCSS("font-size", "14px");
  await expect(page.locator("#btn-save")).not.toHaveClass(/is-dirty/);
  expect(await page.evaluate(() => window.desktop.calls.filter(c => c.cmd === "write_file"))).toEqual([]);
  await page.reload();
  await expect(preview).toBeVisible();
  await expect(preview).toHaveCSS("font-size", "20px");
  await page.click("#size-toggle");
  await page.click("#size-reset");
  await expect(preview).toHaveCSS("font-size", "15.5px");
  await expect(page.locator("#size-toggle")).toHaveAccessibleName(/3\/5/);
  await page.reload();
  await expect(preview).toBeVisible();
  await expect(preview).toHaveCSS("font-size", "15.5px");
});

test("异常偏好回退，空文档、英文和暗色小窗口同样可用", async ({ page, openDocument }) => {
  await page.setViewportSize({ width: 880, height: 480 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(() => localStorage.setItem("readingSizeLevel", "2.5"));
  await openDocument("");
  await expect(page.locator("#preview")).toHaveCSS("font-size", "15.5px");
  await page.click("#lang-toggle");
  const up = page.getByRole("button", { name: "Increase font size" });
  await expect(up).toBeInViewport();
  await up.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#size-toggle")).toHaveAccessibleName(/Reading font size.*4\/5/);
  await page.click("#size-toggle");
  await expect(page.locator("#size-picker")).toBeInViewport({ ratio: 1 });
  await expect(page.locator("#size-reset")).toHaveText("Reset to default");
  await page.keyboard.press("Escape");
  await expect(page.locator("#size-picker")).toBeHidden();
  await expect(page.locator("#size-toggle")).toBeFocused();
  await expect(page.locator("#preview .read-empty")).toBeVisible();
  expect(await page.locator(".toolbar").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

const review = `# 方案评审

| 编号 | 来源 | 待确认问题 | 背景说明 | 可选方案 | 必填 | 角色 | 答复 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| DEM-05 | QA-14 | 已归档的项目需要再次调整时，原有记录如何处理 | 团队需要区分已完成的内容和新增修改，便于后续复查。 | A. 创建一个新版本并保存原记录<br>B. 在原记录中补充说明并标记日期 | 是 | 产品 | 待答 |
| DEM-06 | QA-07 | 资料更新后如何通知其他协作者 | 多人编辑容易造成版本冲突 | A. 手动通知<br/>B. 统一提醒 | 是 | 设计 | 已答：按当前项目的提醒偏好处理 |

## 复核

正文中的 <br> 保留原样。`;

test("八列中文评审表中的短编号、长说明和选项换行", async ({ page, openDocument }) => {
  await openDocument(review);
  const row = page.locator("tbody tr").first();
  await expect(row.locator("br")).toHaveCount(1);
  await expect(page.locator("#preview p")).toHaveText("正文中的 <br> 保留原样。");
  for (const width of [1440, 1280, 880]) {
    await page.setViewportSize({ width, height: 720 });
    if (width === 880) {
      await page.emulateMedia({ colorScheme: "dark" });
      await page.click("#size-up");
      await page.click("#size-up");
    }
    const metrics = await row.evaluate(tr => {
      const size = parseFloat(getComputedStyle(tr).fontSize);
      const range = document.createRange();
      range.selectNodeContents(tr.cells[0]);
      return {
        idLines: range.getClientRects().length,
        minWidth: Math.min(...[2, 3, 4].map(i => tr.cells[i].clientWidth / size)),
        height: tr.clientHeight,
      };
    });
    expect(metrics.idLines).toBe(1);
    expect(metrics.minWidth).toBeGreaterThan(9.8);
    expect(metrics.height).toBeLessThan(240);
    expect(await page.locator("#preview").evaluate(p => p.scrollWidth <= p.clientWidth)).toBe(true);
  }
});

test("单元格只识别无属性换行，保留行内代码、转义和 HTML 文字", async ({ page, openDocument }) => {
  await openDocument("| 选项 |\n| --- |\n| A<br>B<BR/>C<br />D `<br>` \\<br> &lt;br&gt; <br title='x'> <b>文本</b> |");
  await expect(page.locator("td br")).toHaveCount(3);
  await expect(page.locator("td code")).toHaveText("<br>");
  await expect(page.locator("td b")).toHaveCount(0);
  await expect(page.locator("td")).toHaveText("A B C D <br> <br> <br> <br title=‘x’> <b>文本</b>");
});

test("长文放大后仍能看到当前段落", async ({ page, openDocument }) => {
  await openDocument(Array.from({ length: 100 }, (_, i) => "第" + i + "段 " + "阅读文字".repeat(25)).join("\n\n"));
  const paragraph = page.locator("#preview p").nth(60);
  await paragraph.evaluate(el => el.scrollIntoView({ block: "start" }));
  await page.click("#size-up");
  await page.click("#size-up");
  await expect(paragraph).toBeInViewport();
});

test("Aa 可直选五档，和两边的加减按钮共用同一个偏好", async ({ page, openDocument }) => {
  await openDocument(sample);
  const toggle = page.locator("#size-toggle");
  const picker = page.locator("#size-picker");
  const options = picker.locator("[data-level]");
  await expect(toggle).toHaveText("Aa");
  await expect(page.locator("#size-down")).toHaveText("−");
  await expect(page.locator("#size-up")).toHaveText("+");
  for (const [index, size] of [13, 14, 15.5, 17.5, 20].entries()) {
    await toggle.click();
    await expect(options).toHaveCount(5);
    await expect(options.and(page.locator('[aria-pressed="true"]'))).toHaveCount(1);
    await expect(picker.locator('.layout-options [aria-pressed="true"]')).toHaveCount(1);
    await options.nth(index).click();
    await expect(picker).toBeHidden();
    await expect(page.locator("#preview")).toHaveCSS("font-size", size + "px");
    expect(await page.evaluate(() => localStorage.getItem("readingSizeLevel"))).toBe(String(index + 1));
  }
  await page.click("#size-down");
  await expect(picker).toBeHidden();
  await toggle.click();
  await expect(options.nth(3)).toHaveAttribute("aria-pressed", "true");
  await page.click("#preview h1");
  await expect(picker).toBeHidden();
  await toggle.click();
  await page.keyboard.press("ControlOrMeta+e");
  await expect(page.locator("#reading-size")).toBeHidden();
  await page.click("#mode-read");
  await expect(picker).toBeHidden();
  await expect(page.locator("#preview")).toHaveCSS("font-size", "17.5px");
});

test("阅读偏好兼容旧档位，切换文件、换语言、重开继续生效", async ({ page, openDocument }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("readingSizeLevel")) localStorage.setItem("readingSizeLevel", "1");
  });
  await openDocument(sample);
  await expect(page.locator("#preview")).toHaveCSS("font-size", "13px");
  await page.click("#size-toggle");
  await page.click('[data-level="4"]');
  await page.click("#lang-toggle");
  await page.evaluate(() => {
    window.desktop.files["/demo/second.md"] = "# Second";
    const api = window.__TAURI_INTERNALS__;
    const original = api.invoke;
    api.invoke = async (cmd, args) => cmd === "plugin:dialog|open" ? "/demo/second.md" : original(cmd, args);
  });
  await page.click("#btn-open");
  await expect(page.locator("#preview h1")).toHaveText("Second");
  await expect(page.locator("#preview")).toHaveCSS("font-size", "17.5px");
  await page.reload();
  await expect(page.locator("#preview h1")).toHaveText("项目周报");
  await expect(page.locator("#preview")).toHaveCSS("font-size", "17.5px");
});

test("选择器支持方向键和回车，偏好写入失败时仍能阅读并显示提醒", async ({ page, openDocument }) => {
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "readingSizeLevel") throw new Error("Storage unavailable");
      return write.call(this, key, value);
    };
  });
  await openDocument(sample);
  await page.click("#size-toggle");
  await expect(page.locator('[data-level="3"]')).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page.locator("#preview")).toHaveCSS("font-size", "17.5px");
  await expect(page.locator(".toast")).toContainText("无法保存偏好");
  await expect(page.locator("#size-picker")).toBeHidden();
});

const alignmentSample = `# 阅读字号

正文与表格共用左右边界。

## 方案评审

| 编号 | 待确认问题 | 可选方案 |
| --- | --- | --- |
| DEM-05 | 已归档的项目需要再次调整时，原有记录如何处理？ | A. 创建一个新版本并保存原记录<br>B. 在原记录中补充说明并标记日期 |

---

`;

async function checkReadingEdges(page) {
  const edges = await page.locator("#preview").evaluate(preview => {
    const heading = preview.querySelector("h1").getBoundingClientRect();
    const elements = preview.querySelectorAll("h2, p, hr, .table-scroll");
    const offsets = [...elements].flatMap(el => {
      const box = el.getBoundingClientRect();
      return [box.left - heading.left, box.right - heading.right];
    });
    return { offsets, pageOverflow: preview.scrollWidth - preview.clientWidth };
  });
  expect(Math.max(...edges.offsets.map(Math.abs))).toBeLessThanOrEqual(1);
  expect(edges.pageOverflow).toBe(0);
}

test("三列表格的两侧边框与标题、正文和分割线对齐", async ({ page, openDocument }) => {
  await openDocument(alignmentSample);
  for (const width of [1280, 1600, 880]) {
    await page.setViewportSize({ width, height: 480 });
    await checkReadingEdges(page);
    const scroll = page.locator(".table-scroll");
    if (width >= 1280) {
      expect(await scroll.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      const table = await scroll.locator("table").boundingBox();
      const heading = await page.locator("#preview h1").boundingBox();
      expect(Math.abs(table.x - heading.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(table.x + table.width - heading.x - heading.width)).toBeLessThanOrEqual(1);
    }
  }
});

test("多张表随同一正文列对齐，宽屏保留八列，窄屏只滚动表格", async ({ page, openDocument }) => {
  await openDocument(alignmentSample + review);
  await page.setViewportSize({ width: 1600, height: 720 });
  await checkReadingEdges(page);
  const wide = page.locator(".table-scroll").last();
  expect(await wide.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.setViewportSize({ width: 880, height: 480 });
  await page.emulateMedia({ colorScheme: "dark" });
  for (let level = 1; level <= 5; level++) {
    await page.click("#size-toggle");
    await page.click('[data-level="' + level + '"]');
    await checkReadingEdges(page);
    expect(await wide.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  }
});
