#[cfg(windows)]
use windows::{
    core::HSTRING,
    Win32::{
        Foundation::{CloseHandle, HWND, LPARAM, WPARAM},
        System::Threading::{
            OpenProcess, TerminateProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE, PROCESS_TERMINATE,
        },
        UI::WindowsAndMessaging::{
            FindWindowW, GetWindowThreadProcessId, MessageBoxW, SendMessageTimeoutW, IDOK, MB_ICONWARNING,
            MB_OKCANCEL, MB_SETFOREGROUND, SMTO_NORMAL, WM_NULL,
        },
    },
};

// 单实例插件把双击的文件发给已有进程，并一直等它收下。旧进程的界面线程停住时，
// 新进程会跟着停住，看起来就是软件打不开。所以先探一下，没有回应就让用户决定是否结束旧进程。
#[cfg(windows)]
pub fn check_previous(identifier: &str) {
    // 窗口类名和标题与 tauri-plugin-single-instance 一致，升级插件时要核对。
    let class = HSTRING::from(format!("{identifier}-sic"));
    let title = HSTRING::from(format!("{identifier}-siw"));
    // SAFETY: 字符串在调用期间有效。
    let Ok(hwnd) = (unsafe { FindWindowW(&class, &title) }) else { return };
    if responds(hwnd, 8000) {
        return;
    }
    let text = HSTRING::from(
        "已打开的编辑器没有响应。\n\n点「确定」强制关闭它并重新打开，其中未保存的修改会丢失。\n点「取消」继续等待，稍后再试。\n\nThe editor that is already open is not responding. OK closes it and starts again; unsaved changes in it will be lost. Cancel keeps waiting.",
    );
    let caption = HSTRING::from("Markdown 编辑器");
    // SAFETY: 没有父窗口，字符串在调用期间有效。
    let answer = unsafe { MessageBoxW(None, &text, &caption, MB_OKCANCEL | MB_ICONWARNING | MB_SETFOREGROUND) };
    if answer != IDOK {
        std::process::exit(0);
    }
    // 等用户选择期间旧进程可能已经恢复，恢复了就照常把文件交给它。
    if !responds(hwnd, 1000) {
        end_process(hwnd);
    }
}

#[cfg(windows)]
fn responds(hwnd: HWND, timeout_ms: u32) -> bool {
    // SAFETY: WM_NULL 不带数据，窗口已消失时调用返回 0。
    // 函数返回值表示是否送达，对方的处理结果另由最后一个参数带回，这里不需要。
    unsafe { SendMessageTimeoutW(hwnd, WM_NULL, WPARAM(0), LPARAM(0), SMTO_NORMAL, timeout_ms, None) }.0 != 0
}

#[cfg(windows)]
fn end_process(hwnd: HWND) {
    let mut pid = 0;
    // SAFETY: pid 在调用期间有效，句柄用完即关闭。旧进程已退出时 pid 为 0。
    unsafe {
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 {
            return;
        }
        if let Ok(process) = OpenProcess(PROCESS_TERMINATE | PROCESS_SYNCHRONIZE, false, pid) {
            let _ = TerminateProcess(process, 1);
            // 等它真正退出，单实例的占用才会释放。
            WaitForSingleObject(process, 5000);
            let _ = CloseHandle(process);
        }
    }
}
