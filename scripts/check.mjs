import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import ts from "typescript";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const read = file => readFileSync(file, "utf8");
const errors = [];
const notes = [];
const full = process.argv.includes("--full");
const start = Date.now();

function run(label, cmd, args) {
  const result = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  if (result.status !== 0) {
    errors.push(label + " 失败\n" + (result.error?.message || result.stdout + result.stderr).trim().slice(-4000));
  }
  return result.stdout || "";
}

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = dir + "/" + entry.name;
    return entry.isDirectory() ? walk(path) : entry.isFile() ? [path] : [];
  });
}

const docs = [...readdirSync(".").filter(f => f.endsWith(".md")), ...walk("docs").filter(f => f.endsWith(".md"))];
for (const file of ["AGENTS.md", "CLAUDE.md", "README.md", "README.en.md"]) {
  if (!docs.includes(file)) errors.push("缺少 " + file);
}
if (existsSync("CLAUDE.md") && read("CLAUDE.md").trim() !== "@AGENTS.md") errors.push("CLAUDE.md 应只引用 @AGENTS.md");
if (existsSync("AGENTS.md") && !read("AGENTS.md").split("\n")[0].includes("../AGENTS.md")) errors.push("AGENTS.md 首行缺上级入口");
for (const file of docs) {
  const text = read(file);
  if (file.startsWith("README") && statSync(file).size > 10240) errors.push(file + " 超过 10 KiB");
  text.split(/\r?\n/).forEach((line, i) => {
    if (line.length > 500) errors.push(file + ":" + (i + 1) + " 单行超过 500 字符");
  });
  if (file.startsWith("README")) {
    for (const [, link] of text.matchAll(/\]\(([^\s)]+)\)/g)) {
      if (!/^(?:\w+:|#)/.test(link) && !existsSync(join(dirname(file), link.split("#")[0]))) errors.push(file + " 无效链接 " + link);
    }
    for (const [, script] of text.matchAll(/npm run ([\w:-]+)/g)) {
      if (!Object.hasOwn(JSON.parse(read("package.json")).scripts, script)) errors.push(file + " 缺少 npm 命令 " + script);
    }
  }
}

if (existsSync("HANDOFF.md")) {
  const handoff = read("HANDOFF.md");
  const lines = handoff.split(/\r?\n/);
  const headers = ["当前目标与授权", "实现、验证、部署", "未完成位置", "验证证据", "未提交改动与保护", "下一步与待确认"];
  if (Buffer.byteLength(handoff) > 3072) errors.push("HANDOFF.md 超过 3 KiB");
  if (lines.filter(line => line.startsWith("## ")).join("\n") !== headers.map((h, i) => "## " + (i + 1) + " " + h).join("\n")) {
    errors.push("HANDOFF.md 六项标题缺失或顺序错误");
  }
  const head = lines.slice(0, 5).join("\n");
  if (!/^最后更新者：\S+ .*\d{4}-\d{2}-\d{2}/m.test(head) || !/^更新时间：\d{4}-\d{2}-\d{2}/m.test(head)) {
    errors.push("HANDOFF.md 前五行缺更新时间或最后更新者");
  }
} else if (existsSync("../AGENTS.md")) {
  errors.push("缺少本机 HANDOFF.md，按上级交接方案初始化");
} else {
  notes.push("独立克隆未提供本机 HANDOFF.md");
}

const limits = { "src/main.ts": 2700, "src/styles.css": 1350, "src-tauri/src/lib.rs": 750 };
const files = ["src", "src-tauri/src", "scripts", "tests"].flatMap(walk).concat(readdirSync(".").filter(f => /\.(ts|mjs|js|css)$/.test(f)));
for (const file of files.filter(f => /\.(ts|tsx|js|mjs|css|rs)$/.test(f))) {
  const text = read(file);
  const count = text.trimEnd().split("\n").length;
  const limit = limits[file] ?? 400;
  if (count > limit) errors.push(file + " " + count + " 行，超过 " + limit);
  if (file.endsWith(".css")) continue;
  const names = new Set();
  function record(name) {
    if (names.has(name)) errors.push(file + " 重复定义函数 " + name);
    names.add(name);
  }
  if (file.endsWith(".rs")) {
    // 同步命令在界面线程执行，磁盘一慢窗口就停住。读写一律写成 async 并交给 jobs::run。
    for (const [, name] of text.matchAll(/#\[tauri::command[^\]]*\]\s*(?:pub(?:\([^)]+\))? )?fn (\w+)/g)) {
      if (!["set_caption", "take_pending_file", "close_ack", "force_close"].includes(name)) errors.push(file + " 命令 " + name + " 会占用界面线程");
    }
    for (const [, name] of text.matchAll(/^(?:pub(?:\([^)]+\))? )?(?:async )?fn (\w+)/gm)) record(name);
  } else {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
    for (const node of source.statements) {
      if (ts.isFunctionDeclaration(node) && node.body && node.name) record(node.name.text);
      if (ts.isVariableStatement(node)) {
        for (const decl of node.declarationList.declarations) {
          if (decl.initializer && (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer))) {
            record(decl.name.getText(source));
          }
        }
      }
    }
  }
}

// 对照项目现有主题验证阅读正文、表头和字号控件。旧样式保留，新增样式表使用主题变量。
function luminance(value) {
  const [r, g, b] = value.match(/../g).map(pair => {
    const n = parseInt(pair, 16) / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const themes = read("src/styles.css").match(/:root(?:\[data-theme="[\w-]+"\])?\s*\{[^}]+\}/g) ?? [];
for (const key of [":root ", ':root[data-theme="dark"]', ':root[data-theme="paper"]', ':root[data-theme="blue"]']) {
  if (!themes.some(theme => theme.startsWith(key))) errors.push("缺少主题 " + key);
}
for (const theme of themes) {
  const colors = Object.fromEntries([...theme.matchAll(/--([\w-]+):\s*#([\da-f]{6})\s*;/gi)].map(m => [m[1], m[2]]));
  for (const bg of ["bg", "bg-chrome", "btn-bg", "btn-hover"]) {
    if (!colors.text || !colors[bg]) {
      errors.push("主题缺色 text / " + bg);
      continue;
    }
    const [low, high] = [luminance(colors.text), luminance(colors[bg])].sort((a, b) => a - b);
    if ((high + 0.05) / (low + 0.05) < 4.5) errors.push("阅读文字对比度不足 4.5:1，背景 " + bg);
  }
}
for (const file of walk("src").filter(f => f.endsWith(".css") && f !== "src/styles.css")) {
  const css = read(file).replace(/\/\*[^]*?\*\//g, "");
  if (/:\s*(?:#[\da-f]{3,8}\b|(?:rgb|hsl)a?\()/i.test(css)) errors.push(file + " 请使用主题色变量");
  for (const [, value] of css.matchAll(/(?:margin|padding|gap|--[\w-]*(?:gap|step|inset))[-\w]*:\s*([^;}]+)/g)) {
    for (const [, px] of value.matchAll(/(\d+(?:\.\d+)?)px/g)) {
      if (Number(px) % 4) errors.push(file + " 间距应为 4 的倍数，当前 " + px + "px");
    }
  }
}

if (existsSync(".git")) {
  const stats = run("Git 差异", "git", ["diff", "--numstat", "HEAD"]);
  const changes = stats.split("\n").reduce((n, s) => {
    const [add, del] = s.split("\t");
    return n + (+add || 0) + (+del || 0);
  }, 0);
  const fresh = run("Git 新文件", "git", ["ls-files", "--others", "--exclude-standard", "-z"]).split("\0").filter(Boolean);
  if (changes > 300 || fresh.length > 5) notes.push("待提交 " + changes + " 行差异、" + fresh.length + " 个新文件");
}
run("TypeScript", process.execPath, ["node_modules/typescript/bin/tsc", "--noEmit"]);
if (full) {
  run("Vite", process.execPath, ["node_modules/vite/bin/vite.js", "build"]);
  run("Rust", "cargo", ["test", "--locked", "--manifest-path", "src-tauri/Cargo.toml"]);
  run("Playwright", process.execPath, ["node_modules/@playwright/test/cli.js", "test"]);
}
for (const message of errors) console.error(message);
console.log([full ? "全量检查" : "快检", errors.length + " 项失败", ...notes, (Date.now() - start) + "ms"].join(" · "));
if (errors.length) process.exitCode = 1;
