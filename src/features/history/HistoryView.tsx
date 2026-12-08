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
import { saveHistoryCsv } from '@/ipc/archive';
import { copyTextToClipboard, pickSaveFileDialog } from '@/ipc/dialog';
import { useT } from '@/i18n/strings';
import { useAppStore } from '@/stores/useAppStore';
import { useJobStore } from '@/stores/useJobStore';
import { isTauriRuntime } from '@/utils/env';
import { formatBytes, isArchiveFileName } from '@/utils/format';

// [OPTIMASI-17] RFC-4180 CSV serializer with formula-injection neutralization
function escapeCsvCell(raw: string | number | null | undefined): string {
  const s = raw === null || raw === undefined ? '' : String(raw);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export interface HistoryViewProps {
  onOpenInBrowse?: (archivePath: string) => void;
}

export function HistoryView({ onOpenInBrowse }: HistoryViewProps) {
  const locale = useAppStore((s) => s.locale);
  const t = useT(locale);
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

  const handleExportCsv = async () => {
    const header = ['id', 'kind', 'title', 'status', 'totalBytes', 'outputPath', 'finishedAt'];
    const lines = [
      header.map(escapeCsvCell).join(','),
      ...filtered.map((item) =>
        [
          item.id,
          item.kind,
          item.title,
          item.status,
          item.totalBytes,
          item.outputPath ?? item.errorMessage ?? '',
          new Date(item.finishedAt).toISOString(),
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];
    const csv = `${lines.join('\r\n')}\r\n`;

    if (!isTauriRuntime()) {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'arcpress-history.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      pushToast({
        tone: 'success',
        title: locale === 'en' ? 'CSV report exported' : 'Laporan CSV diekspor',
        description: `${filtered.length} baris`,
      });
      return;
    }

    const picked = await pickSaveFileDialog('arcpress-history.csv', [
      { name: 'CSV Report', extensions: ['csv'] },
    ]);
    if (!picked) return;
    try {
      const saved = await saveHistoryCsv(picked, csv);
      pushToast({
        tone: 'success',
        title: locale === 'en' ? 'CSV report exported' : 'Laporan CSV diekspor',
        description: saved,
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: locale === 'en' ? 'CSV export failed' : 'Ekspor CSV gagal',
        description: String(err),
      });
    }
  };

  return (
    <Stack gap="16px" flex={1} style={{ minHeight: 0 }} data-testid="history-view">
      <Stack direction="row" align="center" justify="space-between" gap="12px" wrap="wrap">
        <Stack gap="4px">
          <Text as="h1" variant="h1">
            {t.history.title}
          </Text>
          <Text tone="muted">{t.history.subtitle}</Text>
        </Stack>

        {history.length > 0 ? (
          <Stack direction="row" gap="8px">
            <Button
              size="sm"
              icon="copy"
              onClick={() => void handleExportCsv()}
              data-testid="history-export-csv"
            >
              {locale === 'en' ? 'Export CSV' : 'Ekspor CSV'}
            </Button>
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
              {t.history.clearBtn}
            </Button>
          </Stack>
        ) : null}
      </Stack>

      <Stack direction="row" align="center" gap="12px" wrap="wrap">
        <Box style={{ width: '300px' }}>
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder={t.history.searchPlaceholder}
            data-testid="history-search"
          />
        </Box>
        <SegmentedControl
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: `${locale === 'en' ? 'All' : 'Semua'} (${history.length})`, icon: 'history' },
            {
              value: 'completed',
              label: `${locale === 'en' ? 'Done' : 'Selesai'} (${history.filter((h) => h.status === 'completed').length})`,
              icon: 'check',
            },
            {
              value: 'failed',
              label: `${locale === 'en' ? 'Failed/Cancelled' : 'Gagal/Batal'} (${history.filter((h) => h.status !== 'completed').length})`,
              icon: 'error',
            },
          ]}
        />
      </Stack>

      {filtered.length === 0 ? (
        <Box className="ap-card" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          <EmptyState
            icon="history"
            surface="quiet"
            title={t.history.emptyTitle}
            description={t.history.emptyDesc}
          />
        </Box>
      ) : (
        <ScrollArea style={{ flex: 1 }}>
          <Stack gap="6px" style={{ paddingRight: '10px' }}>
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
              const dateText = new Date(item.finishedAt).toLocaleString(
                locale === 'en' ? 'en-US' : 'id-ID',
                {
                  dateStyle: 'short',
                  timeStyle: 'short',
                }
              );

              return (
                <Box
                  key={item.id}
                  className="ap-file-row"
                  data-testid={`history-row-${item.id}`}
                >
                  <Box className="ap-file-icon" aria-hidden="true">
                    <Icon
                      name={item.kind === 'extract' ? 'extract' : 'archive'}
                      size={18}
                    />
                  </Box>
                  <Stack flex={1} gap="2px" style={{ minWidth: 0 }}>
                    <Stack direction="row" align="center" gap="10px">
                      <Text weight="semibold" truncate>
                        {item.title}
                      </Text>
                      <Badge tone={badgeTone}>{badgeText}</Badge>
                    </Stack>
                    <Text variant="mono" tone="muted" truncate>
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
                      {t.history.browseAction}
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
        </ScrollArea>
      )}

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
