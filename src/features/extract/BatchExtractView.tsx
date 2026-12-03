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
import { extractArchiveJob } from '@/ipc/archive';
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
  const startedKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (paths.length === 0) return;

    paths.forEach((archivePath, idx) => {
      const key = `${mode}:${archivePath}`;
      if (startedKeysRef.current.has(key)) return;
      startedKeysRef.current.add(key);

      const outputDir = proposeExtractFolder(
        archivePath,
        mode === 'smart' ? 'here' : 'here',
        ''
      );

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

      void extractArchiveJob(
        {
          archivePath,
          outputDir,
          selectedEntries: null,
          conflictPolicy: defaultConflictPolicy,
          preserveTimestamps: true,
          limits: {
            maxEntries: 100_000,
            maxTotalUncompressedBytes: 16 * 1024 * 1024 * 1024,
            maxCompressionRatio: 100,
          },
          password: null,
          smartExtract: mode === 'smart',
          eliminateDupRoot: eliminateDupRootDefault,
          preserveZoneId: preserveZoneIdDefault,
        },
        (ev) => {
          upsertEvent(ev);
          if (ev.status === 'completed') {
            const finalDir = ev.outputPath ?? outputDir;
            setItemsMap((prev) => ({
              ...prev,
              [key]: {
                ...(prev[key] ?? { archivePath, outputDir, jobId: ev.jobId, error: null }),
                doneDir: finalDir,
              },
            }));
          } else if (ev.status === 'failed' && ev.error) {
            const loc = localizeError(ev.error, locale);
            setItemsMap((prev) => ({
              ...prev,
              [key]: {
                ...(prev[key] ?? { archivePath, outputDir, jobId: ev.jobId, doneDir: null }),
                error: loc,
              },
            }));
          }
        }
      )
        .then((jobId) => {
          setItemsMap((prev) => ({
            ...prev,
            [key]: {
              ...(prev[key] ?? { archivePath, outputDir, doneDir: null, error: null }),
              jobId,
            },
          }));
        })
        .catch((err) => {
          const loc = localizeError(err, locale);
          setItemsMap((prev) => ({
            ...prev,
            [key]: {
              ...(prev[key] ?? { archivePath, outputDir, jobId: null, doneDir: null }),
              error: loc,
            },
          }));
          pushToast({ tone: 'danger', title: loc.title, description: loc.description });
        });
    });
  }, [
    paths,
    mode,
    defaultConflictPolicy,
    eliminateDupRootDefault,
    preserveZoneIdDefault,
    locale,
    upsertEvent,
    pushToast,
  ]);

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

  return (
    <Stack gap="14px" flex={1} style={{ minHeight: 0 }} data-testid="batch-extract-window">
      <Stack direction="row" align="center" justify="space-between" gap="10px">
        <Stack direction="row" align="center" gap="10px" style={{ minWidth: 0, flex: 1 }}>
          <Box className="ap-file-icon" aria-hidden="true">
            <Icon name="extract" size={18} />
          </Box>
          <Stack gap="2px" style={{ minWidth: 0, flex: 1 }}>
            <Text as="h1" variant="title" truncate>
              {locale === 'en'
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
        <Button size="sm" variant="ghost" onClick={onExpandToFull}>
          {locale === 'en' ? 'Full Window' : 'Tampilan Penuh'}
        </Button>
      </Stack>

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
                    <Text variant="caption" tone="muted" truncate>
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
