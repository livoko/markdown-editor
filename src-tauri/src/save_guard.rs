use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Read, Seek, Write};
use std::path::Path;

const CHANGED: &str = "EXTERNAL_CHANGE";

fn read_error(error: std::io::Error) -> String {
    if error.kind() == ErrorKind::NotFound { CHANGED.into() } else { error.to_string() }
}

// 自动改名前也要核实旧文件，否则会把别人的新版本移动到另一个文件名。
pub fn verify(path: &Path, expected: &str) -> Result<(), String> {
    if fs::read(path).map_err(read_error)? != expected.as_bytes() {
        return Err(CHANGED.into());
    }
    Ok(())
}

// 保留读入时的原始换行。先核对内容，再经同一文件句柄写入，不用会提前截断的 create。
pub fn write(path: &Path, contents: &str, expected: Option<&str>) -> Result<(), String> {
    let mut file = if let Some(original) = expected {
        let mut file = OpenOptions::new().read(true).write(true).open(path).map_err(read_error)?;
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes).map_err(read_error)?;
        if bytes != original.as_bytes() {
            return Err(CHANGED.into());
        }
        file.rewind().map_err(read_error)?;
        file
    } else {
        OpenOptions::new().write(true).create_new(true).open(path).map_err(|err| {
            if err.kind() == ErrorKind::AlreadyExists { "DESTINATION_EXISTS".into() } else { err.to_string() }
        })?
    };
    file.write_all(contents.as_bytes()).map_err(|e| e.to_string())?;
    file.set_len(contents.len() as u64).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keep_external_edits_and_deleted_files() {
        let dir = std::env::temp_dir().join(format!("md-guard-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let file = dir.join("两个 版本.md");
        write(&file, "初稿\r\n", None).unwrap();
        fs::write(&file, "改稿\r\n").unwrap();
        assert_eq!(verify(&file, "初稿\r\n").unwrap_err(), CHANGED);
        assert_eq!(write(&file, "我的", Some("初稿\r\n")).unwrap_err(), CHANGED);
        assert_eq!(write(&file, "我的", None).unwrap_err(), "DESTINATION_EXISTS");
        assert_eq!(fs::read_to_string(&file).unwrap(), "改稿\r\n");
        write(&file, "短", Some("改稿\r\n")).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "短");
        fs::remove_file(&file).unwrap();
        assert_eq!(write(&file, "修改", Some("短")).unwrap_err(), CHANGED);
        assert!(!file.exists());
        fs::remove_dir(dir).unwrap();
    }
}
