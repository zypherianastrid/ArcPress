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
  listArchive,
  pauseJob,
  resumeJob,
  type ArchiveEntryInfo,
  type ConflictPolicy,
} from '@/ipc/archive';
import { copyTextToClipboard, pickFilesDialog } from '@/ipc/dialog';
import { localizeError } from '@/i18n/errors';
import { useT } from '@/i18n/strings';
import { useAppStore } from '@/stores/useAppStore';
import { useJobStore } from '@/stores/useJobStore';
import {
  formatBytes,
  formatEta,
  formatSpeed,
  proposeExtractFolder,
  splitPathDirAndName,
} from '@/utils/format';

type ExtractMode = 'archiveFolder' | 'here' | 'custom';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export interface ExtractViewProps {
  externalArchivePath?: string | null;
  onConsumeExternalArchive?: () => void;
}

export function ExtractView({
  externalArchivePath,
  onConsumeExternalArchive,
}: ExtractViewProps) {
  const locale = useAppStore((s) => s.locale);
  const defaultExtractDir = useAppStore((s) => s.defaultExtractDir);
  const defaultConflictPolicy = useAppStore((s) => s.defaultConflictPolicy);
  const t = useT(locale);
  const pushToast = useToastStore((s) => s.push);
  const upsertEvent = useJobStore((s) => s.upsertEvent);
  const jobsMap = useJobStore((s) => s.jobs);

  const [archivePath, setArchivePath] = useState('');
  const [archiveSize, setArchiveSize] = useState(0);
  const [entriesPreview, setEntriesPreview] = useState<ArchiveEntryInfo[]>([]);
  const [mode, setMode] = useState<ExtractMode>(defaultExtractDir ? 'custom' : 'archiveFolder');
  const [customDir, setCustomDir] = useState(defaultExtractDir);
  const [destDir, setDestDir] = useState('');

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [conflictPolicy, setConflictPolicy] = useState<ConflictPolicy>(defaultConflictPolicy);
  const [preserveTimestamps, setPreserveTimestamps] = useState(true);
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
      setDestDir(proposeExtractFolder(path, mode, customDir));

      if (!isTauriRuntime()) {
        setEntriesPreview([]);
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

  useEffect(() => {
    if (externalArchivePath) {
      void loadArchive(externalArchivePath);
      onConsumeExternalArchive?.();
    }
  }, [externalArchivePath, loadArchive, onConsumeExternalArchive]);

  useEffect(() => {
    if (archivePath) {
      setDestDir(proposeExtractFolder(archivePath, mode, customDir));
    }
  }, [archivePath, mode, customDir]);

  const handlePickArchive = async () => {
    const picked = await pickFilesDialog({
      multiple: false,
      directory: false,
      title: t.extract.pickArchive,
      filters: [
        {
          name: 'Archives',
          extensions: ['zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'bz2', 'tbz2', 'xz', 'txz', 'zst', 'tzst', 'lz4', '001'],
        },
      ],
    });
    if (picked[0]) {
      await loadArchive(picked[0]);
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
    const targetDir = destDir.trim() || proposeExtractFolder(archivePath, mode, customDir);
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
        },
        (ev) => {
          upsertEvent(ev);
          if (ev.status === 'completed') {
            setPasswordInput('');
            setDoneDir(ev.outputPath ?? targetDir);
            pushToast({
              tone: 'success',
              title: t.extract.doneTitle,
              description: ev.outputPath ?? targetDir,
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

      <Box className="ap-card" style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '16px', flex: 1, minHeight: 0 }}>
        <DropZone
          label={t.extract.dropLabel}
          actionLabel={t.extract.pickArchive}
          data-testid="extract-dropzone"
          onActivate={() => void handlePickArchive()}
          onFilesDropped={(files) => {
            const f = files[0];
            if (f) void loadArchive(f.name, f.size);
          }}
        />

        {!archivePath ? (
          <EmptyState
            icon="extract"
            title={t.extract.emptyTitle}
            description={t.extract.emptyDesc}
            data-testid="extract-empty-state"
          />
        ) : (
          <Stack gap="16px">
            <Box className="ap-file-row" data-testid="extract-selected-card">
              <Box className="ap-file-icon" aria-hidden="true">
                <Icon name="archive" size={16} />
              </Box>
              <Stack flex={1} style={{ minWidth: 0 }}>
                <Text weight="medium" truncate>
                  {splitPathDirAndName(archivePath).name}
                </Text>
                <Text variant="caption" tone="muted" truncate>
                  {entriesPreview.length > 0
                    ? `${entriesPreview.length} ${t.extract.entriesCount}`
                    : archivePath}
                </Text>
              </Stack>
              {archiveSize > 0 ? (
                <Text variant="caption" tone="muted">
                  {formatBytes(archiveSize, locale)}
                </Text>
              ) : null}
              <IconButton
                icon="close"
                label="Ganti arsip"
                size="sm"
                onClick={() => {
                  setArchivePath('');
                  setEntriesPreview([]);
                  setDoneDir(null);
                }}
              />
            </Box>

            <Stack gap="8px">
              <Text variant="caption" tone="muted">
                {t.extract.modeLabel}
              </Text>
              <SegmentedControl
                value={mode}
                onChange={setMode}
                data-testid="extract-mode"
                options={[
                  { value: 'archiveFolder', label: t.extract.modeArchiveFolder },
                  { value: 'here', label: t.extract.modeHere },
                  { value: 'custom', label: t.extract.modeCustom },
                ]}
              />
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
              <Text variant="caption" weight="medium" style={{ color: 'inherit' }}>
                {t.extract.advancedToggle}
              </Text>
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
        )}
      </Box>

      {/* Bottom Action Bar */}
      <Box className="ap-action-bar">
        {isRunning && activeJob ? (
          <>
            <Stack gap="8px" flex={1}>
              <Stack direction="row" align="center" justify="space-between">
                <Badge tone={activeJob.status === 'paused' ? 'paused' : 'running'}>
                  {activeJob.status === 'paused' ? 'Dijeda' : 'Mengekstrak'}
                </Badge>
                <Text variant="caption" tone="muted">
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
                onClick={() =>
                  pushToast({ tone: 'info', title: t.extract.openFolder, description: doneDir })
                }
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
            <Stack flex={1}>
              <Text tone="muted">
                {archivePath ? `${t.extract.destinationLabel}: ${destDir}` : t.extract.emptyTitle}
              </Text>
            </Stack>
            <Button
              variant="primary"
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
