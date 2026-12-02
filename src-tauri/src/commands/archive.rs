use std::path::Path;
use std::sync::Arc;

use tauri::ipc::Channel;
use tauri::State;

use crate::engine::{
    engine_for_format, estimate_archive_size, ArchiveEntryInfo, ArchiveFormatKind,
    CreateArchiveOptions, EntryPreview, EstimateResult, ExtractArchiveOptions,
};
use crate::error::ArchiveError;
use crate::jobs::{JobKind, JobManager, JobProgressEvent, JobSnapshot, ProgressSink};
use crate::security::{SecretString, SecurityLimits};

fn to_secret(password: Option<String>) -> Option<SecretString> {
    password.filter(|s| !s.is_empty()).map(SecretString::new)
}

pub struct BackendState {
    pub job_manager: JobManager,
}

impl Default for BackendState {
    fn default() -> Self {
        Self {
            job_manager: JobManager::default(),
        }
    }
}

fn channel_sink(channel: Channel<JobProgressEvent>) -> ProgressSink {
    Arc::new(move |ev: JobProgressEvent| {
        let _ = channel.send(ev);
    })
}

#[tauri::command]
pub fn create_archive_job(
    state: State<'_, BackendState>,
    options: CreateArchiveOptions,
    on_event: Channel<JobProgressEvent>,
) -> Result<String, ArchiveError> {
    let title = Path::new(&options.output_path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("archive")
        .to_string();

    let job_id = state.job_manager.submit(
        JobKind::Create,
        title,
        channel_sink(on_event),
        move |ctx| {
            let engine = engine_for_format(options.format);
            let res = engine.create(&options, ctx)?;
            Ok((res.input_bytes, res.input_bytes, Some(res.output_path)))
        },
    );

    Ok(job_id)
}

#[tauri::command]
pub fn extract_archive_job(
    state: State<'_, BackendState>,
    options: ExtractArchiveOptions,
    on_event: Channel<JobProgressEvent>,
) -> Result<String, ArchiveError> {
    let path = Path::new(&options.archive_path).to_path_buf();
    let format = ArchiveFormatKind::from_path(&path)?;
    let title = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("extract")
        .to_string();

    let job_id = state.job_manager.submit(
        JobKind::Extract,
        title,
        channel_sink(on_event),
        move |ctx| {
            let engine = engine_for_format(format);
            let res = engine.extract(&options, ctx)?;
            Ok((res.bytes_written, res.bytes_written, Some(res.output_dir)))
        },
    );

    Ok(job_id)
}

#[tauri::command]
pub fn test_archive_job(
    state: State<'_, BackendState>,
    archive_path: String,
    limits: Option<SecurityLimits>,
    password: Option<String>,
    on_event: Channel<JobProgressEvent>,
) -> Result<String, ArchiveError> {
    let path = Path::new(&archive_path).to_path_buf();
    let format = ArchiveFormatKind::from_path(&path)?;
    let title = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("test")
        .to_string();
    let effective_limits = limits.unwrap_or_default();
    let pw = to_secret(password);

    let job_id = state.job_manager.submit(
        JobKind::Test,
        title,
        channel_sink(on_event),
        move |ctx| {
            let engine = engine_for_format(format);
            let res = engine.test_integrity(&path, &effective_limits, ctx, pw.as_ref())?;
            Ok((res.total_uncompressed, res.total_uncompressed, Some(res.archive_path)))
        },
    );

    Ok(job_id)
}

#[tauri::command]
pub async fn list_archive(
    archive_path: String,
    limits: Option<SecurityLimits>,
    password: Option<String>,
) -> Result<Vec<ArchiveEntryInfo>, ArchiveError> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&archive_path);
        let format = ArchiveFormatKind::from_path(path)?;
        let engine = engine_for_format(format);
        let pw = to_secret(password);
        engine.list(path, &limits.unwrap_or_default(), pw.as_ref())
    })
    .await
    .map_err(|e| ArchiveError::Internal(e.to_string()))?
}

#[tauri::command]
pub async fn estimate_archive(
    sources: Vec<String>,
    format: ArchiveFormatKind,
    level: u32,
    include_patterns: Vec<String>,
    exclude_patterns: Vec<String>,
    ignore_hidden: bool,
) -> Result<EstimateResult, ArchiveError> {
    tokio::task::spawn_blocking(move || {
        estimate_archive_size(
            &sources,
            format,
            level,
            &include_patterns,
            &exclude_patterns,
            ignore_hidden,
        )
    })
    .await
    .map_err(|e| ArchiveError::Internal(e.to_string()))?
}

#[tauri::command]
pub fn pause_job(state: State<'_, BackendState>, job_id: String) -> Result<(), ArchiveError> {
    state.job_manager.pause_job(&job_id)
}

#[tauri::command]
pub fn resume_job(state: State<'_, BackendState>, job_id: String) -> Result<(), ArchiveError> {
    state.job_manager.resume_job(&job_id)
}

#[tauri::command]
pub fn cancel_job(state: State<'_, BackendState>, job_id: String) -> Result<(), ArchiveError> {
    state.job_manager.cancel_job(&job_id)
}

#[tauri::command]
pub fn list_jobs(state: State<'_, BackendState>) -> Vec<JobSnapshot> {
    state.job_manager.list_jobs()
}

#[tauri::command]
pub fn set_max_concurrency(state: State<'_, BackendState>, max_concurrency: usize) -> usize {
    state.job_manager.set_max_concurrency(max_concurrency);
    state.job_manager.max_concurrency()
}

#[tauri::command]
pub async fn preview_archive_entry(
    archive_path: String,
    entry_path: String,
    limits: Option<SecurityLimits>,
    password: Option<String>,
) -> Result<EntryPreview, ArchiveError> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&archive_path);
        let format = ArchiveFormatKind::from_path(path)?;
        let engine = engine_for_format(format);
        let pw = to_secret(password);
        engine.preview_entry(path, &entry_path, &limits.unwrap_or_default(), pw.as_ref())
    })
    .await
    .map_err(|e| ArchiveError::Internal(e.to_string()))?
}

#[tauri::command]
pub async fn add_archive_entries(
    archive_path: String,
    sources: Vec<String>,
    password: Option<String>,
) -> Result<(), ArchiveError> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&archive_path);
        let format = ArchiveFormatKind::from_path(path)?;
        let engine = engine_for_format(format);
        let pw = to_secret(password);
        engine.add_entries(path, &sources, pw.as_ref())
    })
    .await
    .map_err(|e| ArchiveError::Internal(e.to_string()))?
}

#[tauri::command]
pub async fn rename_archive_entry(
    archive_path: String,
    old_path: String,
    new_path: String,
    password: Option<String>,
) -> Result<(), ArchiveError> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&archive_path);
        let format = ArchiveFormatKind::from_path(path)?;
        let engine = engine_for_format(format);
        let pw = to_secret(password);
        engine.rename_entry(path, &old_path, &new_path, pw.as_ref())
    })
    .await
    .map_err(|e| ArchiveError::Internal(e.to_string()))?
}

#[tauri::command]
pub async fn delete_archive_entries(
    archive_path: String,
    entry_paths: Vec<String>,
    password: Option<String>,
) -> Result<(), ArchiveError> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&archive_path);
        let format = ArchiveFormatKind::from_path(path)?;
        let engine = engine_for_format(format);
        let pw = to_secret(password);
        engine.delete_entries(path, &entry_paths, pw.as_ref())
    })
    .await
    .map_err(|e| ArchiveError::Internal(e.to_string()))?
}
