import { useEffect, useRef, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  Icon,
  ProgressBar,
  ScrollArea,
  Stack,
  Text,
  useToastStore,
} from '@/ui';
import { extractArchiveJobAndWait } from '@/ipc/archive';
import { revealInExplorer } from '@/ipc/system';
import { localizeError } from '@/i18n/errors';
import { useT } from '@/i18n/strings';
import { useAppStore } from '@/stores/useAppStore';
import { useJobStore } from '@/stores/useJobStore';
import { isTauriRuntime } from '@/utils/env';
import { proposeExtractFolder, splitPathDirAndName } from '@/utils/format';

export interface BatchExtractViewProps {
  paths: string[];
  mode: 'smart' | 'here';
  onExpandToFull: () => void;
}

interface BatchExtractItem {
  archivePath: string;
  outputDir: string;
  jobId: string | null;
  doneDir: string | null;
  error: ReturnType<typeof localizeError> | null;
}

export function BatchExtractView({
  paths,
  mode,
  onExpandToFull,
}: BatchExtractViewProps) {
  const locale = useAppStore((s) => s.locale);
  const defaultConflictPolicy = useAppStore((s) => s.defaultConflictPolicy);
  const eliminateDupRootDefault = useAppStore((s) => s.eliminateDupRoot);
  const preserveZoneIdDefault = useAppStore((s) => s.preserveZoneId);
  const t = useT(locale);
  const pushToast = useToastStore((s) => s.push);
  const upsertEvent = useJobStore((s) => s.upsertEvent);
  const jobsMap = useJobStore((s) => s.jobs);

  const [itemsMap, setItemsMap] = useState<Record<string, BatchExtractItem>>({});
  const enqueuedKeysRef = useRef<Set<string>>(new Set());
  const pendingQueueRef = useRef<Array<{ key: string; archivePath: string; outputDir: string }>>([]);
  const drainingRef = useRef(false);
  const mountedRef = useRef(true);
  const latestOptsRef = useRef({
    defaultConflictPolicy,
    eliminateDupRootDefault,
    preserveZoneIdDefault,
    locale,
    upsertEvent,
    pushToast,
  });
  latestOptsRef.current = {
    defaultConflictPolicy,
    eliminateDupRootDefault,
    preserveZoneIdDefault,
    locale,
    upsertEvent,
    pushToast,
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (paths.length === 0) return;

    const drainQueue = async () => {
      if (drainingRef.current) return;
      drainingRef.current = true;
      try {
        while (mountedRef.current && pendingQueueRef.current.length > 0) {
          const next = pendingQueueRef.current.shift()!;
          const opts = latestOptsRef.current;
          try {
            const { terminalEvent } = await extractArchiveJobAndWait(
              {
                archivePath: next.archivePath,
                outputDir: next.outputDir,
                selectedEntries: null,
                conflictPolicy: opts.defaultConflictPolicy,
                preserveTimestamps: true,
                limits: {
                  maxEntries: 100_000,
                  maxTotalUncompressedBytes: 16 * 1024 * 1024 * 1024,
                  maxCompressionRatio: 100,
                },
                password: null,
                smartExtract: mode === 'smart',
                eliminateDupRoot: opts.eliminateDupRootDefault,
                preserveZoneId: opts.preserveZoneIdDefault,
              },
              (ev) => {
                if (!mountedRef.current) return;
                opts.upsertEvent(ev);
                if (ev.status === 'completed') {
                  const finalDir = ev.outputPath ?? next.outputDir;
                  setItemsMap((prev) => ({
                    ...prev,
                    [next.key]: {
                      ...(prev[next.key] ?? {
                        archivePath: next.archivePath,
                        outputDir: next.outputDir,
                        jobId: ev.jobId,
                        error: null,
                      }),
                      doneDir: finalDir,
                    },
                  }));
                } else if ((ev.status === 'failed' || ev.status === 'cancelled') && ev.error) {
                  const loc = localizeError(ev.error, opts.locale);
                  setItemsMap((prev) => ({
                    ...prev,
                    [next.key]: {
                      ...(prev[next.key] ?? {
                        archivePath: next.archivePath,
                        outputDir: next.outputDir,
                        jobId: ev.jobId,
                        doneDir: null,
                      }),
                      error: loc,
                    },
                  }));
                }
              },
              (jobId) => {
                if (!mountedRef.current) return;
                setItemsMap((prev) => ({
                  ...prev,
                  [next.key]: {
                    ...(prev[next.key] ?? {
                      archivePath: next.archivePath,
                      outputDir: next.outputDir,
                      doneDir: null,
                      error: null,
                    }),
                    jobId,
                  },
                }));
              }
            );
            if (terminalEvent.status === 'failed' && terminalEvent.error) {
              const loc = localizeError(terminalEvent.error, opts.locale);
              opts.pushToast({ tone: 'danger', title: loc.title, description: loc.description });
            }
          } catch (err) {
            if (!mountedRef.current) break;
            const loc = localizeError(err, opts.locale);
            setItemsMap((prev) => ({
              ...prev,
              [next.key]: {
                ...(prev[next.key] ?? {
                  archivePath: next.archivePath,
                  outputDir: next.outputDir,
                  jobId: null,
                  doneDir: null,
                }),
                error: loc,
              },
            }));
            opts.pushToast({ tone: 'danger', title: loc.title, description: loc.description });
          }
        }
      } finally {
        drainingRef.current = false;
      }
    };

    paths.forEach((archivePath, idx) => {
      const key = `${mode}:${archivePath}`;
      if (enqueuedKeysRef.current.has(key)) return;
      enqueuedKeysRef.current.add(key);

      const outputDir = proposeExtractFolder(archivePath, 'here', '');

      setItemsMap((prev) => ({
        ...prev,
        [key]: {
          archivePath,
          outputDir,
          jobId: null,
          doneDir: null,
          error: null,
        },
      }));

      if (!isTauriRuntime()) {
        const simId = `batch-extract-${Date.now()}-${idx}`;
        const finalDir =
          mode === 'smart'
            ? proposeExtractFolder(archivePath, 'archiveFolder', '')
            : outputDir;
        setItemsMap((prev) => ({
          ...prev,
          [key]: {
            archivePath,
            outputDir: finalDir,
            jobId: simId,
            doneDir: finalDir,
            error: null,
          },
        }));
        upsertEvent({
          jobId: simId,
          kind: 'extract',
          title: splitPathDirAndName(archivePath).name,
          status: 'completed',
          percent: 100,
          processedBytes: 8192,
          totalBytes: 8192,
          speedBytesPerSec: 150 * 1024 * 1024,
          etaSeconds: 0,
          currentFile: null,
          outputPath: finalDir,
          error: null,
        });
        return;
      }

      pendingQueueRef.current.push({ key, archivePath, outputDir });
    });

    if (pendingQueueRef.current.length > 0 && !drainingRef.current) {
      void drainQueue();
    }
  }, [paths, mode, upsertEvent]);

  const rows = paths.map((p) => {
    const key = `${mode}:${p}`;
    return (
      itemsMap[key] ?? {
        archivePath: p,
        outputDir: proposeExtractFolder(p, 'here', ''),
        jobId: null,
        doneDir: null,
        error: null,
      }
    );
  });
  const doneCount = rows.filter((r) => Boolean(r.doneDir)).length;
  const firstDone = rows.find((r) => Boolean(r.doneDir))?.doneDir ?? null;
  const overallPercent = Math.round(
    rows.reduce(
      (sum, r) =>
        sum + (r.doneDir ? 100 : r.jobId ? (jobsMap[r.jobId]?.percent ?? 0) : 0),
      0
    ) / Math.max(1, rows.length)
  );

  return (
    <Stack gap="14px" flex={1} style={{ minHeight: 0 }} data-testid="batch-extract-window">
      <Stack direction="row" align="center" justify="space-between" gap="10px">
        <Stack direction="row" align="center" gap="10px" style={{ minWidth: 0, flex: 1 }}>
          <Box className="ap-file-icon" aria-hidden="true">
            <Icon name="extract" size={18} />
          </Box>
          <Stack gap="2px" style={{ minWidth: 0, flex: 1 }}>
            <Text as="h1" variant="title" truncate>
              {paths.length === 1
                ? mode === 'smart'
                  ? locale === 'en'
                    ? 'Extract Here (Smart)'
                    : 'Ekstrak di Sini (Smart)'
                  : locale === 'en'
                    ? 'Extract Here'
                    : 'Ekstrak di Sini'
                : locale === 'en'
                  ? `Batch Extract (${paths.length} archives)`
                  : `Batch Ekstrak (${paths.length} arsip)`}
            </Text>
            <Text variant="caption" tone="muted" truncate>
              {locale === 'en'
                ? `${doneCount}/${paths.length} extracted`
                : `${doneCount}/${paths.length} arsip diekstrak`}
            </Text>
          </Stack>
        </Stack>
        <Button size="sm" variant="ghost" icon="expand" onClick={onExpandToFull}>
          {locale === 'en' ? 'Full Window' : 'Tampilan Penuh'}
        </Button>
      </Stack>

      {paths.length > 1 ? (
        <Box className="ap-card" style={{ padding: '12px 14px' }}>
          <Stack gap="6px">
            <Stack direction="row" justify="space-between" align="center">
              <Text variant="caption" tone="muted">
                {locale === 'en' ? 'Overall batch progress' : 'Total progres batch'}
              </Text>
              <Text variant="mono" tone={doneCount === paths.length ? 'success' : 'accent'} weight="semibold">
                {overallPercent}%
              </Text>
            </Stack>
            <ProgressBar
              value={overallPercent}
              tone={doneCount === paths.length ? 'success' : 'accent'}
            />
          </Stack>
        </Box>
      ) : null}

      <ScrollArea style={{ flex: 1 }}>
        <Stack gap="8px" style={{ paddingRight: '6px' }}>
          {rows.map((row, idx) => {
            const job = row.jobId ? jobsMap[row.jobId] : undefined;
            const running =
              job?.status === 'running' || job?.status === 'queued' || job?.status === 'paused';
            return (
              <Box
                key={row.archivePath}
                className="ap-file-row"
                data-testid={`batch-extract-row-${idx}`}
                style={{ height: 'auto', flexDirection: 'column', alignItems: 'stretch', gap: '8px' }}
              >
                <Stack direction="row" align="center" gap="10px">
                  <Box className="ap-file-icon" aria-hidden="true">
                    <Icon name="extract" size={16} />
                  </Box>
                  <Stack flex={1} gap="2px" style={{ minWidth: 0 }}>
                    <Text weight="semibold" truncate>
                      {splitPathDirAndName(row.archivePath).name}
                    </Text>
                    <Text variant="mono" tone="muted" truncate>
                      → {row.doneDir ?? row.outputDir}
                    </Text>
                  </Stack>
                  <Badge tone={row.doneDir ? 'success' : row.error ? 'danger' : 'running'}>
                    {row.doneDir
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
            data-testid="batch-extract-open-btn"
          >
            {t.extract.openFolder}
          </Button>
        </Stack>
      ) : null}
    </Stack>
  );
}
