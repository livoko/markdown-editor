import { test, expect } from "./desktop.mjs";

test("收起最近文件后仍可新建和打开，文档图标在右侧，语言入口在底部", async ({ page, openDocument }) => {
  await openDocument("原文");
  await page.click("#sidebar-toggle");
  await expect(page.locator("#sidebar-toggle")).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".sidebar")).toHaveAttribute("inert", "");
  await expect(page.locator(".statusbar #lang-toggle")).toBeVisible();
  for (const id of ["btn-new", "btn-open", "btn-export", "btn-save", "btn-copy"]) {
    await expect(page.locator("#" + id)).toBeInViewport({ ratio: 1 });
  }
  for (const ids of [
    ["sidebar-toggle", "btn-new", "btn-open", "btn-export", "filename", "btn-save", "btn-copy", "reading-size", "mode-edit"],
  ]) {
    const boxes = await page.evaluate(ids => ids.map(id => document.getElementById(id).getBoundingClientRect().toJSON()), ids);
    boxes.slice(1).forEach((box, i) => expect(box.left).toBeGreaterThanOrEqual(boxes[i].right));
  }
  await expect(page.locator(".toolbar #btn-save")).toBeVisible();
  await expect(page.locator(".toolbar #btn-copy")).toBeVisible();
  const toolbar = await page.locator(".toolbar").boundingBox();
  expect((await page.locator("#preview").boundingBox()).y).toEqual(toolbar.y + toolbar.height);
  await page.click("#btn-export");
  await expect(page.locator("#btn-export")).toHaveAttribute("aria-expanded", "true");
  await page.focus("#save-as");
  await page.keyboard.press("Escape");
  await expect(page.locator("#export-menu")).toBeHidden();
  await expect(page.locator("#btn-export")).toBeFocused();
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__, invoke = api.invoke;
    api.invoke = async (cmd, args) => cmd === "plugin:dialog|open" ? "/demo/notes.md" : invoke(cmd, args);
  });
  await page.click("#btn-new");
  await expect(page.locator(".cm-content")).toBeVisible();
  await page.click("#btn-open");
  await expect(page.locator("#preview")).toHaveText("原文");
});

test("最小窗口的长文件名给保存错误让位，中英文按钮不换行", async ({ page, openDocument }) => {
  await page.setViewportSize({ width: 880, height: 480 });
  await page.emulateMedia({ colorScheme: "dark" });
  await openDocument();
  await page.evaluate(() => { window.desktop.failWrite = true; });
  await page.click("#btn-new");
  await page.keyboard.insertText("# " + "月度方案评审跨部门事项跟踪".repeat(5));
  const status = page.locator("#save-status");
  await expect(status).toHaveClass(/fail/);
  await page.click("#mode-read");
  for (const label of ["保存失败", "Save failed"]) {
    await expect(status).toHaveText(label);
    await expect(status).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => {
      const bar = document.querySelector(".toolbar");
      const status = document.querySelector("#save-status").getBoundingClientRect();
      const title = document.querySelector(".toolbar-title").getBoundingClientRect();
      const save = document.querySelector("#btn-save").getBoundingClientRect();
      const doc = document.querySelector(".document-actions");
      return bar.scrollWidth <= bar.clientWidth && doc.scrollWidth <= doc.clientWidth && status.left >= title.left - 1 &&
        status.right <= title.right + 1 && status.right < save.left &&
        [...bar.querySelectorAll("button")].every(b => b.offsetHeight <= 36);
    })).toBe(true);
    if (label === "保存失败") await page.click("#lang-toggle");
  }
});

test("保存和复制只显示图标，悬停和键盘聚焦提示跟随语言", async ({ page, openDocument, browserName }) => {
  await openDocument();
  const save = page.locator("#btn-save"), copy = page.locator("#btn-copy");
  for (const [saveText, copyText] of [["保存", "复制全文"], ["Save", "Copy all"]]) {
    for (const [button, label] of [[save, saveText], [copy, copyText]]) {
      await expect(button).toHaveText("");
      await expect(button.locator("svg").first()).toBeVisible();
      await expect(button).toHaveAccessibleName(label);
      await button.hover();
      await expect.poll(() => button.evaluate(b => getComputedStyle(b, "::after").opacity)).toBe("1");
      expect(await button.evaluate(b => getComputedStyle(b, "::after").content)).toContain(label);
    }
    await page.mouse.move(400, 350);
    await save.focus();
    // macOS WebKit 默认用 Option + Tab 遍历包括按钮在内的全部控件。
    await page.keyboard.press(browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab");
    await expect(copy).toBeFocused();
    await expect.poll(() => copy.evaluate(b => getComputedStyle(b, "::after").opacity)).toBe("1");
    if (saveText === "保存") await page.click("#lang-toggle");
  }
  await expect(save).toHaveAttribute("data-tip", /⌘S|Ctrl\+S/);
});

test("复制成功才显示对勾，剪贴板不可用时提醒失败", async ({ page, openDocument }) => {
  await openDocument("原文");
  await page.evaluate(() => {
    document.execCommand = () => false;
    Object.defineProperty(navigator, "clipboard", { value: {
      write: async () => { throw Error("denied"); },
      writeText: async text => { window.desktop.copied = text; },
    } });
  });
  await page.click("#btn-copy");
  await expect(page.locator("#btn-copy .icon-check")).toBeVisible();
  expect(await page.evaluate(() => window.desktop.copied)).toBe("原文");
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw Error("denied"); }; });
  await page.click("#btn-copy");
  await expect(page.locator(".toast")).toContainText("复制失败");
  await expect(page.locator("#btn-copy .icon-check")).toBeHidden();
});

test("保存过程中继续编辑，保存图标保持点亮且关闭有提醒", async ({ page, openDocument }) => {
  await openDocument("原文");
  await page.click("#mode-edit");
  await page.keyboard.insertText("甲");
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__, invoke = api.invoke;
    api.invoke = async (cmd, args) => {
      if (cmd === "write_file") await new Promise(resolve => { window.release = resolve; });
      return invoke(cmd, args);
    };
  });
  await page.click("#btn-save");
  await page.waitForFunction(() => window.release);
  await page.locator(".cm-content").focus();
  await page.keyboard.insertText("乙");
  await page.evaluate(() => window.release());
  await expect.poll(() => page.evaluate(() => window.desktop.files["/demo/notes.md"])).toBe("甲原文");
  await expect(page.locator("#btn-save")).toHaveClass(/is-dirty/);
  await expect(page.locator("#save-status")).toHaveText("未保存");
  await page.evaluate(() => window.desktop.close());
  expect(await page.evaluate(() => window.desktop.calls.at(-1).cmd)).toBe("plugin:dialog|message");
  await expect(page.locator(".cm-content")).toHaveText("甲乙原文");
  await page.evaluate(() => { window.release = null; });
  await page.click("#btn-save");
  await page.waitForFunction(() => window.release);
  await page.evaluate(() => window.release());
  await expect(page.locator("#save-status")).toHaveText("已保存");
  await expect(page.locator("#btn-save")).not.toHaveClass(/is-dirty/);
});
