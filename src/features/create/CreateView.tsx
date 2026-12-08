import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Banner,
  Box,
  Button,
  ConfirmDialog,
  Divider,
  DropZone,
  EmptyState,
  Icon,
  IconButton,
  NumberField,
  PasswordField,
  PathField,
  ProgressBar,
  ScrollArea,
  SegmentedControl,
  Select,
  Slider,
  Stack,
  Switch,
  TagInput,
  Text,
  TextField,
  useToastStore,
} from '@/ui';
import {
  cancelJob,
  createArchiveJob,
  estimateArchive,
  pauseJob,
  resumeJob,
  type ArchiveFormatKind,
  type CompressionMethod,
} from '@/ipc/archive';
import { copyTextToClipboard, pickFilesDialog, pickSaveArchiveDialog } from '@/ipc/dialog';
import { inspectPathsMetadata, revealInExplorer } from '@/ipc/system';
import { localizeError } from '@/i18n/errors';
import { useT } from '@/i18n/strings';
import { useAppStore } from '@/stores/useAppStore';
import { useJobStore } from '@/stores/useJobStore';
import { isTauriRuntime } from '@/utils/env';
import {
  formatBytes,
  formatEta,
  formatExtension,
  formatSpeed,
  proposeOutputArchivePath,
  splitPathDirAndName,
} from '@/utils/format';
import './CreateView.css';

export interface SourceQueueItem {
  id: string;
  path: string;
  name: string;
  sizeBytes: number;
  kindLabel: string;
}

type PrimaryFormat = 'sevenZ' | 'zip' | 'rar' | 'tarZst' | 'tarGz';
type PresetKey = string;
type SplitChoice = 'none' | '10m' | '100m' | '700m' | '4g';

const SPLIT_BYTES: Record<SplitChoice, number> = {
  none: 0,
  '10m': 10 * 1024 * 1024,
  '100m': 100 * 1024 * 1024,
  '700m': 700 * 1024 * 1024,
  '4g': 4 * 1024 * 1024 * 1024,
};

function inferKindLabel(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot < 0) return 'Folder / Berkas';
  return name.slice(dot + 1).toUpperCase();
}

export interface CreateViewProps {
  active?: boolean;
  externalDroppedPaths?: string[];
  onConsumeExternalPaths?: () => void;
}

export function CreateView({
  active = true,
  externalDroppedPaths,
  onConsumeExternalPaths,
}: CreateViewProps) {
  const locale = useAppStore((s) => s.locale);
  const defaultPreset = useAppStore((s) => s.defaultPreset);
  const defaultThreads = useAppStore((s) => s.defaultThreads);
  const confirmDeleteOriginal = useAppStore((s) => s.confirmDeleteOriginal);
  const customPresets = useAppStore((s) => s.customPresets);
  const saveCustomPreset = useAppStore((s) => s.saveCustomPreset);
  const deleteCustomPreset = useAppStore((s) => s.deleteCustomPreset);
  const t = useT(locale);
  const pushToast = useToastStore((s) => s.push);
  const upsertEvent = useJobStore((s) => s.upsertEvent);
  const jobsMap = useJobStore((s) => s.jobs);

  const [sources, setSources] = useState<SourceQueueItem[]>([]);
  const [format, setFormat] = useState<ArchiveFormatKind>('sevenZ');
  const [preset, setPreset] = useState<PresetKey>(defaultPreset);
  const [level, setLevel] = useState(
    defaultPreset === 'fast' ? 2 : defaultPreset === 'maximum' ? 9 : 5
  );
  const [method, setMethod] = useState<CompressionMethod>(
    defaultPreset === 'balanced' ? 'auto' : 'zstd'
  );
  const [password, setPassword] = useState('');
  const [encryptNames, setEncryptNames] = useState(true);
  const [solidArchive, setSolidArchive] = useState(true);
  const [deleteOriginals, setDeleteOriginals] = useState(false);
  const [splitVolume, setSplitVolume] = useState<SplitChoice>('none');

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [presetNameDraft, setPresetNameDraft] = useState('');
  const [includePatterns, setIncludePatterns] = useState<string[]>([]);
  const [excludePatterns, setExcludePatterns] = useState<string[]>([]);
  const [ignoreHidden, setIgnoreHidden] = useState(true);
  const [threads, setThreads] = useState(defaultThreads);
  const [dictSizeMb, setDictSizeMb] = useState<'0' | '4' | '16' | '64'>('16');

  const [outputPath, setOutputPath] = useState('');
  const [outputEditedManually, setOutputEditedManually] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const [estimatedBytes, setEstimatedBytes] = useState<number>(0);
  const [estimating, setEstimating] = useState(false);

  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [donePath, setDonePath] = useState<string | null>(null);
  const [jobError, setJobError] = useState<ReturnType<typeof localizeError> | null>(null);

  const activeJob = activeJobId ? jobsMap[activeJobId] : undefined;
  const isRunning = activeJob?.status === 'running' || activeJob?.status === 'queued' || activeJob?.status === 'paused';

  const totalInputBytes = useMemo(
    () => sources.reduce((acc, s) => acc + s.sizeBytes, 0),
    [sources]
  );

  const enrichRealMetadata = useCallback((paths: string[]) => {
    if (!isTauriRuntime() || paths.length === 0) return;
    void inspectPathsMetadata(paths)
      .then((metas) => {
        if (metas.length === 0) return;
        const map = new Map(metas.map((m) => [m.path, m]));
        setSources((prev) =>
          prev.map((item) => {
            const m = map.get(item.path);
            return m
              ? { ...item, name: m.name, sizeBytes: m.sizeBytes, kindLabel: m.kindLabel }
              : item;
          })
        );
      })
      .catch(() => {
        // Ignore metadata lookup error silently
      });
  }, []);

  const addSourceItems = useCallback(
    (incoming: SourceQueueItem[]) => {
      if (incoming.length === 0) return;
      setValidationError(null);
      setDonePath(null);
      setJobError(null);
      setSources((prev) => {
        const existing = new Set(prev.map((p) => p.path));
        const merged = [...prev];
        for (const item of incoming) {
          if (!existing.has(item.path)) {
            existing.add(item.path);
            merged.push(item);
          }
        }
        if (!outputEditedManually && merged[0]) {
          setOutputPath(proposeOutputArchivePath(merged[0].path, format));
        }
        return merged;
      });
      enrichRealMetadata(incoming.map((i) => i.path));
    },
    [enrichRealMetadata, format, outputEditedManually]
  );

  // Handle native OS drag-drop paths forwarded from AppShell
  useEffect(() => {
    if (!externalDroppedPaths || externalDroppedPaths.length === 0) return;
    const mapped: SourceQueueItem[] = externalDroppedPaths.map((p, idx) => {
      const { name } = splitPathDirAndName(p);
      return {
        id: `src-${Date.now()}-${idx}`,
        path: p,
        name: name || p,
        sizeBytes: 1024 * 1024,
        kindLabel: inferKindLabel(name),
      };
    });
    addSourceItems(mapped);
    onConsumeExternalPaths?.();
  }, [externalDroppedPaths, addSourceItems, onConsumeExternalPaths]);

  // Auto-propose output path whenever sources or format change (unless user edited path manually)
  useEffect(() => {
    if (sources.length === 0) {
      if (!outputEditedManually) setOutputPath('');
      return;
    }
    const first = sources[0]!;
    if (!outputEditedManually) {
      setOutputPath(proposeOutputArchivePath(first.path, format));
    } else if (outputPath) {
      // Update extension cleanly when switching format
      const ext = formatExtension(format);
      const { dir, name } = splitPathDirAndName(outputPath);
      const dot = name.indexOf('.');
      const stem = dot > 0 ? name.slice(0, dot) : name;
      const sep = dir.includes('/') && !dir.includes('\\') ? '/' : '\\';
      setOutputPath(dir ? `${dir}${sep}${stem}.${ext}` : `${stem}.${ext}`);
    }
  }, [sources, format, outputEditedManually]);

  const handleFormatChange = useCallback(
    (nextFormat: ArchiveFormatKind) => {
      setFormat(nextFormat);
      if (sources.length === 0) return;
      if (!outputEditedManually) {
        setOutputPath(proposeOutputArchivePath(sources[0]!.path, nextFormat));
      } else if (outputPath) {
        const ext = formatExtension(nextFormat);
        const { dir, name } = splitPathDirAndName(outputPath);
        const dot = name.indexOf('.');
        const stem = dot > 0 ? name.slice(0, dot) : name;
        const sep = dir.includes('/') && !dir.includes('\\') ? '/' : '\\';
        setOutputPath(dir ? `${dir}${sep}${stem}.${ext}` : `${stem}.${ext}`);
      }
    },
    [outputEditedManually, outputPath, sources]
  );

  // Estimate output size (real Tauri sampling when running in Tauri, smart ratio in browser preview)
  useEffect(() => {
    if (sources.length === 0) {
      setEstimatedBytes(0);
      return;
    }
    if (!isTauriRuntime()) {
      const factor = level === 0 || format === 'tar' ? 1 : Math.max(0.28, 0.82 - level * 0.055);
      setEstimatedBytes(Math.round(totalInputBytes * factor));
      return;
    }
    let cancelled = false;
    setEstimating(true);
    const timer = window.setTimeout(() => {
      void estimateArchive({
        sources: sources.map((s) => s.path),
        format,
        level,
        includePatterns,
        excludePatterns,
        ignoreHidden,
      })
        .then((res) => {
          if (!cancelled) {
            setEstimatedBytes(res.estimatedOutputBytes);
            setEstimating(false);
          }
        })
        .catch(() => {
          if (!cancelled) setEstimating(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [sources, format, level, includePatterns, excludePatterns, ignoreHidden, totalInputBytes]);

  const applyPreset = (next: PresetKey) => {
    setPreset(next);
    if (next === 'store') {
      setLevel(0);
      setMethod('store');
    } else if (next === 'ultra_fast') {
      setLevel(1);
      setMethod('zstd');
    } else if (next === 'fast') {
      setLevel(2);
      setMethod('zstd');
    } else if (next === 'balanced') {
      setLevel(5);
      setMethod('auto');
    } else if (next === 'maximum') {
      setLevel(9);
      setMethod('zstd');
    } else if (next === 'ultra') {
      setLevel(9);
      setMethod('auto');
    } else if (next.startsWith('custom:')) {
      const id = next.slice('custom:'.length);
      const found = customPresets.find((p) => p.id === id);
      if (found) {
        setFormat(found.format as ArchiveFormatKind);
        setLevel(found.level);
        setMethod(found.method as CompressionMethod);
        setSolidArchive(found.solidArchive);
        setThreads(found.threads);
      }
    }
  };

  // [OPTIMASI-15] Save current compression configuration as a persistent named preset
  const handleSaveCustomPreset = () => {
    const cleanName = presetNameDraft.trim();
    if (!cleanName) {
      pushToast({
        tone: 'warning',
        title: locale === 'en' ? 'Preset name required' : 'Nama preset wajib diisi',
      });
      return;
    }
    const saved = saveCustomPreset({
      name: cleanName,
      format,
      level,
      method,
      solidArchive,
      threads,
    });
    setPreset(`custom:${saved.id}`);
    setPresetNameDraft('');
    pushToast({
      tone: 'success',
      title: locale === 'en' ? 'Custom preset saved' : 'Preset custom tersimpan',
      description: saved.name,
    });
  };

  const handleDeleteCustomPreset = () => {
    if (!preset.startsWith('custom:')) return;
    const id = preset.slice('custom:'.length);
    deleteCustomPreset(id);
    applyPreset('balanced');
    pushToast({
      tone: 'warning',
      title: locale === 'en' ? 'Custom preset deleted' : 'Preset custom dihapus',
    });
  };

  const handlePickFiles = async () => {
    const picked = await pickFilesDialog({ multiple: true, directory: false, title: t.create.pickFiles });
    if (picked.length > 0) {
      addSourceItems(
        picked.map((p, i) => {
          const { name } = splitPathDirAndName(p);
          return {
            id: `pick-${Date.now()}-${i}`,
            path: p,
            name: name || p,
            sizeBytes: 1024 * 1024,
            kindLabel: inferKindLabel(name),
          };
        })
      );
    }
  };

  const handlePickFolder = async () => {
    const picked = await pickFilesDialog({ multiple: true, directory: true, title: t.create.pickFolder });
    if (picked.length > 0) {
      addSourceItems(
        picked.map((p, i) => {
          const { name } = splitPathDirAndName(p);
          return {
            id: `dir-${Date.now()}-${i}`,
            path: p,
            name: name || p,
            sizeBytes: 1024 * 1024,
            kindLabel: 'Folder',
          };
        })
      );
    }
  };

  const moveItem = (index: number, delta: -1 | 1) => {
    setSources((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      if (item) copy.splice(target, 0, item);
      return copy;
    });
  };

  const removeItem = (id: string) => {
    setSources((prev) => prev.filter((item) => item.id !== id));
  };

  const executeCompression = async () => {
    setJobError(null);
    setDonePath(null);
    const targetPath =
      outputPath.trim() || proposeOutputArchivePath(sources[0]!.path, format);

    if (!isTauriRuntime()) {
      // Browser/Playwright simulation of JobManager progress channel
      const simId = `sim-create-${Date.now()}`;
      setActiveJobId(simId);
      upsertEvent({
        jobId: simId,
        kind: 'create',
        title: splitPathDirAndName(targetPath).name,
        status: 'running',
        percent: 38,
        processedBytes: Math.round(totalInputBytes * 0.38),
        totalBytes: totalInputBytes,
        speedBytesPerSec: 48 * 1024 * 1024,
        etaSeconds: 2,
        currentFile: sources[0]?.name ?? null,
        outputPath: null,
        error: null,
      });
      window.setTimeout(() => {
        upsertEvent({
          jobId: simId,
          kind: 'create',
          title: splitPathDirAndName(targetPath).name,
          status: 'completed',
          percent: 100,
          processedBytes: totalInputBytes,
          totalBytes: totalInputBytes,
          speedBytesPerSec: 64 * 1024 * 1024,
          etaSeconds: 0,
          currentFile: null,
          outputPath: targetPath,
          error: null,
        });
        setDonePath(targetPath);
        pushToast({
          tone: 'success',
          title: t.create.doneTitle,
          description: splitPathDirAndName(targetPath).name,
        });
      }, 220);
      return;
    }

    try {
      const id = await createArchiveJob(
        {
          sources: sources.map((s) => s.path),
          outputPath: targetPath,
          format,
          level,
          method,
          threads,
          includePatterns,
          excludePatterns,
          ignoreHidden,
          deleteSourceAfter: deleteOriginals,
          password: password || null,
          encryptFilenames: encryptNames,
          solidArchive,
          dictionarySizeMb: Number.parseInt(dictSizeMb, 10) || 0,
          splitVolumeBytes: SPLIT_BYTES[splitVolume],
        },
        (ev) => {
          upsertEvent(ev);
          if (ev.status === 'completed') {
            setDonePath(ev.outputPath ?? targetPath);
            pushToast({
              tone: 'success',
              title: t.create.doneTitle,
              description: splitPathDirAndName(ev.outputPath ?? targetPath).name,
            });
          } else if (ev.status === 'failed' && ev.error) {
            const loc = localizeError(ev.error, locale);
            setJobError(loc);
            pushToast({ tone: 'danger', title: loc.title, description: loc.description });
          }
        }
      );
      setActiveJobId(id);
    } catch (err) {
      const loc = localizeError(err, locale);
      setJobError(loc);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  const handleStartClick = useCallback(() => {
    if (sources.length === 0) {
      setValidationError(t.create.noFilesError);
      return;
    }
    setValidationError(null);
    if (deleteOriginals && confirmDeleteOriginal) {
      setConfirmDeleteOpen(true);
      return;
    }
    void executeCompression();
  }, [sources.length, t.create.noFilesError, deleteOriginals, confirmDeleteOriginal, executeCompression]);

  const supportsEncryption = format === 'zip' || format === 'sevenZ';
  const isSevenZ = format === 'sevenZ';

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !isRunning && !donePath) {
        e.preventDefault();
        handleStartClick();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, handleStartClick, isRunning, donePath]);

  const levelLabel =
    level === 0
      ? 'Store'
      : level <= 3
        ? 'Cepat'
        : level <= 6
          ? 'Seimbang'
          : level <= 8
            ? 'Maksimal'
            : 'Ultra';

  const savingsPct =
    totalInputBytes > 0 && estimatedBytes > 0
      ? Math.max(0, Math.round((1 - estimatedBytes / totalInputBytes) * 100))
      : 0;

  const primaryFormatValue: PrimaryFormat =
    format === 'sevenZ' ||
    format === 'zip' ||
    format === 'rar' ||
    format === 'tarZst' ||
    format === 'tarGz'
      ? format
      : 'sevenZ';

  return (
    <Stack gap="16px" flex={1} style={{ minHeight: 0 }} data-testid="create-view">
      <Stack gap="4px">
        <Text as="h1" variant="h1">
          {t.create.title}
        </Text>
        <Text tone="muted">{t.create.subtitle}</Text>
      </Stack>

      {jobError ? (
        <Banner
          tone="danger"
          title={jobError.title}
          description={`${jobError.description} ${jobError.suggestion}`}
          onDismiss={() => setJobError(null)}
        />
      ) : null}

      <Box className="ap-create-split">
        {/* Left panel: DropZone & file queue (7 cols matching AarchivePeak-Redesign) */}
        <Box
          className="ap-card"
          style={{
            padding: '20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            minWidth: 0,
            minHeight: 0,
            overflow: 'hidden',
          }}
        >
          <DropZone
            label={t.create.dropLabel}
            hint={t.create.dropHint}
            actionLabel={t.create.pickFiles}
            data-testid="create-dropzone"
            onActivate={() => void handlePickFiles()}
            onFilesDropped={(files) =>
              addSourceItems(
                files.map((f, idx) => ({
                  id: `drop-${Date.now()}-${idx}`,
                  path: f.name,
                  name: f.name,
                  sizeBytes: Math.max(f.size, 1),
                  kindLabel: inferKindLabel(f.name),
                }))
              )
            }
          />

          <Stack direction="row" align="center" justify="space-between" gap="12px">
            <Stack direction="row" align="center" gap="12px">
              <Text variant="mono" tone={validationError ? 'danger' : 'muted'}>
                {validationError ?? `${sources.length} item · ${formatBytes(totalInputBytes, locale)}`}
              </Text>
              {sources.length > 0 ? (
                <Button
                  size="sm"
                  variant="ghost"
                  icon="trash"
                  onClick={() => setSources([])}
                  data-testid="create-clear-btn"
                >
                  {locale === 'en' ? 'Clear all' : 'Hapus semua'}
                </Button>
              ) : null}
            </Stack>
            <Button
              size="sm"
              variant="secondary"
              icon="folder-plus"
              onClick={() => void handlePickFolder()}
            >
              {t.create.pickFolder}
            </Button>
          </Stack>

          <ScrollArea style={{ flex: 1 }}>
            {sources.length === 0 ? (
              <EmptyState
                icon="archive"
                surface="quiet"
                title={t.create.emptyTitle}
                description={t.create.emptyDesc}
                chips={['7Z', 'ZIP', 'RAR', 'TAR.ZST', 'TAR.GZ', 'ISO']}
                data-testid="create-empty-state"
              />
            ) : (
              <Stack gap="6px" style={{ paddingRight: '10px' }}>
                {sources.map((item, idx) => (
                  <Box
                    key={item.id}
                    className="ap-file-row"
                    data-testid={`create-file-row-${idx}`}
                  >
                    <Box className="ap-file-icon" aria-hidden="true">
                      <Icon name={item.kindLabel === 'Folder' ? 'folder' : 'archive'} size={18} />
                    </Box>
                    <Stack flex={1} gap="2px" style={{ minWidth: 0 }}>
                      <Text weight="semibold" truncate>
                        {item.name}
                      </Text>
                      <Text variant="caption" tone="muted" truncate className="ap-num">
                        {item.kindLabel} · {formatBytes(item.sizeBytes, locale)}
                      </Text>
                    </Stack>
                    {sources.length > 1 ? (
                      <IconButton
                        icon="chevron-up"
                        label={`Naikkan ${item.name}`}
                        size="sm"
                        disabled={idx === 0}
                        data-testid={`create-file-up-${idx}`}
                        onClick={() => moveItem(idx, -1)}
                      />
                    ) : null}
                    <IconButton
                      icon="close"
                      label={`Hapus ${item.name}`}
                      size="sm"
                      variant="danger"
                      data-testid={`create-file-remove-${idx}`}
                      onClick={() => removeItem(item.id)}
                    />
                  </Box>
                ))}
              </Stack>
            )}
          </ScrollArea>
        </Box>

        {/* Right panel: Settings card (5 cols matching AarchivePeak-Redesign) */}
        <Box
          className="ap-card"
          style={{
            padding: '16px 18px',
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            overflow: 'hidden',
          }}
        >
          <ScrollArea style={{ flex: 1, marginRight: '-12px', paddingRight: '20px' }}>
            <Stack gap="12px" style={{ paddingBottom: '4px' }}>
              <Stack direction="row" align="center" gap="8px">
                <Icon name="settings" size={16} style={{ color: 'var(--accent)' }} />
                <Text variant="title">
                  {t.create.settingsTitle}
                </Text>
              </Stack>

              <Stack gap="6px">
                <Stack direction="row" align="center" gap="6px">
                  <Icon name="archive" size={14} style={{ color: 'var(--text-muted)' }} />
                  <Text variant="caption" tone="muted">
                    {t.create.formatLabel}
                  </Text>
                </Stack>
                <SegmentedControl
                  value={primaryFormatValue}
                  onChange={(v) => handleFormatChange(v)}
                  className="ap-format-segmented"
                  data-testid="create-format"
                  options={[
                    { value: 'sevenZ', label: '7z' },
                    { value: 'zip', label: 'ZIP' },
                    { value: 'rar', label: 'RAR' },
                    { value: 'tarZst', label: 'TAR.ZST' },
                    { value: 'tarGz', label: 'TAR.GZ' },
                  ]}
                />
              </Stack>

              <Slider
                label={t.create.levelLabel}
                labelIcon="speed"
                valueLabel={levelLabel}
                ticks={locale === 'en' ? ['Fast', 'Balanced', 'Max'] : ['Cepat', 'Seimbang', 'Maksimal']}
                value={level}
                min={0}
                max={9}
                step={1}
                onChange={(v) => {
                  setLevel(v);
                  setPreset('custom');
                }}
                data-testid="create-level-slider"
              />

              <PasswordField
                label={t.create.passwordLabel}
                labelIcon="lock"
                value={password}
                onChange={setPassword}
                disabled={!supportsEncryption}
                data-testid="create-password"
              />

              <Switch
                checked={isSevenZ ? encryptNames : false}
                disabled={!isSevenZ}
                onChange={setEncryptNames}
                icon="lock"
                label={t.create.encryptNamesLabel}
                data-testid="create-encrypt-names"
              />

              <Switch
                checked={isSevenZ ? solidArchive : false}
                disabled={!isSevenZ}
                onChange={setSolidArchive}
                icon="layers"
                label={t.create.solidLabel}
                data-testid="create-solid"
              />

              <Switch
                checked={deleteOriginals}
                onChange={setDeleteOriginals}
                icon="trash"
                label={t.create.deleteOriginalsLabel}
                data-testid="create-delete-originals"
              />

              <Select
                label={t.create.splitLabel}
                value={splitVolume}
                onChange={setSplitVolume}
                data-testid="create-split"
                options={[
                  { value: 'none', label: 'Tidak dibagi' },
                  { value: '10m', label: '10 MB' },
                  { value: '100m', label: '100 MB' },
                  { value: '700m', label: '700 MB (CD)' },
                  { value: '4g', label: '4 GB (FAT32)' },
                ]}
              />

              {/* Collapsible Advanced Section */}
              <Box
                role="button"
                tabIndex={0}
                aria-expanded={advancedOpen}
                data-testid="create-advanced-toggle"
                className="ap-advanced-toggle"
                onClick={() => setAdvancedOpen((v) => !v)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setAdvancedOpen((v) => !v);
                  }
                }}
              >
                <Stack direction="row" align="center" gap="8px">
                  <Icon name="settings" size={15} style={{ color: 'var(--text-muted)' }} />
                  <Text variant="caption" weight="medium" style={{ color: 'inherit' }}>
                    {t.create.advancedToggle}
                  </Text>
                </Stack>
                <Stack direction="row" align="center" gap="8px">
                  <Text variant="mono" tone="muted">
                    {locale === 'en' ? 'Threads, filters' : 'Thread, pengecualian'}
                  </Text>
                  <Icon
                    name="chevron-down"
                    size={15}
                    className="ap-advanced-chevron"
                    data-open={advancedOpen ? 'true' : 'false'}
                  />
                </Stack>
              </Box>

              {advancedOpen ? (
                <Box className="ap-advanced-panel" data-testid="create-advanced-panel">
                  <Select
                    label={t.create.presetLabel}
                    value={preset}
                    onChange={applyPreset}
                    data-testid="create-preset-select"
                    options={[
                      { value: 'store', label: locale === 'en' ? 'Store (No Compression)' : 'Store (Tanpa Kompresi)' },
                      { value: 'ultra_fast', label: locale === 'en' ? 'Ultra Fast (Zstd L1)' : 'Ultra Cepat (Zstd L1)' },
                      { value: 'fast', label: locale === 'en' ? 'Fast' : 'Cepat' },
                      { value: 'balanced', label: locale === 'en' ? 'Balanced (Default)' : 'Seimbang (Default)' },
                      { value: 'maximum', label: locale === 'en' ? 'Maximum' : 'Maksimal' },
                      { value: 'ultra', label: locale === 'en' ? 'Ultra (Max Ratio)' : 'Ultra (Rasio Maksimal)' },
                      { value: 'custom', label: 'Custom' },
                      ...customPresets.map((p) => ({
                        value: `custom:${p.id}`,
                        label: p.name,
                      })),
                    ]}
                  />
                  <Stack direction="row" gap="8px" align="flex-end">
                    <Box style={{ flex: 1 }}>
                      <TextField
                        label={locale === 'en' ? 'Save Custom Preset' : 'Simpan Preset Custom'}
                        value={presetNameDraft}
                        onChange={setPresetNameDraft}
                        placeholder={locale === 'en' ? 'Preset name' : 'Nama preset'}
                        data-testid="create-preset-name-input"
                      />
                    </Box>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={handleSaveCustomPreset}
                      data-testid="create-preset-save-btn"
                    >
                      {locale === 'en' ? 'Save' : 'Simpan'}
                    </Button>
                    {preset.startsWith('custom:') ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={handleDeleteCustomPreset}
                        data-testid="create-preset-delete-btn"
                      >
                        {locale === 'en' ? 'Delete' : 'Hapus'}
                      </Button>
                    ) : null}
                  </Stack>
                  <Select
                    label="Format tambahan"
                    value={format}
                    onChange={handleFormatChange}
                    options={[
                      { value: 'sevenZ', label: '7z (LZMA2)' },
                      { value: 'zip', label: 'ZIP' },
                      { value: 'rar', label: 'RAR (RAR5)' },
                      { value: 'tar', label: 'TAR' },
                      { value: 'tarGz', label: 'TAR.GZ' },
                      { value: 'tarBz2', label: 'TAR.BZ2' },
                      { value: 'tarXz', label: 'TAR.XZ' },
                      { value: 'tarZst', label: 'TAR.ZST' },
                      { value: 'iso', label: 'ISO (ISO 9660 + Joliet)' },
                      { value: 'gz', label: 'GZ (Berkas tunggal)' },
                      { value: 'zst', label: 'ZST (Berkas tunggal)' },
                      { value: 'lz4', label: 'LZ4 (Berkas tunggal)' },
                    ]}
                  />
                  <Select
                    label="Ukuran dictionary (7z)"
                    value={dictSizeMb}
                    disabled={!isSevenZ}
                    onChange={setDictSizeMb}
                    data-testid="create-dict-size"
                    options={[
                      { value: '0', label: 'Otomatis' },
                      { value: '4', label: '4 MB' },
                      { value: '16', label: '16 MB (Seimbang)' },
                      { value: '64', label: '64 MB (Maksimal)' },
                    ]}
                  />
                  <NumberField
                    label={t.create.threadsLabel}
                    value={threads}
                    min={0}
                    max={64}
                    onChange={setThreads}
                  />
                  <TagInput
                    label={t.create.excludeLabel}
                    tags={excludePatterns}
                    onChange={setExcludePatterns}
                  />
                  <TagInput
                    label={t.create.includeLabel}
                    tags={includePatterns}
                    onChange={setIncludePatterns}
                  />
                  <Switch
                    checked={ignoreHidden}
                    onChange={setIgnoreHidden}
                    label={t.create.ignoreHiddenLabel}
                  />
                </Box>
              ) : null}
            </Stack>
          </ScrollArea>
        </Box>
      </Box>

      {/* Bottom Action Bar (matches Main.dc.html .ft) */}
      <Box className="ap-footer-card">
        {isRunning && activeJob ? (
          <Stack gap="8px" flex={1}>
            <Stack direction="row" align="center" justify="space-between">
              <Stack direction="row" align="center" gap="8px">
                <Badge tone={activeJob.status === 'paused' ? 'paused' : 'running'}>
                  {activeJob.status === 'paused' ? 'Dijeda' : 'Mengompres'}
                </Badge>
                <Text truncate>{activeJob.currentFile ?? activeJob.title}</Text>
              </Stack>
              <Text variant="caption" tone="muted" className="ap-num">
                {Math.round(activeJob.percent)}% · {formatSpeed(activeJob.speedBytesPerSec, locale)} · ETA{' '}
                {formatEta(activeJob.etaSeconds)}
              </Text>
            </Stack>
            <ProgressBar value={activeJob.percent} />
          </Stack>
        ) : donePath ? (
          <Stack
            direction="row"
            align="center"
            justify="space-between"
            flex={1}
            gap="12px"
            data-testid="create-done-actions"
          >
            <Stack direction="row" align="center" gap="10px" style={{ minWidth: 0 }}>
              <Badge tone="success">Selesai</Badge>
              <Text truncate>{donePath}</Text>
            </Stack>
            <Stack direction="row" gap="8px">
              <Button
                size="sm"
                icon="folder"
                data-testid="create-open-folder"
                onClick={() => {
                  if (isTauriRuntime()) {
                    void revealInExplorer(donePath);
                  }
                  pushToast({
                    tone: 'info',
                    title: t.create.openFolder,
                    description: splitPathDirAndName(donePath).dir || donePath,
                  });
                }}
              >
                {t.create.openFolder}
              </Button>
              <Button
                size="sm"
                icon="copy"
                data-testid="create-copy-path"
                onClick={() => {
                  void copyTextToClipboard(donePath);
                  pushToast({ tone: 'success', title: t.create.copyPath, description: donePath });
                }}
              >
                {t.create.copyPath}
              </Button>
              <Button
                size="sm"
                variant="primary"
                data-testid="create-again-btn"
                onClick={() => {
                  setDonePath(null);
                  setSources([]);
                  setOutputEditedManually(false);
                }}
              >
                {t.create.createAnother}
              </Button>
            </Stack>
          </Stack>
        ) : (
          <>
            <Box style={{ flex: 1, minWidth: 0 }}>
              <PathField
                value={outputPath}
                onChange={(next) => {
                  setOutputEditedManually(true);
                  setOutputPath(next);
                }}
                placeholder={`${t.create.saveToLabel}: D:\\Arsip\\proyek.${formatExtension(format)}`}
                onBrowse={() => {
                  void pickSaveArchiveDialog(outputPath).then((chosen) => {
                    if (chosen) {
                      setOutputEditedManually(true);
                      setOutputPath(chosen);
                    }
                  });
                }}
                data-testid="create-output-path"
              />
            </Box>
            <Stack style={{ textAlign: 'right', flex: 'none' }}>
              <Text variant="mono" weight="medium">
                {estimating
                  ? t.create.estimating
                  : sources.length > 0
                    ? `≈ ${formatBytes(estimatedBytes, locale)}`
                    : '—'}
              </Text>
              <Text variant="mono" tone={sources.length > 0 ? 'success' : 'muted'}>
                {sources.length > 0
                  ? `${t.create.fromTotal} ${formatBytes(totalInputBytes, locale)} · ${t.create.savings} ${savingsPct}%`
                  : t.create.noFilesError}
              </Text>
            </Stack>
            <Button
              size="lg"
              variant="primary"
              icon="compress"
              shortcut="Ctrl+Enter"
              onClick={handleStartClick}
              data-testid="create-start-btn"
            >
              {t.create.startButton}
            </Button>
          </>
        )}

        {isRunning && activeJob ? (
          <Stack direction="row" gap="6px">
            <IconButton
              icon={activeJob.status === 'paused' ? 'play' : 'pause'}
              label={activeJob.status === 'paused' ? 'Lanjutkan' : 'Jeda'}
              onClick={() =>
                void (activeJob.status === 'paused'
                  ? resumeJob(activeJob.jobId)
                  : pauseJob(activeJob.jobId))
              }
            />
            <IconButton
              icon="close"
              variant="danger"
              label="Batalkan"
              onClick={() => void cancelJob(activeJob.jobId)}
            />
          </Stack>
        ) : null}
      </Box>

      <Divider style={{ display: 'none' }} />

      <ConfirmDialog
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={() => void executeCompression()}
        title={t.create.confirmDeleteTitle}
        description={t.create.confirmDeleteDesc}
        confirmLabel={t.create.confirmDeleteAction}
        cancelLabel={t.create.cancel}
        destructive
        data-testid="create-delete-confirm"
      />
    </Stack>
  );
}
