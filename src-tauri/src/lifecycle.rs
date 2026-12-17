use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tauri::Manager;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

// 页面注册了关窗监听后，Tauri 只在页面答应时销毁窗口。页面卡死时窗口关不掉，进程一直留着，
// Windows 上之后的双击和重启都会转给这个进程，看起来整个软件打不开。
// 页面收到关窗请求会立即回执。超过时限没有回执，就让用户选择强制关闭。
const ACK_TIMEOUT: Duration = Duration::from_secs(3);

#[derive(Default)]
pub struct CloseWatch(AtomicU64);

impl CloseWatch {
    fn mark(&self) -> u64 {
        self.0.load(Ordering::SeqCst)
    }

    fn ack(&self) {
        self.0.fetch_add(1, Ordering::SeqCst);
    }

    fn answered_since(&self, mark: u64) -> bool {
        self.mark() != mark
    }
}

#[tauri::command]
pub fn close_ack(state: tauri::State<CloseWatch>) {
    state.ack();
}

pub fn on_close_requested(window: &tauri::Window) {
    if window.label() != "main" {
        return;
    }
    let app = window.app_handle().clone();
    let mark = app.state::<CloseWatch>().mark();
    std::thread::spawn(move || {
        std::thread::sleep(ACK_TIMEOUT);
        if app.state::<CloseWatch>().answered_since(mark) {
            return;
        }
        let Some(window) = app.get_webview_window("main") else { return };
        // 页面可能只是一时忙，强制关闭会丢掉未保存的修改，所以交给用户决定。
        let force = app
            .dialog()
            .message(
                "编辑器没有响应。强制关闭会丢失未保存的修改。\nThe editor is not responding. Unsaved changes will be lost if you force it to close.",
            )
            .title("Markdown 编辑器")
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom(
                "强制关闭 Force Close".into(),
                "继续等待 Wait".into(),
            ))
            .blocking_show();
        if force {
            let _ = window.destroy();
        }
    });
}

// 进程还在但主窗口已不存在时，重建窗口并把文件交给新页面在启动时领取。
// macOS 不走单实例转发，这里照样编译，好让本机检查覆盖到 Windows 用的代码。
#[cfg_attr(target_os = "macos", allow(dead_code))]
pub fn reopen(app: &tauri::AppHandle, path: Option<String>) {
    if let Some(w) = app.get_webview_window("main") {
        if let Some(path) = path {
            super::file_open::dispatch(app, path);
        }
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    app.state::<super::file_open::PendingFile>().restart(path);
    let built = app
        .config()
        .app
        .windows
        .first()
        .ok_or(())
        .and_then(|cfg| tauri::WebviewWindowBuilder::from_config(app, cfg).and_then(|b| b.build()).map_err(|_| ()));
    if built.is_err() {
        // 建不出窗口就退出，释放单实例占用，下一次双击能正常启动。
        app.exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn close_counts_as_answered_only_after_ack() {
        let watch = CloseWatch::default();
        let mark = watch.mark();
        assert!(!watch.answered_since(mark));
        watch.ack();
        assert!(watch.answered_since(mark));
        let later = watch.mark();
        assert!(!watch.answered_since(later));
    }
}
