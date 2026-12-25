use crate::trace;

// 读写磁盘都在后台线程执行。网络盘或云盘没有响应时，只有这一次读写在等，窗口仍能操作和关闭。
// 不能改用 #[tauri::command] 的同步写法：它在界面线程执行，磁盘一慢整个窗口就停住。
pub async fn run<T: Send + 'static>(
    name: &'static str,
    job: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _op = trace::begin(name);
        job()
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::channel;
    use std::time::Duration;

    #[test]
    fn stuck_disk_does_not_hold_up_other_jobs() {
        let (release, held) = channel::<()>();
        let stuck = tauri::async_runtime::spawn(run("test_stuck", move || held.recv().is_ok()));
        // 等待中的读写比 CPU 核数多时，其他读写也要能完成。
        let holds: Vec<_> = (0..64)
            .map(|_| {
                let (tx, rx) = channel::<()>();
                (tx, tauri::async_runtime::spawn(run("test_many", move || rx.recv().is_ok())))
            })
            .collect();
        let (done, finished) = channel();
        tauri::async_runtime::spawn(async move { done.send(run("test_quick", || 7).await) });
        assert_eq!(finished.recv_timeout(Duration::from_secs(5)).unwrap(), Ok(7));
        release.send(()).unwrap();
        assert_eq!(tauri::async_runtime::block_on(stuck).unwrap(), Ok(true));
        for (tx, job) in holds {
            tx.send(()).unwrap();
            assert_eq!(tauri::async_runtime::block_on(job).unwrap(), Ok(true));
        }
    }
}
