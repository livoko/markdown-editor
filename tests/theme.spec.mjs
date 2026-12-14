import { test, expect } from "./desktop.mjs";

async function openThemes(page) {
  await page.click("#btn-export");
  await expect(page.locator("#theme-toggle")).toBeVisible({ timeout: 2000 });
  await page.click("#theme-toggle");
}

test("更多里单独选配色，重开、换文档及切换布局都保留，跟随系统可恢复", async ({ page, openDocument }) => {
  await page.setViewportSize({ width: 880, height: 480 });
  await page.addInitScript(() => Object.defineProperty(navigator, "platform", { value: "Win32" }));
  await page.emulateMedia({ colorScheme: "light" });
  await openDocument("# 初稿\n\n## 正文");
  const root = page.locator("html");
  const colors = new Set();
  for (const id of ["light", "blue", "paper", "dark"]) {
    await openThemes(page);
    await expect(page.locator("#theme-menu button")).toHaveCount(5);
    await expect(page.locator("#theme-menu")).toBeInViewport({ ratio: 1 });
    await page.click('[data-palette="' + id + '"]');
    await expect(page.locator("#export-menu")).toBeHidden();
    await expect(root).toHaveAttribute("data-theme", id);
    if (id === "blue") await expect(page.locator(".toolbar")).toHaveCSS("background-color", "rgb(245, 245, 245)");
    colors.add(await page.locator(".sidebar").evaluate(el => getComputedStyle(el).backgroundColor));
    await expect.poll(() => page.evaluate(() => window.desktop.calls.filter(c => c.cmd === "set_caption").at(-1)?.args.palette)).toBe(id);
  }
  expect(colors.size).toBe(4);
  await page.reload();
  await expect(root).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.emulateMedia({ colorScheme: "light" });
  await expect(root).toHaveAttribute("data-theme", "dark");
  await page.click("#size-toggle");
  await page.click("#layout-compact");
  await page.evaluate(async () => {
    window.desktop.files["/demo/other.md"] = "# 新文件";
    await window.desktop.openFile("/demo/other.md");
  });
  await expect(page.locator("#preview h1")).toHaveText("新文件");
  await page.click("#mode-edit");
  await openThemes(page);
  await expect(page.locator('[data-palette="dark"]')).toHaveAttribute("aria-pressed", "true");
  await page.click('[data-palette="system"]');
  await expect(root).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(root).toHaveAttribute("data-theme", "dark");
  await page.click("#mode-read");
  await expect(page.locator(".app")).toHaveClass(/compact/);
  expect(await page.evaluate(() => window.desktop.calls.some(c => c.cmd === "write_file"))).toBe(false);
});

test("英文菜单键盘操作，分层退出，偏好无效或写入失败仍能切换", async ({ page, openDocument }) => {
  await page.addInitScript(() => {
    localStorage.setItem("colorTheme", "obsolete");
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "colorTheme") throw new Error("unavailable");
      set.call(this, key, value);
    };
  });
  await openDocument();
  await page.click("#lang-toggle");
  await page.click("#btn-export");
  const toggle = page.locator("#theme-toggle");
  await expect(toggle).toHaveText("Color theme");
  await toggle.press("ArrowRight");
  await expect(page.locator('[data-palette="system"]')).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await expect(page.locator("#theme-menu")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.locator("#btn-export")).toBeFocused();
  await openThemes(page);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByText(/Theme changed for this session only/)).toBeVisible();
  await openThemes(page);
  await page.click("#preview");
  await expect(page.locator("#theme-menu")).toBeHidden();
});
