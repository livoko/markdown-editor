use std::collections::BTreeMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::{Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::Manager;

// 本机运行记录 <应用配置目录>/runtime.log，用来查卡在哪一步。
// 只写时间、操作名和耗时。不写正文、文件名和路径，系统报错可能带路径，也不写。
const SLOW: Duration = Duration::from_secs(1);
const STUCK: Duration = Duration::from_secs(5);
const TICK: Duration = Duration::from_secs(5);
const MAX_BYTES: u64 = 256 * 1024;

struct Running {
    name: &'static str,
    since: Instant,
    reported: bool,
}

static NEXT: AtomicU64 = AtomicU64::new(0);
static BEATS: AtomicU64 = AtomicU64::new(0);
static RUNNING: Mutex<BTreeMap<u64, Running>> = Mutex::new(BTreeMap::new());
static LINES: OnceLock<Sender<String>> = OnceLock::new();

fn running() -> MutexGuard<'static, BTreeMap<u64, Running>> {
    RUNNING.lock().unwrap_or_else(|e| e.into_inner())
}

pub struct Op(u64);

pub fn begin(name: &'static str) -> Op {
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    running().insert(id, Running { name, since: Instant::now(), reported: false });
    Op(id)
}

impl Drop for Op {
    fn drop(&mut self) {
        let Some(op) = running().remove(&self.0) else { return };
        let took = op.since.elapsed();
        if took >= SLOW {
            note(&format!("{} 用时 {} ms", op.name, took.as_millis()));
        }
    }
}

// 每次卡住只报告一次。没有结束就强行退出时，记录里也能看到卡在哪个操作。
fn overdue(limit: Duration) -> Vec<&'static str> {
    running()
        .values_mut()
        .filter(|op| !op.reported && op.since.elapsed() >= limit)
        .map(|op| {
            op.reported = true;
            op.name
        })
        .collect()
}

// 交给记录线程写，调用方不等磁盘。
pub fn note(line: &str) {
    if let Some(lines) = LINES.get() {
        let _ = lines.send(format!("{} {line}", utc(SystemTime::now())));
    }
}

fn utc(now: SystemTime) -> String {
    let secs = now.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs()) as i64;
    let (days, rest) = (secs / 86_400, secs % 86_400);
    // 天数换算公历日期（Howard Hinnant 的 civil_from_days）。
    let z = days + 719_468;
    let era = z / 146_097;
    let doe = z % 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    let day = doy - (153 * mp + 2) / 5 + 1;
    format!("{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z", rest / 3600, rest / 60 % 60, rest % 60)
}

fn append(path: &Path, line: &str) {
    if fs::metadata(path).is_ok_and(|m| m.len() > MAX_BYTES) {
        let _ = fs::rename(path, path.with_extension("old.log"));
    }
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "{line}");
    }
}

pub fn start(app: &tauri::AppHandle) {
    let Ok(dir) = app.path().app_config_dir() else { return };
    let (tx, rx) = channel();
    if LINES.set(tx).is_err() {
        return;
    }
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let at = info.location().map(|l| format!("{}:{}", l.file(), l.line())).unwrap_or_default();
        note(&format!("内部错误 {at}"));
        previous(info);
    }));
    note(&format!("启动 {} {}", app.package_info().version, std::env::consts::OS));
    let app = app.clone();
    std::thread::spawn(move || {
        let _ = fs::create_dir_all(&dir);
        let path: PathBuf = dir.join("runtime.log");
        let mut beat: Option<(Instant, u64, bool)> = None;
        let mut checked = Instant::now();
        loop {
            match rx.recv_timeout(TICK) {
                Ok(line) => append(&path, &line),
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }
            if checked.elapsed() < TICK {
                continue;
            }
            checked = Instant::now();
            for name in overdue(STUCK) {
                note(&format!("{name} 超过 {} 秒仍未完成", STUCK.as_secs()));
            }
            // 请界面线程报到，上一次没有回应就不再追加，免得积压。
            match &mut beat {
                Some((sent, mark, warned)) if BEATS.load(Ordering::SeqCst) == *mark => {
                    if !*warned && sent.elapsed() >= STUCK {
                        *warned = true;
                        note("界面线程没有响应");
                    }
                }
                last => {
                    if let Some((sent, _, true)) = last {
                        note(&format!("界面线程恢复，停住约 {} 秒", sent.elapsed().as_secs()));
                    }
                    *last = Some((Instant::now(), BEATS.load(Ordering::SeqCst), false));
                    let _ = app.run_on_main_thread(|| {
                        BEATS.fetch_add(1, Ordering::SeqCst);
                    });
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_a_stuck_operation_once_and_forgets_finished_ones() {
        let op = begin("trace_test");
        let hits = || overdue(Duration::ZERO).into_iter().filter(|n| *n == "trace_test").count();
        assert_eq!((hits(), hits()), (1, 0));
        drop(op);
        drop(begin("trace_test"));
        assert_eq!(hits(), 0);
    }

    #[test]
    fn writes_utc_time_and_keeps_the_log_small() {
        assert_eq!(utc(UNIX_EPOCH + Duration::from_secs(1_709_210_096)), "2024-02-29T12:34:56Z");
        let dir = std::env::temp_dir().join(format!("md-trace-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("runtime.log");
        fs::write(&path, vec![b'x'; MAX_BYTES as usize + 1]).unwrap();
        append(&path, "新");
        assert_eq!(fs::read_to_string(&path).unwrap(), "新\n");
        assert!(dir.join("runtime.old.log").exists());
        fs::remove_dir_all(dir).unwrap();
    }
}
