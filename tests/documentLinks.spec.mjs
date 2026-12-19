import { test, expect } from "./desktop.mjs";

test("引用式链接解析中文、空格与父目录，定位章节并更新最近打开", async ({ page, openDocument }) => {
  await openDocument("[查看流程][ref]\n\n[ref]: <../资料/入门 指南.md#操作步骤>");
  await page.evaluate(() => {
    window.desktop.files["/资料/入门 指南.md"] = "# 指南\n\n" + "内容\n\n".repeat(55) + "## 操作步骤\n\n更多";
  });
  await page.getByRole("link", { name: "查看流程" }).click();
  await expect(page.locator("#filename")).toHaveText("入门 指南.md");
  await expect(page.locator("#preview h2")).toBeInViewport();
  expect(await page.evaluate(() => window.desktop.recent)).toEqual(["/资料/入门 指南.md", "/demo/notes.md"]);
  await page.locator("#recent-list").getByText("notes.md", { exact: true }).click();
  await expect(page.locator("#preview a")).toHaveText("查看流程");
});

test("Windows 同目录、上级目录、盘符、file URL 与编码的井号", async ({ page, openDocument }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "platform", { value: "Win32" }));
  await openDocument("起点");
  await page.evaluate(async () => {
    const d = window.desktop;
    d.files["D:\\文档\\项目\\首页.md"] = "[下一篇](.\\子目录\\细节.MD)";
    d.files["D:\\文档\\项目\\子目录\\细节.MD"] = "[返回](../返回%23一.markdown)";
    d.files["D:\\文档\\项目\\返回#一.markdown"] = "[跨盘](E:/资料/文件.md)";
    d.files["E:\\资料\\文件.md"] = "[本地地址](file:///D:/文档/完结.md)";
    d.files["D:\\文档\\完结.md"] = "# 到达";
    await d.openFile("D:\\文档\\项目\\首页.md");
  });
  for (const text of ["下一篇", "返回", "跨盘", "本地地址"]) await page.getByRole("link", { name: text, exact: true }).click();
  await expect(page.locator("#preview h1")).toHaveText("到达");
});

test("点击链接时有未保存修改，取消后保持当前内容和路径", async ({ page, openDocument }) => {
  await openDocument("[去文档](./B.md)");
  await page.evaluate(() => window.desktop.files["/demo/B.md"] = "# 文档B");
  await page.click("#mode-edit");
  await page.keyboard.insertText("保留这句");
  await page.click("#mode-read");
  await page.locator("#preview a").click();
  await expect.poll(() => page.evaluate(() => window.desktop.calls.filter(c => c.cmd === "plugin:dialog|message").length)).toBe(1);
  await expect(page.locator("#filename")).toContainText("notes.md");
  await expect(page.locator("#preview")).toContainText("保留这句");
  await expect(page.locator("#btn-save")).toHaveClass(/is-dirty/);
  await page.evaluate(() => window.desktop.answers.push("Yes"));
  await page.locator("#preview a").click();
  await expect(page.locator("#preview h1")).toHaveText("文档B");
  expect(await page.evaluate(() => window.desktop.files["/demo/notes.md"])).toContain("保留这句");
});

test("缺失文件保留原文，缺失章节打开目标并提示", async ({ page, openDocument }) => {
  await openDocument("[缺文件](./缺失.md) [缺章节](./存在.md#不存在)");
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__, original = api.invoke;
    window.desktop.files["/demo/存在.md"] = "# 存在";
    api.invoke = (cmd, args) => cmd === "read_file" && args.path.endsWith("缺失.md")
      ? Promise.reject("No such file or directory") : original(cmd, args);
  });
  await page.getByRole("link", { name: "缺文件" }).click();
  await expect.poll(() => page.evaluate(() => window.desktop.calls.filter(c => c.cmd === "plugin:dialog|message").length)).toBe(1);
  await expect(page.locator("#filename")).toHaveText("notes.md");
  await page.getByRole("link", { name: "缺章节" }).click();
  await expect(page.locator("#preview h1")).toHaveText("存在");
  await expect(page.locator(".toast.show")).toContainText("未找到章节");
});

test("同一文档按标题跳转不重读，网络链接与其他类型不读本地文件", async ({ page, openDocument }) => {
  await openDocument("[定位](notes.md#install-guide) [网络](https://example.org/test.md) [其他](x.pdf) [共享](//server/a.md)\n\n"
    + "占位\n\n".repeat(60) + "## Install Guide");
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__, original = api.invoke;
    api.invoke = async (cmd, args) => {
      if (cmd === "plugin:opener|open_url") { window.desktop.external = args.url; return; }
      return original(cmd, args);
    };
  });
  for (const label of ["网络", "其他", "共享", "定位"]) await page.getByRole("link", { name: label, exact: true }).click();
  await expect(page.locator("#preview h2")).toBeInViewport();
  expect(await page.evaluate(() => window.desktop.external)).toBe("https://example.org/test.md");
  expect(await page.evaluate(() => window.desktop.calls.filter(c => c.cmd === "read_file"))).toHaveLength(1);
});

test("两个链接先后点击，旧请求不得覆盖新文档或跳转到错误章节", async ({ page, openDocument }) => {
  await openDocument("[先点](B.md#章节) [后点](C.md)");
  await page.evaluate(() => {
    const d = window.desktop, api = window.__TAURI_INTERNALS__, original = api.invoke;
    d.files["/demo/B.md"] = "## 章节";
    d.files["/demo/C.md"] = "# 文档C";
    api.invoke = async (cmd, args) => {
      if (cmd === "read_file" && args.path === "/demo/B.md") await new Promise(done => d.release = done);
      return original(cmd, args);
    };
  });
  await page.getByRole("link", { name: "先点" }).click();
  await page.waitForFunction(() => !!window.desktop.release);
  await page.getByRole("link", { name: "后点" }).click();
  await expect(page.locator("#preview h1")).toHaveText("文档C");
  await page.evaluate(() => window.desktop.release());
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await page.evaluate(() => window.desktop.recent)).toEqual(["/demo/C.md", "/demo/notes.md"]);
  await expect(page.locator(".toast.show")).toHaveCount(0);
});
