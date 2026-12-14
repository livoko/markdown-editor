import { test, expect } from "./desktop.mjs";

test("文件名、保存和复制在顶部同一行，正文紧接工具栏，切换模式位置稳定", async ({ page, openDocument }) => {
  await openDocument("# 总标题\n\n## 第一节\n\n正文");
  for (const width of [1280, 880]) {
    await page.setViewportSize({ width, height: 480 });
    for (const mode of ["edit", "read"]) {
      await page.click("#mode-" + mode);
      const geometry = await page.evaluate(() => {
        const rect = s => document.querySelector(s).getBoundingClientRect();
        const bar = rect(".toolbar");
        const center = r => r.top + r.height / 2;
        const pane = document.querySelector("#read-view.hidden") ? "#editor" : "#preview";
        return {
          offsets: ["#filename", "#btn-save", "#btn-copy", "#mode-read"].map(s => center(rect(s)) - center(bar)),
          title: rect(".toolbar-title").left + rect(".toolbar-title").width / 2,
          gap: rect(pane).top - bar.bottom,
          color: getComputedStyle(document.querySelector(".toolbar")).backgroundColor,
        };
      });
      expect(geometry.offsets.every(x => Math.abs(x) <= 1)).toBe(true);
      expect(Math.abs(geometry.title - width / 2)).toBeLessThanOrEqual(1);
      expect(geometry.gap).toBe(0);
      expect(geometry.color).toBe("rgb(245, 245, 245)");
    }
  }
});

test("文首 YAML 不生成伪章节，编辑及复制保留原始信息", async ({ page, openDocument }) => {
  const source = "---\ntitle: 示例\nscope: 项目\n# 备注\ntags:\n  - 评审\n---\n\n# 总标题\n\n## 范围\n\n### 详细说明";
  await openDocument(source);
  await expect(page.locator("#outline a")).toHaveText(["范围", "详细说明"]);
  await expect(page.locator("#preview h1")).toHaveText("总标题");
  await expect(page.locator("#preview")).not.toContainText("scope:");
  await page.evaluate(() => {
    document.execCommand = () => false;
    Object.defineProperty(navigator, "clipboard", { value: { writeText: t => { window.desktop.copied = t; } } });
  });
  await page.click("#btn-copy");
  await expect.poll(() => page.evaluate(() => window.desktop.copied)).toBe(source);
  await page.click("#mode-edit");
  await expect(page.locator("#edit-outline a")).toHaveText(["范围", "详细说明"]);
  await expect(page.locator(".cm-content")).toContainText("scope: 项目");
  await page.click("#edit-outline a:last-child");
  await page.keyboard.insertText("甲");
  await page.click("#btn-save");
  await expect.poll(() => page.evaluate(() => window.desktop.files["/demo/notes.md"])).toBe(source.replace("###", "甲###"));
});

test("未闭合的元数据和普通分隔线之间的正文不能被吞掉", async ({ page, openDocument }) => {
  await openDocument("---\ntitle: 保留\n\n# 章节\n\n正文\n\n---\n\n后续内容");
  await expect(page.locator("#preview")).toContainText("title: 保留");
  await expect(page.locator("#preview")).toContainText("正文");
  await expect(page.locator("#outline a")).toHaveText("章节");
});
