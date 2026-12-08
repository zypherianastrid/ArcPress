import { useCallback, useEffect, useState } from 'react';
import {
  Badge,
  Banner,
  Box,
  Button,
  DropZone,
  EmptyState,
  Icon,
  IconButton,
  Modal,
  NumberField,
  PasswordField,
  PathField,
  ProgressBar,
  ScrollArea,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
  useToastStore,
} from '@/ui';
import {
  cancelJob,
  extractArchiveJob,
  extractArchiveJobAndWait,
  listArchive,
  pauseJob,
  resumeJob,
  type ArchiveEntryInfo,
  type ConflictPolicy,
} from '@/ipc/archive';
import { copyTextToClipboard, pickFilesDialog } from '@/ipc/dialog';
import { revealInExplorer } from '@/ipc/system';
import { localizeError } from '@/i18n/errors';
import { useT } from '@/i18n/strings';
import { useAppStore } from '@/stores/useAppStore';
import { useJobStore } from '@/stores/useJobStore';
import { isTauriRuntime } from '@/utils/env';
import {
  ARCHIVE_PICKER_EXTENSIONS,
  formatBytes,
  formatEta,
  formatSpeed,
  proposeExtractFolder,
  splitPathDirAndName,
} from '@/utils/format';

type ExtractMode = 'smart' | 'archiveFolder' | 'here' | 'custom';

export interface ExtractViewProps {
  active?: boolean;
  externalArchivePath?: string | null;
  externalArchivePaths?: string[];
  externalExtractMode?: 'smart' | 'here' | 'archiveFolder';
  onConsumeExternalArchive?: () => void;
  onOpenInBrowse?: (archivePath: string) => void;
}

export function ExtractView({
  active = true,
  externalArchivePath,
  externalArchivePaths,
  externalExtractMode,
  onConsumeExternalArchive,
  onOpenInBrowse,
}: ExtractViewProps) {
  const locale = useAppStore((s) => s.locale);
  const defaultExtractDir = useAppStore((s) => s.defaultExtractDir);
  const defaultConflictPolicy = useAppStore((s) => s.defaultConflictPolicy);
  const eliminateDupRootDefault = useAppStore((s) => s.eliminateDupRoot);
  const preserveZoneIdDefault = useAppStore((s) => s.preserveZoneId);
  const openFolderAfterExtractDefault = useAppStore((s) => s.openFolderAfterExtract);
  const t = useT(locale);
  const pushToast = useToastStore((s) => s.push);
  const upsertEvent = useJobStore((s) => s.upsertEvent);
  const jobsMap = useJobStore((s) => s.jobs);

  const [batchArchives, setBatchArchives] = useState<string[]>([]);
  const [batchStatus, setBatchStatus] = useState<Record<string, 'queued' | 'running' | 'done' | 'failed'>>({});
  const [archivePath, setArchivePath] = useState('');
  const [archiveSize, setArchiveSize] = useState(0);
  const [entriesPreview, setEntriesPreview] = useState<ArchiveEntryInfo[]>([]);
  const [mode, setMode] = useState<ExtractMode>(
    defaultExtractDir ? 'custom' : 'archiveFolder'
  );
  const [customDir, setCustomDir] = useState(defaultExtractDir);
  const [destDir, setDestDir] = useState('');

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [conflictPolicy, setConflictPolicy] = useState<ConflictPolicy>(defaultConflictPolicy);
  const [preserveTimestamps, setPreserveTimestamps] = useState(true);
  const [eliminateDupRoot, setEliminateDupRoot] = useState(eliminateDupRootDefault);
  const [preserveZoneId, setPreserveZoneId] = useState(preserveZoneIdDefault);
  const [openFolderAfter, setOpenFolderAfter] = useState(openFolderAfterExtractDefault);
  const [maxRatio, setMaxRatio] = useState(100);

  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [doneDir, setDoneDir] = useState<string | null>(null);
  const [jobError, setJobError] = useState<ReturnType<typeof localizeError> | null>(null);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [passwordError, setPasswordError] = useState<string | undefined>(undefined);

  const activeJob = activeJobId ? jobsMap[activeJobId] : undefined;
  const isRunning =
    activeJob?.status === 'running' ||
    activeJob?.status === 'queued' ||
    activeJob?.status === 'paused';

  const loadArchive = useCallback(
    async (path: string, sizeHint = 0) => {
      setArchivePath(path);
      setArchiveSize(sizeHint);
      setDoneDir(null);
      setJobError(null);
      setDestDir(proposeExtractFolder(path, mode === 'smart' ? 'here' : mode, customDir));

      if (!isTauriRuntime()) {
        if (path.toLowerCase().includes('installer')) {
          setEntriesPreview([
            {
              path: 'setup-assistant.exe',
              name: 'setup-assistant.exe',
              isDir: false,
              size: 4096,
              compressedSize: 2048,
              ratioPercent: 50,
              modifiedTimestamp: null,
              crc32: null,
              encrypted: false,
              method: 'Deflated',
            },
          ]);
        } else {
          setEntriesPreview([]);
        }
        return;
      }

      try {
        const list = await listArchive(path);
        setEntriesPreview(list);
      } catch (err) {
        if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'WRONG_PASSWORD') {
          setPasswordError(undefined);
          setPasswordModalOpen(true);
          return;
        }
        const loc = localizeError(err, locale);
        setJobError(loc);
      }
    },
    [mode, customDir, locale]
  );

  const loadBatchArchives = useCallback(
    async (paths: string[], sizes?: number[]) => {
      const unique = Array.from(new Set(paths.filter(Boolean)));
      if (unique.length === 0) return;
      if (unique.length === 1) {
        setBatchArchives([]);
        setBatchStatus({});
        await loadArchive(unique[0]!, sizes?.[0] ?? 0);
        return;
      }
      setBatchArchives(unique);
      setBatchStatus(Object.fromEntries(unique.map((p) => [p, 'queued'] as const)));
      setArchivePath(unique[0]!);
      setArchiveSize(sizes?.reduce((a, b) => a + b, 0) ?? 0);
      setEntriesPreview([]);
      setDoneDir(null);
      setJobError(null);
      setDestDir(
        mode === 'custom' && customDir
          ? customDir
          : proposeExtractFolder(unique[0]!, 'here', customDir)
      );
    },
    [loadArchive, mode, customDir]
  );

  useEffect(() => {
    if (externalArchivePaths && externalArchivePaths.length > 1) {
      if (externalExtractMode) {
        setMode(externalExtractMode);
      }
      void loadBatchArchives(externalArchivePaths);
      onConsumeExternalArchive?.();
    } else if (externalArchivePath) {
      if (externalExtractMode) {
        setMode(externalExtractMode);
      }
      setBatchArchives([]);
      setBatchStatus({});
      void loadArchive(externalArchivePath);
      onConsumeExternalArchive?.();
    }
  }, [
    externalArchivePath,
    externalArchivePaths,
    externalExtractMode,
    loadArchive,
    loadBatchArchives,
    onConsumeExternalArchive,
  ]);

  useEffect(() => {
    if (archivePath) {
      setDestDir(proposeExtractFolder(archivePath, mode === 'smart' ? 'here' : mode, customDir));
    }
  }, [archivePath, mode, customDir]);

  const handlePickArchive = async () => {
    const picked = await pickFilesDialog({
      multiple: true,
      directory: false,
      title: t.extract.pickArchive,
      filters: [
        {
          name: 'Archives',
          extensions: ARCHIVE_PICKER_EXTENSIONS,
        },
      ],
    });
    if (picked.length > 0) {
      await loadBatchArchives(picked);
    }
  };

  const handlePickDestFolder = async () => {
    const picked = await pickFilesDialog({
      multiple: false,
      directory: true,
      title: t.extract.destinationLabel,
    });
    if (picked[0]) {
      setMode('custom');
      setCustomDir(picked[0]);
      setDestDir(picked[0]);
    }
  };

  const handleStartExtract = async (overridePassword?: string) => {
    if (!archivePath) return;
    setJobError(null);
    setDoneDir(null);

    if (batchArchives.length > 1) {
      let lastDir = destDir.trim() || proposeExtractFolder(batchArchives[0]!, 'here', customDir);
      let completedCount = 0;

      for (const itemPath of batchArchives) {
        const perTargetDir =
          mode === 'custom' && (destDir.trim() || customDir.trim())
            ? `${(destDir.trim() || customDir.trim()).replace(/[\\/]+$/, '')}\\${splitPathDirAndName(itemPath).name.replace(/\.[^.]+$/, '')}`
            : proposeExtractFolder(itemPath, mode === 'smart' ? 'here' : mode, customDir);
        lastDir = perTargetDir;
        setBatchStatus((prev) => ({ ...prev, [itemPath]: 'running' }));

        if (!isTauriRuntime()) {
          const simId = `sim-batch-extract-${Date.now()}-${completedCount}`;
          upsertEvent({
            jobId: simId,
            kind: 'extract',
            title: splitPathDirAndName(itemPath).name,
            status: 'completed',
            percent: 100,
            processedBytes: 2048,
            totalBytes: 2048,
            speedBytesPerSec: 128 * 1024 * 1024,
            etaSeconds: 0,
            currentFile: null,
            outputPath: perTargetDir,
            error: null,
          });
          setBatchStatus((prev) => ({ ...prev, [itemPath]: 'done' }));
          completedCount += 1;
          continue;
        }

        try {
          const { terminalEvent } = await extractArchiveJobAndWait(
            {
              archivePath: itemPath,
              outputDir: perTargetDir,
              selectedEntries: null,
              conflictPolicy,
              preserveTimestamps,
              limits: {
                maxEntries: 100_000,
                maxTotalUncompressedBytes: 16 * 1024 * 1024 * 1024,
                maxCompressionRatio: maxRatio,
              },
              password: (overridePassword ?? passwordInput) || null,
              smartExtract: mode === 'smart',
              eliminateDupRoot,
              preserveZoneId,
            },
            (ev) => {
              upsertEvent(ev);
              if (ev.status === 'completed') {
                setBatchStatus((prev) => ({ ...prev, [itemPath]: 'done' }));
                if (ev.outputPath) {
                  lastDir = ev.outputPath;
                }
              } else if (ev.status === 'failed' || ev.status === 'cancelled') {
                setBatchStatus((prev) => ({ ...prev, [itemPath]: 'failed' }));
              }
            },
            (jobId) => {
              setActiveJobId(jobId);
            }
          );
          if (terminalEvent.status === 'completed') {
            completedCount += 1;
          } else if (terminalEvent.status === 'failed' && terminalEvent.error) {
            const loc = localizeError(terminalEvent.error, locale);
            setJobError(loc);
          } else if (terminalEvent.status === 'cancelled') {
            break;
          }
        } catch (err) {
          setBatchStatus((prev) => ({ ...prev, [itemPath]: 'failed' }));
          const loc = localizeError(err, locale);
          setJobError(loc);
        }
      }

      setActiveJobId(null);
      if (completedCount > 0) {
        setDoneDir(lastDir);
        if (openFolderAfter) {
          void revealInExplorer(lastDir);
        }
        pushToast({
          tone: 'success',
          title: t.extract.doneTitle,
          description: `${completedCount}/${batchArchives.length} arsip`,
        });
      }
      return;
    }

    const targetDir =
      destDir.trim() ||
      proposeExtractFolder(archivePath, mode === 'smart' ? 'here' : mode, customDir);
    const activePw = overridePassword ?? passwordInput;

    if (!isTauriRuntime()) {
      if (archivePath.toLowerCase().includes('encrypted') && !activePw) {
        setPasswordError(undefined);
        setPasswordModalOpen(true);
        return;
      }
      setPasswordInput('');
      const simId = `sim-extract-${Date.now()}`;
      setActiveJobId(simId);
      upsertEvent({
        jobId: simId,
        kind: 'extract',
        title: splitPathDirAndName(archivePath).name,
        status: 'running',
        percent: 45,
        processedBytes: Math.max(archiveSize, 1024),
        totalBytes: Math.max(archiveSize * 2, 2048),
        speedBytesPerSec: 112 * 1024 * 1024,
        etaSeconds: 1,
        currentFile: 'assets/logo-primer.svg',
        outputPath: null,
        error: null,
      });
      window.setTimeout(() => {
        upsertEvent({
          jobId: simId,
          kind: 'extract',
          title: splitPathDirAndName(archivePath).name,
          status: 'completed',
          percent: 100,
          processedBytes: Math.max(archiveSize * 2, 2048),
          totalBytes: Math.max(archiveSize * 2, 2048),
          speedBytesPerSec: 120 * 1024 * 1024,
          etaSeconds: 0,
          currentFile: null,
          outputPath: targetDir,
          error: null,
        });
        setDoneDir(targetDir);
        pushToast({
          tone: 'success',
          title: t.extract.doneTitle,
          description: targetDir,
        });
      }, 200);
      return;
    }

    try {
      const id = await extractArchiveJob(
        {
          archivePath,
          outputDir: targetDir,
          selectedEntries: null,
          conflictPolicy,
          preserveTimestamps,
          limits: {
            maxEntries: 100_000,
            maxTotalUncompressedBytes: 16 * 1024 * 1024 * 1024,
            maxCompressionRatio: maxRatio,
          },
          password: activePw || null,
          smartExtract: mode === 'smart',
          eliminateDupRoot,
          preserveZoneId,
        },
        (ev) => {
          upsertEvent(ev);
          if (ev.status === 'completed') {
            setPasswordInput('');
            const finalDir = ev.outputPath ?? targetDir;
            setDoneDir(finalDir);
            if (activePw && entriesPreview.length === 0) {
              void listArchive(archivePath, undefined, activePw)
                .then(setEntriesPreview)
                .catch(() => {});
            }
            if (openFolderAfter) {
              void revealInExplorer(finalDir);
            }
            pushToast({
              tone: 'success',
              title: t.extract.doneTitle,
              description: finalDir,
            });
          } else if (ev.status === 'failed' && ev.error) {
            if (ev.error.code === 'WRONG_PASSWORD') {
              const loc = localizeError(ev.error, locale);
              setPasswordError(activePw ? loc.description : undefined);
              setPasswordModalOpen(true);
              return;
            }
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

  useEffect(() => {
    if (!active || !archivePath || isRunning || doneDir) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (passwordModalOpen) return;
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        void handleStartExtract();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <Stack gap="16px" flex={1} style={{ minHeight: 0 }} data-testid="extract-view">
      <Stack gap="4px">
        <Text as="h1" variant="h1">
          {t.extract.title}
        </Text>
        <Text tone="muted">{t.extract.subtitle}</Text>
      </Stack>

      {jobError ? (
        <Banner
          tone="danger"
          title={jobError.title}
          description={`${jobError.description} ${jobError.suggestion}`}
          onDismiss={() => setJobError(null)}
        />
      ) : null}

      <Box
        className="ap-card"
        style={{
          padding: '20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
          flex: 1,
          minHeight: 0,
          overflow: 'hidden',
        }}
      >
        <DropZone
          label={t.extract.dropLabel}
          actionLabel={t.extract.pickArchive}
          data-testid="extract-dropzone"
          onActivate={() => void handlePickArchive()}
          onFilesDropped={(files) => {
            if (files.length > 1) {
              void loadBatchArchives(
                files.map((f) => f.name),
                files.map((f) => f.size)
              );
            } else if (files[0]) {
              setBatchArchives([]);
              setBatchStatus({});
              void loadArchive(files[0].name, files[0].size);
            }
          }}
        />

        {!archivePath ? (
          <EmptyState
            icon="extract"
            surface="quiet"
            title={t.extract.emptyTitle}
            description={t.extract.emptyDesc}
            chips={['ZIP', '7Z', 'RAR', 'TAR', 'GZ', 'ZST', 'LZ4']}
            data-testid="extract-empty-state"
          />
        ) : (
          <ScrollArea style={{ flex: 1, minHeight: 0 }}>
            <Stack gap="16px" style={{ paddingRight: '10px', paddingBottom: '6px' }}>
            {batchArchives.length > 1 ? (
              <Stack gap="6px" data-testid="extract-batch-list">
                <Text variant="caption" tone="muted">
                  {locale === 'en'
                    ? `Batch extraction (${batchArchives.length} archives selected)`
                    : `Batch ekstrak (${batchArchives.length} arsip dipilih)`}
                </Text>
                {batchArchives.map((bp, bIdx) => {
                  const st = batchStatus[bp] ?? 'queued';
                  return (
                    <Box key={bp} className="ap-file-row" data-testid={`extract-batch-row-${bIdx}`}>
                      <Box className="ap-file-icon" aria-hidden="true">
                        <Icon name="archive" size={18} />
                      </Box>
                      <Stack flex={1} gap="2px" style={{ minWidth: 0 }}>
                        <Text weight="semibold" truncate>
                          {splitPathDirAndName(bp).name}
                        </Text>
                        <Text variant="caption" tone="muted" truncate>
                          {bp}
                        </Text>
                      </Stack>
                      <Badge
                        tone={
                          st === 'done'
                            ? 'success'
                            : st === 'failed'
                              ? 'danger'
                              : st === 'running'
                                ? 'running'
                                : 'waiting'
                        }
                      >
                        {st === 'done'
                          ? 'Selesai'
                          : st === 'failed'
                            ? 'Gagal'
                            : st === 'running'
                              ? 'Berjalan'
                              : 'Siap'}
                      </Badge>
                      <IconButton
                        icon="close"
                        label="Hapus dari batch"
                        size="sm"
                        onClick={() => {
                          const remaining = batchArchives.filter((x) => x !== bp);
                          void loadBatchArchives(remaining);
                        }}
                      />
                    </Box>
                  );
                })}
              </Stack>
            ) : (
              <Box className="ap-file-row" data-testid="extract-selected-card">
                <Box className="ap-file-icon" aria-hidden="true">
                  <Icon name="archive" size={18} />
                </Box>
                <Stack flex={1} gap="2px" style={{ minWidth: 0 }}>
                  <Text weight="semibold" truncate>
                    {splitPathDirAndName(archivePath).name}
                  </Text>
                  <Text variant="caption" tone="muted" truncate>
                    {entriesPreview.length > 0
                      ? `${entriesPreview.length} ${t.extract.entriesCount}`
                      : archivePath}
                  </Text>
                </Stack>
                <Stack direction="row" align="center" gap="8px">
                  {archiveSize > 0 ? (
                    <Text variant="mono" tone="muted">
                      {formatBytes(archiveSize, locale)}
                    </Text>
                  ) : null}
                  {onOpenInBrowse ? (
                    <Button
                      size="sm"
                      icon="eye"
                      onClick={() => onOpenInBrowse(archivePath)}
                      data-testid="extract-browse-btn"
                    >
                      {locale === 'en' ? 'Inspect' : 'Jelajahi isi'}
                    </Button>
                  ) : null}
                  <IconButton
                    icon="close"
                    label="Ganti arsip"
                    size="sm"
                    onClick={() => {
                      setArchivePath('');
                      setBatchArchives([]);
                      setEntriesPreview([]);
                      setDoneDir(null);
                    }}
                  />
                </Stack>
              </Box>
            )}

            <Stack gap="8px">
              <Text variant="caption" tone="muted">
                {t.extract.modeLabel}
              </Text>
              <SegmentedControl
                value={mode}
                onChange={setMode}
                data-testid="extract-mode"
                options={[
                  { value: 'smart', label: t.extract.modeSmart, icon: 'sparkles' },
                  { value: 'archiveFolder', label: t.extract.modeArchiveFolder, icon: 'archive' },
                  { value: 'here', label: t.extract.modeHere, icon: 'place' },
                  { value: 'custom', label: t.extract.modeCustom, icon: 'folder-plus' },
                ]}
              />
              <Text variant="caption" tone="muted">
                {mode === 'archiveFolder'
                  ? locale === 'en'
                    ? 'Creates an archive-named subfolder automatically inside the source folder.'
                    : 'Membuat subfolder bernama arsip secara otomatis di folder sumber agar file tidak berceceran.'
                  : mode === 'smart'
                    ? locale === 'en'
                      ? 'Automatically avoids duplicate nested folders or loose root files.'
                      : 'Menghindari folder ganda atau file berceceran di folder tujuan secara otomatis.'
                    : mode === 'here'
                      ? locale === 'en'
                        ? 'Extracts archive contents directly into the current archive folder.'
                        : 'Mengekstrak isi arsip langsung ke folder lokasi file arsip.'
                      : locale === 'en'
                        ? 'Extracts to the custom destination folder specified below.'
                        : 'Mengekstrak ke folder tujuan khusus yang dipilih di bawah.'}
              </Text>
            </Stack>

            <PathField
              label={t.extract.destinationLabel}
              value={destDir}
              onChange={(next) => {
                setMode('custom');
                setCustomDir(next);
                setDestDir(next);
              }}
              onBrowse={() => void handlePickDestFolder()}
              data-testid="extract-dest-path"
            />

            <Box
              role="button"
              tabIndex={0}
              aria-expanded={advancedOpen}
              data-testid="extract-advanced-toggle"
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
                  {t.extract.advancedToggle}
                </Text>
              </Stack>
              <Icon
                name="chevron-down"
                size={15}
                className="ap-advanced-chevron"
                data-open={advancedOpen ? 'true' : 'false'}
              />
            </Box>

            {advancedOpen ? (
              <Box className="ap-advanced-panel" data-testid="extract-advanced-panel">
                <Select
                  label={t.extract.conflictLabel}
                  value={conflictPolicy}
                  onChange={setConflictPolicy}
                  options={[
                    { value: 'rename', label: t.extract.conflictRename },
                    { value: 'overwrite', label: t.extract.conflictOverwrite },
                    { value: 'skip', label: t.extract.conflictSkip },
                    { value: 'ask', label: t.extract.conflictAsk },
                  ]}
                />
                <Switch
                  checked={preserveTimestamps}
                  onChange={setPreserveTimestamps}
                  label={t.extract.preserveTimestamps}
                />
                <Switch
                  checked={eliminateDupRoot}
                  onChange={setEliminateDupRoot}
                  label={t.extract.eliminateDupRoot}
                />
                <Switch
                  checked={preserveZoneId}
                  onChange={setPreserveZoneId}
                  label={t.extract.preserveZoneId}
                />
                <Switch
                  checked={openFolderAfter}
                  onChange={setOpenFolderAfter}
                  label={t.extract.openFolderAfterExtract}
                />
                <NumberField
                  label="Batas rasio Zip Bomb"
                  value={maxRatio}
                  min={10}
                  max={1000}
                  suffix="x"
                  onChange={setMaxRatio}
                />
              </Box>
            ) : null}
            </Stack>
          </ScrollArea>
        )}
      </Box>

      {/* Bottom Action Bar (matches Ekstrak.dc.html .ft) */}
      <Box className="ap-footer-card">
        {isRunning && activeJob ? (
          <>
            <Stack gap="8px" flex={1}>
              <Stack direction="row" align="center" justify="space-between">
                <Badge tone={activeJob.status === 'paused' ? 'paused' : 'running'}>
                  {activeJob.status === 'paused' ? 'Dijeda' : 'Mengekstrak'}
                </Badge>
                <Text variant="caption" tone="muted" className="ap-num">
                  {Math.round(activeJob.percent)}% · {formatSpeed(activeJob.speedBytesPerSec, locale)} · ETA{' '}
                  {formatEta(activeJob.etaSeconds)}
                </Text>
              </Stack>
              <ProgressBar value={activeJob.percent} />
            </Stack>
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
          </>
        ) : doneDir ? (
          <Stack
            direction="row"
            align="center"
            justify="space-between"
            flex={1}
            gap="12px"
            data-testid="extract-done-actions"
          >
            <Stack direction="row" align="center" gap="10px" style={{ minWidth: 0 }}>
              <Badge tone="success">Selesai</Badge>
              <Text truncate>{doneDir}</Text>
            </Stack>
            <Stack direction="row" gap="8px">
              <Button
                size="sm"
                icon="folder"
                onClick={() => {
                  if (isTauriRuntime()) {
                    void revealInExplorer(doneDir);
                  }
                  pushToast({ tone: 'info', title: t.extract.openFolder, description: doneDir });
                }}
              >
                {t.extract.openFolder}
              </Button>
              <Button
                size="sm"
                icon="copy"
                onClick={() => {
                  void copyTextToClipboard(doneDir);
                  pushToast({ tone: 'success', title: t.extract.copyPath, description: doneDir });
                }}
              >
                {t.extract.copyPath}
              </Button>
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  setDoneDir(null);
                  setArchivePath('');
                  setEntriesPreview([]);
                }}
              >
                {t.extract.extractAnother}
              </Button>
            </Stack>
          </Stack>
        ) : (
          <>
            <Stack flex={1} style={{ minWidth: 0 }}>
              <Text variant="mono" tone="muted" truncate>
                {archivePath ? `${t.extract.destinationLabel}: ${destDir}` : t.extract.emptyTitle}
              </Text>
            </Stack>
            <Button
              size="lg"
              variant="primary"
              icon="extract"
              shortcut="Ctrl+Enter"
              disabled={!archivePath}
              onClick={() => void handleStartExtract()}
              data-testid="extract-start-btn"
            >
              {t.extract.startButton}
            </Button>
          </>
        )}
      </Box>

      <Modal
        open={passwordModalOpen}
        onClose={() => setPasswordModalOpen(false)}
        title="Arsip terenkripsi"
        description="Masukkan password untuk membuka dan mengekstrak arsip ini."
        data-testid="extract-password-modal"
        footer={
          <>
            <Button onClick={() => setPasswordModalOpen(false)}>Batal</Button>
            <Button
              variant="primary"
              data-testid="extract-password-submit"
              onClick={() => {
                setPasswordModalOpen(false);
                void handleStartExtract(passwordInput);
              }}
            >
              Ekstrak sekarang
            </Button>
          </>
        }
      >
        <PasswordField
          label="Password"
          value={passwordInput}
          onChange={setPasswordInput}
          error={passwordError}
          showStrengthMeter={false}
          data-testid="extract-password-input"
        />
      </Modal>
    </Stack>
  );
}
