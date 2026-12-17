use std::sync::Mutex;
use tauri::{Emitter, Manager};
use tauri_plugin_dialog::DialogExt;

#[cfg(any(not(target_os = "macos"), test))]
pub fn file_arg(argv: &[String], cwd: &std::path::Path) -> Option<String> {
    // 转发时相对路径属于启动方。即使文件暂时不可访问，也交给读取流程说明原因。
    argv.iter().skip(1).find_map(|arg| {
        if arg.is_empty() || arg.starts_with('-') {
            return None;
        }
        let path = cwd.join(arg);
        (super::is_markdown(arg) || path.is_file()).then(|| path.to_string_lossy().into_owned())
    })
}

enum Delivery {
    Starting(Option<String>),
    Listening,
    Unavailable,
}

pub struct PendingFile(Mutex<Delivery>);

impl PendingFile {
    pub fn new(initial: Option<String>) -> Self {
        Self(Mutex::new(Delivery::Starting(initial)))
    }

    fn take(&self, listening: bool) -> Option<String> {
        let mut state = self.0.lock().unwrap();
        let pending = match &mut *state {
            Delivery::Starting(file) => file.take(),
            _ => None,
        };
        *state = if listening {
            Delivery::Listening
        } else {
            Delivery::Unavailable
        };
        pending
    }

    // 窗口重建后新页面会重新领取，回到启动状态并带上这次要打开的文件。
    #[cfg_attr(target_os = "macos", allow(dead_code))]
    pub fn restart(&self, path: Option<String>) {
        *self.0.lock().unwrap() = Delivery::Starting(path);
    }

    // 领取和入队共用锁。领取前只保留最后一次选择，领取后只走事件，不重复打开。
    fn route(&self, path: String) -> Result<Option<String>, ()> {
        match &mut *self.0.lock().unwrap() {
            Delivery::Starting(pending) => {
                *pending = Some(path);
                Ok(None)
            }
            Delivery::Listening => Ok(Some(path)),
            Delivery::Unavailable => Err(()),
        }
    }
}

#[tauri::command]
pub fn take_pending_file(state: tauri::State<PendingFile>, listening: bool) -> Option<String> {
    state.take(listening)
}

pub fn dispatch(app: &tauri::AppHandle, path: String) {
    match app.state::<PendingFile>().route(path) {
        Ok(None) => return,
        Ok(Some(path)) if app.emit("open-file", &path).is_ok() => return,
        _ => {}
    }
    app.dialog()
        .message(
            "无法把文件传给编辑器，请从工具栏打开。\nUse Open in the toolbar to select the file.",
        )
        .kind(tauri_plugin_dialog::MessageDialogKind::Error)
        .show(|_| {});
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn unavailable_document_is_not_silently_filtered() {
        let dir = std::env::temp_dir().join("md-open-test-missing");
        let args = ["editor.exe", "--flag", "中文 文档.MD"].map(String::from);
        assert_eq!(
            file_arg(&args, &dir),
            Some(dir.join(&args[2]).to_string_lossy().into_owned())
        );
        assert!(file_arg(&args[..2], Path::new(".")).is_none());
        let absolute = dir.join("absolute.markdown").to_string_lossy().into_owned();
        assert_eq!(
            file_arg(&["editor".into(), absolute.clone()], &dir),
            Some(absolute)
        );
    }

    #[test]
    fn latest_startup_path_once_then_events() {
        let queue = PendingFile::new(Some("A".into()));
        assert_eq!(queue.route("B".into()), Ok(None));
        assert_eq!(queue.take(true), Some("B".into()));
        assert_eq!(queue.route("C".into()), Ok(Some("C".into())));
        assert_eq!(queue.take(true), None);
        queue.restart(Some("D".into()));
        assert_eq!(queue.route("E".into()), Ok(None));
        assert_eq!(queue.take(true), Some("E".into()));
    }

    #[test]
    fn failed_subscription_still_delivers_startup_and_reports_later_errors() {
        let queue = PendingFile::new(Some("A".into()));
        assert_eq!(queue.take(false), Some("A".into()));
        assert!(queue.route("B".into()).is_err());
        assert_eq!(queue.take(true), None);
        assert_eq!(queue.route("C".into()), Ok(Some("C".into())));
    }
}
