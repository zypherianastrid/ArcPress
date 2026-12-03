import type { ArchiveFormatKind } from '@/ipc/archive';

export function formatBytes(bytes: number, locale: 'id' | 'en' = 'id'): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, idx);
  const formatted = idx === 0 ? String(Math.round(value)) : value.toFixed(value >= 100 ? 0 : 1);
  return `${locale === 'id' ? formatted.replace('.', ',') : formatted} ${units[idx]}`;
}

export function formatSpeed(bytesPerSec: number, locale: 'id' | 'en' = 'id'): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 MB/s';
  const mb = bytesPerSec / (1024 * 1024);
  const formatted = mb >= 10 ? mb.toFixed(0) : mb.toFixed(1);
  return `${locale === 'id' ? formatted.replace('.', ',') : formatted} MB/s`;
}

export function formatEta(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '--:--';
  }
  const s = Math.round(seconds);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function formatExtension(format: ArchiveFormatKind): string {
  switch (format) {
    case 'sevenZ':
      return '7z';
    case 'zip':
      return 'zip';
    case 'rar':
      return 'rar';
    case 'tar':
      return 'tar';
    case 'tarGz':
      return 'tar.gz';
    case 'tarBz2':
      return 'tar.bz2';
    case 'tarXz':
      return 'tar.xz';
    case 'tarZst':
      return 'tar.zst';
    case 'gz':
      return 'gz';
    case 'bz2':
      return 'bz2';
    case 'xz':
      return 'xz';
    case 'zst':
      return 'zst';
    case 'lz4':
      return 'lz4';
    case 'asar':
      return 'asar';
    case 'iso':
      return 'iso';
  }
}

export function splitPathDirAndName(fullPath: string): { dir: string; name: string } {
  const normalized = fullPath.replace(/[\\/]+$/, '');
  const lastSep = Math.max(normalized.lastIndexOf('\\'), normalized.lastIndexOf('/'));
  if (lastSep < 0) {
    return { dir: '', name: normalized };
  }
  return {
    dir: normalized.slice(0, lastSep),
    name: normalized.slice(lastSep + 1),
  };
}

export const ARCHIVE_PICKER_EXTENSIONS: string[] = [
  'zip',
  'z01',
  'z02',
  'z03',
  '7z',
  '7zip',
  'rar',
  'r00',
  'r01',
  'r02',
  'tar',
  'gz',
  'tgz',
  'bz2',
  'tbz2',
  'xz',
  'txz',
  'zst',
  'tzst',
  'lz4',
  'asar',
  'iso',
  '001',
  '002',
  '003',
];

export function stripArchiveExtension(fileName: string): string {
  const splitNumMatch = /\.\d{3,4}$/.exec(fileName);
  const withoutSplit = splitNumMatch ? fileName.slice(0, splitNumMatch.index) : fileName;
  const lower = withoutSplit.toLowerCase();
  if (lower.endsWith('.rar')) {
    const rarStem = withoutSplit.slice(0, -4);
    const partMatch = /\.part\d+$/i.exec(rarStem);
    if (partMatch && partMatch.index > 0) {
      return rarStem.slice(0, partMatch.index) || 'arsip';
    }
    return rarStem || 'arsip';
  }
  if (/\.r\d{2,}$/i.test(lower) || /\.z\d{2,}$/i.test(lower)) {
    const idx = withoutSplit.lastIndexOf('.');
    return (idx > 0 ? withoutSplit.slice(0, idx) : withoutSplit) || 'arsip';
  }
  for (const ext of ['.tar.gz', '.tar.bz2', '.tar.xz', '.tar.zst', '.tgz', '.tbz2', '.txz', '.tzst', '.zip', '.7zip', '.7z', '.rar', '.tar', '.asar', '.iso', '.gz', '.bz2', '.xz', '.zst', '.lz4']) {
    if (lower.endsWith(ext)) {
      const base = withoutSplit.slice(0, withoutSplit.length - ext.length);
      const partMatch = /\.part\d+$/i.exec(base);
      if (partMatch && partMatch.index > 0) {
        return base.slice(0, partMatch.index) || 'arsip';
      }
      return base || 'arsip';
    }
  }
  const dot = withoutSplit.lastIndexOf('.');
  return dot > 0 ? withoutSplit.slice(0, dot) : withoutSplit;
}

export function proposeOutputArchivePath(
  firstSourcePath: string,
  format: ArchiveFormatKind,
  customDir?: string
): string {
  const { dir, name } = splitPathDirAndName(firstSourcePath);
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name || 'arsip-baru';
  const ext = formatExtension(format);
  const folder = customDir || dir || 'D:\\Arsip';
  const sep = folder.includes('/') && !folder.includes('\\') ? '/' : '\\';
  return `${folder.replace(/[\\/]+$/, '')}${sep}${base}.${ext}`;
}

export function proposeExtractFolder(
  archivePath: string,
  mode: 'archiveFolder' | 'here' | 'custom',
  customDir: string
): string {
  if (mode === 'custom' && customDir.trim()) {
    return customDir.trim();
  }
  const { dir, name } = splitPathDirAndName(archivePath);
  const parent = dir || 'D:\\Ekstrak';
  if (mode === 'here') {
    return parent;
  }
  const folderName = stripArchiveExtension(name || 'arsip');
  const sep = parent.includes('/') && !parent.includes('\\') ? '/' : '\\';
  return `${parent.replace(/[\\/]+$/, '')}${sep}${folderName}`;
}

export function isArchiveFileName(name: string): boolean {
  const lower = name.toLowerCase();
  if (/\.\d{3,4}$/.test(lower)) {
    return true;
  }
  if (/\.r\d{2,}$/.test(lower) || /\.z\d{2,}$/.test(lower)) {
    return true;
  }
  return [
    '.zip',
    '.7z',
    '.7zip',
    '.rar',
    '.tar',
    '.tar.gz',
    '.tgz',
    '.tar.bz2',
    '.tbz2',
    '.tar.xz',
    '.txz',
    '.tar.zst',
    '.tzst',
    '.gz',
    '.bz2',
    '.xz',
    '.zst',
    '.lz4',
    '.asar',
    '.iso',
  ].some((ext) => lower.endsWith(ext));
}

const RISKY_EXECUTABLE_EXTENSIONS = [
  '.exe',
  '.msi',
  '.bat',
  '.cmd',
  '.ps1',
  '.vbs',
  '.vbe',
  '.js',
  '.jse',
  '.wsf',
  '.wsh',
  '.scr',
  '.com',
  '.pif',
  '.hta',
  '.lnk',
  '.reg',
  '.dll',
];

/// [OPTIMASI-12] Detects potentially risky Windows executable/script entries for MoTW safety warnings.
export function isExecutableEntryName(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return RISKY_EXECUTABLE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}
