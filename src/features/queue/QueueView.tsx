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
import { useAppStore } from '@/stores/useAppStore';
import { useJobStore, type ActiveJobRecord } from '@/stores/useJobStore';
import { formatEta, formatSpeed } from '@/utils/format';

type QueueFilter = 'all' | 'active' | 'done';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function statusBadgeFor(status: ActiveJobRecord['status']): {
  tone: 'running' | 'paused' | 'waiting' | 'success' | 'danger';
  label: string;
} {
  switch (status) {
    case 'running':
      return { tone: 'running', label: 'Berjalan' };
    case 'paused':
      return { tone: 'paused', label: 'Dijeda' };
    case 'queued':
      return { tone: 'waiting', label: 'Menunggu' };
    case 'completed':
      return { tone: 'success', label: 'Selesai' };
    case 'failed':
      return { tone: 'danger', label: 'Gagal' };
    case 'cancelled':
      return { tone: 'waiting', label: 'Dibatalkan' };
  }
}

export function QueueView() {
  const locale = useAppStore((s) => s.locale);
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
    if (job.status === 'paused') {
      setJobStatusLocal(job.jobId, 'running');
      if (isTauriRuntime()) await resumeJob(job.jobId);
    } else if (job.status === 'running') {
      setJobStatusLocal(job.jobId, 'paused');
      if (isTauriRuntime()) await pauseJob(job.jobId);
    }
  };

  const handleCancelOrRemove = async (job: ActiveJobRecord) => {
    if (job.status === 'running' || job.status === 'paused' || job.status === 'queued') {
      setJobStatusLocal(job.jobId, 'cancelled');
      if (isTauriRuntime()) await cancelJob(job.jobId);
      pushToast({ tone: 'warning', title: 'Pekerjaan dibatalkan', description: job.title });
    } else {
      removeJob(job.jobId);
    }
  };

  return (
    <Stack gap="16px" flex={1} style={{ minHeight: 0 }} data-testid="queue-view">
      {/* Header matching Queue.dc.html */}
      <Stack direction="row" align="center" justify="space-between" gap="12px" wrap="wrap">
        <Stack gap="4px">
          <Text as="h1" variant="h1">
            Antrian
          </Text>
          <Text tone="muted">Kelola semua pekerjaan kompresi, ekstrak, uji, dan konversi.</Text>
        </Stack>

        <Stack direction="row" align="center" gap="10px" wrap="wrap">
          <SegmentedControl
            value={filter}
            onChange={setFilter}
            data-testid="queue-filter"
            options={[
              { value: 'all', label: `Semua ${allJobs.length}` },
              { value: 'active', label: `Aktif ${activeCount}` },
              { value: 'done', label: `Selesai ${doneCount}` },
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
          <Button size="sm" icon="sparkles" onClick={() => setActiveNav('tools')}>
            Alat tambahan
          </Button>
          {doneCount > 0 ? (
            <Button size="sm" variant="ghost" onClick={clearCompleted}>
              Bersihkan selesai
            </Button>
          ) : null}
        </Stack>
      </Stack>

      <ScrollArea style={{ flex: 1 }}>
        {visibleJobs.length === 0 ? (
          <EmptyState
            icon="queue"
            title="Antrian pekerjaan kosong"
            description="Mulai kompresi, ekstrak, atau konversi arsip untuk memantau progres secara real-time di sini."
            action={
              <Stack direction="row" gap="8px">
                <Button variant="primary" onClick={() => setActiveNav('create')}>
                  Buat arsip
                </Button>
                {!isTauriRuntime() ? (
                  <Button onClick={seedDemoQueue} data-testid="queue-seed-demo">
                    Muat contoh antrian
                  </Button>
                ) : null}
              </Stack>
            }
          />
        ) : (
          <Stack gap="12px" style={{ paddingRight: '10px' }}>
            {visibleJobs.map((job) => {
              const badge = statusBadgeFor(job.status);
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
                    <IconButton
                      icon="close"
                      label={isActive ? 'Batalkan' : 'Hapus'}
                      size="sm"
                      variant={isActive ? 'danger' : 'default'}
                      onClick={() => void handleCancelOrRemove(job)}
                    />
                  </Stack>

                  <ProgressBar value={job.percent} />

                  <Stack direction="row" justify="space-between" align="center">
                    <Text variant="caption" tone="muted">
                      {Math.round(job.percent)}%
                    </Text>
                    <Text variant="caption" tone="muted">
                      {rightCaption}
                    </Text>
                  </Stack>
                </Box>
              );
            })}
          </Stack>
        )}
      </ScrollArea>
    </Stack>
  );
}
