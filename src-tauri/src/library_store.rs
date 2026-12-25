use std::fs;
use std::path::{Path, PathBuf};
use tauri::Manager;

// 置顶路径和阅读位置存在应用配置目录，与 recent.json 同处，不随 WebView 存储被清掉。
fn file_for(app: &tauri::AppHandle, key: &str) -> Result<PathBuf, String> {
    let name = match key {
        "pinned" => "pinned.json",
        "positions" => "positions.json",
        _ => return Err("未知配置项".into()),
    };
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join(name))
}

fn read_value(path: &Path) -> Option<serde_json::Value> {
    serde_json::from_str(&fs::read_to_string(path).ok()?).ok()
}

// 先写临时文件再替换，写到一半退出也不会留下半截配置。
pub fn write_text(path: &Path, text: &str) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

fn write_value(path: &Path, value: &serde_json::Value) -> Result<(), String> {
    write_text(path, &serde_json::to_string(value).map_err(|e| e.to_string())?)
}

// 文件不存在返回 null，前端据此把旧版 WebView 存储迁移过来。
pub fn load_library(app: tauri::AppHandle, key: String) -> Result<serde_json::Value, String> {
    Ok(read_value(&file_for(&app, &key)?).unwrap_or(serde_json::Value::Null))
}

pub fn save_library(app: tauri::AppHandle, key: String, value: serde_json::Value) -> Result<(), String> {
    write_value(&file_for(&app, &key)?, &value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replaces_config_without_leaving_temp_files() {
        let dir = std::env::temp_dir().join(format!("md-library-{}", std::process::id()));
        let file = dir.join("pinned.json");
        assert!(read_value(&file).is_none());
        write_value(&file, &serde_json::json!(["/a 文档.md"])).unwrap();
        write_value(&file, &serde_json::json!(["/b.md"])).unwrap();
        assert_eq!(read_value(&file).unwrap(), serde_json::json!(["/b.md"]));
        assert!(!file.with_extension("json.tmp").exists());
        fs::write(&file, "{坏").unwrap();
        assert!(read_value(&file).is_none());
        fs::remove_dir_all(dir).unwrap();
    }
}
