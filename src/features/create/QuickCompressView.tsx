import { useEffect, useRef, useState } from 'react';
import {
  Badge,
  Banner,
  Box,
  Button,
  Icon,
  IconButton,
  ProgressBar,
  Stack,
  Text,
  useToastStore,
} from '@/ui';
import {
  cancelJob,
  createArchiveJob,
  type ArchiveFormatKind,
} from '@/ipc/archive';
import { revealInExplorer } from '@/ipc/system';
import { localizeError } from '@/i18n/errors';
import { useT } from '@/i18n/strings';
import { useAppStore } from '@/stores/useAppStore';
import { useJobStore } from '@/stores/useJobStore';
import { isTauriRuntime } from '@/utils/env';
import {
  formatEta,
  formatExtension,
  formatSpeed,
  proposeOutputArchivePath,
  splitPathDirAndName,
} from '@/utils/format';

export interface QuickCompressViewProps {
  paths: string[];
  format: ArchiveFormatKind;
  onExpandToFull: () => void;
}

export function QuickCompressView({
  paths,
  format,
  onExpandToFull,
}: QuickCompressViewProps) {
  const locale = useAppStore((s) => s.locale);
  const defaultPreset = useAppStore((s) => s.defaultPreset);
  const defaultThreads = useAppStore((s) => s.defaultThreads);
  const t = useT(locale);
  const pushToast = useToastStore((s) => s.push);
  const upsertEvent = useJobStore((s) => s.upsertEvent);
  const jobsMap = useJobStore((s) => s.jobs);

  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [donePath, setDonePath] = useState<string | null>(null);
  const [errorInfo, setErrorInfo] = useState<ReturnType<typeof localizeError> | null>(null);
  const startedKeyRef = useRef<string>('');

  const primarySource = paths[0] ?? '';
  const targetArchive = proposeOutputArchivePath(primarySource, format);
  const sourceName = splitPathDirAndName(primarySource).name || primarySource;

  useEffect(() => {
    if (paths.length === 0) return;
    const runKey = `${format}:${paths.join('|')}`;
    if (startedKeyRef.current === runKey) return;
    startedKeyRef.current = runKey;

    setDonePath(null);
    setErrorInfo(null);

    if (!isTauriRuntime()) {
      const simId = `quick-compress-${Date.now()}`;
      setActiveJobId(simId);
      upsertEvent({
        jobId: simId,
        kind: 'create',
        title: splitPathDirAndName(targetArchive).name,
        status: 'completed',
        percent: 100,
        processedBytes: 4096,
        totalBytes: 4096,
        speedBytesPerSec: 120 * 1024 * 1024,
        etaSeconds: 0,
        currentFile: null,
        outputPath: targetArchive,
        error: null,
      });
      setDonePath(targetArchive);
      return;
    }

    const level =
      format === 'rar'
        ? 0
        : defaultPreset === 'fast'
          ? 2
          : defaultPreset === 'maximum'
            ? 9
            : 5;
    const method = format === 'rar' ? 'store' : 'auto';

    void createArchiveJob(
      {
        sources: paths,
        outputPath: targetArchive,
        format,
        level,
        method,
        threads: defaultThreads,
        includePatterns: [],
        excludePatterns: [],
        ignoreHidden: false,
        deleteSourceAfter: false,
        password: null,
        encryptFilenames: false,
        solidArchive: format === 'sevenZ',
        dictionarySizeMb: format === 'sevenZ' ? 16 : 0,
        splitVolumeBytes: 0,
      },
      (ev) => {
        upsertEvent(ev);
        if (ev.status === 'completed') {
          const out = ev.outputPath ?? targetArchive;
          setDonePath(out);
          pushToast({
            tone: 'success',
            title: t.create.doneTitle,
            description: splitPathDirAndName(out).name,
          });
        } else if (ev.status === 'failed' && ev.error) {
          const loc = localizeError(ev.error, locale);
          setErrorInfo(loc);
          pushToast({ tone: 'danger', title: loc.title, description: loc.description });
        }
      }
    )
      .then((id) => setActiveJobId(id))
      .catch((err) => {
        const loc = localizeError(err, locale);
        setErrorInfo(loc);
        pushToast({ tone: 'danger', title: loc.title, description: loc.description });
      });
  }, [paths, format, targetArchive, defaultPreset, defaultThreads, locale, pushToast, t.create.doneTitle, upsertEvent]);

  const activeJob = activeJobId ? jobsMap[activeJobId] : undefined;
  const isRunning =
    activeJob?.status === 'running' ||
    activeJob?.status === 'queued' ||
    activeJob?.status === 'paused';

  return (
    <Stack gap="14px" flex={1} style={{ minHeight: 0 }} data-testid="quick-compress-window">
      <Stack direction="row" align="center" justify="space-between" gap="10px">
        <Stack direction="row" align="center" gap="10px" style={{ minWidth: 0, flex: 1 }}>
          <Icon name="archive" size={20} style={{ color: 'var(--accent)' }} />
          <Stack gap="2px" style={{ minWidth: 0, flex: 1 }}>
            <Text as="h1" variant="title" truncate>
              {locale === 'en'
                ? `Compressing to .${formatExtension(format)}`
                : `Mengompres ke .${formatExtension(format)}`}
            </Text>
            <Text variant="caption" tone="muted" truncate>
              {paths.length > 1 ? `${paths.length} item (${sourceName}…)` : sourceName}
            </Text>
          </Stack>
        </Stack>
        <Button size="sm" variant="ghost" onClick={onExpandToFull}>
          {locale === 'en' ? 'Full Window' : 'Tampilan Penuh'}
        </Button>
      </Stack>

      <Box className="ap-card" style={{ padding: '14px' }}>
        <Stack gap="10px">
          <Stack direction="row" justify="space-between" align="center">
            <Text variant="caption" tone="muted">
              {locale === 'en' ? 'Output archive' : 'Arsip tujuan'}
            </Text>
            <Badge tone={donePath ? 'success' : errorInfo ? 'danger' : 'running'}>
              {donePath
                ? locale === 'en'
                  ? 'Done'
                  : 'Selesai'
                : errorInfo
                  ? locale === 'en'
                    ? 'Failed'
                    : 'Gagal'
                  : locale === 'en'
                    ? 'Compressing…'
                    : 'Mengompres…'}
            </Badge>
          </Stack>
          <Text variant="mono" truncate>
            {donePath ?? targetArchive}
          </Text>

          {isRunning && activeJob ? (
            <Stack gap="6px">
              <Stack direction="row" justify="space-between" align="center">
                <Text variant="caption" tone="muted" truncate style={{ maxWidth: '65%' }}>
                  {activeJob.currentFile ?? activeJob.title}
                </Text>
                <Text variant="caption" tone="muted">
                  {Math.round(activeJob.percent)}% · {formatSpeed(activeJob.speedBytesPerSec, locale)} · ETA{' '}
                  {formatEta(activeJob.etaSeconds)}
                </Text>
              </Stack>
              <Stack direction="row" align="center" gap="8px">
                <Box style={{ flex: 1 }}>
                  <ProgressBar value={activeJob.percent} />
                </Box>
                <IconButton
                  icon="close"
                  variant="danger"
                  size="sm"
                  label={t.create.cancel}
                  onClick={() => void cancelJob(activeJob.jobId)}
                />
              </Stack>
            </Stack>
          ) : null}

          {errorInfo ? (
            <Banner
              tone="danger"
              title={errorInfo.title}
              description={`${errorInfo.description} ${errorInfo.suggestion}`}
            />
          ) : null}

          {donePath ? (
            <Stack direction="row" justify="end" gap="8px">
              <Button
                size="sm"
                variant="primary"
                icon="folder"
                onClick={() => void revealInExplorer(donePath)}
                data-testid="quick-compress-open-btn"
              >
                {t.create.openFolder}
              </Button>
            </Stack>
          ) : null}
        </Stack>
      </Box>
    </Stack>
  );
}
