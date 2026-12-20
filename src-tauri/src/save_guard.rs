use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Write};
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

// 先核对内容，再整体替换。新文件用 create_new，不会顶掉同名文件。
pub fn write(path: &Path, contents: &str, expected: Option<&str>) -> Result<(), String> {
    let Some(original) = expected else {
        let mut file = OpenOptions::new().write(true).create_new(true).open(path).map_err(|err| {
            if err.kind() == ErrorKind::AlreadyExists { "DESTINATION_EXISTS".into() } else { err.to_string() }
        })?;
        return file.write_all(contents.as_bytes()).map_err(|e| e.to_string());
    };
    // 跟随替身（符号链接）写到真正的文件，不把链接本身换成普通文件。
    let target = fs::canonicalize(path).map_err(read_error)?;
    verify(&target, original)?;
    if fs::metadata(&target).map_err(read_error)?.permissions().readonly() {
        return Err(std::io::Error::from(ErrorKind::PermissionDenied).to_string());
    }
    replace(&target, contents.as_bytes())
}

// 写到一半断电或崩溃时原文件保持完整：新内容先完整落在同目录的隐藏临时文件，再一步改名替换。
// 临时文件由原文件复制而来，权限和 macOS 标签等扩展属性随之保留，再改写为新内容。
// 改名失败（如 Windows 上原文件被其他程序占用）时退回原地写入，与旧版行为一致。
fn replace(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let name = target.file_name().ok_or("无效路径")?.to_string_lossy();
    let tmp = target.with_file_name(format!(".{name}.saving-{}", std::process::id()));
    let staged = (|| -> std::io::Result<()> {
        if fs::copy(target, &tmp).is_err() {
            fs::File::create(&tmp)?;
        }
        let mut file = OpenOptions::new().write(true).truncate(true).open(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()
    })();
    if staged.is_ok() && fs::rename(&tmp, target).is_ok() {
        return Ok(());
    }
    let _ = fs::remove_file(&tmp);
    staged.map_err(|e| e.to_string())?;
    let mut file = OpenOptions::new().write(true).open(target).map_err(read_error)?;
    file.write_all(bytes).map_err(|e| e.to_string())?;
    file.set_len(bytes.len() as u64).map_err(|e| e.to_string())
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

    #[test]
    fn replace_whole_file_keeps_line_endings_permissions_and_links() {
        let dir = std::env::temp_dir().join(format!("md-replace-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let file = dir.join("文档.md");
        fs::write(&file, "一\r\n二\r\n").unwrap();
        write(&file, "一\r\n二\r\n三\r\n", Some("一\r\n二\r\n")).unwrap();
        assert_eq!(fs::read(&file).unwrap(), "一\r\n二\r\n三\r\n".as_bytes());
        let names: Vec<_> = fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(names.len(), 1, "不留临时文件：{names:?}");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&file, fs::Permissions::from_mode(0o640)).unwrap();
            write(&file, "四", Some("一\r\n二\r\n三\r\n")).unwrap();
            assert_eq!(fs::metadata(&file).unwrap().permissions().mode() & 0o777, 0o640);
            let link = dir.join("替身.md");
            std::os::unix::fs::symlink(&file, &link).unwrap();
            write(&link, "五", Some("四")).unwrap();
            assert!(fs::symlink_metadata(&link).unwrap().file_type().is_symlink());
            assert_eq!(fs::read_to_string(&file).unwrap(), "五");
            fs::set_permissions(&file, fs::Permissions::from_mode(0o444)).unwrap();
            assert!(write(&file, "六", Some("五")).is_err());
            assert_eq!(fs::read_to_string(&file).unwrap(), "五");
            fs::set_permissions(&file, fs::Permissions::from_mode(0o644)).unwrap();
        }
        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn replace_keeps_finder_tags() {
        use std::process::Command;
        let dir = std::env::temp_dir().join(format!("md-xattr-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let file = dir.join("标签.md");
        fs::write(&file, "旧").unwrap();
        assert!(Command::new("xattr").args(["-w", "com.example.tag", "红色"]).arg(&file).status().unwrap().success());
        write(&file, "新", Some("旧")).unwrap();
        let out = Command::new("xattr").args(["-p", "com.example.tag"]).arg(&file).output().unwrap();
        assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "红色");
        fs::remove_dir_all(dir).unwrap();
    }
}
