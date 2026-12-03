pub mod archive;
pub mod system;
pub mod tools;

use std::sync::Arc;

use serde::Serialize;
use tauri::ipc::Channel;
use ts_rs::TS;

use crate::jobs::{JobProgressEvent, ProgressSink};

// [OPTIMASI-04] Single shared Tauri Channel sink builder for all async job commands
pub(crate) fn channel_sink(channel: Channel<JobProgressEvent>) -> ProgressSink {
    Arc::new(move |ev: JobProgressEvent| {
        let _ = channel.send(ev);
    })
}

/// Runtime metadata exposed to the frontend shell and status bar.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct AppMeta {
    pub version: String,
    pub platform: String,
    pub arch: String,
    pub threads: usize,
}

#[tauri::command]
pub fn get_app_meta() -> AppMeta {
    let threads = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);

    AppMeta {
        version: env!("CARGO_PKG_VERSION").to_string(),
        platform: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        threads,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn returns_valid_app_meta() {
        let meta = get_app_meta();
        assert_eq!(meta.version, env!("CARGO_PKG_VERSION"));
        assert!(!meta.platform.is_empty());
        assert!(meta.threads >= 1);
    }
}
