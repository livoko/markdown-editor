use crate::{jobs, library_store, RecentStatus, SnapshotInfo};
use tauri::AppHandle;

// 页面调用的读写入口。每个都交给后台线程，界面线程不等磁盘。
// 后台执行不保证先后：同一份配置的多次写入由页面排队（src/disk.ts），正文写入由保存流程逐次等待。

#[tauri::command]
pub async fn read_file(path: String) -> Result<String, String> {
    jobs::run("read_file", move || crate::read_file(path)).await?
}

#[tauri::command]
pub async fn write_file(app: AppHandle, path: String, contents: String, manual: Option<bool>, expected: Option<String>) -> Result<(), String> {
    jobs::run("write_file", move || crate::write_file(app, path, contents, manual, expected)).await?
}

#[tauri::command]
pub async fn write_binary(path: String, data_base64: String) -> Result<(), String> {
    jobs::run("write_binary", move || crate::write_binary(path, data_base64)).await?
}

#[tauri::command]
pub async fn load_recent(app: AppHandle) -> Result<Vec<String>, String> {
    jobs::run("load_recent", move || crate::load_recent(app)).await
}

#[tauri::command]
pub async fn save_recent(app: AppHandle, list: Vec<String>, pinned: Option<Vec<String>>) -> Result<(), String> {
    jobs::run("save_recent", move || crate::save_recent(app, list, pinned)).await?
}

#[tauri::command]
pub async fn load_library(app: AppHandle, key: String) -> Result<serde_json::Value, String> {
    jobs::run("load_library", move || library_store::load_library(app, key)).await?
}

#[tauri::command]
pub async fn save_library(app: AppHandle, key: String, value: serde_json::Value) -> Result<(), String> {
    jobs::run("save_library", move || library_store::save_library(app, key, value)).await?
}

#[tauri::command]
pub async fn load_draft(app: AppHandle) -> Result<Option<String>, String> {
    jobs::run("load_draft", move || crate::load_draft(app)).await
}

#[tauri::command]
pub async fn save_draft(app: AppHandle, json: String) -> Result<(), String> {
    jobs::run("save_draft", move || crate::save_draft(app, json)).await?
}

#[tauri::command]
pub async fn clear_draft(app: AppHandle) -> Result<(), String> {
    jobs::run("clear_draft", move || crate::clear_draft(app)).await
}

#[tauri::command]
pub async fn create_new_file(app: AppHandle, dir: Option<String>, stem: String) -> Result<String, String> {
    jobs::run("create_new_file", move || crate::create_new_file(app, dir, stem)).await?
}

#[tauri::command]
pub async fn rename_file(from: String, stem: String, expected: String) -> Result<String, String> {
    jobs::run("rename_file", move || crate::rename_file(from, stem, expected)).await?
}

#[tauri::command]
pub async fn remove_if_empty(path: String) -> Result<bool, String> {
    jobs::run("remove_if_empty", move || crate::remove_if_empty(path)).await
}

#[tauri::command]
pub async fn resolve_recent(app: AppHandle, list: Vec<String>) -> Result<Vec<RecentStatus>, String> {
    jobs::run("resolve_recent", move || crate::resolve_recent(app, list)).await
}

#[tauri::command]
pub async fn search_by_name(name: String) -> Result<Vec<String>, String> {
    jobs::run("search_by_name", move || crate::search_by_name(name)).await
}

#[tauri::command]
pub async fn snapshot_now(app: AppHandle, path: String, contents: String) -> Result<bool, String> {
    jobs::run("snapshot_now", move || crate::snapshot_now(app, path, contents)).await?
}

#[tauri::command]
pub async fn list_history(app: AppHandle, path: String) -> Result<Vec<SnapshotInfo>, String> {
    jobs::run("list_history", move || crate::list_history(app, path)).await?
}

#[tauri::command]
pub async fn read_history(app: AppHandle, path: String, ts: u64) -> Result<String, String> {
    jobs::run("read_history", move || crate::read_history(app, path, ts)).await?
}

#[tauri::command]
pub async fn move_history(app: AppHandle, from: String, to: String) -> Result<(), String> {
    jobs::run("move_history", move || crate::move_history(app, from, to)).await
}

#[tauri::command]
pub async fn save_image(doc_path: String, file_name: String, data_base64: String) -> Result<String, String> {
    jobs::run("save_image", move || crate::save_image(doc_path, file_name, data_base64)).await?
}

#[tauri::command]
pub async fn copy_image(doc_path: String, src: String) -> Result<String, String> {
    jobs::run("copy_image", move || crate::copy_image(doc_path, src)).await?
}

#[tauri::command]
pub async fn read_image(path: String) -> Result<tauri::ipc::Response, String> {
    jobs::run("read_image", move || crate::read_image(path)).await?
}

#[tauri::command]
pub async fn list_md_files(dir: String) -> Result<Vec<String>, String> {
    jobs::run("list_md_files", move || crate::list_md_files(dir)).await
}
