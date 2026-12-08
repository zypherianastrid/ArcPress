import { useEffect, useRef, useState } from 'react';
import {
  Badge,
  Banner,
  Box,
  Button,
  Icon,
  IconButton,
  ProgressBar,
  ScrollArea,
  Stack,
  Text,
  useToastStore,
} from '@/ui';
import {
  cancelJob,
  createArchiveJobAndWait,
  type ArchiveFormatKind,
} from '@/ipc/archive';
import { revealInExplorer } from '@/ipc/system';
import { closeAppWindow } from '@/ipc/window';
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

interface BatchItemState {
  sourcePath: string;
  targetArchive: string;
  jobId: string | null;
  donePath: string | null;
  error: ReturnType<typeof localizeError> | null;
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

  const [itemsMap, setItemsMap] = useState<Record<string, BatchItemState>>({});
  const startedKeysRef = useRef<Set<string>>(new Set());
  const pendingQueueRef = useRef<
    Array<{
      key: string;
      sourcePath: string;
      targetArchive: string;
      level: number;
      method: 'store' | 'auto';
    }>
  >([]);
  const drainingRef = useRef(false);
  const configRef = useRef({ defaultThreads, format, locale, upsertEvent, pushToast });
  configRef.current = { defaultThreads, format, locale, upsertEvent, pushToast };

  useEffect(() => {
    if (paths.length === 0) return;

    const level =
      format === 'rar'
        ? 0
        : defaultPreset === 'fast'
          ? 2
          : defaultPreset === 'maximum'
            ? 9
            : 5;
    const method = format === 'rar' ? 'store' : 'auto';

    paths.forEach((sourcePath, idx) => {
      const key = `${format}:${sourcePath}`;
      if (startedKeysRef.current.has(key)) return;
      startedKeysRef.current.add(key);

      const targetArchive = proposeOutputArchivePath(sourcePath, format);
      setItemsMap((prev) => ({
        ...prev,
        [key]: {
          sourcePath,
          targetArchive,
          jobId: null,
          donePath: null,
          error: null,
        },
      }));

      if (!isTauriRuntime()) {
        const simId = `quick-compress-${Date.now()}-${idx}`;
        setItemsMap((prev) => ({
          ...prev,
          [key]: {
            sourcePath,
            targetArchive,
            jobId: simId,
            donePath: targetArchive,
            error: null,
          },
        }));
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
        return;
      }

      pendingQueueRef.current.push({
        key,
        sourcePath,
        targetArchive,
        level,
        method,
      });
    });

    if (!isTauriRuntime() || drainingRef.current || pendingQueueRef.current.length === 0) {
      return;
    }

    drainingRef.current = true;
    const drainQueue = async () => {
      try {
        while (pendingQueueRef.current.length > 0) {
          const item = pendingQueueRef.current.shift()!;
          const cfg = configRef.current;
          try {
            await createArchiveJobAndWait(
              {
                sources: [item.sourcePath],
                outputPath: item.targetArchive,
                format: cfg.format,
                level: item.level,
                method: item.method,
                threads: cfg.defaultThreads,
                includePatterns: [],
                excludePatterns: [],
                ignoreHidden: false,
                deleteSourceAfter: false,
                password: null,
                encryptFilenames: false,
                solidArchive: cfg.format === 'sevenZ',
                dictionarySizeMb: cfg.format === 'sevenZ' ? 16 : 0,
                splitVolumeBytes: 0,
              },
              (ev) => {
                configRef.current.upsertEvent(ev);
                if (ev.status === 'completed') {
                  const finalPath = ev.outputPath ?? item.targetArchive;
                  setItemsMap((prev) => ({
                    ...prev,
                    [item.key]: {
                      ...(prev[item.key] ?? {
                        sourcePath: item.sourcePath,
                        targetArchive: item.targetArchive,
                        jobId: ev.jobId,
                        error: null,
                      }),
                      donePath: finalPath,
                    },
                  }));
                } else if (ev.status === 'failed' && ev.error) {
                  const loc = localizeError(ev.error, configRef.current.locale);
                  setItemsMap((prev) => ({
                    ...prev,
                    [item.key]: {
                      ...(prev[item.key] ?? {
                        sourcePath: item.sourcePath,
                        targetArchive: item.targetArchive,
                        jobId: ev.jobId,
                        donePath: null,
                      }),
                      error: loc,
                    },
                  }));
                }
              },
              (jobId) => {
                setItemsMap((prev) => ({
                  ...prev,
                  [item.key]: {
                    ...(prev[item.key] ?? {
                      sourcePath: item.sourcePath,
                      targetArchive: item.targetArchive,
                      donePath: null,
                      error: null,
                    }),
                    jobId,
                  },
                }));
              }
            );
          } catch (err) {
            const loc = localizeError(err, cfg.locale);
            setItemsMap((prev) => ({
              ...prev,
              [item.key]: {
                ...(prev[item.key] ?? {
                  sourcePath: item.sourcePath,
                  targetArchive: item.targetArchive,
                  jobId: null,
                  donePath: null,
                }),
                error: loc,
              },
            }));
            cfg.pushToast({ tone: 'danger', title: loc.title, description: loc.description });
          }
        }
      } finally {
        drainingRef.current = false;
      }
    };

    void drainQueue();
  }, [paths, format, defaultPreset, defaultThreads, locale, upsertEvent, pushToast]);

  const ext = formatExtension(format);
  const isBatch = paths.length > 1;
  const rows = paths.map((p) => {
    const key = `${format}:${p}`;
    return (
      itemsMap[key] ?? {
        sourcePath: p,
        targetArchive: proposeOutputArchivePath(p, format),
        jobId: null,
        donePath: null,
        error: null,
      }
    );
  });
  const doneCount = rows.filter((r) => Boolean(r.donePath)).length;
  const firstDone = rows.find((r) => Boolean(r.donePath))?.donePath ?? null;
  const singleRow = rows[0];
  const singleJob = singleRow?.jobId ? jobsMap[singleRow.jobId] : undefined;
  const singleRunning =
    singleJob?.status === 'running' || singleJob?.status === 'queued' || singleJob?.status === 'paused';
  const batchPercent = Math.round(
    rows.reduce(
      (sum, r) =>
        sum + (r.donePath ? 100 : r.jobId ? (jobsMap[r.jobId]?.percent ?? 0) : 0),
      0
    ) / Math.max(1, rows.length)
  );

  return (
    <Stack gap="14px" flex={1} style={{ minHeight: 0 }} data-testid="quick-compress-window">
      <Stack direction="row" align="center" justify="space-between" gap="10px">
        <Stack direction="row" align="center" gap="10px" style={{ minWidth: 0, flex: 1 }}>
          <Box className="ap-file-icon" aria-hidden="true">
            <Icon name="archive" size={18} />
          </Box>
          <Stack gap="2px" style={{ minWidth: 0, flex: 1 }}>
            <Text as="h1" variant="title" truncate>
              {isBatch
                ? locale === 'en'
                  ? `Batch Compress (${paths.length} items) → .${ext}`
                  : `Batch Kompres (${paths.length} item) → .${ext}`
                : locale === 'en'
                  ? `Compressing to .${ext}`
                  : `Mengompres ke .${ext}`}
            </Text>
            <Text variant="caption" tone="muted" truncate>
              {isBatch
                ? locale === 'en'
                  ? `${doneCount}/${paths.length} separate archives ready`
                  : `${doneCount}/${paths.length} arsip terpisah selesai`
                : splitPathDirAndName(singleRow?.sourcePath ?? '').name}
            </Text>
          </Stack>
        </Stack>
        <Button size="sm" variant="ghost" icon="expand" onClick={onExpandToFull}>
          {locale === 'en' ? 'Full Window' : 'Tampilan Penuh'}
        </Button>
      </Stack>

      {!isBatch && singleRow ? (
        <Box className="ap-card" style={{ padding: '16px' }}>
          <Stack gap="10px">
            <Stack direction="row" justify="space-between" align="center">
              <Text variant="caption" tone="muted">
                {locale === 'en' ? 'Output archive' : 'Arsip tujuan'}
              </Text>
              <Badge tone={singleRow.donePath ? 'success' : singleRow.error ? 'danger' : 'running'}>
                {singleRow.donePath
                  ? locale === 'en'
                    ? 'Done'
                    : 'Selesai'
                  : singleRow.error
                    ? locale === 'en'
                      ? 'Failed'
                      : 'Gagal'
                    : locale === 'en'
                      ? 'Compressing…'
                      : 'Mengompres…'}
              </Badge>
            </Stack>
            <Text variant="mono" truncate>
              {singleRow.donePath ?? singleRow.targetArchive}
            </Text>

            {singleRunning && singleJob ? (
              <Stack gap="6px">
                <Stack direction="row" justify="space-between" align="center">
                  <Text variant="caption" tone="muted" truncate style={{ maxWidth: '65%' }}>
                    {singleJob.currentFile ?? singleJob.title}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {Math.round(singleJob.percent)}% · {formatSpeed(singleJob.speedBytesPerSec, locale)} · ETA{' '}
                    {formatEta(singleJob.etaSeconds)}
                  </Text>
                </Stack>
                <Stack direction="row" align="center" gap="8px">
                  <Box style={{ flex: 1 }}>
                    <ProgressBar value={singleJob.percent} />
                  </Box>
                  <IconButton
                    icon="close"
                    variant="danger"
                    size="sm"
                    label={t.create.cancel}
                    onClick={() => void cancelJob(singleJob.jobId)}
                  />
                </Stack>
              </Stack>
            ) : null}

            {singleRow.error ? (
              <Banner
                tone="danger"
                title={singleRow.error.title}
                description={`${singleRow.error.description} ${singleRow.error.suggestion}`}
              />
            ) : null}

            {singleRow.donePath ? (
              <Stack direction="row" justify="end" gap="8px">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    if (isTauriRuntime()) {
                      void closeAppWindow();
                    } else {
                      onExpandToFull();
                    }
                  }}
                >
                  {locale === 'en' ? 'Close' : 'Tutup'}
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  icon="folder"
                  onClick={() => void revealInExplorer(singleRow.donePath!)}
                  data-testid="quick-compress-open-btn"
                >
                  {t.create.openFolder}
                </Button>
              </Stack>
            ) : null}
          </Stack>
        </Box>
      ) : (
        <>
          <Box className="ap-card" style={{ padding: '12px 14px' }}>
            <Stack gap="6px">
              <Stack direction="row" justify="space-between" align="center">
                <Text variant="caption" tone="muted">
                  {locale === 'en' ? 'Overall batch progress' : 'Total progres batch'}
                </Text>
                <Text variant="mono" tone={doneCount === rows.length ? 'success' : 'accent'} weight="semibold">
                  {batchPercent}%
                </Text>
              </Stack>
              <ProgressBar
                value={batchPercent}
                tone={doneCount === rows.length ? 'success' : 'accent'}
              />
            </Stack>
          </Box>
          <ScrollArea style={{ flex: 1 }}>
            <Stack gap="8px" style={{ paddingRight: '6px' }}>
              {rows.map((row, idx) => {
                const job = row.jobId ? jobsMap[row.jobId] : undefined;
                const running =
                  job?.status === 'running' || job?.status === 'queued' || job?.status === 'paused';
                return (
                  <Box
                    key={row.sourcePath}
                    className="ap-file-row"
                    data-testid={`quick-compress-row-${idx}`}
                    style={{ height: 'auto', flexDirection: 'column', alignItems: 'stretch', gap: '8px' }}
                  >
                    <Stack direction="row" align="center" gap="10px">
                      <Box className="ap-file-icon" aria-hidden="true">
                        <Icon name="archive" size={16} />
                      </Box>
                      <Stack flex={1} gap="2px" style={{ minWidth: 0 }}>
                        <Text weight="semibold" truncate>
                          {splitPathDirAndName(row.targetArchive).name}
                        </Text>
                        <Text variant="caption" tone="muted" truncate>
                          {row.sourcePath}
                        </Text>
                      </Stack>
                      <Badge tone={row.donePath ? 'success' : row.error ? 'danger' : 'running'}>
                        {row.donePath
                          ? locale === 'en'
                            ? 'Done'
                            : 'Selesai'
                          : row.error
                            ? locale === 'en'
                              ? 'Failed'
                              : 'Gagal'
                            : `${Math.round(job?.percent ?? 0)}%`}
                      </Badge>
                    </Stack>
                    {running && job ? <ProgressBar value={job.percent} /> : null}
                    {row.error ? (
                      <Text variant="caption" tone="danger">
                        {row.error.title}: {row.error.description}
                      </Text>
                    ) : null}
                  </Box>
                );
              })}
            </Stack>
          </ScrollArea>
          {firstDone ? (
            <Stack direction="row" justify="end" gap="8px">
              <Button
                size="sm"
                variant="primary"
                icon="folder"
                onClick={() => void revealInExplorer(firstDone)}
                data-testid="quick-compress-open-btn"
              >
                {t.create.openFolder}
              </Button>
            </Stack>
          ) : null}
        </>
      )}
    </Stack>
  );
}
