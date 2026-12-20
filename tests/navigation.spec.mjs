import { test, expect } from "./desktop.mjs";

const intro = "# 起点\n\n" + "这里是足够长的正文，用于检查换行和字号调整。".repeat(6).concat("\n\n").repeat(35);
const tail = "\n\n" + "后续内容\n\n".repeat(40);
const source = intro + "[去乙](B.md)" + tail;
const click = (page, name) => page.locator("#preview").getByRole("link", { name, exact: true }).click();
const title = (page, name) => expect(page.locator("#filename")).toHaveText(name);
const offset = (page, selector = "a") => page.locator("#preview " + selector).evaluate(el =>
  el.getBoundingClientRect().top - el.closest("#preview").getBoundingClientRect().top);

async function setup(page, openDocument, platform = "Win32", text = source) {
  await page.addInitScript(value => Object.defineProperty(navigator, "platform", { value }), platform);
  await openDocument(text);
  await page.evaluate(() => Object.assign(window.desktop.files, {
    "/demo/B.md": "# 乙\n\n[去丙](C.md) [去丁](D.md)" + "\n\n正文".repeat(70),
    "/demo/C.md": "# 丙", "/demo/D.md": "# 丁",
  }));
  await expect(page.locator(".link-navigation")).not.toBeVisible();
}

test("返回恢复链接在视窗中的位置，调字号及改变宽度后仍对准原链接", async ({ page, openDocument }) => {
  await setup(page, openDocument);
  await page.locator("#preview a").evaluate(a => a.scrollIntoView({ block: "center" }));
  const before = await offset(page);
  await click(page, "去乙");
  const back = page.locator("#link-back");
  await expect(back).toContainText("返回 notes.md");
  await expect(back).toHaveAttribute("title", /\/demo\/notes.md.*Alt\+←/s);
  await back.click();
  await title(page, "notes.md");
  expect(Math.abs(await offset(page) - before)).toBeLessThan(2);
  await click(page, "去乙");
  await page.click("#size-up");
  await page.setViewportSize({ width: 960, height: 820 });
  await back.click();
  await title(page, "notes.md");
  expect(Math.abs(await offset(page) - before)).toBeLessThan(2);
  await expect(page.locator("#link-forward")).toContainText("B.md");
});

for (const [platform, prev, next] of [["Win32","Alt+ArrowLeft","Alt+ArrowRight"], ["MacIntel","Meta+BracketLeft","Meta+BracketRight"]]) {
  test(platform + " 快捷键逐级后退和前进，打开新分支会清除前进记录", async ({ page, openDocument }) => {
    await setup(page, openDocument, platform);
    await click(page, "去乙");
    await click(page, "去丙");
    await page.keyboard.press(prev);
    await title(page, "B.md");
    await page.keyboard.press(prev);
    await title(page, "notes.md");
    await expect(page.locator("#preview a")).toBeInViewport();
    await page.keyboard.press(next);
    await title(page, "B.md");
    await expect(page.locator("#link-back")).toBeVisible();
    await expect(page.locator("#link-forward")).toBeVisible();
    await click(page, "去丁");
    await title(page, "D.md");
    await expect(page.locator("#link-forward")).toBeHidden();
    await page.keyboard.press(next);
    await title(page, "D.md");
  });
}

test("同一路径出现两次，返回到第二个链接；上方内容延迟加载后仍保持位置", async ({ page, openDocument }) => {
  await setup(page, openDocument, "Win32", "[去乙](B.md)\n\n" + intro + "[再去乙](B.md)" + tail);
  await page.locator("#preview a").last().evaluate(a => a.scrollIntoView({ block: "center" }));
  const before = await offset(page, 'a:text-is("再去乙")');
  await click(page, "再去乙");
  await page.click("#link-back");
  await title(page, "notes.md");
  await page.locator("#preview").evaluate(p => {
    const block = document.createElement("div");
    block.style.height = "400px";
    p.prepend(block);
  });
  await expect.poll(async () => Math.abs(await offset(page, 'a:text-is("再去乙")') - before)).toBeLessThan(2);
});

test("鼠标侧键每次只进退一步，前进恢复离开乙时的滚动位置", async ({ page, openDocument }) => {
  await setup(page, openDocument);
  await click(page, "去乙");
  await page.locator("#preview").evaluate(p => p.scrollTop = 645);
  const side = button => page.evaluate(button => ["mousedown","mouseup","auxclick"].map(type =>
    document.body.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button }))), button);
  expect(await side(3)).toContain(false);
  await title(page, "notes.md");
  await side(4);
  await title(page, "B.md");
  expect(await page.locator("#preview").evaluate(p => p.scrollTop)).toBe(645);
  expect(await page.evaluate(() => window.desktop.calls.filter(c => c.cmd === "read_file").length)).toBe(4);
});

test("取消、保存失败及返回目标缺失，保留现场和返回入口，可重试", async ({ page, openDocument }) => {
  await setup(page, openDocument);
  await click(page, "去乙");
  await page.click("#mode-edit");
  await page.keyboard.insertText("未保存的乙");
  const back = page.locator("#link-back");
  await back.click();
  await expect(page.locator(".cm-content")).toContainText("未保存的乙");
  await page.evaluate(() => { window.desktop.answers.push("Yes"); window.desktop.failWrite = true; });
  await back.click();
  await expect(page.locator("#btn-save")).toHaveClass(/is-dirty/);
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__, original = api.invoke;
    window.desktop.failWrite = false;
    window.desktop.answers.push("Yes");
    api.invoke = (cmd, args) => {
      if (cmd === "read_file" && args.path === "/demo/notes.md") {
        api.invoke = original;
        return Promise.reject("No such file or directory");
      }
      return original(cmd, args);
    };
  });
  await back.click();
  await expect(page.locator(".cm-content")).toContainText("未保存的乙");
  expect(await page.evaluate(() => window.desktop.files["/demo/B.md"])).toContain("未保存的乙");
  await expect(page.locator("#link-forward")).toBeHidden();
  await back.click();
  await title(page, "notes.md");
  await expect(page.locator("#preview a")).toBeInViewport();
});

test("页内锚点不入栈，打开其他文件重置，迟到的返回不能覆盖新文档", async ({ page, openDocument }) => {
  await setup(page, openDocument, "Win32", "[页内](#标题)\n\n## 标题\n\n[去乙](B.md)");
  await click(page, "页内");
  await expect(page.locator(".link-navigation")).toBeHidden();
  await click(page, "去乙");
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__, original = api.invoke;
    api.invoke = async (cmd, args) => {
      if (cmd === "read_file" && args.path === "/demo/notes.md") await new Promise(r => window.desktop.release = r);
      return original(cmd, args);
    };
  });
  await page.click("#link-back");
  await page.waitForFunction(() => !!window.desktop.release);
  await page.evaluate(() => window.desktop.openFile("/demo/D.md"));
  await page.evaluate(() => window.desktop.release());
  await title(page, "D.md");
  await expect(page.locator(".link-navigation")).toBeHidden();
  await page.keyboard.press("Alt+ArrowLeft");
  await title(page, "D.md");
});

test("窄窗英文深色与长文件名，导航不挤出语言和字数；弹窗期间不跳页", async ({ page, openDocument }) => {
  await page.setViewportSize({ width: 880, height: 480 });
  await page.emulateMedia({ colorScheme: "dark" });
  const name = "一份很长的文件名".repeat(9) + ".md";
  await setup(page, openDocument, "Win32", "[长文件](" + name + ")");
  await page.evaluate(name => window.desktop.files["/demo/" + name] = "[去丙](C.md)", name);
  await click(page, "长文件");
  await click(page, "去丙");
  await page.click("#lang-toggle");
  await expect(page.locator("#link-back")).toContainText("Back");
  await expect(page.locator("#link-back")).toHaveAttribute("title", new RegExp(name));
  await page.keyboard.press("Control+p");
  await expect(page.locator(".picker-overlay")).toBeVisible();
  await page.keyboard.press("Alt+ArrowLeft");
  await title(page, "C.md");
  await page.keyboard.press("Escape");
  await page.click("#link-back");
  await expect(page.locator("#link-forward")).toBeVisible();
  await expect(page.locator("#stat-words")).not.toBeEmpty();
  expect(await page.locator(".statusbar").evaluate(bar => bar.scrollWidth <= bar.clientWidth)).toBe(true);
  await expect(page.locator("#lang-toggle")).toBeInViewport();
});
