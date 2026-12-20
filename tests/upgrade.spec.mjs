import { test, expect } from "./desktop.mjs";

const main = "/demo/notes.md";
const sample = "# 目录\n\n" + Array.from({ length: 30 }, (_, i) =>
  "## 第 " + i + " 节\n\n" + "本节内容。\n\n".repeat(8)).join("");

async function clipboard(page) {
  await page.evaluate(() => {
    document.execCommand = () => false;
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: text => { window.desktop.copied = text; },
      write: async ([item]) => {
        window.desktop.html = await (await item.getType("text/html")).text();
        window.desktop.copied = await (await item.getType("text/plain")).text();
      },
    } });
  });
}

test("冲突取消与另存为保留磁盘新版及当前改稿", async ({ page, openDocument }) => {
  await openDocument("原稿");
  await page.click("#mode-edit");
  await page.keyboard.insertText("本地");
  await page.evaluate(path => window.desktop.files[path] = "外部", main);
  await page.click("#btn-save");
  await expect(page.locator("#btn-save")).toHaveClass(/is-dirty/);
  expect(await page.evaluate(path => window.desktop.files[path], main)).toBe("外部");
  const view = page.locator(".conflict-view");
  await expect(view).toContainText("停止保存");
  await expect(view.locator(".conflict-line.disk")).toHaveText("− 外部");
  await expect(view.locator(".conflict-line.mine")).toHaveText("+ 本地原稿");
  await view.getByRole("button", { name: "取消" }).click();
  await expect(view).toHaveCount(0);
  await page.evaluate(() => { desktop.savePath = "/demo/副本.md"; });
  await page.click("#btn-save");
  await page.locator(".conflict-view").getByRole("button", { name: "把我的改稿另存为…" }).click();
  await expect(page.locator("#filename")).toHaveText("副本.md");
  expect(await page.evaluate(() => desktop.files)).toEqual({ [main]: "外部", "/demo/副本.md": "本地原稿" });
});

test("外部变更先对照差异，选择放弃改稿才载入新版，后续可以正常保存", async ({ page, openDocument }) => {
  await openDocument("原稿");
  await page.click("#mode-edit");
  await page.keyboard.insertText("本地");
  await page.evaluate(path => { desktop.files[path] = "新版"; }, main);
  await page.click("#btn-save");
  await page.keyboard.press("Escape");
  await expect(page.locator(".conflict-view")).toHaveCount(0);
  await expect(page.locator(".cm-content")).toHaveText("本地原稿");
  await page.click("#btn-save");
  await page.locator(".conflict-view").getByRole("button", { name: /放弃我的改稿/ }).click();
  await expect(page.locator(".cm-content")).toHaveText("新版");
  await expect(page.locator("#btn-save")).not.toHaveClass(/is-dirty/);
  await page.keyboard.insertText("再次编辑");
  await page.click("#btn-save");
  expect(await page.evaluate(path => desktop.files[path], main)).toBe("再次编辑新版");
});

test("删除与外部改写不能在关窗或自动改名时被覆盖", async ({ page, openDocument }) => {
  await openDocument("原稿");
  await page.click("#mode-edit");
  await page.keyboard.insertText("编辑");
  await page.evaluate(path => {
    delete desktop.files[path];
    desktop.answers.push("Yes");
    void desktop.close();
  }, main);
  const gone = page.locator(".conflict-view");
  await expect(gone).toContainText("找不到这个文件");
  await expect(gone.getByRole("button", { name: /放弃我的改稿/ })).toHaveCount(0);
  await gone.getByRole("button", { name: "取消" }).click();
  expect(await page.evaluate(path => path in desktop.files, main)).toBe(false);
  expect(await page.evaluate(() => desktop.calls.some(c => c.cmd === "plugin:window|destroy"))).toBe(false);
  await page.evaluate(() => desktop.answers.push("No"));
  await page.click("#btn-new");
  await page.evaluate(() => desktop.files["/demo/new.md"] = "别人改过");
  await page.keyboard.insertText("# 我的标题");
  await expect(page.locator("#save-status")).toHaveText("保存失败");
  expect(await page.evaluate(() => desktop.files)).toEqual({ "/demo/new.md": "别人改过" });
  await expect(page.locator(".cm-content")).toHaveText("# 我的标题");
});

test("连续保存与另存已有文件，取消保留两份内容", async ({ page, openDocument }) => {
  await openDocument("首行\r\n次行");
  await page.click("#mode-edit");
  for (const word of ["甲","乙"]) {
    await page.keyboard.insertText(word);
    await page.keyboard.press("ControlOrMeta+s");
    await expect(page.locator("#btn-save")).not.toHaveClass(/is-dirty/);
  }
  expect(await page.evaluate(path => desktop.files[path], main)).toContain("甲乙");
  await page.evaluate(() => { desktop.savePath = "/demo/副本.md"; desktop.files[desktop.savePath] = "其他内容"; });
  await page.click("#btn-export");
  await page.click("#save-as");
  expect(await page.evaluate(() => desktop.files[desktop.savePath])).toBe("其他内容");
  await expect(page.locator("#filename")).toHaveText("notes.md");
});

test("更多和右键复制路径，英文快捷键说明可关闭", async ({ page, openDocument }) => {
  await page.setViewportSize({ width: 880, height: 480 });
  await page.emulateMedia({ colorScheme: "dark" });
  await openDocument("原文");
  await clipboard(page);
  await page.click("#btn-export");
  await page.click("#copy-path");
  expect(await page.evaluate(() => desktop.copied)).toBe(main);
  await page.evaluate(() => desktop.copied = "");
  await page.locator("#filename").click({ button: "right" });
  expect(await page.evaluate(() => desktop.copied)).toBe(main);
  await page.click("#lang-toggle");
  await page.click("#btn-export");
  await page.click("#shortcuts");
  await expect(page.locator(".shortcut-guide")).toContainText("Quick switch");
  await page.keyboard.press("ControlOrMeta+n");
  await expect(page.locator("#filename")).toHaveText("notes.md");
  await page.keyboard.press("Escape");
  await expect(page.locator(".shortcut-guide")).toHaveCount(0);
});

test("快捷键选区切换加粗与斜体，撤销及空选区", async ({ page, openDocument }) => {
  await openDocument("原文");
  await page.click("#mode-edit");
  const text = page.locator(".cm-content");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+b");
  await expect(text).toHaveText("**原文**");
  await page.keyboard.press("ControlOrMeta+i");
  await expect(text).toHaveText("***原文***");
  await page.keyboard.press("ControlOrMeta+i");
  await expect(text).toHaveText("**原文**");
  await page.keyboard.press("ControlOrMeta+b");
  await expect(text).toHaveText("原文");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ControlOrMeta+i");
  await page.keyboard.insertText("新增");
  await expect(text).toHaveText("原文*新增*");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(text).not.toContainText("新增");
});

test("独立置顶，超过十篇及清空最近后仍保留，取消置顶不重复", async ({ page, openDocument }) => {
  await openDocument("原文");
  await page.click("#recent-manage");
  await page.click(".pin-file");
  await expect(page.locator(".recent-item.pinned")).toHaveCount(1);
  await page.evaluate(async () => {
    for (let i = 0; i < 13; i++) {
      const path = "/demo/测试" + i + ".md";
      desktop.files[path] = "测试";
      await desktop.openFile(path);
    }
  });
  await expect(page.locator(".recent-item")).toHaveCount(11);
  await page.evaluate(() => desktop.answers.push("Ok"));
  await page.click("#recent-clear");
  await expect(page.locator(".recent-item")).toHaveCount(1);
  await page.reload();
  await expect(page.locator(".recent-item.pinned")).toHaveCount(1);
  await page.click("#recent-manage");
  await page.click(".pin-file");
  await expect(page.locator(".recent-item.pinned")).toHaveCount(0);
  await expect(page.locator(".recent-item")).toHaveCount(1);
});

test("大纲只搜标题，快速切换支持 @ 与父章节，编辑模式可跳转", async ({ page, openDocument }) => {
  await openDocument(sample + "### 业务权限\n\n测试");
  await page.click("#outline .heading-search");
  await page.keyboard.insertText("本节内容");
  await expect(page.locator(".quick-list")).toContainText("没有匹配");
  await page.fill(".quick-input", "@业务权限");
  await expect(page.locator(".picker-item")).toContainText("第 29 节");
  await page.keyboard.press("Enter");
  await expect(page.locator("#preview h3")).toBeInViewport();
  await page.click("#mode-edit");
  await page.keyboard.press("ControlOrMeta+p");
  await page.fill(".quick-input", "@第 12 节");
  await expect(page.locator(".quick-list .picker-item")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(page.locator(".cm-line").filter({ hasText: /^## 第 12 节$/ })).toBeInViewport();
});

test("切换模式和重开文档续读，清除记录会忘记位置", async ({ page, openDocument }) => {
  await openDocument(sample);
  const target = page.locator("#preview h2").nth(17);
  await target.evaluate(el => el.scrollIntoView({ block: "start" }));
  const pos = await page.locator("#preview").evaluate(p => p.scrollTop);
  await page.click("#mode-edit");
  await expect(page.locator(".cm-line").filter({ hasText: "第 17 节" })).toBeInViewport();
  await page.click("#mode-read");
  await expect(target).toBeInViewport();
  await page.reload();
  await expect(target).toBeInViewport();
  expect(Math.abs(await page.locator("#preview").evaluate(p => p.scrollTop) - pos)).toBeLessThan(50);
  await page.click("#recent-manage");
  await page.evaluate(() => desktop.answers.push("Ok"));
  await page.click("#recent-clear");
  await page.reload();
  await expect.poll(() => page.locator("#preview").evaluate(p => p.scrollTop)).toBe(0);
});

test("复制同名章节链接，锚点区分重复标题，阅读和编辑结果一致", async ({ page, openDocument }) => {
  await openDocument("# 文档\n\n## 说明\n\n内容\n\n## 说明");
  await clipboard(page);
  for (const nav of ["#outline", "#edit-outline"]) {
    if (nav === "#edit-outline") await page.click("#mode-edit");
    await page.locator(nav + " a").last().click({ button: "right" });
    await page.getByText("复制同目录章节链接", { exact: true }).click();
    expect(await page.evaluate(() => desktop.copied)).toBe("[说明](./notes.md#说明-1)");
    await page.locator(nav + " a").first().click({ button: "right" });
    await page.getByText("复制本文档章节链接", { exact: true }).click();
    expect(await page.evaluate(() => desktop.copied)).toBe("[说明](#说明)");
  }
});

test("复制单张表保留空列、编号及单元格换行，不写入文件", async ({ page, openDocument }) => {
  await openDocument("|编号|备注|内容|公式|\n|---|---|---|---|\n|001||A<br>B|=1+1|\n\n|第二表|\n|---|\n|不要复制|");
  await clipboard(page);
  await page.locator(".table-group").first().hover();
  await page.locator(".table-copy").first().click();
  await expect.poll(() => page.evaluate(() => desktop.copied)).toContain("001\t\t\"A\nB\"\t'=1+1");
  const html = await page.evaluate(() => desktop.html);
  expect(html).toContain("same-cell");
  expect(html).not.toContain("不要复制");
  expect(await page.evaluate(() => desktop.calls.filter(c => c.cmd === "write_file"))).toHaveLength(0);
});

test("删除原文件后不能载入外部版本，改稿仍在，另存可以恢复", async ({ page, openDocument }) => {
  await openDocument("原文");
  await page.click("#mode-edit");
  await page.keyboard.insertText("修改");
  await page.evaluate(path => { delete desktop.files[path]; }, main);
  await page.click("#btn-save");
  await page.locator(".conflict-view").getByRole("button", { name: "取消" }).click();
  await expect(page.locator(".cm-content")).toHaveText("修改原文");
  await expect(page.locator("#btn-save")).toHaveClass(/is-dirty/);
  await page.evaluate(() => { desktop.savePath = "/demo/new-file.md"; });
  await page.click("#btn-save");
  await page.locator(".conflict-view").getByRole("button", { name: "把我的改稿另存为…" }).click();
  await expect(page.locator("#filename")).toHaveText("new-file.md");
  expect(await page.evaluate(() => desktop.files)).toEqual({ "/demo/new-file.md": "修改原文" });
});

test("另存替换确认期间目标又改动，不覆盖新版", async ({ page, openDocument }) => {
  await openDocument("原文");
  await page.click("#mode-edit");
  await page.keyboard.insertText("修改");
  await page.evaluate(() => {
    desktop.savePath = "/demo/目标.md";
    desktop.files[desktop.savePath] = "别的文件";
    const api = window.__TAURI_INTERNALS__, original = api.invoke;
    api.invoke = (cmd, args) => {
      if (cmd === "plugin:dialog|message") {
        desktop.files[desktop.savePath] = "二次变动";
        desktop.answers.push("Ok");
      }
      return original(cmd, args);
    };
  });
  await page.click("#btn-export");
  await page.click("#save-as");
  await expect(page.locator(".toast.show")).toContainText("停止保存");
  expect(await page.evaluate(() => desktop.files[desktop.savePath])).toBe("二次变动");
  await expect(page.locator("#filename")).toHaveText("notes.md");
  await expect(page.locator("#btn-save")).toHaveClass(/is-dirty/);
});

test("无路径时不能复制，Ctrl Shift O 打开标题检索，取消后不移动正文", async ({ page, openDocument }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "platform", { value: "Win32" }));
  await openDocument("", { blank: true });
  await page.click("#btn-export");
  await expect(page.locator("#copy-path")).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.evaluate(async text => {
    desktop.files["D:\\资料\\文档 1.md"] = text;
    await desktop.openFile("D:\\资料\\文档 1.md");
  }, sample);
  await page.locator("#preview").evaluate(p => p.scrollTop = 730);
  await page.keyboard.press("Control+Shift+o");
  await expect(page.locator(".quick-input")).toHaveValue("@");
  await page.keyboard.press("Escape");
  expect(await page.locator("#preview").evaluate(p => p.scrollTop)).toBe(730);
});

test("粗体连标记一起选中也能取消，撤销可恢复", async ({ page, openDocument }) => {
  await openDocument("**测试**");
  await page.click("#mode-edit");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+b");
  await expect(page.locator(".cm-content")).toHaveText("测试");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.locator(".cm-content")).toHaveText("**测试**");
});
