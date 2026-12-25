use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use tauri::Manager;
#[cfg(target_os = "macos")]
use tauri::RunEvent;

mod caption;
mod commands;
mod file_open;
mod jobs;
mod library_store;
mod lifecycle;
#[cfg(windows)]
mod rescue;
mod save_guard;
mod trace;

// 读写都在后台线程执行（见 commands.rs），会同时改同一处的操作用锁排队，一次只做一件。
static HISTORY: Mutex<()> = Mutex::new(());
static ASSETS: Mutex<()> = Mutex::new(());
static BOOKMARKS: Mutex<()> = Mutex::new(());

fn hold(lock: &'static Mutex<()>) -> MutexGuard<'static, ()> {
    lock.lock().unwrap_or_else(|e| e.into_inner())
}

// 读取文件内容
fn read_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| e.to_string())
}

// 写入文件内容；Markdown 文件写入成功后顺带留一份历史快照（manual=true 表示 ⌘S 手动保存，必定留一份）
fn write_file(app: tauri::AppHandle, path: String, contents: String, manual: Option<bool>, expected: Option<String>) -> Result<(), String> {
    save_guard::write(Path::new(&path), &contents, expected.as_deref())?;
    if is_markdown(&path) {
        let _ = take_snapshot(&app, &path, &contents, manual.unwrap_or(false));
    }
    Ok(())
}

// ---------- 历史快照 ----------
// 存放：<app 配置目录>/history/<路径哈希>/<毫秒时间戳>.md，同目录 path.txt 记原文件路径
const SNAPSHOT_GAP_MS: u128 = 5 * 60 * 1000; // 自动保存时，同一文件最多每 5 分钟留一份
const SNAPSHOT_KEEP: usize = 50; // 每个文件保留最近 50 份

fn is_markdown(path: &str) -> bool {
    let p = path.to_lowercase();
    p.ends_with(".md") || p.ends_with(".markdown") || p.ends_with(".txt")
}

fn now_ms() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

// FNV-1a：稳定的路径哈希（不随 Rust 版本变化），用作历史目录名
fn path_key(path: &str) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in path.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")
}

fn history_dir(app: &tauri::AppHandle, path: &str) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|d| d.join("history").join(path_key(path)))
}

// 按时间从新到旧列出快照时间戳
fn snapshot_stamps(dir: &Path) -> Result<Vec<u128>, String> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(e.to_string()),
    };
    let mut v = vec![];
    for entry in entries {
        let name = entry.map_err(|e| e.to_string())?.file_name();
        if let Some(ts) = name.to_string_lossy().strip_suffix(".md").and_then(|s| s.parse::<u128>().ok()) {
            v.push(ts);
        }
    }
    v.sort_unstable_by(|a, b| b.cmp(a));
    Ok(v)
}

fn take_snapshot(app: &tauri::AppHandle, path: &str, contents: &str, force: bool) -> Result<bool, String> {
    let dir = history_dir(app, path).ok_or("无法定位配置目录")?;
    let _guard = hold(&HISTORY);
    snapshot_into(&dir, path, contents, force)
}

fn snapshot_into(dir: &Path, path: &str, contents: &str, force: bool) -> Result<bool, String> {
    if contents.trim().is_empty() {
        return Ok(false);
    }
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let _ = fs::write(dir.join("path.txt"), path);
    let stamps = snapshot_stamps(dir)?;
    let now = now_ms();
    if let Some(&latest) = stamps.first() {
        // 和最新一份完全相同就不重复存
        if fs::read_to_string(dir.join(format!("{latest}.md"))).ok().as_deref() == Some(contents) {
            return Ok(false);
        }
        if !force && now.saturating_sub(latest) < SNAPSHOT_GAP_MS {
            return Ok(false);
        }
    }
    fs::write(dir.join(format!("{now}.md")), contents).map_err(|e| e.to_string())?;
    // 超出数量的旧快照清掉（这是 App 自己的缓存目录，不是用户文件）
    for old in stamps.iter().skip(SNAPSHOT_KEEP - 1) {
        let _ = fs::remove_file(dir.join(format!("{old}.md")));
    }
    Ok(true)
}

// 恢复历史版本前，先把当前内容强制存一份，恢复错了还能找回来
fn snapshot_now(app: tauri::AppHandle, path: String, contents: String) -> Result<bool, String> {
    take_snapshot(&app, &path, &contents, true)
}

#[derive(serde::Serialize)]
struct SnapshotInfo {
    ts: u64,
    size: usize,
    preview: Option<String>,
}

fn list_history(app: tauri::AppHandle, path: String) -> Result<Vec<SnapshotInfo>, String> {
    let dir = history_dir(&app, &path).ok_or("无法定位配置目录")?;
    Ok(snapshot_stamps(&dir)?.into_iter().map(|ts| {
        // 单份快照损坏时保留它的时间，其他版本仍可正常查看。
        let text = fs::read_to_string(dir.join(format!("{ts}.md"))).ok();
        let size = text.as_ref().map_or(0, |s| s.chars().count());
        let preview = text.map(|s| {
            s.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or("").chars().take(60).collect()
        });
        SnapshotInfo { ts: ts as u64, size, preview }
    }).collect())
}

fn read_history(app: tauri::AppHandle, path: String, ts: u64) -> Result<String, String> {
    let dir = history_dir(&app, &path).ok_or("无法定位配置目录")?;
    fs::read_to_string(dir.join(format!("{ts}.md"))).map_err(|e| e.to_string())
}

// 文件改名/移动后，把它的历史目录一起搬过去（目标已有历史时合并，不覆盖）
fn move_history(app: tauri::AppHandle, from: String, to: String) {
    let _guard = hold(&HISTORY);
    let (Some(a), Some(b)) = (history_dir(&app, &from), history_dir(&app, &to)) else { return };
    if !a.is_dir() || a == b {
        return;
    }
    if !b.exists() {
        let _ = fs::rename(&a, &b);
    } else if let Ok(rd) = fs::read_dir(&a) {
        for e in rd.filter_map(|e| e.ok()) {
            let target = b.join(e.file_name());
            if !target.exists() {
                let _ = fs::rename(e.path(), target);
            }
        }
    }
    let _ = fs::write(b.join("path.txt"), &to);
}

// ---------- 图片 ----------
fn image_ext_ok(ext: &str) -> bool {
    matches!(ext, "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "bmp" | "heic" | "tiff" | "avif")
}

// 在文档旁的 assets/ 里找一个不重名的文件名，返回 (完整路径, 相对文档的路径)
fn unique_asset_path(doc_path: &str, file_name: &str) -> Result<(PathBuf, String), String> {
    let doc = Path::new(doc_path);
    let dir = doc.parent().ok_or("无效路径")?.join("assets");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let fp = Path::new(file_name);
    let stem = fp.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "image".into());
    let ext = fp.extension().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_else(|| "png".into());
    let mut n = 1;
    loop {
        let name = if n == 1 { format!("{stem}.{ext}") } else { format!("{stem}-{n}.{ext}") };
        let p = dir.join(&name);
        if !p.exists() {
            return Ok((p, format!("assets/{name}")));
        }
        n += 1;
    }
}

// 粘贴的图片（base64）存到文档旁 assets/，返回相对路径
fn save_image(doc_path: String, file_name: String, data_base64: String) -> Result<String, String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data_base64.as_bytes())
        .map_err(|e| e.to_string())?;
    let _guard = hold(&ASSETS);
    let (path, rel) = unique_asset_path(&doc_path, &file_name)?;
    fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(rel)
}

// 图表存为 PNG：写到用户在保存框里选的位置
fn write_binary(path: String, data_base64: String) -> Result<(), String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data_base64.as_bytes())
        .map_err(|e| e.to_string())?;
    fs::write(&path, bytes).map_err(|e| e.to_string())
}

// 拖入的图片文件复制到文档旁 assets/（原文件不动），返回相对路径；非图片返回错误
fn copy_image(doc_path: String, src: String) -> Result<String, String> {
    let sp = Path::new(&src);
    let ext = sp.extension().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default();
    if !image_ext_ok(&ext) {
        return Err("not-image".into());
    }
    let name = sp.file_name().ok_or("无效路径")?.to_string_lossy().to_string();
    let _guard = hold(&ASSETS);
    let (path, rel) = unique_asset_path(&doc_path, &name)?;
    fs::copy(sp, &path).map_err(|e| e.to_string())?;
    Ok(rel)
}

// 读取本地图片的原始字节，供阅读模式显示（WebView 不能直接加载本地相对路径）
fn read_image(path: String) -> Result<tauri::ipc::Response, String> {
    let ext = Path::new(&path).extension().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default();
    if !image_ext_ok(&ext) {
        return Err("not-image".into());
    }
    fs::read(&path).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
}

// ---------- ⌘P 快速切换：列出文件夹里的 Markdown 文件（向下两层，最多 300 个） ----------
fn list_md_files(dir: String) -> Vec<String> {
    fn walk(dir: &Path, depth: u32, out: &mut Vec<String>) {
        if out.len() >= 300 {
            return;
        }
        let Ok(rd) = fs::read_dir(dir) else { return };
        let mut entries: Vec<_> = rd.filter_map(|e| e.ok()).collect();
        entries.sort_by_key(|e| e.file_name());
        for e in entries {
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || name == "node_modules" || name == "_to_delete" {
                continue;
            }
            let p = e.path();
            if p.is_dir() {
                if depth > 0 {
                    walk(&p, depth - 1, out);
                }
            } else if matches!(
                p.extension().map(|s| s.to_string_lossy().to_lowercase()).as_deref(),
                Some("md") | Some("markdown")
            ) {
                out.push(p.to_string_lossy().to_string());
                if out.len() >= 300 {
                    return;
                }
            }
        }
    }
    let mut out = Vec::new();
    walk(Path::new(&dir), 2, &mut out);
    out
}

// 最近打开列表存放路径：<app 配置目录>/recent.json
fn recent_path(app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("recent.json"))
}

// 读取最近打开列表（纯路径数组），读不到就返回空
fn load_recent(app: tauri::AppHandle) -> Vec<String> {
    recent_path(&app)
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str::<Vec<String>>(&s).ok())
        .unwrap_or_default()
}

// 保存最近打开列表
fn save_recent(app: tauri::AppHandle, mut list: Vec<String>, pinned: Option<Vec<String>>) -> Result<(), String> {
    let path = recent_path(&app).ok_or("无法定位配置目录")?;
    let json = serde_json::to_string(&list).map_err(|e| e.to_string())?;
    library_store::write_text(&path, &json)?;
    list.extend(pinned.unwrap_or_default());
    sync_bookmarks(&app, &list); // 置顶项不占最近记录的名额，仍保留移动找回书签
    Ok(())
}

// 在 dir 里为 stem 找一个不重名的 .md 路径：stem.md、stem_2.md、stem_3.md…（skip 视为不冲突，用于改名时跳过自己）
// 两个路径是否指向同一个文件。macOS（APFS）和 Windows 默认不区分大小写，
// Readme.md 与 README.md 是同一个文件，只比较字符串会把自己当成别的文件
fn same_file(a: &Path, b: &Path) -> bool {
    if a == b {
        return true;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        match (fs::metadata(a), fs::metadata(b)) {
            (Ok(x), Ok(y)) => x.dev() == y.dev() && x.ino() == y.ino(),
            _ => false,
        }
    }
    #[cfg(not(unix))]
    {
        let lower = |p: &Path| p.to_string_lossy().to_lowercase();
        b.exists() && lower(a) == lower(b)
    }
}

fn unique_md_path(dir: &Path, stem: &str, skip: Option<&Path>) -> PathBuf {
    let mut n = 1;
    loop {
        let name = if n == 1 { format!("{stem}.md") } else { format!("{stem}_{n}.md") };
        let p = dir.join(name);
        if !p.exists() || skip.map_or(false, |s| same_file(s, &p)) {
            return p;
        }
        n += 1;
    }
}

// 新建：在 dir（为空时用"文稿"文件夹）里建一个空的 .md 文件，绝不覆盖已有文件，返回完整路径
fn create_new_file(app: tauri::AppHandle, dir: Option<String>, stem: String) -> Result<String, String> {
    let dir = match dir.filter(|d| Path::new(d).is_dir()) {
        Some(d) => PathBuf::from(d),
        None => app.path().document_dir().map_err(|e| e.to_string())?,
    };
    for _ in 0..5 {
        let path = unique_md_path(&dir, &stem, None);
        match fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(_) => return Ok(path.to_string_lossy().to_string()),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("无法创建新文件".into())
}

// 自动改名：在原目录里改成 stem.md（重名则加 _2…），不覆盖已有文件，返回新路径
fn rename_file(from: String, stem: String, expected: String) -> Result<String, String> {
    let from_p = PathBuf::from(&from);
    save_guard::verify(&from_p, &expected)?;
    let dir = from_p.parent().ok_or("无效路径")?;
    let to = unique_md_path(dir, &stem, Some(&from_p));
    if to == from_p {
        return Ok(from);
    }
    // 只改大小写时 to 和 from 是同一个文件，直接改名即可
    if to.exists() && !same_file(&from_p, &to) {
        return Err("目标文件已存在".into());
    }
    fs::rename(&from_p, &to).map_err(|e| e.to_string())?;
    Ok(to.to_string_lossy().to_string())
}

// 离开一个新建后一个字都没写的文件时，把这个空文件清掉；文件非空则不动
fn remove_if_empty(path: String) -> bool {
    match fs::metadata(&path) {
        Ok(m) if m.is_file() && m.len() == 0 => fs::remove_file(&path).is_ok(),
        _ => false,
    }
}

// ---------- 最近列表的书签：文件被移动/改名后自动找回 ----------
#[cfg(target_os = "macos")]
mod bookmark {
    use objc2_foundation::{NSData, NSString, NSURLBookmarkCreationOptions, NSURLBookmarkResolutionOptions, NSURL};

    /// 为现存文件生成书签数据
    pub fn create(path: &str) -> Option<Vec<u8>> {
        let url = NSURL::fileURLWithPath(&NSString::from_str(path));
        url.bookmarkDataWithOptions_includingResourceValuesForKeys_relativeToURL_error(
            NSURLBookmarkCreationOptions::empty(),
            None,
            None,
        )
        .ok()
        .map(|d| d.to_vec())
    }

    /// 解析书签，返回文件当前所在路径（不弹 UI、不挂载磁盘）
    pub fn resolve(data: &[u8]) -> Option<String> {
        let data = NSData::with_bytes(data);
        let url = unsafe {
            NSURL::URLByResolvingBookmarkData_options_relativeToURL_bookmarkDataIsStale_error(
                &data,
                NSURLBookmarkResolutionOptions::WithoutUI | NSURLBookmarkResolutionOptions::WithoutMounting,
                None,
                std::ptr::null_mut(),
            )
        }
        .ok()?;
        url.path().map(|p| p.to_string())
    }
}

#[cfg(not(target_os = "macos"))]
mod bookmark {
    pub fn create(_: &str) -> Option<Vec<u8>> {
        None
    }
    pub fn resolve(_: &[u8]) -> Option<String> {
        None
    }
}

fn to_hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn from_hex(s: &str) -> Option<Vec<u8>> {
    (0..s.len())
        .step_by(2)
        .map(|i| s.get(i..i + 2).and_then(|h| u8::from_str_radix(h, 16).ok()))
        .collect()
}

type BookmarkMap = std::collections::HashMap<String, String>; // 路径 → 书签（hex）

fn bookmarks_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("bookmarks.json"))
}

fn load_bookmarks(app: &tauri::AppHandle) -> BookmarkMap {
    bookmarks_path(app)
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn store_bookmarks(app: &tauri::AppHandle, map: &BookmarkMap) {
    if let Some(p) = bookmarks_path(app) {
        let _ = serde_json::to_string(map).map(|json| library_store::write_text(&p, &json));
    }
}

// 已进废纸篓的文件视为找不到（书签能追到废纸篓里去）
fn in_trash(path: &str) -> bool {
    path.contains("/.Trash/") || path.contains("/.Trashes/") || path.contains("\\$Recycle.Bin\\")
}

/// 只保留列表里的路径；文件还在的重新生成书签（顺带刷新过期书签），已失效的保留旧书签以便日后找回
fn sync_bookmarks(app: &tauri::AppHandle, list: &[String]) {
    // 书签只有 macOS 有，其他系统不必逐个访问文件。
    if !cfg!(target_os = "macos") {
        return;
    }
    let _guard = hold(&BOOKMARKS);
    let old = load_bookmarks(app);
    let mut map = BookmarkMap::new();
    for p in list {
        let fresh = if Path::new(p).is_file() { bookmark::create(p).map(|b| to_hex(&b)) } else { None };
        if let Some(b) = fresh.or_else(|| old.get(p).cloned()) {
            map.insert(p.clone(), b);
        }
    }
    store_bookmarks(app, &map);
}

/// 用书签找一个失效路径的新位置；找到且不在废纸篓时返回新路径
fn locate_moved(map: &BookmarkMap, path: &str) -> Option<String> {
    let data = from_hex(map.get(path)?)?;
    let found = bookmark::resolve(&data)?;
    (found != path && !in_trash(&found) && Path::new(&found).is_file()).then_some(found)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct RecentStatus {
    path: String,
    new_path: Option<String>,
    exists: bool,
}

// 检查最近列表：在原处的 exists=true；被移动/改名的经书签找回，给出 newPath；都不行的 exists=false
fn resolve_recent(app: tauri::AppHandle, list: Vec<String>) -> Vec<RecentStatus> {
    let map = load_bookmarks(&app);
    let result: Vec<RecentStatus> = list
        .iter()
        .map(|p| {
            if Path::new(p).is_file() {
                return RecentStatus { path: p.clone(), new_path: None, exists: true };
            }
            match locate_moved(&map, p) {
                Some(np) => RecentStatus { path: p.clone(), new_path: Some(np), exists: true },
                None => RecentStatus { path: p.clone(), new_path: None, exists: false },
            }
        })
        .collect();
    // 被找回的条目：把书签挂到新路径下，旧路径的书签也先留着（前端随后 save_recent 会整理）
    if result.iter().any(|r| r.new_path.is_some()) {
        let _guard = hold(&BOOKMARKS);
        let mut map = load_bookmarks(&app); // 检查期间列表可能保存过，重新读取再补
        for r in &result {
            if let Some(np) = &r.new_path {
                if let Some(b) = map.get(&r.path).cloned() {
                    map.insert(np.clone(), b);
                }
            }
        }
        store_bookmarks(&app, &map);
    }
    result
}

// 按文件名在 Spotlight 里找同名 .md：只留文件名完全一致、确实存在、不在废纸篓的，最多 20 条
fn search_by_name(name: String) -> Vec<String> {
    // Spotlight 只有 macOS 有；其他系统直接返回空，前端会走「重新定位 / 移除」
    if !cfg!(target_os = "macos") {
        return vec![];
    }
    let out = match std::process::Command::new("/usr/bin/mdfind").arg("-name").arg(&name).output() {
        Ok(o) => o,
        Err(_) => return vec![],
    };
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter(|l| {
            let p = Path::new(l);
            p.file_name().map_or(false, |f| f.to_string_lossy() == name.as_str())
                && p.is_file()
                && !in_trash(l)
        })
        .take(20)
        .map(String::from)
        .collect()
}

// 未命名草稿存放路径：<app 配置目录>/draft.json（防误关/崩溃丢内容）
fn draft_path(app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("draft.json"))
}

// 读取草稿（JSON 字符串原样返回给前端解析），没有就返回 None
fn load_draft(app: tauri::AppHandle) -> Option<String> {
    draft_path(&app).and_then(|p| fs::read_to_string(p).ok())
}

// 保存草稿
fn save_draft(app: tauri::AppHandle, json: String) -> Result<(), String> {
    let path = draft_path(&app).ok_or("无法定位配置目录")?;
    library_store::write_text(&path, &json)
}

// 清除草稿
fn clear_draft(app: tauri::AppHandle) {
    if let Some(p) = draft_path(&app) {
        let _ = fs::remove_file(p);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context: tauri::Context = tauri::generate_context!();
    #[cfg(windows)]
    rescue::check_previous(&context.config().identifier);
    let builder = tauri::Builder::default();

    // Windows / Linux：双击 .md 打开时文件路径在启动参数里；App 已在运行则转给已有窗口
    #[cfg(not(target_os = "macos"))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
        lifecycle::reopen(app, file_open::file_arg(&argv, Path::new(&cwd)));
    }));

    #[cfg(not(target_os = "macos"))]
    let initial_file = file_open::file_arg(&std::env::args().collect::<Vec<_>>(), &std::env::current_dir().unwrap_or_default());
    #[cfg(target_os = "macos")]
    let initial_file: Option<String> = None;

    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(file_open::PendingFile::new(initial_file))
        .manage(lifecycle::CloseWatch::default())
        .setup(|app| {
            trace::start(app.handle());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                lifecycle::on_close_requested(window);
            }
        })
        .invoke_handler(tauri::generate_handler![
            caption::set_caption,
            commands::read_file,
            commands::write_file,
            commands::write_binary,
            file_open::take_pending_file,
            lifecycle::close_ack,
            commands::load_recent,
            commands::save_recent,
            commands::load_library,
            commands::save_library,
            commands::load_draft,
            commands::save_draft,
            commands::clear_draft,
            commands::create_new_file,
            commands::rename_file,
            commands::remove_if_empty,
            commands::resolve_recent,
            commands::search_by_name,
            commands::snapshot_now,
            commands::list_history,
            commands::read_history,
            commands::move_history,
            commands::save_image,
            commands::copy_image,
            commands::read_image,
            commands::list_md_files,
            lifecycle::force_close,
        ])
        .build(context)
        .expect("error while building tauri application")
        .run(|_app, _event| {
            // macOS：从 Finder 双击 .md 文件时，系统通过 Opened 事件把文件路径传进来（其他系统没有这个事件）
            #[cfg(target_os = "macos")]
            if let RunEvent::Opened { urls } = _event {
                let app = _app;
                if let Some(path) = urls
                    .iter()
                    .filter_map(|u| u.to_file_path().ok())
                    .map(|p| p.to_string_lossy().to_string())
                    .next()
                {
                    file_open::dispatch(app, path);
                }
            }
        });
}

#[cfg(test)]
mod case_rename_tests {
    use super::*;

    #[test]
    fn rename_only_case_keeps_name_without_suffix() {
        let dir = std::env::temp_dir().join(format!("mdcase_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let from = dir.join("Readme.md");
        fs::write(&from, "x").unwrap();
        let to = rename_file(from.to_string_lossy().to_string(), "README".into(), "x".into()).unwrap();
        assert!(to.ends_with("README.md"), "got {to}");
        let names: Vec<String> = fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().to_string()).collect();
        assert_eq!(names, vec!["README.md".to_string()]);
        // 另一个文件真的同名时仍然加后缀，不覆盖
        let other = dir.join("b.md");
        fs::write(&other, "y").unwrap();
        let to2 = rename_file(other.to_string_lossy().to_string(), "readme".into(), "y".into()).unwrap();
        assert!(to2.ends_with("readme_2.md"), "got {to2}");
        assert_eq!(fs::read_to_string(dir.join("README.md")).unwrap(), "x");
        fs::remove_dir_all(&dir).unwrap();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("md-editor-test-{name}-{}", now_ms()));
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn snapshot_list_distinguishes_missing_and_unreadable_directories() {
        let path = tmp("history").join("snapshots");
        assert!(snapshot_stamps(&path).unwrap().is_empty());
        fs::write(&path, "not a directory").unwrap();
        assert!(snapshot_stamps(&path).is_err());
    }

    #[test]
    fn snapshot_throttle_and_dedupe() {
        let d = tmp("snap");
        assert!(snapshot_into(&d, "/a.md", "v1", false).unwrap()); // 第一份必存
        assert!(!snapshot_into(&d, "/a.md", "v2", false).unwrap()); // 5 分钟内自动保存不存
        std::thread::sleep(std::time::Duration::from_millis(2));
        assert!(snapshot_into(&d, "/a.md", "v2", true).unwrap()); // 手动保存必存
        assert!(!snapshot_into(&d, "/a.md", "v2", true).unwrap()); // 内容相同不重复
        assert!(!snapshot_into(&d, "/a.md", "   ", true).unwrap()); // 空内容不存
        assert_eq!(snapshot_stamps(&d).unwrap().len(), 2);
    }

    #[test]
    fn snapshot_keeps_last_50() {
        let d = tmp("keep");
        for i in 0..60u128 {
            fs::write(d.join(format!("{}.md", 1000 + i)), format!("old{i}")).unwrap();
        }
        assert!(snapshot_into(&d, "/a.md", "new", true).unwrap());
        assert_eq!(snapshot_stamps(&d).unwrap().len(), SNAPSHOT_KEEP);
    }

    #[test]
    fn images_go_to_assets_without_overwrite() {
        let d = tmp("img");
        let doc = d.join("周报 v1.md");
        fs::write(&doc, "x").unwrap();
        let doc = doc.to_string_lossy().to_string();
        let r1 = save_image(doc.clone(), "周报-1.png".into(), "iVBORw0KGgo=".into()).unwrap();
        let r2 = save_image(doc.clone(), "周报-1.png".into(), "iVBORw0KGgo=".into()).unwrap();
        assert_eq!(r1, "assets/周报-1.png");
        assert_eq!(r2, "assets/周报-1-2.png");
        let src = d.join("截图.JPG");
        fs::write(&src, b"jpg").unwrap();
        let r3 = copy_image(doc.clone(), src.to_string_lossy().to_string()).unwrap();
        assert_eq!(r3, "assets/截图.jpg");
        assert!(src.exists()); // 原文件不动
        assert_eq!(copy_image(doc, d.join("a.pdf").to_string_lossy().to_string()).unwrap_err(), "not-image");
    }

    #[test]
    fn list_md_skips_hidden_and_depth() {
        let d = tmp("list");
        fs::create_dir_all(d.join("a/b/c")).unwrap();
        fs::create_dir_all(d.join(".git")).unwrap();
        for f in ["x.md", "a/y.md", "a/b/z.markdown", "a/b/c/deep.md", ".git/h.md", "n.txt"] {
            fs::write(d.join(f), "").unwrap();
        }
        let out = list_md_files(d.to_string_lossy().to_string());
        let names: Vec<_> = out.iter().map(|p| Path::new(p).file_name().unwrap().to_string_lossy().to_string()).collect();
        assert!(names.contains(&"x.md".into()) && names.contains(&"y.md".into()) && names.contains(&"z.markdown".into()));
        assert!(!names.contains(&"deep.md".into()) && !names.contains(&"h.md".into()) && !names.contains(&"n.txt".into()));
    }

    #[test]
    fn write_binary_decodes_base64_and_rejects_garbage() {
        let path = tmp("png").join("diagram.png");
        write_binary(path.to_string_lossy().to_string(), "iVBORw0K".into()).unwrap();
        assert_eq!(fs::read(&path).unwrap(), vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a]);
        assert!(write_binary(path.to_string_lossy().to_string(), "不是base64".into()).is_err());
    }
}
