import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Banner,
  Box,
  Breadcrumb,
  Button,
  ConfirmDialog,
  ContextMenu,
  DataTable,
  DropZone,
  EmptyState,
  Icon,
  IconButton,
  ImageView,
  Modal,
  PasswordField,
  ScrollArea,
  SearchField,
  SegmentedControl,
  Skeleton,
  SplitPane,
  Stack,
  Text,
  TextField,
  TreeView,
  useToastStore,
  type BreadcrumbSegment,
  type DataTableColumn,
  type TreeNodeData,
} from '@/ui';
import {
  addArchiveEntries,
  deleteArchiveEntries,
  extractArchiveJob,
  listArchive,
  previewArchiveEntry,
  renameArchiveEntry,
  testArchiveJob,
  type ArchiveEntryInfo,
  type EntryPreview,
} from '@/ipc/archive';
import { copyTextToClipboard, pickFilesDialog } from '@/ipc/dialog';
import { localizeError } from '@/i18n/errors';
import { useT } from '@/i18n/strings';
import { useAppStore } from '@/stores/useAppStore';
import { useJobStore } from '@/stores/useJobStore';
import { formatBytes, splitPathDirAndName } from '@/utils/format';
import './BrowseView.css';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

const DEMO_ENTRIES: ArchiveEntryInfo[] = [
  { path: 'assets/img/logo-primer.svg', name: 'logo-primer.svg', isDir: false, size: 12288, compressedSize: 4096, ratioPercent: 67, modifiedTimestamp: 1794441600, crc32: 0x3a2b1c4d, encrypted: false, method: 'Deflated' },
  { path: 'assets/img/hero-banner.png', name: 'hero-banner.png', isDir: false, size: 2516582, compressedSize: 2411724, ratioPercent: 4, modifiedTimestamp: 1794441600, crc32: 0x9a3f21c7, encrypted: false, method: 'Deflated' },
  { path: 'assets/img/ikon-set.fig', name: 'ikon-set.fig', isDir: false, size: 18874368, compressedSize: 6291456, ratioPercent: 67, modifiedTimestamp: 1794268800, crc32: 0x18e04491, encrypted: false, method: 'Deflated' },
  { path: 'assets/img/mockup-dashboard.png', name: 'mockup-dashboard.png', isDir: false, size: 5347737, compressedSize: 5138022, ratioPercent: 4, modifiedTimestamp: 1794182400, crc32: 0x77b410e2, encrypted: false, method: 'Deflated' },
  { path: 'docs/tipografi.pdf', name: 'tipografi.pdf', isDir: false, size: 3355443, compressedSize: 2936012, ratioPercent: 13, modifiedTimestamp: 1794096000, crc32: 0x52c81f0a, encrypted: false, method: 'Deflated' },
  { path: 'docs/catatan-revisi.md', name: 'catatan-revisi.md', isDir: false, size: 8192, compressedSize: 3072, ratioPercent: 63, modifiedTimestamp: 1794096000, crc32: 0x41aa89b2, encrypted: false, method: 'Deflated' },
  { path: 'assets/palet-warna.json', name: 'palet-warna.json', isDir: false, size: 2048, compressedSize: 1024, ratioPercent: 50, modifiedTimestamp: 1793836800, crc32: 0x8e910c33, encrypted: false, method: 'Deflated' },
];

function demoPreviewFor(entry: ArchiveEntryInfo): EntryPreview {
  if (entry.name.endsWith('.json')) {
    return {
      path: entry.path,
      kind: 'json',
      mimeType: 'application/json',
      textContent: JSON.stringify(
        {
          bgApp: '#0E0F12',
          bgSurface: '#15171B',
          accent: '#7C9CFF',
          textPrimary: '#E8EAED',
        },
        null,
        2
      ),
      base64Data: null,
      truncated: false,
    };
  }
  if (entry.name.endsWith('.md') || entry.name.endsWith('.txt')) {
    return {
      path: entry.path,
      kind: 'text',
      mimeType: 'text/plain',
      textContent: `# ${entry.name}\n\n- Perbarui ikon sidebar\n- Verifikasi rasio kompresi LZMA2 / ZSTD\n`,
      base64Data: null,
      truncated: false,
    };
  }
  if (entry.name.endsWith('.svg')) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24" fill="none" stroke="#7C9CFF" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 12h8M12 8v8"/></svg>`;
    return {
      path: entry.path,
      kind: 'image',
      mimeType: 'image/svg+xml',
      textContent: null,
      base64Data: btoa(svg),
      truncated: false,
    };
  }
  return {
    path: entry.path,
    kind: 'binaryUnsupported',
    mimeType: 'application/octet-stream',
    textContent: null,
    base64Data: null,
    truncated: false,
  };
}

function buildTreeFromEntries(entries: ArchiveEntryInfo[]): TreeNodeData[] {
  interface MutableNode {
    id: string;
    label: string;
    isFolder: boolean;
    meta?: string;
    childrenMap: Map<string, MutableNode>;
  }
  const rootMap = new Map<string, MutableNode>();

  for (const entry of entries) {
    const parts = entry.path.split('/').filter(Boolean);
    let currentMap = rootMap;
    let prefix = '';

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      prefix = prefix ? `${prefix}/${part}` : part;
      const isLast = i === parts.length - 1;
      const isFolder = !isLast || entry.isDir;

      let node = currentMap.get(part);
      if (!node) {
        node = {
          id: prefix,
          label: part,
          isFolder,
          meta: isLast && !entry.isDir ? formatBytes(entry.size) : undefined,
          childrenMap: new Map(),
        };
        currentMap.set(part, node);
      }
      currentMap = node.childrenMap;
    }
  }

  const convert = (map: Map<string, MutableNode>): TreeNodeData[] =>
    Array.from(map.values())
      .sort((a, b) => Number(b.isFolder) - Number(a.isFolder) || a.label.localeCompare(b.label))
      .map((n) => ({
        id: n.id,
        label: n.label,
        isFolder: n.isFolder,
        meta: n.meta,
        children: n.childrenMap.size > 0 ? convert(n.childrenMap) : undefined,
      }));

  return convert(rootMap);
}

function formatDateShort(unix: number | null): string {
  if (!unix) return '—';
  try {
    return new Date(unix * 1000).toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

export interface BrowseViewProps {
  externalArchivePath?: string | null;
  onConsumeExternalArchive?: () => void;
}

export function BrowseView({ externalArchivePath, onConsumeExternalArchive }: BrowseViewProps) {
  const locale = useAppStore((s) => s.locale);
  const t = useT(locale);
  const pushToast = useToastStore((s) => s.push);
  const upsertEvent = useJobStore((s) => s.upsertEvent);

  const [archivePath, setArchivePath] = useState('');
  const [entries, setEntries] = useState<ArchiveEntryInfo[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [errorInfo, setErrorInfo] = useState<ReturnType<typeof localizeError> | null>(null);

  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'table' | 'tree'>('table');
  const [currentFolder, setCurrentFolder] = useState('');
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(true);

  const [preview, setPreview] = useState<EntryPreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const [ctxMenu, setCtxMenu] = useState<{ open: boolean; x: number; y: number }>({
    open: false,
    x: 0,
    y: 0,
  });
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [archivePassword, setArchivePassword] = useState('');
  const [pwPromptOpen, setPwPromptOpen] = useState(false);
  const [pwPromptError, setPwPromptError] = useState<string | undefined>(undefined);

  const loadArchiveEntries = useCallback(
    async (path: string, overridePassword?: string) => {
      setArchivePath(path);
      setCurrentFolder('');
      setErrorInfo(null);
      setPreview(null);
      const pw = overridePassword ?? archivePassword;

      if (!isTauriRuntime()) {
        setEntries(DEMO_ENTRIES);
        setSelectedPath(DEMO_ENTRIES[1]?.path ?? DEMO_ENTRIES[0]?.path ?? null);
        return;
      }

      setLoadingList(true);
      try {
        const list = await listArchive(path, undefined, pw || undefined);
        setEntries(list);
        const firstFile = list.find((e) => !e.isDir) ?? list[0];
        setSelectedPath(firstFile?.path ?? null);
      } catch (err) {
        if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'WRONG_PASSWORD') {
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
    [locale, archivePassword]
  );

  useEffect(() => {
    if (externalArchivePath) {
      void loadArchiveEntries(externalArchivePath);
      onConsumeExternalArchive?.();
    }
  }, [externalArchivePath, loadArchiveEntries, onConsumeExternalArchive]);

  const selectedEntry = useMemo(
    () => entries.find((e) => e.path === selectedPath) ?? null,
    [entries, selectedPath]
  );

  // Load preview when selectedEntry changes
  useEffect(() => {
    if (!selectedEntry || selectedEntry.isDir || !detailOpen) {
      setPreview(null);
      return;
    }

    if (!isTauriRuntime()) {
      setPreview(demoPreviewFor(selectedEntry));
      return;
    }

    let cancelled = false;
    setLoadingPreview(true);
    void previewArchiveEntry(archivePath, selectedEntry.path, undefined, archivePassword || undefined)
      .then((res) => {
        if (!cancelled) setPreview(res);
      })
      .catch(() => {
        if (!cancelled) setPreview(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingPreview(false);
      });

    return () => {
      cancelled = true;
    };
  }, [archivePath, selectedEntry, detailOpen, archivePassword]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (currentFolder && !entry.path.startsWith(`${currentFolder}/`)) {
        return false;
      }
      if (!q) return true;
      return entry.path.toLowerCase().includes(q) || entry.name.toLowerCase().includes(q);
    });
  }, [entries, currentFolder, search]);

  const treeNodes = useMemo(() => buildTreeFromEntries(filteredEntries), [filteredEntries]);

  const totals = useMemo(() => {
    let orig = 0;
    let comp = 0;
    for (const e of entries) {
      orig += e.size;
      comp += e.compressedSize;
    }
    return { orig, comp };
  }, [entries]);

  const breadcrumbSegments: BreadcrumbSegment[] = useMemo(() => {
    const rootName = splitPathDirAndName(archivePath).name || 'arsip';
    const segs: BreadcrumbSegment[] = [{ id: '', label: rootName }];
    if (currentFolder) {
      const parts = currentFolder.split('/').filter(Boolean);
      let acc = '';
      for (const p of parts) {
        acc = acc ? `${acc}/${p}` : p;
        segs.push({ id: acc, label: p });
      }
    }
    return segs;
  }, [archivePath, currentFolder]);

  const handleOpenPicker = async () => {
    const picked = await pickFilesDialog({
      multiple: false,
      directory: false,
      title: t.browse.pickArchive,
      filters: [
        {
          name: 'Archives',
          extensions: ['zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'bz2', 'tbz2', 'xz', 'txz', 'zst', 'tzst', 'lz4', '001'],
        },
      ],
    });
    if (picked[0]) {
      await loadArchiveEntries(picked[0]);
    }
  };

  const handleAddFiles = async () => {
    if (!archivePath) return;
    if (!isTauriRuntime()) {
      const addedName = `lampiran-${entries.length + 1}.txt`;
      const newEntry: ArchiveEntryInfo = {
        path: addedName,
        name: addedName,
        isDir: false,
        size: 4096,
        compressedSize: 1536,
        ratioPercent: 63,
        modifiedTimestamp: Math.floor(Date.now() / 1000),
        crc32: 0x1234abcd,
        encrypted: false,
        method: 'Deflated',
      };
      setEntries((prev) => [...prev, newEntry]);
      setSelectedPath(addedName);
      pushToast({ tone: 'success', title: 'Entri ditambahkan', description: addedName });
      return;
    }

    const picked = await pickFilesDialog({ multiple: true, directory: false, title: t.browse.addBtn });
    if (picked.length === 0) return;
    try {
      await addArchiveEntries(archivePath, picked);
      await loadArchiveEntries(archivePath);
      pushToast({ tone: 'success', title: 'Berhasil menambah entri ke arsip' });
    } catch (err) {
      const loc = localizeError(err, locale);
      setErrorInfo(loc);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  const handleTestIntegrity = async () => {
    if (!archivePath) return;
    if (!isTauriRuntime()) {
      pushToast({
        tone: 'success',
        title: 'Uji integritas selesai',
        description: `${splitPathDirAndName(archivePath).name} lolos tanpa error`,
      });
      return;
    }
    try {
      await testArchiveJob(archivePath, (ev) => {
        upsertEvent(ev);
        if (ev.status === 'completed') {
          pushToast({
            tone: 'success',
            title: 'Uji integritas selesai',
            description: `${splitPathDirAndName(archivePath).name} lolos tanpa error`,
          });
        } else if (ev.status === 'failed' && ev.error) {
          const loc = localizeError(ev.error, locale);
          pushToast({ tone: 'danger', title: loc.title, description: loc.description });
        }
      });
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  const handleExtractSelected = async () => {
    if (!archivePath || !selectedPath) return;
    if (!isTauriRuntime()) {
      pushToast({
        tone: 'success',
        title: 'Ekstrak terpilih selesai',
        description: selectedPath,
      });
      return;
    }
    const picked = await pickFilesDialog({ multiple: false, directory: true, title: t.extract.destinationLabel });
    if (!picked[0]) return;
    try {
      await extractArchiveJob(
        {
          archivePath,
          outputDir: picked[0],
          selectedEntries: [selectedPath],
          conflictPolicy: 'rename',
          preserveTimestamps: true,
          limits: {
            maxEntries: 100_000,
            maxTotalUncompressedBytes: 16 * 1024 * 1024 * 1024,
            maxCompressionRatio: 100,
          },
          password: archivePassword || null,
        },
        (ev) => {
          upsertEvent(ev);
          if (ev.status === 'completed') {
            pushToast({ tone: 'success', title: t.extract.doneTitle, description: picked[0] });
          } else if (ev.status === 'failed' && ev.error) {
            const loc = localizeError(ev.error, locale);
            pushToast({ tone: 'danger', title: loc.title, description: loc.description });
          }
        }
      );
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  const openRenameDialog = () => {
    if (!selectedEntry) return;
    setRenameDraft(selectedEntry.path);
    setRenameOpen(true);
  };

  const confirmRename = async () => {
    if (!selectedEntry || !renameDraft.trim()) return;
    const nextPath = renameDraft.trim();
    if (!isTauriRuntime()) {
      setEntries((prev) =>
        prev.map((e) =>
          e.path === selectedEntry.path
            ? { ...e, path: nextPath, name: splitPathDirAndName(nextPath).name || nextPath }
            : e
        )
      );
      setSelectedPath(nextPath);
      setRenameOpen(false);
      pushToast({ tone: 'success', title: 'Nama diperbarui', description: nextPath });
      return;
    }

    try {
      await renameArchiveEntry(archivePath, selectedEntry.path, nextPath);
      setRenameOpen(false);
      await loadArchiveEntries(archivePath);
      setSelectedPath(nextPath);
      pushToast({ tone: 'success', title: 'Nama diperbarui', description: nextPath });
    } catch (err) {
      const loc = localizeError(err, locale);
      setErrorInfo(loc);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  const confirmDelete = async () => {
    if (!selectedEntry) return;
    const target = selectedEntry.path;
    if (!isTauriRuntime()) {
      setEntries((prev) => prev.filter((e) => e.path !== target));
      setSelectedPath(null);
      pushToast({ tone: 'warning', title: 'Entri dihapus', description: target });
      return;
    }

    try {
      await deleteArchiveEntries(archivePath, [target]);
      await loadArchiveEntries(archivePath);
      pushToast({ tone: 'warning', title: 'Entri dihapus', description: target });
    } catch (err) {
      const loc = localizeError(err, locale);
      setErrorInfo(loc);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  // Keyboard shortcuts for BrowseView (F2, Delete, Ctrl+E)
  useEffect(() => {
    if (!archivePath || !selectedEntry) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (renameOpen || deleteOpen) return;
      if (e.key === 'F2') {
        e.preventDefault();
        openRenameDialog();
      } else if (e.key === 'Delete') {
        e.preventDefault();
        setDeleteOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        void handleExtractSelected();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const columns: DataTableColumn<ArchiveEntryInfo>[] = [
    {
      key: 'name',
      header: 'Nama',
      sortable: true,
      sortValue: (r) => r.name,
      render: (r) => (
        <Stack direction="row" align="center" gap="10px">
          <Icon
            name={r.isDir ? 'folder' : 'file'}
            size={16}
            style={{ color: r.isDir ? 'var(--accent)' : 'var(--text-muted)' }}
          />
          <Text truncate>{r.name}</Text>
        </Stack>
      ),
    },
    {
      key: 'size',
      header: 'Ukuran',
      width: 90,
      sortable: true,
      sortValue: (r) => r.size,
      render: (r) => <Text tone="muted">{formatBytes(r.size, locale)}</Text>,
    },
    {
      key: 'compressed',
      header: 'Terkompresi',
      width: 100,
      sortable: true,
      sortValue: (r) => r.compressedSize,
      render: (r) => <Text tone="muted">{formatBytes(r.compressedSize, locale)}</Text>,
    },
    {
      key: 'ratio',
      header: 'Rasio',
      width: 80,
      sortable: true,
      sortValue: (r) => r.ratioPercent,
      render: (r) => <Text tone="muted">{Math.round(r.ratioPercent)}%</Text>,
    },
    {
      key: 'modified',
      header: 'Diubah',
      width: 110,
      render: (r) => <Text tone="muted">{formatDateShort(r.modifiedTimestamp)}</Text>,
    },
  ];

  const lowerArch = archivePath.toLowerCase();
  const isEditable =
    (lowerArch.endsWith('.zip') || lowerArch.endsWith('.7z')) && !/\.\d{3}$/.test(lowerArch);

  return (
    <Stack gap="16px" flex={1} style={{ minHeight: 0 }} data-testid="browse-view">
      {!archivePath ? (
        <>
          <Stack gap="4px">
            <Text as="h1" variant="h1">
              {t.browse.title}
            </Text>
            <Text tone="muted">{t.browse.subtitle}</Text>
          </Stack>

          <Box className="ap-card" style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '16px', flex: 1 }}>
            <DropZone
              label={t.browse.dropLabel}
              actionLabel={t.browse.pickArchive}
              data-testid="browse-dropzone"
              onActivate={() => void handleOpenPicker()}
              onFilesDropped={(files) => {
                const f = files[0];
                if (f) void loadArchiveEntries(f.name);
              }}
            />
            <EmptyState
              icon="folder"
              title={t.browse.emptyTitle}
              description={t.browse.emptyDesc}
              action={
                <Button variant="primary" icon="folder" onClick={() => void handleOpenPicker()}>
                  {t.browse.pickArchive}
                </Button>
              }
            />
          </Box>
        </>
      ) : (
        <>
          {/* Header row (matches Browse.dc.html) */}
          <Stack direction="row" align="center" justify="space-between" gap="12px">
            <Stack gap="4px" style={{ minWidth: 0 }}>
              <Text as="h1" variant="h1" truncate>
                {splitPathDirAndName(archivePath).name}
              </Text>
              <Stack direction="row" align="center" gap="8px" wrap="wrap">
                <Breadcrumb
                  segments={breadcrumbSegments}
                  onNavigate={(seg) => setCurrentFolder(seg.id)}
                />
                <Text tone="muted">
                  · {entries.length} item · {formatBytes(totals.orig, locale)} →{' '}
                  {formatBytes(totals.comp, locale)}
                </Text>
              </Stack>
            </Stack>

            <Stack direction="row" align="center" gap="8px" flex="none">
              <Button
                onClick={() => void handleAddFiles()}
                disabled={!isEditable}
                data-testid="browse-add-btn"
              >
                {t.browse.addBtn}
              </Button>
              <Button onClick={() => void handleTestIntegrity()} data-testid="browse-test-btn">
                {t.browse.testBtn}
              </Button>
              <Button
                variant="primary"
                disabled={!selectedPath}
                onClick={() => void handleExtractSelected()}
                data-testid="browse-extract-selected-btn"
              >
                {t.browse.extractSelectedBtn}
              </Button>
              <IconButton
                icon="more"
                label={detailOpen ? 'Tutup panel detail' : 'Buka panel detail'}
                onClick={() => setDetailOpen((v) => !v)}
                data-testid="browse-toggle-detail"
              />
            </Stack>
          </Stack>

          {errorInfo ? (
            <Banner
              tone="danger"
              title={errorInfo.title}
              description={`${errorInfo.description} ${errorInfo.suggestion}`}
              onDismiss={() => setErrorInfo(null)}
            />
          ) : null}

          {/* Toolbar row */}
          <Stack direction="row" align="center" gap="12px">
            <Box style={{ width: '320px' }}>
              <SearchField
                value={search}
                onChange={setSearch}
                placeholder={t.browse.searchPlaceholder}
                data-testid="browse-search"
              />
            </Box>
            <SegmentedControl
              value={viewMode}
              onChange={setViewMode}
              data-testid="browse-view-mode"
              options={[
                { value: 'table', label: t.browse.viewTable },
                { value: 'tree', label: t.browse.viewTree },
              ]}
            />
            <Button
              size="sm"
              variant="ghost"
              icon="folder"
              onClick={() => {
                setArchivePath('');
                setEntries([]);
                setSelectedPath(null);
              }}
            >
              Ganti arsip
            </Button>
          </Stack>

          {/* Main Browse SplitPane */}
          <Box style={{ flex: 1, minHeight: 0 }}>
            <SplitPane
              defaultSecondarySize={300}
              minSecondarySize={240}
              maxSecondarySize={420}
              secondaryOpen={detailOpen}
              primary={
                loadingList ? (
                  <Box className="ap-card" style={{ padding: '16px', flex: 1 }}>
                    <Stack gap="12px">
                      <Skeleton height="24px" width="40%" />
                      <Skeleton height="36px" />
                      <Skeleton height="36px" />
                      <Skeleton height="36px" />
                    </Stack>
                  </Box>
                ) : viewMode === 'table' ? (
                  <DataTable
                    columns={columns}
                    rows={filteredEntries}
                    getRowKey={(r) => r.path}
                    selectedKey={selectedPath}
                    onSelectRow={(r) => setSelectedPath(r.path)}
                    onRowContextMenu={(r, x, y) => {
                      setSelectedPath(r.path);
                      setCtxMenu({ open: true, x, y });
                    }}
                    height={460}
                    data-testid="browse-table"
                  />
                ) : (
                  <Box className="ap-card" style={{ padding: '12px', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                    <ScrollArea style={{ flex: 1 }}>
                      <TreeView
                        nodes={treeNodes}
                        selectedId={selectedPath}
                        onSelect={(node) => setSelectedPath(node.id)}
                        defaultExpandedIds={['assets', 'assets/img', 'docs']}
                        data-testid="browse-tree"
                      />
                    </ScrollArea>
                  </Box>
                )
              }
              secondary={
                <Box
                  className="ap-card"
                  data-testid="browse-detail-panel"
                  style={{
                    height: '100%',
                    padding: '16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '14px',
                  }}
                >
                  <Box className="ap-preview-box" data-testid="browse-preview-box">
                    {loadingPreview ? (
                      <Skeleton height="120px" width="90%" />
                    ) : preview?.kind === 'image' && preview.base64Data ? (
                      <ImageView
                        src={`data:${preview.mimeType};base64,${preview.base64Data}`}
                        alt={selectedEntry?.name ?? 'Preview'}
                      />
                    ) : (preview?.kind === 'text' || preview?.kind === 'json') &&
                      preview.textContent !== null ? (
                      <ScrollArea style={{ width: '100%', height: '100%', maxHeight: '210px' }}>
                        <Box className="ap-preview-code">{preview.textContent}</Box>
                      </ScrollArea>
                    ) : (
                      <Stack align="center" gap="6px" style={{ textAlign: 'center' }}>
                        <Icon name="file" size={22} style={{ color: 'var(--text-muted)' }} />
                        <Text variant="caption" tone="muted">
                          {selectedEntry
                            ? `${t.browse.previewPlaceholder}: ${selectedEntry.name}`
                            : t.browse.previewPlaceholder}
                        </Text>
                        {preview?.kind === 'binaryUnsupported' ? (
                          <Text variant="caption" tone="muted">
                            {t.browse.previewUnavailable}
                          </Text>
                        ) : null}
                      </Stack>
                    )}
                  </Box>

                  {selectedEntry ? (
                    <Stack gap="12px">
                      <Text weight="semibold" truncate>
                        {selectedEntry.name}
                      </Text>
                      <Stack direction="row" justify="space-between">
                        <Text tone="muted">{t.browse.metaOriginal}</Text>
                        <Text>{formatBytes(selectedEntry.size, locale)}</Text>
                      </Stack>
                      <Stack direction="row" justify="space-between">
                        <Text tone="muted">{t.browse.metaCompressed}</Text>
                        <Text>{formatBytes(selectedEntry.compressedSize, locale)}</Text>
                      </Stack>
                      <Stack direction="row" justify="space-between">
                        <Text tone="muted">{t.browse.metaMethod}</Text>
                        <Text>{selectedEntry.method}</Text>
                      </Stack>
                      <Stack direction="row" justify="space-between">
                        <Text tone="muted">{t.browse.metaCrc}</Text>
                        <Text variant="mono">
                          {selectedEntry.crc32 !== null
                            ? selectedEntry.crc32.toString(16).toUpperCase().padStart(8, '0')
                            : '—'}
                        </Text>
                      </Stack>
                      <Stack direction="row" justify="space-between">
                        <Text tone="muted">{t.browse.metaEncrypted}</Text>
                        <Badge tone={selectedEntry.encrypted ? 'paused' : 'neutral'}>
                          {selectedEntry.encrypted ? t.browse.yes : t.browse.no}
                        </Badge>
                      </Stack>
                    </Stack>
                  ) : (
                    <Text tone="muted">{t.browse.previewPlaceholder}</Text>
                  )}
                </Box>
              }
            />
          </Box>
        </>
      )}

      <ContextMenu
        open={ctxMenu.open}
        x={ctxMenu.x}
        y={ctxMenu.y}
        onClose={() => setCtxMenu((m) => ({ ...m, open: false }))}
        data-testid="browse-context-menu"
        items={[
          {
            id: 'preview',
            label: 'Pratinjau',
            shortcut: 'Space',
            onSelect: () => setDetailOpen(true),
          },
          {
            id: 'extract',
            label: 'Ekstrak ke…',
            shortcut: 'Ctrl E',
            onSelect: () => void handleExtractSelected(),
          },
          {
            id: 'rename',
            label: 'Ganti nama',
            shortcut: 'F2',
            disabled: !isEditable,
            onSelect: openRenameDialog,
          },
          {
            id: 'copy',
            label: 'Salin path',
            shortcut: 'Ctrl C',
            onSelect: () => {
              if (selectedPath) {
                void copyTextToClipboard(selectedPath);
                pushToast({ tone: 'info', title: 'Path disalin', description: selectedPath });
              }
            },
          },
          {
            id: 'delete',
            label: 'Hapus',
            shortcut: 'Del',
            danger: true,
            dividerBefore: true,
            disabled: !isEditable,
            onSelect: () => setDeleteOpen(true),
          },
        ]}
      />

      <Modal
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        title={t.browse.renameTitle}
        data-testid="browse-rename-modal"
        footer={
          <>
            <Button onClick={() => setRenameOpen(false)}>Batal</Button>
            <Button
              variant="primary"
              onClick={() => void confirmRename()}
              data-testid="browse-rename-confirm"
            >
              Simpan
            </Button>
          </>
        }
      >
        <TextField
          label={t.browse.renameLabel}
          value={renameDraft}
          onChange={setRenameDraft}
          onSubmit={() => void confirmRename()}
          data-testid="browse-rename-input"
        />
      </Modal>

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => void confirmDelete()}
        title={t.browse.deleteTitle}
        description={`${t.browse.deleteDesc} (${selectedEntry?.path ?? ''})`}
        confirmLabel="Hapus"
        destructive
        data-testid="browse-delete-confirm"
      />

      <Modal
        open={pwPromptOpen}
        onClose={() => setPwPromptOpen(false)}
        title="Masukkan Password Arsip"
        description="Arsip ini dienkripsi. Masukkan password untuk melihat isinya."
        data-testid="browse-password-modal"
        footer={
          <>
            <Button onClick={() => setPwPromptOpen(false)}>Batal</Button>
            <Button
              variant="primary"
              onClick={() => {
                setPwPromptOpen(false);
                void loadArchiveEntries(archivePath, archivePassword);
              }}
            >
              Buka Arsip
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
