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
  getArchiveComment,
  listArchive,
  previewArchiveEntry,
  renameArchiveEntry,
  setArchiveComment as saveArchiveCommentIpc,
  testArchiveJob,
  type ArchiveEntryInfo,
  type EntryPreview,
} from '@/ipc/archive';
import { copyTextToClipboard, pickFilesDialog } from '@/ipc/dialog';
import {
  listLocalDirectory,
  revealInExplorer,
  type LocalDirEntry,
  type LocalDirListing,
} from '@/ipc/system';
import { localizeError } from '@/i18n/errors';
import { useT } from '@/i18n/strings';
import { useAppStore } from '@/stores/useAppStore';
import { useJobStore } from '@/stores/useJobStore';
import { isTauriRuntime } from '@/utils/env';
import {
  ARCHIVE_PICKER_EXTENSIONS,
  formatBytes,
  isExecutableEntryName,
  proposeExtractFolder,
  splitPathDirAndName,
} from '@/utils/format';
import './BrowseView.css';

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

function formatDateShort(unix: number | null, locale: 'id' | 'en'): string {
  if (!unix) return '—';
  try {
    return new Date(unix * 1000).toLocaleDateString(locale === 'en' ? 'en-US' : 'id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

export interface BrowseViewProps {
  active?: boolean;
  externalArchivePath?: string | null;
  onConsumeExternalArchive?: () => void;
}

export function BrowseView({
  active = true,
  externalArchivePath,
  onConsumeExternalArchive,
}: BrowseViewProps) {
  const locale = useAppStore((s) => s.locale);
  const preserveZoneId = useAppStore((s) => s.preserveZoneId);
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
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set());
  const [detailOpen, setDetailOpen] = useState(true);
  const [infoOpen, setInfoOpen] = useState(false);
  const [archiveComment, setArchiveComment] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [savingComment, setSavingComment] = useState(false);
  const [dualPane, setDualPane] = useState(false);
  const [localListing, setLocalListing] = useState<LocalDirListing | null>(null);
  const [localSelectedPath, setLocalSelectedPath] = useState<string | null>(null);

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
      setArchiveComment(null);
      setCommentDraft('');
      const pw = overridePassword ?? archivePassword;

      if (!isTauriRuntime()) {
        const lower = path.toLowerCase();
        if (lower.endsWith('.asar')) {
          const demoAsar: ArchiveEntryInfo[] = [
            { path: 'package.json', name: 'package.json', isDir: false, size: 1420, compressedSize: 1420, ratioPercent: 0, modifiedTimestamp: null, crc32: null, encrypted: false, method: 'ASAR' },
            { path: 'dist/main.js', name: 'main.js', isDir: false, size: 32768, compressedSize: 32768, ratioPercent: 0, modifiedTimestamp: null, crc32: null, encrypted: false, method: 'ASAR' },
            { path: 'dist/preload.js', name: 'preload.js', isDir: false, size: 4096, compressedSize: 4096, ratioPercent: 0, modifiedTimestamp: null, crc32: null, encrypted: false, method: 'ASAR' },
          ];
          setEntries(demoAsar);
          setSelectedPath(demoAsar[0]!.path);
        } else if (lower.endsWith('.iso')) {
          const demoIso: ArchiveEntryInfo[] = [
            { path: 'README.TXT', name: 'README.TXT', isDir: false, size: 2048, compressedSize: 2048, ratioPercent: 0, modifiedTimestamp: null, crc32: null, encrypted: false, method: 'ISO 9660 + Joliet' },
            { path: 'boot/grub.cfg', name: 'grub.cfg', isDir: false, size: 4096, compressedSize: 4096, ratioPercent: 0, modifiedTimestamp: null, crc32: null, encrypted: false, method: 'ISO 9660 + Joliet' },
          ];
          setEntries(demoIso);
          setSelectedPath(demoIso[0]!.path);
        } else if (lower.endsWith('.rar') || /\.r\d{2}$/.test(lower)) {
          const demoRar: ArchiveEntryInfo[] = [
            { path: 'release-notes.txt', name: 'release-notes.txt', isDir: false, size: 4096, compressedSize: 1620, ratioPercent: 60.4, modifiedTimestamp: 1794441600, crc32: 0x3a2b1c4d, encrypted: false, method: 'RAR5 (m3)' },
            { path: 'assets/preview.png', name: 'preview.png', isDir: false, size: 1245184, compressedSize: 1210400, ratioPercent: 2.8, modifiedTimestamp: 1794441600, crc32: 0x8c4f1901, encrypted: false, method: 'RAR5 (m0)' },
          ];
          setEntries(demoRar);
          setSelectedPath(demoRar[0]!.path);
        } else if (lower.includes('installer')) {
          const demoWithExe: ArchiveEntryInfo[] = [
            {
              path: 'setup-assistant.exe',
              name: 'setup-assistant.exe',
              isDir: false,
              size: 1024 * 512,
              compressedSize: 212 * 1024,
              ratioPercent: 58,
              modifiedTimestamp: 1794441600,
              crc32: 0x4b12ef01,
              encrypted: false,
              method: 'Deflated',
            },
            ...DEMO_ENTRIES,
          ];
          setEntries(demoWithExe);
          setSelectedPath(demoWithExe[0]!.path);
        } else {
          setEntries(DEMO_ENTRIES);
          setSelectedPath(DEMO_ENTRIES[1]?.path ?? DEMO_ENTRIES[0]?.path ?? null);
        }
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
          extensions: ARCHIVE_PICKER_EXTENSIONS,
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
      // [OPTIMASI-03] Propagate archivePassword cleanly for encrypted ZIP/7z edits
      await addArchiveEntries(archivePath, picked, archivePassword || undefined);
      await loadArchiveEntries(archivePath, archivePassword || undefined);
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
      await testArchiveJob(
        archivePath,
        (ev) => {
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
        },
        undefined,
        archivePassword || undefined
      );
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  const handleExtractAllDefault = async () => {
    if (!archivePath) return;
    const defaultDir = proposeExtractFolder(archivePath, 'archiveFolder', '');
    if (!isTauriRuntime()) {
      pushToast({
        tone: 'success',
        title: t.extract.doneTitle,
        description: defaultDir,
      });
      return;
    }
    try {
      await extractArchiveJob(
        {
          archivePath,
          outputDir: defaultDir,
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
            const out = ev.outputPath ?? defaultDir;
            void revealInExplorer(out);
            pushToast({ tone: 'success', title: t.extract.doneTitle, description: out });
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

  const handleExtractSelected = async () => {
    const selectedList =
      selectedPaths.size > 0
        ? Array.from(selectedPaths)
        : selectedPath
          ? [selectedPath]
          : [];
    if (!archivePath || selectedList.length === 0) return;
    if (!isTauriRuntime()) {
      pushToast({
        tone: 'success',
        title: 'Ekstrak terpilih selesai',
        description:
          selectedList.length > 1 ? `${selectedList.length} item` : selectedList[0]!,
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
          selectedEntries: selectedList,
          conflictPolicy: 'rename',
          preserveTimestamps: true,
          limits: {
            maxEntries: 100_000,
            maxTotalUncompressedBytes: 16 * 1024 * 1024 * 1024,
            maxCompressionRatio: 100,
          },
          password: archivePassword || null,
          smartExtract: false,
          eliminateDupRoot: false,
          preserveZoneId,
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
      await renameArchiveEntry(
        archivePath,
        selectedEntry.path,
        nextPath,
        archivePassword || undefined
      );
      setRenameOpen(false);
      await loadArchiveEntries(archivePath, archivePassword || undefined);
      setSelectedPath(nextPath);
      pushToast({ tone: 'success', title: 'Nama diperbarui', description: nextPath });
    } catch (err) {
      const loc = localizeError(err, locale);
      setErrorInfo(loc);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  const confirmDelete = async () => {
    const deleteTargets =
      selectedPaths.size > 0
        ? Array.from(selectedPaths)
        : selectedEntry
          ? [selectedEntry.path]
          : [];
    if (deleteTargets.length === 0) return;
    if (!isTauriRuntime()) {
      const delSet = new Set(deleteTargets);
      setEntries((prev) => prev.filter((e) => !delSet.has(e.path)));
      setSelectedPath(null);
      setSelectedPaths(new Set());
      pushToast({
        tone: 'warning',
        title: 'Entri dihapus',
        description:
          deleteTargets.length > 1 ? `${deleteTargets.length} item` : deleteTargets[0]!,
      });
      return;
    }

    try {
      await deleteArchiveEntries(archivePath, deleteTargets, archivePassword || undefined);
      setSelectedPaths(new Set());
      await loadArchiveEntries(archivePath, archivePassword || undefined);
      pushToast({
        tone: 'warning',
        title: 'Entri dihapus',
        description:
          deleteTargets.length > 1 ? `${deleteTargets.length} item` : deleteTargets[0]!,
      });
    } catch (err) {
      const loc = localizeError(err, locale);
      setErrorInfo(loc);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  const openInfoModal = useCallback(() => {
    setInfoOpen(true);
    if (isTauriRuntime() && archivePath) {
      void getArchiveComment(archivePath)
        .then((c) => {
          setArchiveComment(c);
          setCommentDraft(c ?? '');
        })
        .catch(() => {
          setArchiveComment(null);
          setCommentDraft('');
        });
    } else {
      setCommentDraft(archiveComment ?? '');
    }
  }, [archivePath, archiveComment]);

  // [OPTIMASI-14] Persist ZIP central-directory comment via Tauri IPC (or local preview state)
  const handleSaveComment = async () => {
    const nextComment = commentDraft.trim();
    if (!isTauriRuntime()) {
      setArchiveComment(nextComment || null);
      pushToast({
        tone: 'success',
        title: locale === 'en' ? 'Archive comment saved' : 'Komentar arsip tersimpan',
      });
      return;
    }
    setSavingComment(true);
    try {
      await saveArchiveCommentIpc(archivePath, nextComment);
      setArchiveComment(nextComment || null);
      pushToast({
        tone: 'success',
        title: locale === 'en' ? 'Archive comment saved' : 'Komentar arsip tersimpan',
      });
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    } finally {
      setSavingComment(false);
    }
  };

  const navigateUpFolder = useCallback(() => {
    if (!currentFolder) return;
    const idx = currentFolder.lastIndexOf('/');
    setCurrentFolder(idx > 0 ? currentFolder.slice(0, idx) : '');
  }, [currentFolder]);

  // [OPTIMASI-08 + OPTIMASI-NANAZIP] Memoized keyboard shortcuts matching NanaZip File Manager:
  // F2 Rename, F3/Space Preview, F5 Extract, F9 Toggle Detail Pane, Del Delete, Backspace Up Folder, Alt+Enter Info, Ctrl+A Select All
  useEffect(() => {
    if (!active || !archivePath) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (renameOpen || deleteOpen || pwPromptOpen || infoOpen) return;
      const targetEl = e.target as HTMLElement | null;
      const isTyping = targetEl?.getAttribute('contenteditable') === 'true';

      if (e.key === 'F8') {
        e.preventDefault();
        setDualPane((v) => !v);
      } else if (e.key === 'F9') {
        e.preventDefault();
        setDetailOpen((v) => !v);
      } else if (e.altKey && e.key === 'Enter') {
        e.preventDefault();
        openInfoModal();
      } else if (e.key === 'Backspace' && !isTyping) {
        e.preventDefault();
        navigateUpFolder();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !isTyping) {
        e.preventDefault();
        setSelectedPaths(new Set(entries.map((item) => item.path)));
      } else if (e.key === 'F2' && selectedEntry) {
        e.preventDefault();
        setRenameDraft(selectedEntry.path);
        setRenameOpen(true);
      } else if ((e.key === 'F3' || (e.key === ' ' && !isTyping)) && selectedEntry) {
        e.preventDefault();
        setDetailOpen(true);
      } else if (e.key === 'F5' && selectedEntry) {
        e.preventDefault();
        void handleExtractSelected();
      } else if (e.key === 'Delete' && selectedEntry && !isTyping) {
        e.preventDefault();
        setDeleteOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e' && selectedEntry) {
        e.preventDefault();
        void handleExtractSelected();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !isTyping) {
        e.preventDefault();
        openInfoModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    active,
    archivePath,
    renameOpen,
    deleteOpen,
    pwPromptOpen,
    infoOpen,
    selectedEntry,
    entries,
    openInfoModal,
    navigateUpFolder,
  ]);

  // [OPTIMASI-19] Load local directory contents when Dual-Pane OS <-> Archive mode opens
  const loadLocalDir = useCallback(async (dirPath?: string) => {
    try {
      const listing = await listLocalDirectory(dirPath);
      setLocalListing(listing);
      const firstFile = listing.entries.find((e) => !e.isDir) ?? listing.entries[0];
      setLocalSelectedPath(firstFile?.path ?? null);
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  }, [locale, pushToast]);

  useEffect(() => {
    if (dualPane && !localListing) {
      void loadLocalDir();
    }
  }, [dualPane, localListing, loadLocalDir]);

  const handleDualAddToArchive = async () => {
    const selectedLocal = localListing?.entries.find((e) => e.path === localSelectedPath);
    if (!archivePath || !selectedLocal) return;
    if (!isTauriRuntime()) {
      const newEntry: ArchiveEntryInfo = {
        path: selectedLocal.name,
        name: selectedLocal.name,
        isDir: selectedLocal.isDir,
        size: selectedLocal.sizeBytes,
        compressedSize: Math.max(256, Math.round(selectedLocal.sizeBytes * 0.5)),
        ratioPercent: 50,
        modifiedTimestamp: Math.floor(Date.now() / 1000),
        crc32: 0x11223344,
        encrypted: false,
        method: 'Deflated',
      };
      setEntries((prev) => [...prev.filter((e) => e.path !== newEntry.path), newEntry]);
      setSelectedPath(newEntry.path);
      pushToast({
        tone: 'success',
        title: locale === 'en' ? 'Added from local pane' : 'Ditambahkan dari panel OS',
        description: selectedLocal.name,
      });
      return;
    }
    try {
      await addArchiveEntries(archivePath, [selectedLocal.path], archivePassword || undefined);
      await loadArchiveEntries(archivePath, archivePassword || undefined);
      pushToast({
        tone: 'success',
        title: locale === 'en' ? 'Added from local pane' : 'Ditambahkan dari panel OS',
        description: selectedLocal.name,
      });
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  // [OPTIMASI-08] Memoize DataTable column definitions so column references stay stable
  const columns: DataTableColumn<ArchiveEntryInfo>[] = useMemo(
    () => [
      {
        key: 'name',
        header: locale === 'en' ? 'Name' : 'Nama',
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
        header: locale === 'en' ? 'Size' : 'Ukuran',
        width: 90,
        sortable: true,
        sortValue: (r) => r.size,
        render: (r) => <Text variant="mono" tone="muted">{formatBytes(r.size, locale)}</Text>,
      },
      {
        key: 'compressed',
        header: locale === 'en' ? 'Compressed' : 'Terkompresi',
        width: 100,
        sortable: true,
        sortValue: (r) => r.compressedSize,
        render: (r) => <Text variant="mono" tone="muted">{formatBytes(r.compressedSize, locale)}</Text>,
      },
      {
        key: 'ratio',
        header: locale === 'en' ? 'Ratio' : 'Rasio',
        width: 80,
        sortable: true,
        sortValue: (r) => r.ratioPercent,
        render: (r) => <Text variant="mono" tone="muted">{Math.round(r.ratioPercent)}%</Text>,
      },
      {
        key: 'modified',
        header: locale === 'en' ? 'Modified' : 'Diubah',
        width: 110,
        render: (r) => <Text tone="muted" className="ap-num">{formatDateShort(r.modifiedTimestamp, locale)}</Text>,
      },
    ],
    [locale]
  );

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

          <Box className="ap-card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px', flex: 1 }}>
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
              surface="quiet"
              title={t.browse.emptyTitle}
              description={t.browse.emptyDesc}
              action={
                <Button size="lg" variant="primary" icon="folder" onClick={() => void handleOpenPicker()}>
                  {t.browse.pickArchive}
                </Button>
              }
            />
          </Box>
        </>
      ) : (
        <>
          {/* Header row (matches Browse.dc.html) */}
          <Stack direction="row" align="center" justify="space-between" gap="12px" wrap="wrap">
            <Stack gap="4px" style={{ minWidth: 0 }}>
              <Text as="h1" variant="h1" truncate>
                {splitPathDirAndName(archivePath).name}
              </Text>
              <Stack direction="row" align="center" gap="8px" wrap="wrap">
                <Breadcrumb
                  segments={breadcrumbSegments}
                  onNavigate={(seg) => setCurrentFolder(seg.id)}
                />
                <Text tone="muted" className="ap-num">
                  · {entries.length} item · {formatBytes(totals.orig, locale)} →{' '}
                  {formatBytes(totals.comp, locale)}
                </Text>
              </Stack>
            </Stack>

            <Stack direction="row" align="center" gap="8px" wrap="wrap" flex="none">
              <Button
                size="sm"
                icon="plus"
                onClick={() => void handleAddFiles()}
                disabled={!isEditable}
                data-testid="browse-add-btn"
              >
                {t.browse.addBtn}
              </Button>
              <Button
                size="sm"
                icon="shield"
                onClick={() => void handleTestIntegrity()}
                data-testid="browse-test-btn"
              >
                {t.browse.testBtn}
              </Button>
              <Button
                size="sm"
                icon="extract"
                disabled={!selectedPath && selectedPaths.size === 0}
                onClick={() => void handleExtractSelected()}
                data-testid="browse-extract-selected-btn"
              >
                {t.browse.extractSelectedBtn}
              </Button>
              <Button
                size="sm"
                icon="columns"
                variant={dualPane ? 'secondary' : 'ghost'}
                active={dualPane}
                onClick={() => setDualPane((v) => !v)}
                shortcut="F8"
                data-testid="browse-dual-pane-toggle"
              >
                {locale === 'en' ? 'Dual Pane' : 'Dual-Pane'}
              </Button>
              <Button
                size="sm"
                icon="info"
                variant="ghost"
                onClick={openInfoModal}
                shortcut="Alt+Enter"
                data-testid="browse-info-btn"
              >
                Info
              </Button>
              <Box className="ap-toolbar-divider" aria-hidden="true" />
              <Button
                variant="primary"
                icon="archive"
                onClick={() => void handleExtractAllDefault()}
                data-testid="browse-extract-all-btn"
              >
                {locale === 'en' ? 'Extract All' : 'Ekstrak Semua'}
              </Button>
              <IconButton
                icon="more"
                label={detailOpen ? 'Tutup panel detail (F9)' : 'Buka panel detail (F9)'}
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
                { value: 'table', label: t.browse.viewTable, icon: 'table' },
                { value: 'tree', label: t.browse.viewTree, icon: 'tree' },
              ]}
            />
            <Button
              size="sm"
              variant="ghost"
              icon="swap"
              onClick={() => {
                setArchivePath('');
                setEntries([]);
                setSelectedPath(null);
              }}
            >
              {locale === 'en' ? 'Switch archive' : 'Ganti arsip'}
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
                <Stack direction="row" gap="12px" style={{ flex: 1, minHeight: 0, height: '100%' }}>
                  {dualPane ? (
                    <Box
                      className="ap-card"
                      data-testid="browse-local-pane"
                      style={{
                        flex: 1,
                        minWidth: 0,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                        padding: '12px',
                      }}
                    >
                      <Stack
                        direction="row"
                        align="center"
                        justify="space-between"
                        gap="8px"
                        style={{
                          paddingBottom: '8px',
                          borderBottom: '1px solid var(--border-subtle)',
                        }}
                      >
                        <Text variant="mono" tone="muted" truncate style={{ flex: 1 }}>
                          OS: {localListing?.currentDir ?? '…'}
                        </Text>
                        <Stack direction="row" gap="6px">
                          {localListing?.parentDir ? (
                            <IconButton
                              size="sm"
                              icon="arrow-up"
                              label={locale === 'en' ? 'Parent folder' : 'Folder induk'}
                              onClick={() => void loadLocalDir(localListing.parentDir!)}
                            />
                          ) : null}
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={!isEditable || !localSelectedPath}
                            onClick={() => void handleDualAddToArchive()}
                            data-testid="browse-dual-add-btn"
                          >
                            {locale === 'en' ? '→ Archive' : '→ Arsip'}
                          </Button>
                        </Stack>
                      </Stack>
                      <DataTable<LocalDirEntry>
                        columns={[
                          {
                            key: 'name',
                            header: locale === 'en' ? 'Local File' : 'Berkas OS',
                            sortable: true,
                            sortValue: (r) => r.name,
                            render: (r) => (
                              <Stack direction="row" align="center" gap="8px">
                                <Icon
                                  name={r.isDir ? 'folder' : 'file'}
                                  size={15}
                                  style={{ color: r.isDir ? 'var(--accent)' : 'var(--text-muted)' }}
                                />
                                <Text truncate>{r.name}</Text>
                              </Stack>
                            ),
                          },
                          {
                            key: 'size',
                            header: locale === 'en' ? 'Size' : 'Ukuran',
                            width: 85,
                            render: (r) => (
                              <Text variant="mono" tone="muted">{r.isDir ? 'Folder' : formatBytes(r.sizeBytes, locale)}</Text>
                            ),
                          },
                        ]}
                        rows={localListing?.entries ?? []}
                        getRowKey={(r) => r.path}
                        selectedKey={localSelectedPath}
                        onSelectRow={(r) => {
                          if (r.isDir) {
                            void loadLocalDir(r.path);
                          } else {
                            setLocalSelectedPath(r.path);
                          }
                        }}
                        height={410}
                        data-testid="browse-local-table"
                      />
                    </Box>
                  ) : null}
                  <Box style={{ flex: 1.2, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0, gap: '8px' }}>
                    {dualPane ? (
                      <Box
                        className="ap-card"
                        style={{
                          padding: '8px 12px',
                          backgroundColor: 'var(--bg-dim)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                        }}
                      >
                        <Text variant="mono" tone="muted" truncate>
                          {locale === 'en' ? 'Archive' : 'Arsip'}: {splitPathDirAndName(archivePath).name}
                          {currentFolder ? ` / ${currentFolder}` : ' /'}
                        </Text>
                        <Text variant="mono" tone="accent" style={{ flexShrink: 0 }}>
                          {selectedPaths.size > 0
                            ? selectedPaths.size
                            : selectedPath
                              ? 1
                              : 0}{' '}
                          {locale === 'en' ? 'selected' : 'terpilih'}
                        </Text>
                      </Box>
                    ) : null}
                    {loadingList ? (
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
                    )}
                  </Box>
                </Stack>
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
                  <Box
                    className="ap-preview-box"
                    data-has-code={
                      (preview?.kind === 'text' || preview?.kind === 'json') &&
                      preview.textContent !== null
                        ? 'true'
                        : undefined
                    }
                    data-testid="browse-preview-box"
                  >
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
                      <Stack direction="row" align="center" gap="8px">
                        <Text weight="semibold" truncate style={{ flex: 1 }}>
                          {selectedEntry.name}
                        </Text>
                        {!selectedEntry.isDir && isExecutableEntryName(selectedEntry.path) ? (
                          <Badge tone="danger">{t.extract.executableBadge}</Badge>
                        ) : null}
                      </Stack>
                      <Stack direction="row" justify="space-between">
                        <Text tone="muted">{t.browse.metaOriginal}</Text>
                        <Text variant="mono">{formatBytes(selectedEntry.size, locale)}</Text>
                      </Stack>
                      <Stack direction="row" justify="space-between">
                        <Text tone="muted">{t.browse.metaCompressed}</Text>
                        <Text variant="mono">{formatBytes(selectedEntry.compressedSize, locale)}</Text>
                      </Stack>
                      <Stack direction="row" justify="space-between">
                        <Text tone="muted">{t.browse.metaMethod}</Text>
                        <Text>{selectedEntry.method}</Text>
                      </Stack>
                      <Stack direction="row" justify="space-between">
                        <Text tone="muted">{t.browse.metaCrc}</Text>
                        <Text variant="mono" tone="accent">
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

      {/* [OPTIMASI-NANAZIP] Archive Info / Properties Dialog (Alt+Enter parity with NanaZip InformationPage) */}
      <Modal
        open={infoOpen}
        onClose={() => setInfoOpen(false)}
        title={locale === 'en' ? 'Archive Properties & Comment' : 'Properti & Komentar Arsip'}
        data-testid="browse-info-modal"
        footer={
          <Button variant="primary" onClick={() => setInfoOpen(false)}>
            OK
          </Button>
        }
      >
        <Stack gap="10px">
          <Stack direction="row" justify="space-between">
            <Text tone="muted">{locale === 'en' ? 'Archive' : 'Arsip'}</Text>
            <Text truncate style={{ maxWidth: '300px' }}>
              {splitPathDirAndName(archivePath).name}
            </Text>
          </Stack>
          <Stack direction="row" justify="space-between">
            <Text tone="muted">{locale === 'en' ? 'Total entries' : 'Jumlah entri'}</Text>
            <Text>
              {entries.length} ({selectedPaths.size > 0 ? `${selectedPaths.size} ${locale === 'en' ? 'selected' : 'terpilih'}` : '1 ' + (locale === 'en' ? 'focused' : 'aktif')})
            </Text>
          </Stack>
          <Stack direction="row" justify="space-between">
            <Text tone="muted">{locale === 'en' ? 'Uncompressed' : 'Ukuran asli'}</Text>
            <Text>{formatBytes(totals.orig, locale)}</Text>
          </Stack>
          <Stack direction="row" justify="space-between">
            <Text tone="muted">{locale === 'en' ? 'Compressed' : 'Terkompresi'}</Text>
            <Text>{formatBytes(totals.comp, locale)}</Text>
          </Stack>
          {archivePath.toLowerCase().endsWith('.zip') ? (
            <Stack gap="6px">
              <TextField
                label={locale === 'en' ? 'ZIP Comment (Ctrl+Z)' : 'Komentar ZIP (Ctrl+Z)'}
                value={commentDraft}
                onChange={setCommentDraft}
                placeholder={locale === 'en' ? 'Write archive comment…' : 'Tulis komentar arsip…'}
                data-testid="browse-comment-input"
              />
              <Stack direction="row" justify="space-between" align="center">
                <Button
                  size="sm"
                  variant="secondary"
                  loading={savingComment}
                  onClick={() => void handleSaveComment()}
                  data-testid="browse-comment-save"
                >
                  {locale === 'en' ? 'Save Comment' : 'Simpan Komentar'}
                </Button>
                {archiveComment ? (
                  <Badge tone="success">
                    {locale === 'en' ? 'Saved' : 'Tersimpan'}
                  </Badge>
                ) : null}
              </Stack>
            </Stack>
          ) : null}
          {archiveComment ? (
            <Stack gap="4px">
              <Text tone="muted">{locale === 'en' ? 'Comment' : 'Komentar'}</Text>
              <Box
                className="ap-preview-code"
                style={{ maxHeight: '120px' }}
                data-testid="browse-comment-display"
              >
                {archiveComment}
              </Box>
            </Stack>
          ) : null}
        </Stack>
      </Modal>
    </Stack>
  );
}
