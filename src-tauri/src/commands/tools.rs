use std::path::Path;
use std::sync::Arc;

use tauri::ipc::Channel;
use tauri::State;

use crate::commands::archive::BackendState;
use crate::engine::tools::{
    compute_file_checksums, convert_archive, merge_archives, run_compression_benchmark,
    BenchmarkEntry, ChecksumResult,
};
use crate::engine::ArchiveFormatKind;
use crate::error::ArchiveError;
use crate::jobs::{JobKind, JobProgressEvent, ProgressSink};

fn channel_sink(channel: Channel<JobProgressEvent>) -> ProgressSink {
    Arc::new(move |ev: JobProgressEvent| {
        let _ = channel.send(ev);
    })
}

#[tauri::command]
pub async fn compute_checksum(
    file_path: String,
    expected_hash: Option<String>,
) -> Result<ChecksumResult, ArchiveError> {
    tokio::task::spawn_blocking(move || {
        compute_file_checksums(Path::new(&file_path), expected_hash.as_deref())
    })
    .await
    .map_err(|e| ArchiveError::Internal(e.to_string()))?
}

#[tauri::command]
pub fn convert_archive_job(
    state: State<'_, BackendState>,
    source_path: String,
    target_path: String,
    target_format: ArchiveFormatKind,
    level: u32,
    password: Option<String>,
    on_event: Channel<JobProgressEvent>,
) -> Result<String, ArchiveError> {
    let title = Path::new(&target_path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("convert")
        .to_string();

    let job_id = state.job_manager.submit(
        JobKind::Convert,
        title,
        channel_sink(on_event),
        move |ctx| {
            let (bytes, out) = convert_archive(
                Path::new(&source_path),
                Path::new(&target_path),
                target_format,
                level,
                password,
                ctx,
            )?;
            Ok((bytes, bytes, Some(out)))
        },
    );

    Ok(job_id)
}

#[tauri::command]
pub fn merge_archives_job(
    state: State<'_, BackendState>,
    source_archives: Vec<String>,
    target_path: String,
    target_format: ArchiveFormatKind,
    level: u32,
    on_event: Channel<JobProgressEvent>,
) -> Result<String, ArchiveError> {
    let title = Path::new(&target_path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("merge")
        .to_string();

    let job_id = state.job_manager.submit(
        JobKind::Convert,
        title,
        channel_sink(on_event),
        move |ctx| {
            let (bytes, out) = merge_archives(
                &source_archives,
                Path::new(&target_path),
                target_format,
                level,
                ctx,
            )?;
            Ok((bytes, bytes, Some(out)))
        },
    );

    Ok(job_id)
}

#[tauri::command]
pub async fn benchmark_compression(
    sample_path: Option<String>,
) -> Result<Vec<BenchmarkEntry>, ArchiveError> {
    tokio::task::spawn_blocking(move || {
        run_compression_benchmark(sample_path.as_deref().map(Path::new))
    })
    .await
    .map_err(|e| ArchiveError::Internal(e.to_string()))?
}
