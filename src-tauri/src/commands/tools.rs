use std::path::Path;

use tauri::ipc::Channel;
use tauri::State;
use zeroize::Zeroizing;

use crate::commands::archive::BackendState;
use crate::commands::channel_sink;
use crate::engine::tools::{
    cascade_decrypt_file, cascade_encrypt_file, compute_file_checksums, convert_archive,
    generate_ed25519_keypair_hex, merge_archives, run_backup_now, run_compression_benchmark,
    save_sha256_file, save_text_report, sign_file_ed25519, verify_checksum_manifest,
    verify_file_ed25519, verify_signed_update_manifest, BackupRunResult, BatchChecksumEntry,
    BenchmarkEntry, ChecksumResult, Ed25519KeyPairResult, Ed25519SignResult, Ed25519VerifyResult,
    UpdateVerifyResult,
};
use crate::engine::ArchiveFormatKind;
use crate::error::ArchiveError;
use crate::jobs::{JobKind, JobProgressEvent};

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

/// [OPTIMASI-NANAZIP] Saves SHA-256 digest to `<file>.sha256` sidecar file.
#[tauri::command]
pub async fn save_sha256_checksum_file(file_path: String) -> Result<String, ArchiveError> {
    tokio::task::spawn_blocking(move || save_sha256_file(Path::new(&file_path)))
        .await
        .map_err(|e| ArchiveError::Internal(e.to_string()))?
}

/// [OPTIMASI-17] Batch verifies `.sha256`/`.sfv`/hash manifests on disk safely.
#[tauri::command]
pub async fn verify_checksum_manifest_cmd(
    manifest_path: String,
    base_dir: Option<String>,
) -> Result<Vec<BatchChecksumEntry>, ArchiveError> {
    tokio::task::spawn_blocking(move || {
        verify_checksum_manifest(
            Path::new(&manifest_path),
            base_dir.as_deref().map(Path::new),
        )
    })
    .await
    .map_err(|e| ArchiveError::Internal(e.to_string()))?
}

/// [OPTIMASI-17] Writes exported CSV history analytics atomically.
#[tauri::command]
pub async fn save_history_csv(output_path: String, csv_content: String) -> Result<String, ArchiveError> {
    if output_path.trim().is_empty() {
        return Err(ArchiveError::InvalidPath("Output path is required".into()));
    }
    tokio::task::spawn_blocking(move || save_text_report(Path::new(&output_path), &csv_content))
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
    // [OPTIMASI-11] Validate non-empty source/target paths up front and zeroize password wrapper
    if source_path.trim().is_empty() || target_path.trim().is_empty() {
        return Err(ArchiveError::InvalidPath(
            "Source and target archive paths are required".into(),
        ));
    }
    let _ = ArchiveFormatKind::from_path(Path::new(&source_path))?;
    let pw = password.map(Zeroizing::new);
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
                pw.map(|s| s.to_string()),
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
    if source_archives.len() < 2 || target_path.trim().is_empty() {
        return Err(ArchiveError::InvalidPath(
            "At least two source archives and target path are required".into(),
        ));
    }
    let title = Path::new(&target_path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("merge")
        .to_string();

    let job_id = state.job_manager.submit(
        JobKind::Merge,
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

/// [OPTIMASI-PERF] Returns detected CPU SIMD capabilities, optimal worker pool size, and storage I/O profile.
#[tauri::command]
pub async fn get_perf_hardware_profile(
    sample_path: Option<String>,
) -> Result<crate::engine::perf::PerfHardwareProfile, ArchiveError> {
    tokio::task::spawn_blocking(move || {
        crate::engine::perf::get_hardware_profile(sample_path.as_deref().map(Path::new))
    })
    .await
    .map_err(|e| ArchiveError::Internal(e.to_string()))
}

/// [OPTIMASI-GPU] Probes CUDA, nvCOMP, OpenCL, Vulkan, and DX12 capabilities across local GPUs.
#[tauri::command]
pub async fn get_gpu_capabilities() -> Result<crate::engine::gpu::GpuCapabilitiesReport, ArchiveError>
{
    tokio::task::spawn_blocking(crate::engine::gpu::probe_gpu_capabilities)
        .await
        .map_err(|e| ArchiveError::Internal(e.to_string()))
}

/// [OPTIMASI-GPU] Executes an OpenCL parallel compute kernel on the active GPU (with automatic CPU fallback).
#[tauri::command]
pub async fn run_gpu_compute_benchmark(
) -> Result<crate::engine::gpu::GpuComputeBenchmarkResult, ArchiveError> {
    tokio::task::spawn_blocking(|| crate::engine::gpu::benchmark_gpu_compute(None))
        .await
        .map_err(|e| ArchiveError::Internal(e.to_string()))
}

/// [OPTIMASI-GPU] Updates the active Hybrid CPU + GPU acceleration policy cleanly.
#[tauri::command]
pub async fn set_gpu_acceleration_policy(
    policy: crate::engine::gpu::GpuAccelerationPolicy,
) -> Result<crate::engine::gpu::GpuAccelerationPolicy, ArchiveError> {
    Ok(crate::engine::gpu::set_active_gpu_policy(policy))
}

#[tauri::command]
pub async fn get_gpu_acceleration_policy(
) -> Result<crate::engine::gpu::GpuAccelerationPolicy, ArchiveError> {
    Ok(crate::engine::gpu::get_active_gpu_policy())
}

/// [OPTIMASI-20] Generates an Ed25519 keypair for archive signing.
#[tauri::command]
pub async fn generate_ed25519_keypair() -> Result<Ed25519KeyPairResult, ArchiveError> {
    tokio::task::spawn_blocking(generate_ed25519_keypair_hex)
        .await
        .map_err(|e| ArchiveError::Internal(e.to_string()))
}

/// [OPTIMASI-20] Signs an archive file with Ed25519 writing `<file>.apsig`.
#[tauri::command]
pub async fn sign_archive_ed25519(
    file_path: String,
    secret_key_hex: String,
) -> Result<Ed25519SignResult, ArchiveError> {
    let secret = Zeroizing::new(secret_key_hex);
    tokio::task::spawn_blocking(move || sign_file_ed25519(Path::new(&file_path), &secret))
        .await
        .map_err(|e| ArchiveError::Internal(e.to_string()))?
}

/// [OPTIMASI-20] Verifies `<file>.apsig` Ed25519 signature against archive contents.
#[tauri::command]
pub async fn verify_archive_ed25519(
    file_path: String,
    signature_path: String,
    public_key_hex: Option<String>,
) -> Result<Ed25519VerifyResult, ArchiveError> {
    tokio::task::spawn_blocking(move || {
        verify_file_ed25519(
            Path::new(&file_path),
            Path::new(&signature_path),
            public_key_hex.as_deref(),
        )
    })
    .await
    .map_err(|e| ArchiveError::Internal(e.to_string()))?
}

/// [OPTIMASI-20] Encrypts file/archive with Dual-Cipher Cascade Vault (`.apvault`).
#[tauri::command]
pub async fn cascade_vault_encrypt(
    input_path: String,
    output_path: String,
    password: String,
) -> Result<String, ArchiveError> {
    let pw = crate::security::SecretString::new(password);
    tokio::task::spawn_blocking(move || {
        cascade_encrypt_file(Path::new(&input_path), Path::new(&output_path), &pw)
    })
    .await
    .map_err(|e| ArchiveError::Internal(e.to_string()))?
}

/// [OPTIMASI-20] Decrypts Cascade Vault (`.apvault`).
#[tauri::command]
pub async fn cascade_vault_decrypt(
    vault_path: String,
    output_path: String,
    password: String,
) -> Result<String, ArchiveError> {
    let pw = crate::security::SecretString::new(password);
    tokio::task::spawn_blocking(move || {
        cascade_decrypt_file(Path::new(&vault_path), Path::new(&output_path), &pw)
    })
    .await
    .map_err(|e| ArchiveError::Internal(e.to_string()))?
}

/// [OPTIMASI-21] Executes a scheduled offline backup profile immediately with retention pruning.
#[tauri::command]
pub async fn run_backup_profile(
    state: State<'_, BackendState>,
    name: String,
    sources: Vec<String>,
    output_dir: String,
    format: ArchiveFormatKind,
    retention_count: usize,
) -> Result<BackupRunResult, ArchiveError> {
    let ctx = crate::jobs::JobContext::standalone(
        format!("backup-{}", uuid::Uuid::new_v4()),
        JobKind::Create,
        name.clone(),
        std::sync::Arc::new(|_| {}),
    );
    let _ = &state;
    tokio::task::spawn_blocking(move || {
        run_backup_now(
            &name,
            &sources,
            Path::new(&output_dir),
            format,
            retention_count,
            &ctx,
        )
    })
    .await
    .map_err(|e| ArchiveError::Internal(e.to_string()))?
}

/// [OPTIMASI-21] Offline Ed25519 update manifest signature verifier.
#[tauri::command]
pub async fn verify_update_manifest(
    current_version: String,
    manifest_json: String,
    trusted_public_key_hex: Option<String>,
) -> Result<UpdateVerifyResult, ArchiveError> {
    if crate::e2e::is_e2e_mode() {
        return Ok(UpdateVerifyResult {
            valid: false,
            current_version: current_version.clone(),
            latest_version: current_version,
            update_available: false,
            message: "Update checker disabled in APP_E2E test mode".into(),
        });
    }
    tokio::task::spawn_blocking(move || {
        verify_signed_update_manifest(
            &current_version,
            &manifest_json,
            trusted_public_key_hex.as_deref(),
        )
    })
    .await
    .map_err(|e| ArchiveError::Internal(e.to_string()))?
}
