import { test, expect } from "./desktop.mjs";

// 用可控的返回时机模拟慢盘，不能靠延时猜测哪个文件先打开。
async function delayOpen(page, step = "read_file", fail = false) {
  await page.evaluate(({ step, fail }) => {
    const api = window.__TAURI_INTERNALS__, original = api.invoke;
    const d = window.desktop;
    d.files["/demo/B.md"] = "# 文件B";
    d.files["/demo/C.md"] = "# 文件C";
    api.invoke = async (cmd, args) => {
      if (cmd === step && (args?.path ?? args?.list?.[0]) === "/demo/B.md") {
        api.invoke = original;
        await new Promise(done => d.release = done);
        if (fail) throw new Error("Permission denied");
      }
      return original(cmd, args);
    };
    d.slowOpen = d.openFile("/demo/B.md");
  }, { step, fail });
  await page.waitForFunction(() => !!window.desktop.release);
}

async function finish(page) {
  await page.evaluate(async () => {
    window.desktop.release();
    await window.desktop.slowOpen;
  });
}

for (const answer of ["Cancel", "Yes", "No", "fail"]) {
  test("读取期间继续输入，离开时处理新增修改 " + answer, async ({ page, openDocument }) => {
    await openDocument("原文");
    await page.click("#mode-edit");
    await delayOpen(page);
    await page.keyboard.insertText("新增");
    await expect(page.locator("#btn-save")).toHaveClass(/is-dirty/);
    await page.evaluate(answer => {
      window.desktop.failWrite = answer === "fail";
      window.desktop.answers.push(answer === "fail" ? "Yes" : answer);
    }, answer);
    await finish(page);
    const state = await page.evaluate(() => ({
      prompts: window.desktop.calls.filter(c => c.cmd === "plugin:dialog|message").length,
      saved: window.desktop.files["/demo/notes.md"],
    }));
    expect(state.prompts).toBe(answer === "fail" ? 2 : 1);
    expect(state.saved).toBe(answer === "Yes" ? "新增原文" : "原文");
    if (answer === "Cancel" || answer === "fail") {
      await expect(page.locator(".cm-content")).toHaveText("新增原文");
      await expect(page.locator("#btn-save")).toHaveClass(/is-dirty/);
      await expect(page.locator("#filename")).toContainText("notes.md");
    } else {
      await expect(page.locator("#preview h1")).toHaveText("文件B");
    }
  });
}

for (const stage of ["read_file", "resolve_recent", "rejected"]) {
  test("较早的打开请求不能覆盖后来文档或弹出过期错误 " + stage, async ({ page, openDocument }) => {
    await openDocument("A");
    await delayOpen(page, stage === "rejected" ? "read_file" : stage, stage === "rejected");
    await page.evaluate(() => window.desktop.openFile("/demo/C.md"));
    await expect(page.locator("#preview h1")).toHaveText("文件C");
    await page.click("#mode-edit");
    await page.keyboard.insertText("保留");
    await finish(page);
    expect(await page.evaluate(() => window.desktop.calls.filter(c => c.cmd === "plugin:dialog|message"))).toEqual([]);
    expect(await page.evaluate(() => window.desktop.recent)).toEqual(["/demo/C.md", "/demo/notes.md"]);
    await expect(page.locator(".cm-content")).toHaveText("保留# 文件C");
    await expect(page.locator("#btn-save")).toHaveClass(/is-dirty/);
  });
}

test("工具栏打开覆盖慢请求，新建也能取消慢请求", async ({ page, openDocument }) => {
  await openDocument("A");
  await delayOpen(page);
  await page.evaluate(() => window.desktop.selected = "/demo/C.md");
  await page.click("#btn-open");
  await expect(page.locator("#preview h1")).toHaveText("文件C");
  await finish(page);
  expect(await page.locator("#filename").textContent()).toContain("C.md");
  await page.evaluate(() => delete window.desktop.release);
  await delayOpen(page);
  await page.click("#btn-new");
  await expect(page.locator("#filename")).toContainText("new.md");
  await finish(page);
  await expect(page.locator(".cm-content")).toHaveText("");
  expect(await page.locator("#filename").textContent()).toContain("new.md");
});

test("启动文件晚到不顶掉运行时打开的文档", async ({ page, openDocument }) => {
  await openDocument("启动", { holdPending: true });
  await page.waitForFunction(() => !!window.desktop.resumeStartup);
  await page.evaluate(async () => {
    window.desktop.files["/demo/B.md"] = "# 文件B";
    await window.desktop.openFile("/demo/B.md");
    window.desktop.resumeStartup();
  });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await page.evaluate(() => window.desktop.recent)).toEqual(["/demo/B.md"]);
  await expect(page.locator("#preview h1")).toHaveText("文件B");
});

for (const flag of ["listenerError", "pendingError", "pickerError"]) {
  test("打开渠道失败有明确提示，其他入口仍可用 " + flag, async ({ page, openDocument }) => {
    await openDocument("初稿", { [flag]: true });
    if (flag === "pickerError") await page.click("#btn-open");
    const tip = page.locator(".toast.show");
    await expect(tip).toContainText(flag === "pickerError" ? "选择" : flag === "listenerError" ? "双击" : "启动", { timeout: 2000 });
    await page.evaluate(() => {
      window.desktop.files["/demo/B.md"] = "# 文件B";
      window.desktop.selected = "/demo/B.md";
    });
    if (flag === "pickerError") await page.evaluate(() => window.desktop.openFile("/demo/B.md"));
    else await page.click("#btn-open");
    await expect(page.locator("#preview h1")).toHaveText("文件B");
  });
}

test("重新打开当前文档时继续编辑，延迟返回的旧正文不能还原编辑区", async ({ page, openDocument }) => {
  await openDocument("旧正文");
  await page.click("#mode-edit");
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__, original = api.invoke;
    api.invoke = async (cmd, args) => {
      const result = await original(cmd, args);
      if (cmd === "read_file") await new Promise(done => window.desktop.release = done);
      return result;
    };
    window.desktop.slowOpen = window.desktop.openFile("/demo/notes.md");
  });
  await page.waitForFunction(() => !!window.desktop.release);
  await page.keyboard.insertText("保留");
  await page.click("#btn-save");
  await expect(page.locator("#btn-save")).not.toHaveClass(/is-dirty/);
  await finish(page);
  await expect(page.locator(".cm-content")).toHaveText("保留旧正文");
  expect(await page.evaluate(() => window.desktop.files["/demo/notes.md"])).toBe("保留旧正文");
});

test("等待下一篇时编辑新建文件，切换前先自动保存", async ({ page, openDocument }) => {
  await openDocument("普通文档");
  await page.click("#btn-new");
  await expect(page.locator(".cm-content")).toBeVisible();
  await delayOpen(page);
  await page.keyboard.insertText("# 记录");
  await finish(page);
  expect(await page.evaluate(() => window.desktop.files["/demo/记录.md"])).toBe("# 记录");
  await expect(page.locator("#preview h1")).toHaveText("文件B");
});

test("首次输入创建文件尚未返回时收到双击，先保存输入再打开目标", async ({ page, openDocument }) => {
  await openDocument("", { blank: true, useStem: true });
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__, original = api.invoke;
    api.invoke = async (cmd, args) => {
      if (cmd === "create_new_file") await new Promise(done => window.desktop.release = done);
      return original(cmd, args);
    };
    window.desktop.files["/demo/B.md"] = "# 文件B";
  });
  await page.locator(".cm-content").focus();
  await page.keyboard.insertText("# 初次输入");
  await page.waitForFunction(() => !!window.desktop.release);
  await page.evaluate(() => { window.desktop.slowOpen = window.desktop.openFile("/demo/B.md"); });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  await finish(page);
  await expect(page.locator("#preview h1")).toHaveText("文件B");
  expect(await page.evaluate(() => window.desktop.files["/demo/初次输入.md"])).toBe("# 初次输入");
  expect(await page.evaluate(() => window.desktop.calls.filter(c => c.cmd === "write_file").map(c => c.args.path)))
    .toEqual(["/demo/初次输入.md"]);
  expect(await page.evaluate(() => window.desktop.files["/demo/B.md"])).toBe("# 文件B");
});

test("双击监听失败自动重试一次，英文提示给出 Windows 快捷键", async ({ page, openDocument }) => {
  await page.addInitScript(() => {
    localStorage.setItem("lang", "en");
    Object.defineProperty(navigator, "platform", { value: "Win32" });
  });
  await openDocument("Startup", { listenerError: true });
  await expect(page.locator(".toast.show")).toContainText("Ctrl+O");
  const calls = await page.evaluate(() => window.desktop.calls);
  expect(calls.filter(c => c.cmd === "plugin:event|listen" && c.args.event === "open-file")).toHaveLength(2);
  expect(calls.find(c => c.cmd === "take_pending_file").args.listening).toBe(false);
});

test("连续打开 25 份含中文和空格的文件，最近列表保留最新十份", async ({ page, openDocument }) => {
  await openDocument("初稿");
  for (let i = 1; i <= 25; i++) {
    await page.evaluate(async n => {
      const path = "D:\\工作 资料\\文档" + n + ".md";
      window.desktop.files[path] = "# 文件" + n;
      await window.desktop.openFile(path);
    }, i);
    expect(await page.locator("#preview h1").textContent()).toBe("文件" + i);
  }
  expect(await page.evaluate(() => window.desktop.recent.map(p => p.split("\\").pop())))
    .toEqual(Array.from({ length: 10 }, (_, i) => "文档" + (25 - i) + ".md"));
});
