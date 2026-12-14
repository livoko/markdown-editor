#[cfg(windows)]
use windows::Win32::{
    Foundation::HWND,
    Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_CAPTION_COLOR, DWMWA_COLOR_DEFAULT, DWMWA_TEXT_COLOR,
    },
    UI::{
        Accessibility::{HCF_HIGHCONTRASTON, HIGHCONTRASTW},
        WindowsAndMessaging::{SystemParametersInfoW, SPI_GETHIGHCONTRAST},
    },
};

#[tauri::command]
pub fn set_caption(window: tauri::WebviewWindow, palette: String) {
    #[cfg(windows)]
    if let Ok(hwnd) = window.hwnd() {
        apply(hwnd, &palette);
    }
    #[cfg(not(windows))]
    let _ = (window, palette);
}

#[cfg(windows)]
fn apply(hwnd: HWND, palette: &str) {
    let mut contrast = HIGHCONTRASTW {
        cbSize: std::mem::size_of::<HIGHCONTRASTW>() as u32,
        ..Default::default()
    };
    // SAFETY: SPI_GETHIGHCONTRAST 同步写入相同大小的 HIGHCONTRASTW。
    let result = unsafe {
        SystemParametersInfoW(
            SPI_GETHIGHCONTRAST,
            contrast.cbSize,
            Some(std::ptr::addr_of_mut!(contrast).cast()),
            Default::default(),
        )
    };
    let (background, text): (u32, u32) =
        if result.is_err() || contrast.dwFlags.contains(HCF_HIGHCONTRASTON) {
            (DWMWA_COLOR_DEFAULT, DWMWA_COLOR_DEFAULT)
        } else if palette == "dark" {
            (0x292929, 0xe6e6e6)
        } else if palette == "paper" {
            (0xe6eff4, 0x272f38) // COLORREF 的字节顺序为 BGR
        } else {
            (0xf5f5f5, 0x202020)
        };
    // 保留系统边框和窗口按钮。旧版 Windows 不支持时沿用原生标题栏。
    for (key, color) in [(DWMWA_CAPTION_COLOR, background), (DWMWA_TEXT_COLOR, text)] {
        // SAFETY: hwnd 来自当前窗口。DWM 在调用内读取一个 32 位 COLORREF。
        let set = unsafe {
            DwmSetWindowAttribute(
                hwnd,
                key,
                std::ptr::addr_of!(color).cast(),
                std::mem::size_of_val(&color) as u32,
            )
        };
        if set.is_err() {
            break;
        }
    }
}
