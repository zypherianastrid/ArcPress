import { useMemo, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  EmptyState,
  Icon,
  IconButton,
  ProgressBar,
  ScrollArea,
  SegmentedControl,
  Select,
  Stack,
  Text,
  useToastStore,
} from '@/ui';
import { cancelJob, pauseJob, resumeJob, setMaxConcurrency } from '@/ipc/archive';
import { revealInExplorer } from '@/ipc/system';
import { localizeError } from '@/i18n/errors';
import { useT } from '@/i18n/strings';
import { useAppStore } from '@/stores/useAppStore';
import { useJobStore, type ActiveJobRecord } from '@/stores/useJobStore';
import { isTauriRuntime } from '@/utils/env';
import { formatEta, formatSpeed } from '@/utils/format';

type QueueFilter = 'all' | 'active' | 'done';

function statusBadgeFor(status: ActiveJobRecord['status'], locale: 'id' | 'en'): {
  tone: 'running' | 'paused' | 'waiting' | 'success' | 'danger';
  label: string;
} {
  switch (status) {
    case 'running':
      return { tone: 'running', label: locale === 'en' ? 'Running' : 'Berjalan' };
    case 'paused':
      return { tone: 'paused', label: locale === 'en' ? 'Paused' : 'Dijeda' };
    case 'queued':
      return { tone: 'waiting', label: locale === 'en' ? 'Queued' : 'Menunggu' };
    case 'completed':
      return { tone: 'success', label: locale === 'en' ? 'Completed' : 'Selesai' };
    case 'failed':
      return { tone: 'danger', label: locale === 'en' ? 'Failed' : 'Gagal' };
    case 'cancelled':
      return { tone: 'waiting', label: locale === 'en' ? 'Cancelled' : 'Dibatalkan' };
  }
}

export function QueueView() {
  const locale = useAppStore((s) => s.locale);
  const t = useT(locale);
  const setActiveNav = useAppStore((s) => s.setActiveNav);
  const pushToast = useToastStore((s) => s.push);

  const jobs = useJobStore((s) => s.jobs);
  const jobOrder = useJobStore((s) => s.jobOrder);
  const maxConcurrency = useJobStore((s) => s.maxConcurrency);
  const setJobStatusLocal = useJobStore((s) => s.setJobStatusLocal);
  const togglePriority = useJobStore((s) => s.togglePriority);
  const retryJobLocal = useJobStore((s) => s.retryJobLocal);
  const removeJob = useJobStore((s) => s.removeJob);
  const setConcurrencySetting = useJobStore((s) => s.setConcurrencySetting);
  const clearCompleted = useJobStore((s) => s.clearCompleted);
  const seedDemoQueue = useJobStore((s) => s.seedDemoQueue);

  const [filter, setFilter] = useState<QueueFilter>('all');

  const allJobs = useMemo(
    () => jobOrder.map((id) => jobs[id]).filter((j): j is ActiveJobRecord => Boolean(j)),
    [jobOrder, jobs]
  );

  const activeCount = useMemo(
    () =>
      allJobs.filter(
        (j) => j.status === 'running' || j.status === 'paused' || j.status === 'queued'
      ).length,
    [allJobs]
  );

  const doneCount = useMemo(
    () =>
      allJobs.filter(
        (j) => j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled'
      ).length,
    [allJobs]
  );

  const visibleJobs = useMemo(() => {
    if (filter === 'active') {
      return allJobs.filter(
        (j) => j.status === 'running' || j.status === 'paused' || j.status === 'queued'
      );
    }
    if (filter === 'done') {
      return allJobs.filter(
        (j) => j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled'
      );
    }
    return allJobs;
  }, [allJobs, filter]);

  const handleConcurrencyChange = async (val: '1' | '2' | '4' | '8') => {
    const n = Number.parseInt(val, 10);
    setConcurrencySetting(n);
    if (isTauriRuntime()) {
      await setMaxConcurrency(n);
    }
  };

  const handlePauseResume = async (job: ActiveJobRecord) => {
    try {
      if (job.status === 'paused') {
        setJobStatusLocal(job.jobId, 'running');
        if (isTauriRuntime()) await resumeJob(job.jobId);
      } else if (job.status === 'running') {
        setJobStatusLocal(job.jobId, 'paused');
        if (isTauriRuntime()) await pauseJob(job.jobId);
      }
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  const handleCancelOrRemove = async (job: ActiveJobRecord) => {
    try {
      if (job.status === 'running' || job.status === 'paused' || job.status === 'queued') {
        setJobStatusLocal(job.jobId, 'cancelled');
        if (isTauriRuntime()) await cancelJob(job.jobId);
        pushToast({
          tone: 'warning',
          title: locale === 'en' ? 'Job cancelled' : 'Pekerjaan dibatalkan',
          description: job.title,
        });
      } else {
        removeJob(job.jobId);
      }
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  const runningCount = useMemo(
    () => allJobs.filter((j) => j.status === 'running').length,
    [allJobs]
  );

  const handlePauseAll = async () => {
    const runningJobs = allJobs.filter((j) => j.status === 'running');
    for (const job of runningJobs) {
      await handlePauseResume(job);
    }
  };

  return (
    <Stack gap="16px" flex={1} style={{ minHeight: 0 }} data-testid="queue-view">
      {/* Header matching Queue.dc.html */}
      <Stack direction="row" align="center" justify="space-between" gap="12px" wrap="wrap">
        <Stack gap="4px">
          <Text as="h1" variant="h1">
            {t.queue.title}
          </Text>
          <Text tone="muted">{t.queue.subtitle}</Text>
        </Stack>

        <Stack direction="row" align="center" gap="10px" wrap="wrap">
          <SegmentedControl
            value={filter}
            onChange={setFilter}
            data-testid="queue-filter"
            options={[
              { value: 'all', label: `${locale === 'en' ? 'All' : 'Semua'} ${allJobs.length}`, icon: 'queue' },
              { value: 'active', label: `${locale === 'en' ? 'Active' : 'Aktif'} ${activeCount}`, icon: 'play' },
              { value: 'done', label: `${locale === 'en' ? 'Done' : 'Selesai'} ${doneCount}`, icon: 'check' },
            ]}
          />
          <Box style={{ width: '160px' }}>
            <Select
              value={String(maxConcurrency) as '1' | '2' | '4' | '8'}
              onChange={(v) => void handleConcurrencyChange(v)}
              data-testid="queue-concurrency"
              options={[
                { value: '1', label: 'Paralel: 1 job' },
                { value: '2', label: 'Paralel: 2 job' },
                { value: '4', label: 'Paralel: 4 job' },
                { value: '8', label: 'Paralel: 8 job' },
              ]}
            />
          </Box>
          {runningCount > 0 ? (
            <Button
              size="sm"
              icon="pause"
              onClick={() => void handlePauseAll()}
              data-testid="queue-pause-all-btn"
            >
              {locale === 'en' ? 'Pause all' : 'Jeda semua'}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            icon="shield"
            onClick={() => setActiveNav('tools')}
            data-testid="queue-tools-btn"
          >
            {t.queue.toolsBtn}
          </Button>
          {doneCount > 0 ? (
            <Button size="sm" variant="ghost" icon="cleaning" onClick={clearCompleted}>
              {t.queue.clearDoneBtn}
            </Button>
          ) : null}
        </Stack>
      </Stack>

      {visibleJobs.length === 0 ? (
        <Box className="ap-card" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          <EmptyState
            icon="queue"
            surface="quiet"
            title={t.queue.emptyTitle}
            description={t.queue.emptyDesc}
            action={
              <Stack direction="row" gap="8px">
                <Button size="lg" variant="primary" onClick={() => setActiveNav('create')}>
                  {t.create.title}
                </Button>
                {!isTauriRuntime() ? (
                  <Button size="lg" onClick={seedDemoQueue} data-testid="queue-seed-demo">
                    {t.queue.seedDemoBtn}
                  </Button>
                ) : null}
              </Stack>
            }
          />
        </Box>
      ) : (
        <ScrollArea style={{ flex: 1 }}>
          <Stack gap="12px" style={{ paddingRight: '10px' }}>
            {visibleJobs.map((job) => {
              const badge = statusBadgeFor(job.status, locale);
              const isActive = job.status === 'running' || job.status === 'paused';
              const isTerminal = job.status === 'failed' || job.status === 'cancelled';

              const rightCaption =
                job.status === 'running'
                  ? `${formatSpeed(job.speedBytesPerSec, locale)} · sisa ${formatEta(job.etaSeconds)}`
                  : job.status === 'paused'
                    ? 'Dijeda oleh pengguna'
                    : job.status === 'queued'
                      ? 'Menunggu slot'
                      : job.status === 'completed'
                        ? 'Tanpa error'
                        : job.error?.message ?? 'Dihentikan';

              return (
                <Box
                  key={job.jobId}
                  className="ap-card"
                  data-testid={`queue-job-card-${job.jobId}`}
                  style={{
                    padding: '14px 16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <Stack direction="row" align="center" gap="12px">
                    <Box className="ap-file-icon" aria-hidden="true">
                      <Icon
                        name={
                          job.kind === 'extract'
                            ? 'extract'
                            : job.kind === 'test'
                              ? 'shield'
                              : 'archive'
                        }
                        size={16}
                      />
                    </Box>
                    <Stack flex={1} style={{ minWidth: 0 }}>
                      <Text weight="medium" truncate>
                        {job.title}
                      </Text>
                      <Text variant="caption" tone="muted" truncate>
                        {job.detailSubtitle ?? `${job.kind.toUpperCase()} · ${job.currentFile ?? 'Siap'}`}
                      </Text>
                    </Stack>
                    {job.priority === 'high' ? <Badge tone="paused">Prioritas</Badge> : null}
                    <Badge tone={badge.tone}>{badge.label}</Badge>
                    <IconButton
                      icon="chevron-up"
                      label="Ubah prioritas"
                      size="sm"
                      onClick={() => togglePriority(job.jobId)}
                    />
                    {isActive ? (
                      <IconButton
                        icon={job.status === 'paused' ? 'play' : 'pause'}
                        label={job.status === 'paused' ? 'Lanjutkan' : 'Jeda'}
                        size="sm"
                        onClick={() => void handlePauseResume(job)}
                      />
                    ) : isTerminal ? (
                      <IconButton
                        icon="play"
                        label="Coba lagi"
                        size="sm"
                        onClick={() => retryJobLocal(job.jobId)}
                      />
                    ) : null}
                    {job.status === 'completed' && job.outputPath ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon="folder"
                        onClick={() => {
                          if (isTauriRuntime()) {
                            void revealInExplorer(job.outputPath!);
                          } else {
                            pushToast({
                              tone: 'info',
                              title: locale === 'en' ? 'Output path' : 'Lokasi hasil',
                              description: job.outputPath!,
                            });
                          }
                        }}
                      >
                        {locale === 'en' ? 'Open folder' : 'Buka folder'}
                      </Button>
                    ) : null}
                    <IconButton
                      icon="close"
                      label={isActive ? 'Batalkan' : 'Hapus'}
                      size="sm"
                      variant={isActive ? 'danger' : 'default'}
                      onClick={() => void handleCancelOrRemove(job)}
                    />
                  </Stack>

                  <ProgressBar
                    value={job.percent}
                    tone={
                      job.status === 'completed'
                        ? 'success'
                        : job.status === 'paused'
                          ? 'warning'
                          : 'accent'
                    }
                  />

                  <Stack direction="row" justify="space-between" align="center">
                    <Text
                      variant="mono"
                      tone={job.status === 'completed' ? 'success' : 'muted'}
                      weight={job.status === 'completed' ? 'semibold' : 'regular'}
                    >
                      {Math.round(job.percent)}%
                    </Text>
                    <Text variant="mono" tone="muted">
                      {rightCaption}
                    </Text>
                  </Stack>
                </Box>
              );
            })}
          </Stack>
        </ScrollArea>
      )}
    </Stack>
  );
}
