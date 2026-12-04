import { Channel, invoke } from '@tauri-apps/api/core';

export type { AppMeta } from './bindings/AppMeta';
export type { ArchiveEntryInfo } from './bindings/ArchiveEntryInfo';
export type { ArchiveFormatKind } from './bindings/ArchiveFormatKind';
export type {
  BackupRunResult,
  Ed25519KeyPairResult,
  Ed25519SignResult,
  Ed25519VerifyResult,
  UpdateVerifyResult,
} from './bindings/Sprint4Security';
export type { BatchChecksumEntry } from './bindings/BatchChecksumEntry';
export type { BenchmarkEntry } from './bindings/BenchmarkEntry';
export type { ChecksumResult } from './bindings/ChecksumResult';
export type { CompressionMethod } from './bindings/CompressionMethod';
export type { ConflictPolicy } from './bindings/ConflictPolicy';
export type { CreateArchiveOptions } from './bindings/CreateArchiveOptions';
export type { CreateResult } from './bindings/CreateResult';
export type { EntryPreview } from './bindings/EntryPreview';
export type { ErrorCode } from './bindings/ErrorCode';
export type { ErrorPayload } from './bindings/ErrorPayload';
export type { EstimateResult } from './bindings/EstimateResult';
export type { ExtractArchiveOptions } from './bindings/ExtractArchiveOptions';
export type { ExtractResult } from './bindings/ExtractResult';
export type { JobKind } from './bindings/JobKind';
export type { JobProgressEvent } from './bindings/JobProgressEvent';
export type { JobSnapshot } from './bindings/JobSnapshot';
export type { JobStatus } from './bindings/JobStatus';
export type { PreviewKind } from './bindings/PreviewKind';
export type { GpuAccelerationPolicy } from './bindings/GpuAccelerationPolicy';
export type { GpuBackendKind } from './bindings/GpuBackendKind';
export type { GpuCapabilitiesReport } from './bindings/GpuCapabilitiesReport';
export type { GpuComputeBenchmarkResult } from './bindings/GpuComputeBenchmarkResult';
export type { GpuDeviceInfo } from './bindings/GpuDeviceInfo';
export type { HybridWorkloadDecision } from './bindings/HybridWorkloadDecision';
export type { PerfHardwareProfile } from './bindings/PerfHardwareProfile';
export type { ProcessingEngineMode } from './bindings/ProcessingEngineMode';
export type { SecurityLimits } from './bindings/SecurityLimits';
export type { StorageMediaKind } from './bindings/StorageMediaKind';
export type { TestResult } from './bindings/TestResult';

import type { ArchiveEntryInfo } from './bindings/ArchiveEntryInfo';
import type { ArchiveFormatKind } from './bindings/ArchiveFormatKind';
import type {
  BackupRunResult,
  Ed25519KeyPairResult,
  Ed25519SignResult,
  Ed25519VerifyResult,
  UpdateVerifyResult,
} from './bindings/Sprint4Security';
import type { BatchChecksumEntry } from './bindings/BatchChecksumEntry';
import type { BenchmarkEntry } from './bindings/BenchmarkEntry';
import type { ChecksumResult } from './bindings/ChecksumResult';
import type { CreateArchiveOptions } from './bindings/CreateArchiveOptions';
import type { EntryPreview } from './bindings/EntryPreview';
import type { EstimateResult } from './bindings/EstimateResult';
import type { ExtractArchiveOptions } from './bindings/ExtractArchiveOptions';
import type { JobProgressEvent } from './bindings/JobProgressEvent';
import type { JobSnapshot } from './bindings/JobSnapshot';
import type { GpuAccelerationPolicy } from './bindings/GpuAccelerationPolicy';
import type { GpuCapabilitiesReport } from './bindings/GpuCapabilitiesReport';
import type { GpuComputeBenchmarkResult } from './bindings/GpuComputeBenchmarkResult';
import type { PerfHardwareProfile } from './bindings/PerfHardwareProfile';
import type { SecurityLimits } from './bindings/SecurityLimits';

export const DEFAULT_SECURITY_LIMITS: SecurityLimits = {
  maxEntries: 100_000,
  maxTotalUncompressedBytes: 16 * 1024 * 1024 * 1024,
  maxCompressionRatio: 100,
};

function makeProgressChannel(onEvent: (event: JobProgressEvent) => void): Channel<JobProgressEvent> {
  const channel = new Channel<JobProgressEvent>();
  channel.onmessage = onEvent;
  return channel;
}

export async function createArchiveJob(
  options: CreateArchiveOptions,
  onEvent: (event: JobProgressEvent) => void
): Promise<string> {
  return invoke<string>('create_archive_job', {
    options,
    onEvent: makeProgressChannel(onEvent),
  });
}

export async function extractArchiveJob(
  options: ExtractArchiveOptions,
  onEvent: (event: JobProgressEvent) => void
): Promise<string> {
  return invoke<string>('extract_archive_job', {
    options,
    onEvent: makeProgressChannel(onEvent),
  });
}

/**
 * Shared wrapper that submits a background job and resolves with `{ jobId, terminalEvent }`
 * only once the job reaches a terminal state (`completed`, `failed`, or `cancelled`).
 */
async function runJobAndWait(
  submitJob: (onEvent: (event: JobProgressEvent) => void) => Promise<string>,
  onEvent: (event: JobProgressEvent) => void,
  onJobId?: (jobId: string) => void
): Promise<{ jobId: string; terminalEvent: JobProgressEvent }> {
  let resolveTerminal!: (ev: JobProgressEvent) => void;
  const terminalPromise = new Promise<JobProgressEvent>((resolve) => {
    resolveTerminal = resolve;
  });

  const jobId = await submitJob((ev) => {
    onEvent(ev);
    if (ev.status === 'completed' || ev.status === 'failed' || ev.status === 'cancelled') {
      resolveTerminal(ev);
    }
  });
  onJobId?.(jobId);

  const terminalEvent = await terminalPromise;
  return { jobId, terminalEvent };
}

/**
 * Submits a creation job and awaits its terminal event to keep batches sequential.
 */
export async function createArchiveJobAndWait(
  options: CreateArchiveOptions,
  onEvent: (event: JobProgressEvent) => void,
  onJobId?: (jobId: string) => void
): Promise<{ jobId: string; terminalEvent: JobProgressEvent }> {
  return runJobAndWait((cb) => createArchiveJob(options, cb), onEvent, onJobId);
}

/**
 * Submits an extraction job and resolves with `{ jobId, terminalEvent }` only once the job
 * reaches a terminal state (`completed`, `failed`, or `cancelled`), preventing batch floods.
 */
export async function extractArchiveJobAndWait(
  options: ExtractArchiveOptions,
  onEvent: (event: JobProgressEvent) => void,
  onJobId?: (jobId: string) => void
): Promise<{ jobId: string; terminalEvent: JobProgressEvent }> {
  return runJobAndWait((cb) => extractArchiveJob(options, cb), onEvent, onJobId);
}

export async function testArchiveJob(
  archivePath: string,
  onEvent: (event: JobProgressEvent) => void,
  limits?: SecurityLimits,
  password?: string
): Promise<string> {
  return invoke<string>('test_archive_job', {
    archivePath,
    limits: limits ?? null,
    password: password ?? null,
    onEvent: makeProgressChannel(onEvent),
  });
}

export async function listArchive(
  archivePath: string,
  limits?: SecurityLimits,
  password?: string
): Promise<ArchiveEntryInfo[]> {
  return invoke<ArchiveEntryInfo[]>('list_archive', {
    archivePath,
    limits: limits ?? null,
    password: password ?? null,
  });
}

export async function estimateArchive(params: {
  sources: string[];
  format: ArchiveFormatKind;
  level: number;
  includePatterns: string[];
  excludePatterns: string[];
  ignoreHidden: boolean;
}): Promise<EstimateResult> {
  return invoke<EstimateResult>('estimate_archive', params);
}

export async function pauseJob(jobId: string): Promise<void> {
  return invoke<void>('pause_job', { jobId });
}

export async function resumeJob(jobId: string): Promise<void> {
  return invoke<void>('resume_job', { jobId });
}

export async function cancelJob(jobId: string): Promise<void> {
  return invoke<void>('cancel_job', { jobId });
}

export async function listJobs(): Promise<JobSnapshot[]> {
  return invoke<JobSnapshot[]>('list_jobs');
}

export async function setMaxConcurrency(maxConcurrency: number): Promise<number> {
  return invoke<number>('set_max_concurrency', { maxConcurrency });
}

export async function previewArchiveEntry(
  archivePath: string,
  entryPath: string,
  limits?: SecurityLimits,
  password?: string
): Promise<EntryPreview> {
  return invoke<EntryPreview>('preview_archive_entry', {
    archivePath,
    entryPath,
    limits: limits ?? null,
    password: password ?? null,
  });
}

export async function addArchiveEntries(
  archivePath: string,
  sources: string[],
  password?: string
): Promise<void> {
  return invoke<void>('add_archive_entries', {
    archivePath,
    sources,
    password: password ?? null,
  });
}

export async function renameArchiveEntry(
  archivePath: string,
  oldPath: string,
  newPath: string,
  password?: string
): Promise<void> {
  return invoke<void>('rename_archive_entry', {
    archivePath,
    oldPath,
    newPath,
    password: password ?? null,
  });
}

export async function deleteArchiveEntries(
  archivePath: string,
  entryPaths: string[],
  password?: string
): Promise<void> {
  return invoke<void>('delete_archive_entries', {
    archivePath,
    entryPaths,
    password: password ?? null,
  });
}

export async function computeChecksum(
  filePath: string,
  expectedHash?: string
): Promise<ChecksumResult> {
  return invoke<ChecksumResult>('compute_checksum', {
    filePath,
    expectedHash: expectedHash ?? null,
  });
}

export async function saveSha256ChecksumFile(filePath: string): Promise<string> {
  return invoke<string>('save_sha256_checksum_file', { filePath });
}

export async function verifyChecksumManifest(
  manifestPath: string,
  baseDir?: string
): Promise<BatchChecksumEntry[]> {
  return invoke<BatchChecksumEntry[]>('verify_checksum_manifest_cmd', {
    manifestPath,
    baseDir: baseDir ?? null,
  });
}

export async function saveHistoryCsv(outputPath: string, csvContent: string): Promise<string> {
  return invoke<string>('save_history_csv', { outputPath, csvContent });
}

export async function getArchiveComment(archivePath: string): Promise<string | null> {
  return invoke<string | null>('get_archive_comment', { archivePath });
}

export async function setArchiveComment(archivePath: string, comment: string): Promise<void> {
  return invoke<void>('set_archive_comment', { archivePath, comment });
}

export async function convertArchiveJob(
  params: {
    sourcePath: string;
    targetPath: string;
    targetFormat: ArchiveFormatKind;
    level: number;
    password?: string | null;
  },
  onEvent: (event: JobProgressEvent) => void
): Promise<string> {
  return invoke<string>('convert_archive_job', {
    sourcePath: params.sourcePath,
    targetPath: params.targetPath,
    targetFormat: params.targetFormat,
    level: params.level,
    password: params.password ?? null,
    onEvent: makeProgressChannel(onEvent),
  });
}

export async function mergeArchivesJob(
  params: {
    sourceArchives: string[];
    targetPath: string;
    targetFormat: ArchiveFormatKind;
    level: number;
  },
  onEvent: (event: JobProgressEvent) => void
): Promise<string> {
  return invoke<string>('merge_archives_job', {
    sourceArchives: params.sourceArchives,
    targetPath: params.targetPath,
    targetFormat: params.targetFormat,
    level: params.level,
    onEvent: makeProgressChannel(onEvent),
  });
}

export async function benchmarkCompression(
  samplePath?: string
): Promise<BenchmarkEntry[]> {
  return invoke<BenchmarkEntry[]>('benchmark_compression', {
    samplePath: samplePath ?? null,
  });
}

export async function getPerfHardwareProfile(
  samplePath?: string
): Promise<PerfHardwareProfile> {
  return invoke<PerfHardwareProfile>('get_perf_hardware_profile', {
    samplePath: samplePath ?? null,
  });
}

export async function getGpuCapabilities(): Promise<GpuCapabilitiesReport> {
  return invoke<GpuCapabilitiesReport>('get_gpu_capabilities');
}

export async function runGpuComputeBenchmark(): Promise<GpuComputeBenchmarkResult> {
  return invoke<GpuComputeBenchmarkResult>('run_gpu_compute_benchmark');
}

export async function setGpuAccelerationPolicy(
  policy: GpuAccelerationPolicy
): Promise<GpuAccelerationPolicy> {
  return invoke<GpuAccelerationPolicy>('set_gpu_acceleration_policy', { policy });
}

export async function generateEd25519Keypair(): Promise<Ed25519KeyPairResult> {
  return invoke<Ed25519KeyPairResult>('generate_ed25519_keypair');
}

export async function signArchiveEd25519(
  filePath: string,
  secretKeyHex: string
): Promise<Ed25519SignResult> {
  return invoke<Ed25519SignResult>('sign_archive_ed25519', {
    filePath,
    secretKeyHex,
  });
}

export async function verifyArchiveEd25519(
  filePath: string,
  signaturePath: string,
  publicKeyHex?: string
): Promise<Ed25519VerifyResult> {
  return invoke<Ed25519VerifyResult>('verify_archive_ed25519', {
    filePath,
    signaturePath,
    publicKeyHex: publicKeyHex ?? null,
  });
}

export async function cascadeVaultEncrypt(
  inputPath: string,
  outputPath: string,
  password: string
): Promise<string> {
  return invoke<string>('cascade_vault_encrypt', {
    inputPath,
    outputPath,
    password,
  });
}

export async function cascadeVaultDecrypt(
  vaultPath: string,
  outputPath: string,
  password: string
): Promise<string> {
  return invoke<string>('cascade_vault_decrypt', {
    vaultPath,
    outputPath,
    password,
  });
}

export async function runBackupProfile(params: {
  name: string;
  sources: string[];
  outputDir: string;
  format: ArchiveFormatKind;
  retentionCount: number;
}): Promise<BackupRunResult> {
  return invoke<BackupRunResult>('run_backup_profile', params);
}

export async function verifyUpdateManifest(
  currentVersion: string,
  manifestJson: string,
  trustedPublicKeyHex?: string
): Promise<UpdateVerifyResult> {
  return invoke<UpdateVerifyResult>('verify_update_manifest', {
    currentVersion,
    manifestJson,
    trustedPublicKeyHex: trustedPublicKeyHex ?? null,
  });
}
