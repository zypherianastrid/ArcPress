import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Banner,
  Box,
  Breadcrumb,
  Button,
  DataTable,
  Icon,
  Modal,
  PasswordField,
  PathField,
  ProgressBar,
  Skeleton,
  Stack,
  Text,
  useToastStore,
  type BreadcrumbSegment,
  type DataTableColumn,
} from '@/ui';
import {
  extractArchiveJob,
  listArchive,
  testArchiveJob,
  type ArchiveEntryInfo,
} from '@/ipc/archive';
import { pickFilesDialog } from '@/ipc/dialog';
import { revealInExplorer } from '@/ipc/system';
import { localizeError } from '@/i18n/errors';
import { useT } from '@/i18n/strings';
import { useAppStore } from '@/stores/useAppStore';
import { useJobStore } from '@/stores/useJobStore';
import { isTauriRuntime } from '@/utils/env';
import {
  formatBytes,
  formatEta,
  formatSpeed,
  isExecutableEntryName,
  proposeExtractFolder,
  splitPathDirAndName,
} from '@/utils/format';

export interface MiniArchiveViewProps {
  archivePath: string;
  onExpandToFull: (archivePath: string) => void;
}

const DEMO_MINI_ENTRIES: ArchiveEntryInfo[] = [
  {
    path: 'README.txt',
    name: 'README.txt',
    isDir: false,
    size: 4096,
    compressedSize: 1840,
    ratioPercent: 55,
    modifiedTimestamp: 1794441600,
    crc32: 0x1a2b3c4d,
    encrypted: false,
    method: 'Deflated',
  },
  {
    path: 'data/config.json',
    name: 'config.json',
    isDir: false,
    size: 16384,
    compressedSize: 4120,
    ratioPercent: 75,
    modifiedTimestamp: 1794441600,
    crc32: 0x9b8c7d6e,
    encrypted: false,
    method: 'Deflated',
  },
  {
    path: 'bin/package.bin',
    name: 'package.bin',
    isDir: false,
    size: 524288,
    compressedSize: 210944,
    ratioPercent: 60,
    modifiedTimestamp: 1794441600,
    crc32: 0x55aa33cc,
    encrypted: false,
    method: 'Deflated',
  },
];

export function MiniArchiveView({ archivePath, onExpandToFull }: MiniArchiveViewProps) {
  const locale = useAppStore((s) => s.locale);
  const preserveZoneId = useAppStore((s) => s.preserveZoneId);
  const openFolderAfterExtract = useAppStore((s) => s.openFolderAfterExtract);
  const t = useT(locale);
  const pushToast = useToastStore((s) => s.push);
  const upsertEvent = useJobStore((s) => s.upsertEvent);
  const jobsMap = useJobStore((s) => s.jobs);

  const [entries, setEntries] = useState<ArchiveEntryInfo[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [currentFolder, setCurrentFolder] = useState('');
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [destDir, setDestDir] = useState(() =>
    proposeExtractFolder(archivePath, 'archiveFolder', '')
  );
  const [archivePassword, setArchivePassword] = useState('');
  const [pwPromptOpen, setPwPromptOpen] = useState(false);
  const [pwPromptError, setPwPromptError] = useState<string | undefined>(undefined);
  const [errorInfo, setErrorInfo] = useState<ReturnType<typeof localizeError> | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [doneDir, setDoneDir] = useState<string | null>(null);

  const loadArchive = useCallback(
    async (path: string, overridePw?: string) => {
      setCurrentFolder('');
      setErrorInfo(null);
      setDoneDir(null);
      setDestDir(proposeExtractFolder(path, 'archiveFolder', ''));
      const pw = overridePw ?? archivePassword;

      if (!isTauriRuntime()) {
        setEntries(DEMO_MINI_ENTRIES);
        setSelectedPath(DEMO_MINI_ENTRIES[0]?.path ?? null);
        return;
      }

      setLoadingList(true);
      try {
        const list = await listArchive(path, undefined, pw || undefined);
        setEntries(list);
        setSelectedPath(list[0]?.path ?? null);
      } catch (err) {
        if (
          err &&
          typeof err === 'object' &&
          'code' in err &&
          (err as { code?: string }).code === 'WRONG_PASSWORD'
        ) {
          setPwPromptError(pw ? localizeError(err, locale).description : undefined);
          setPwPromptOpen(true);
        } else {
          setErrorInfo(localizeError(err, locale));
        }
        setEntries([]);
      } finally {
        setLoadingList(false);
      }
    },
    [archivePassword, locale]
  );

  useEffect(() => {
    void loadArchive(archivePath);
  }, [archivePath, loadArchive]);

  const visibleEntries = useMemo(
    () =>
      entries.filter((e) => {
        if (!currentFolder) return true;
        return e.path.startsWith(`${currentFolder}/`);
      }),
    [entries, currentFolder]
  );

  const totalSize = useMemo(
    () => entries.reduce((sum, e) => sum + e.size, 0),
    [entries]
  );

  const breadcrumbSegments: BreadcrumbSegment[] = useMemo(() => {
    const rootName = splitPathDirAndName(archivePath).name || 'arsip';
    const segs: BreadcrumbSegment[] = [{ id: '', label: rootName }];
    if (currentFolder) {
      let acc = '';
      for (const part of currentFolder.split('/').filter(Boolean)) {
        acc = acc ? `${acc}/${part}` : part;
        segs.push({ id: acc, label: part });
      }
    }
    return segs;
  }, [archivePath, currentFolder]);

  const activeJob = activeJobId ? jobsMap[activeJobId] : undefined;
  const isRunning =
    activeJob?.status === 'running' ||
    activeJob?.status === 'queued' ||
    activeJob?.status === 'paused';

  const handleExtractAll = async () => {
    const targetDir =
      destDir.trim() || proposeExtractFolder(archivePath, 'archiveFolder', '');
    setDoneDir(null);
    setErrorInfo(null);

    if (!isTauriRuntime()) {
      const simId = `mini-ext-${Date.now()}`;
      setActiveJobId(simId);
      upsertEvent({
        jobId: simId,
        kind: 'extract',
        title: splitPathDirAndName(archivePath).name,
        status: 'completed',
        percent: 100,
        processedBytes: Math.max(totalSize, 2048),
        totalBytes: Math.max(totalSize, 2048),
        speedBytesPerSec: 180 * 1024 * 1024,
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
      return;
    }

    try {
      const jobId = await extractArchiveJob(
        {
          archivePath,
          outputDir: targetDir,
          selectedEntries: null,
          conflictPolicy: 'rename',
          preserveTimestamps: true,
          limits: {
            maxEntries: 100_000,
            maxTotalUncompressedBytes: 16 * 1024 * 1024 * 1024,
            maxCompressionRatio: 100,
          },
          password: archivePassword || null,
          smartExtract: false,
          eliminateDupRoot: true,
          preserveZoneId,
        },
        (ev) => {
          upsertEvent(ev);
          if (ev.status === 'completed') {
            const out = ev.outputPath ?? targetDir;
            setDoneDir(out);
            if (openFolderAfterExtract) {
              void revealInExplorer(out);
            }
            pushToast({ tone: 'success', title: t.extract.doneTitle, description: out });
          } else if (ev.status === 'failed' && ev.error) {
            if (ev.error.code === 'WRONG_PASSWORD') {
              setPwPromptError(
                archivePassword ? localizeError(ev.error, locale).description : undefined
              );
              setPwPromptOpen(true);
              return;
            }
            const loc = localizeError(ev.error, locale);
            setErrorInfo(loc);
            pushToast({ tone: 'danger', title: loc.title, description: loc.description });
          }
        }
      );
      setActiveJobId(jobId);
    } catch (err) {
      const loc = localizeError(err, locale);
      setErrorInfo(loc);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  const handleTest = async () => {
    if (!isTauriRuntime()) {
      pushToast({
        tone: 'success',
        title: locale === 'en' ? 'Integrity verified' : 'Integritas valid',
        description: `${entries.length} entri bebas error.`,
      });
      return;
    }
    try {
      await testArchiveJob(
        archivePath,
        (ev) => {
          upsertEvent(ev);
          if (ev.status === 'completed') {
            pushToast({
              tone: 'success',
              title: locale === 'en' ? 'Integrity verified' : 'Integritas valid',
              description: splitPathDirAndName(archivePath).name,
            });
          } else if (ev.status === 'failed' && ev.error) {
            const loc = localizeError(ev.error, locale);
            pushToast({ tone: 'danger', title: loc.title, description: loc.description });
          }
        },
        undefined,
        archivePassword || undefined
      );
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  const columns: DataTableColumn<ArchiveEntryInfo>[] = useMemo(
    () => [
      {
        key: 'name',
        header: locale === 'en' ? 'Name' : 'Nama',
        sortable: true,
        sortValue: (r) => r.name,
        render: (r) => (
          <Stack direction="row" align="center" gap="8px">
            <Icon
              name={r.isDir ? 'folder' : 'file'}
              size={15}
              style={{ color: r.isDir ? 'var(--accent)' : 'var(--text-muted)' }}
            />
            <Text truncate>{r.path}</Text>
          </Stack>
        ),
      },
      {
        key: 'size',
        header: locale === 'en' ? 'Size' : 'Ukuran',
        width: 90,
        sortable: true,
        sortValue: (r) => r.size,
        render: (r) => <Text tone="muted">{formatBytes(r.size, locale)}</Text>,
      },
      {
        key: 'method',
        header: locale === 'en' ? 'Method' : 'Metode',
        width: 110,
        render: (r) => <Text tone="muted" truncate>{r.method}</Text>,
      },
    ],
    [locale]
  );

  return (
    <Stack gap="12px" flex={1} style={{ minHeight: 0 }} data-testid="mini-archive-window">
      {/* Compact WinRAR-style Header & Toolbar */}
      <Stack direction="row" align="center" justify="space-between" gap="10px" wrap="wrap">
        <Stack gap="2px" style={{ minWidth: 0, flex: 1 }}>
          <Text as="h1" variant="title" truncate>
            {splitPathDirAndName(archivePath).name}
          </Text>
          <Breadcrumb
            segments={breadcrumbSegments}
            onNavigate={(seg) => setCurrentFolder(seg.id)}
          />
        </Stack>
        <Stack direction="row" gap="8px" align="center">
          <Button
            variant="primary"
            icon="extract"
            loading={isRunning}
            onClick={() => void handleExtractAll()}
            data-testid="mini-extract-all-btn"
          >
            {locale === 'en' ? 'Extract All' : 'Ekstrak Semua'}
          </Button>
          <Button
            size="sm"
            onClick={() => void handleTest()}
            data-testid="mini-test-btn"
          >
            {t.browse.testBtn}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onExpandToFull(archivePath)}
            data-testid="mini-expand-btn"
          >
            {locale === 'en' ? 'Full Window' : 'Tampilan Penuh'}
          </Button>
        </Stack>
      </Stack>

      {/* Default Destination Strip (same folder as source + folder named after archive) */}
      <PathField
        label={locale === 'en' ? 'Extract destination folder (auto-created)' : 'Folder tujuan ekstrak (otomatis dibuat)'}
        value={destDir}
        onChange={setDestDir}
        data-testid="mini-dest-path"
        onBrowse={() =>
          void pickFilesDialog({
            multiple: false,
            directory: true,
            title: t.extract.destinationLabel,
          }).then((p) => p[0] && setDestDir(p[0]))
        }
      />

      {errorInfo ? (
        <Banner
          tone="danger"
          title={errorInfo.title}
          description={`${errorInfo.description} ${errorInfo.suggestion}`}
          onDismiss={() => setErrorInfo(null)}
        />
      ) : null}

      {entries.some((e) => !e.isDir && isExecutableEntryName(e.path)) ? (
        <Banner
          tone="warning"
          title={t.extract.executableWarningTitle}
          description={t.extract.executableWarningDesc}
          data-testid="mini-executable-warning"
        />
      ) : null}

      {isRunning && activeJob ? (
        <Stack gap="6px">
          <Stack direction="row" justify="space-between" align="center">
            <Badge tone="running">{locale === 'en' ? 'Extracting…' : 'Mengekstrak…'}</Badge>
            <Text variant="caption" tone="muted">
              {Math.round(activeJob.percent)}% · {formatSpeed(activeJob.speedBytesPerSec, locale)} · ETA{' '}
              {formatEta(activeJob.etaSeconds)}
            </Text>
          </Stack>
          <ProgressBar value={activeJob.percent} />
        </Stack>
      ) : null}

      {doneDir ? (
        <Box
          className="ap-card"
          data-testid="mini-done-banner"
          style={{
            padding: '10px 12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
          }}
        >
          <Stack direction="row" align="center" gap="8px" style={{ minWidth: 0, flex: 1 }}>
            <Badge tone="success">{locale === 'en' ? 'Done' : 'Selesai'}</Badge>
            <Text truncate>{doneDir}</Text>
          </Stack>
          <Button
            size="sm"
            icon="folder"
            onClick={() => void revealInExplorer(doneDir)}
            data-testid="mini-open-result-btn"
          >
            {t.extract.openFolder}
          </Button>
        </Box>
      ) : null}

      {/* Compact Archive Content Table */}
      <Box style={{ flex: 1, minHeight: 0 }}>
        {loadingList ? (
          <Box className="ap-card" style={{ padding: '14px' }}>
            <Stack gap="10px">
              <Skeleton height="28px" />
              <Skeleton height="28px" />
              <Skeleton height="28px" />
            </Stack>
          </Box>
        ) : (
          <DataTable
            columns={columns}
            rows={visibleEntries}
            getRowKey={(r) => r.path}
            selectedKey={selectedPath}
            onSelectRow={(row) => {
              if (row.isDir) {
                setCurrentFolder(row.path);
              } else {
                setSelectedPath(row.path);
              }
            }}
            height={250}
            data-testid="mini-table"
          />
        )}
      </Box>

      <Modal
        open={pwPromptOpen}
        onClose={() => setPwPromptOpen(false)}
        title={locale === 'en' ? 'Archive Password Required' : 'Masukkan Password Arsip'}
        description={
          locale === 'en'
            ? 'This archive is encrypted. Enter its password to inspect or extract.'
            : 'Arsip ini terenkripsi. Masukkan password untuk melihat atau mengekstrak isinya.'
        }
        data-testid="mini-password-modal"
        footer={
          <>
            <Button onClick={() => setPwPromptOpen(false)}>Batal</Button>
            <Button
              variant="primary"
              onClick={() => {
                setPwPromptOpen(false);
                void loadArchive(archivePath, archivePassword);
              }}
            >
              OK
            </Button>
          </>
        }
      >
        <PasswordField
          label="Password"
          value={archivePassword}
          onChange={setArchivePassword}
          error={pwPromptError}
          showStrengthMeter={false}
        />
      </Modal>
    </Stack>
  );
}
