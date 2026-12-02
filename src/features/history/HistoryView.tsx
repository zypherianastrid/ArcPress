import { useMemo, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  ConfirmDialog,
  EmptyState,
  Icon,
  IconButton,
  ScrollArea,
  SearchField,
  SegmentedControl,
  Stack,
  Text,
  useToastStore,
} from '@/ui';
import { copyTextToClipboard } from '@/ipc/dialog';
import { useAppStore } from '@/stores/useAppStore';
import { useJobStore } from '@/stores/useJobStore';
import { formatBytes, isArchiveFileName } from '@/utils/format';

export interface HistoryViewProps {
  onOpenInBrowse?: (archivePath: string) => void;
}

export function HistoryView({ onOpenInBrowse }: HistoryViewProps) {
  const locale = useAppStore((s) => s.locale);
  const confirmClearHistory = useAppStore((s) => s.confirmClearHistory);
  const pushToast = useToastStore((s) => s.push);
  const history = useJobStore((s) => s.history);
  const removeHistoryItem = useJobStore((s) => s.removeHistoryItem);
  const clearHistory = useJobStore((s) => s.clearHistory);

  const [filter, setFilter] = useState<'all' | 'completed' | 'failed'>('all');
  const [search, setSearch] = useState('');
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return history.filter((item) => {
      if (filter === 'completed' && item.status !== 'completed') return false;
      if (filter === 'failed' && item.status === 'completed') return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.outputPath?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [history, filter, search]);

  return (
    <Stack gap="16px" flex={1} style={{ minHeight: 0 }} data-testid="history-view">
      <Stack direction="row" align="center" justify="space-between" gap="12px" wrap="wrap">
        <Stack gap="4px">
          <Text as="h1" variant="h1">
            Riwayat
          </Text>
          <Text tone="muted">Catatan pekerjaan yang tersimpan lokal di perangkat ini.</Text>
        </Stack>

        {history.length > 0 ? (
          <Button
            variant="danger"
            size="sm"
            icon="trash"
            onClick={() => {
              if (confirmClearHistory) {
                setConfirmClearOpen(true);
              } else {
                clearHistory();
              }
            }}
            data-testid="history-clear-btn"
          >
            Bersihkan riwayat
          </Button>
        ) : null}
      </Stack>

      <Stack direction="row" align="center" gap="12px" wrap="wrap">
        <Box style={{ width: '300px' }}>
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder="Cari riwayat arsip…"
            data-testid="history-search"
          />
        </Box>
        <SegmentedControl
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: `Semua (${history.length})` },
            {
              value: 'completed',
              label: `Selesai (${history.filter((h) => h.status === 'completed').length})`,
            },
            {
              value: 'failed',
              label: `Gagal/Batal (${history.filter((h) => h.status !== 'completed').length})`,
            },
          ]}
        />
      </Stack>

      <ScrollArea style={{ flex: 1 }}>
        {filtered.length === 0 ? (
          <EmptyState
            icon="history"
            title="Belum ada riwayat pekerjaan"
            description="Setiap operasi kompresi, ekstrak, uji integritas, atau konversi yang selesai akan tercatat otomatis di sini."
          />
        ) : (
          <Stack gap="10px" style={{ paddingRight: '10px' }}>
            {filtered.map((item) => {
              const badgeTone =
                item.status === 'completed'
                  ? 'success'
                  : item.status === 'failed'
                    ? 'danger'
                    : 'waiting';
              const badgeText =
                item.status === 'completed'
                  ? 'Selesai'
                  : item.status === 'failed'
                    ? 'Gagal'
                    : 'Dibatalkan';
              const dateText = new Date(item.finishedAt).toLocaleString('id-ID', {
                dateStyle: 'short',
                timeStyle: 'short',
              });

              return (
                <Box
                  key={item.id}
                  className="ap-file-row"
                  data-testid={`history-row-${item.id}`}
                  style={{ height: 'auto', padding: '12px 14px' }}
                >
                  <Box className="ap-file-icon" aria-hidden="true">
                    <Icon
                      name={item.kind === 'extract' ? 'extract' : 'archive'}
                      size={16}
                    />
                  </Box>
                  <Stack flex={1} gap="2px" style={{ minWidth: 0 }}>
                    <Stack direction="row" align="center" gap="8px">
                      <Text weight="medium" truncate>
                        {item.title}
                      </Text>
                      <Badge tone={badgeTone}>{badgeText}</Badge>
                    </Stack>
                    <Text variant="caption" tone="muted" truncate>
                      {item.outputPath ?? item.errorMessage ?? '—'} ·{' '}
                      {formatBytes(item.totalBytes, locale)} · {dateText}
                    </Text>
                  </Stack>

                  {item.outputPath && isArchiveFileName(item.outputPath) && onOpenInBrowse ? (
                    <Button
                      size="sm"
                      icon="folder"
                      onClick={() => onOpenInBrowse(item.outputPath!)}
                    >
                      Jelajah
                    </Button>
                  ) : null}

                  {item.outputPath ? (
                    <IconButton
                      icon="copy"
                      label="Salin path"
                      size="sm"
                      onClick={() => {
                        void copyTextToClipboard(item.outputPath!);
                        pushToast({
                          tone: 'info',
                          title: 'Path disalin',
                          description: item.outputPath!,
                        });
                      }}
                    />
                  ) : null}
                  <IconButton
                    icon="close"
                    label="Hapus riwayat"
                    size="sm"
                    onClick={() => removeHistoryItem(item.id)}
                  />
                </Box>
              );
            })}
          </Stack>
        )}
      </ScrollArea>

      <ConfirmDialog
        open={confirmClearOpen}
        onClose={() => setConfirmClearOpen(false)}
        onConfirm={clearHistory}
        title="Bersihkan seluruh riwayat?"
        description="Catatan pekerjaan lokal akan dihapus permanen. File arsip Anda di disk tidak akan terhapus."
        confirmLabel="Bersihkan"
        destructive
      />
    </Stack>
  );
}
