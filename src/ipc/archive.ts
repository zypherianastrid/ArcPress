import { Channel, invoke } from '@tauri-apps/api/core';

export type { AppMeta } from './bindings/AppMeta';
export type { ArchiveEntryInfo } from './bindings/ArchiveEntryInfo';
export type { ArchiveFormatKind } from './bindings/ArchiveFormatKind';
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
export type { SecurityLimits } from './bindings/SecurityLimits';
export type { TestResult } from './bindings/TestResult';

import type { ArchiveEntryInfo } from './bindings/ArchiveEntryInfo';
import type { ArchiveFormatKind } from './bindings/ArchiveFormatKind';
import type { BenchmarkEntry } from './bindings/BenchmarkEntry';
import type { ChecksumResult } from './bindings/ChecksumResult';
import type { CreateArchiveOptions } from './bindings/CreateArchiveOptions';
import type { EntryPreview } from './bindings/EntryPreview';
import type { EstimateResult } from './bindings/EstimateResult';
import type { ExtractArchiveOptions } from './bindings/ExtractArchiveOptions';
import type { JobProgressEvent } from './bindings/JobProgressEvent';
import type { JobSnapshot } from './bindings/JobSnapshot';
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
