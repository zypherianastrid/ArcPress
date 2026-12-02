import { useMemo, useState } from 'react';
import {
  Avatar,
  Badge,
  Banner,
  Box,
  Breadcrumb,
  Button,
  Checkbox,
  CircularProgress,
  ConfirmDialog,
  ContextMenu,
  DataTable,
  Divider,
  Drawer,
  DropZone,
  EmptyState,
  Grid,
  Icon,
  IconButton,
  Kbd,
  Modal,
  NumberField,
  PasswordField,
  PathField,
  Popover,
  ProgressBar,
  RadioGroup,
  ScrollArea,
  SearchField,
  SegmentedControl,
  Select,
  Skeleton,
  Slider,
  Spacer,
  SplitPane,
  Stack,
  Switch,
  Tabs,
  TagInput,
  Text,
  TextField,
  Tooltip,
  TreeView,
  VirtualList,
  VirtualTree,
  useToastStore,
  type DataTableColumn,
  type TreeNodeData,
} from '@/ui';

interface SampleEntry {
  id: string;
  name: string;
  sizeBytes: number;
  sizeLabel: string;
  compressedLabel: string;
  ratio: string;
  modified: string;
}

const SAMPLE_ENTRIES: SampleEntry[] = [
  { id: '1', name: 'logo-primer.svg', sizeBytes: 12288, sizeLabel: '12 KB', compressedLabel: '4 KB', ratio: '67%', modified: '12 Nov 2026' },
  { id: '2', name: 'hero-banner.png', sizeBytes: 2516582, sizeLabel: '2,4 MB', compressedLabel: '2,3 MB', ratio: '4%', modified: '12 Nov 2026' },
  { id: '3', name: 'ikon-set.fig', sizeBytes: 18874368, sizeLabel: '18 MB', compressedLabel: '6 MB', ratio: '67%', modified: '10 Nov 2026' },
  { id: '4', name: 'mockup-dashboard.png', sizeBytes: 5347737, sizeLabel: '5,1 MB', compressedLabel: '4,9 MB', ratio: '4%', modified: '09 Nov 2026' },
  { id: '5', name: 'tipografi.pdf', sizeBytes: 3355443, sizeLabel: '3,2 MB', compressedLabel: '2,8 MB', ratio: '13%', modified: '08 Nov 2026' },
  { id: '6', name: 'catatan-revisi.md', sizeBytes: 8192, sizeLabel: '8 KB', compressedLabel: '3 KB', ratio: '63%', modified: '08 Nov 2026' },
  { id: '7', name: 'palet-warna.json', sizeBytes: 2048, sizeLabel: '2 KB', compressedLabel: '1 KB', ratio: '50%', modified: '05 Nov 2026' },
];

const SAMPLE_TREE: TreeNodeData[] = [
  {
    id: 'assets',
    label: 'assets',
    isFolder: true,
    meta: '3 item',
    children: [
      {
        id: 'img',
        label: 'img',
        isFolder: true,
        meta: '2 item',
        children: [
          { id: 'logo', label: 'logo-primer.svg', meta: '12 KB' },
          { id: 'hero', label: 'hero-banner.png', meta: '2,4 MB' },
        ],
      },
      { id: 'palette', label: 'palet-warna.json', meta: '2 KB' },
    ],
  },
  { id: 'readme', label: 'README.md', meta: '4 KB' },
];

export function ShowcaseView() {
  const pushToast = useToastStore((s) => s.push);

  const [tab, setTab] = useState<'inputs' | 'data' | 'overlay'>('inputs');
  const [archiveName, setArchiveName] = useState('proyek-desain.7z');
  const [password, setPassword] = useState('');
  const [threads, setThreads] = useState(8);
  const [search, setSearch] = useState('');
  const [outPath, setOutPath] = useState('D:\\Arsip\\proyek-desain.7z');
  const [tags, setTags] = useState<string[]>(['*.log', 'node_modules']);
  const [solidArchive, setSolidArchive] = useState(true);
  const [encryptNames, setEncryptNames] = useState(true);
  const [overwriteMode, setOverwriteMode] = useState<'ask' | 'overwrite' | 'skip'>('ask');
  const [method, setMethod] = useState<'LZMA2' | 'DEFLATE' | 'ZSTD'>('LZMA2');
  const [level, setLevel] = useState(55);
  const [format, setFormat] = useState<'7z' | 'ZIP' | 'TAR.ZST' | 'TAR.GZ'>('7z');

  const [selectedRow, setSelectedRow] = useState<string | null>('2');
  const [selectedTree, setSelectedTree] = useState<string | null>('img');
  const [selectedVirtual, setSelectedVirtual] = useState<string | null>('item-0');
  const [ctxMenu, setCtxMenu] = useState<{ open: boolean; x: number; y: number }>({
    open: false,
    x: 0,
    y: 0,
  });

  const [bannerOpen, setBannerOpen] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);

  const virtualItems = useMemo(
    () => Array.from({ length: 250 }, (_, i) => ({ id: `item-${i}`, name: `berkas-kompres-${i + 1}.bin`, size: `${((i % 9) + 1) * 128} KB` })),
    []
  );

  const columns: DataTableColumn<SampleEntry>[] = [
    {
      key: 'name',
      header: 'Nama',
      sortable: true,
      sortValue: (r) => r.name,
      render: (r) => (
        <Stack direction="row" align="center" gap="10px">
          <Icon name="file" size={16} style={{ color: 'var(--text-muted)' }} />
          <Text truncate>{r.name}</Text>
        </Stack>
      ),
    },
    {
      key: 'size',
      header: 'Ukuran',
      width: 90,
      sortable: true,
      sortValue: (r) => r.sizeBytes,
      render: (r) => <Text tone="muted">{r.sizeLabel}</Text>,
    },
    {
      key: 'compressed',
      header: 'Terkompresi',
      width: 100,
      render: (r) => <Text tone="muted">{r.compressedLabel}</Text>,
    },
    {
      key: 'ratio',
      header: 'Rasio',
      width: 80,
      render: (r) => <Text tone="muted">{r.ratio}</Text>,
    },
    {
      key: 'modified',
      header: 'Diubah',
      width: 110,
      render: (r) => <Text tone="muted">{r.modified}</Text>,
    },
  ];

  const levelLabel = level < 30 ? 'Cepat' : level < 75 ? 'Seimbang' : 'Ultra';

  return (
    <Stack gap="16px" flex={1} style={{ minHeight: 0 }} data-testid="ui-showcase">
      <Stack direction="row" align="center" justify="space-between" gap="12px">
        <Stack gap="4px">
          <Text as="h1" variant="h1">
            Showcase Komponen UI
          </Text>
          <Text tone="muted">
            Uji interaktif seluruh komponen custom, animasi, aksesibilitas keyboard, dan fokus trap.
          </Text>
        </Stack>
        <Stack direction="row" align="center" gap="8px">
          <Avatar name="Archive Peak" size={32} />
          <Kbd>Ctrl K</Kbd>
        </Stack>
      </Stack>

      <Tabs
        value={tab}
        onChange={setTab}
        data-testid="sc-tabs"
        items={[
          {
            value: 'inputs',
            label: 'Input & Kontrol',
            content: (
              <ScrollArea style={{ height: '560px', paddingRight: '14px' }}>
                <Grid columns={2} gap="16px">
                  <Box className="ap-card">
                    <Stack gap="14px">
                      <Text variant="title">Teks, Sandi & Angka</Text>
                      <TextField
                        label="Nama arsip"
                        value={archiveName}
                        onChange={setArchiveName}
                        placeholder="proyek-desain.7z"
                        data-testid="sc-textfield"
                      />
                      <PasswordField
                        label="Password (AES-256)"
                        value={password}
                        onChange={setPassword}
                        data-testid="sc-password"
                      />
                      <NumberField
                        label="Jumlah thread"
                        value={threads}
                        min={1}
                        max={32}
                        suffix="thread"
                        onChange={setThreads}
                        data-testid="sc-number"
                      />
                      <SearchField
                        value={search}
                        onChange={setSearch}
                        placeholder="Cari di dalam arsip…"
                        data-testid="sc-search"
                      />
                      <PathField
                        label="Simpan ke"
                        value={outPath}
                        onChange={setOutPath}
                        onBrowse={() =>
                          pushToast({
                            tone: 'info',
                            title: 'Dialog lokasi',
                            description: 'Terhubung ke tauri-plugin-dialog pada Tahap 4.',
                          })
                        }
                        data-testid="sc-path"
                      />
                      <TagInput
                        label="Pola pengecualian (Exclude glob)"
                        tags={tags}
                        onChange={setTags}
                        data-testid="sc-tags"
                      />
                    </Stack>
                  </Box>

                  <Box className="ap-card">
                    <Stack gap="16px">
                      <Text variant="title">Pilihan, Toggle & Slider</Text>
                      <Stack gap="6px">
                        <Text variant="caption" tone="muted">
                          Format arsip
                        </Text>
                        <SegmentedControl
                          value={format}
                          onChange={setFormat}
                          data-testid="sc-segmented"
                          options={[
                            { value: '7z', label: '7z' },
                            { value: 'ZIP', label: 'ZIP' },
                            { value: 'TAR.ZST', label: 'TAR.ZST' },
                            { value: 'TAR.GZ', label: 'TAR.GZ' },
                          ]}
                        />
                      </Stack>

                      <Slider
                        label="Level kompresi"
                        valueLabel={levelLabel}
                        value={level}
                        min={0}
                        max={100}
                        step={5}
                        onChange={setLevel}
                        data-testid="sc-slider"
                      />

                      <Select
                        label="Metode kompresi"
                        value={method}
                        onChange={setMethod}
                        data-testid="sc-select"
                        options={[
                          { value: 'LZMA2', label: 'LZMA2' },
                          { value: 'DEFLATE', label: 'Deflate' },
                          { value: 'ZSTD', label: 'ZSTD' },
                        ]}
                      />

                      <Divider />

                      <Checkbox
                        checked={solidArchive}
                        onChange={setSolidArchive}
                        label="Solid archive (rasio kompresi lebih tinggi)"
                        data-testid="sc-checkbox"
                      />

                      <Switch
                        checked={encryptNames}
                        onChange={setEncryptNames}
                        label="Enkripsi nama file"
                        data-testid="sc-switch"
                      />

                      <RadioGroup
                        label="Kebijakan konflik file"
                        value={overwriteMode}
                        onChange={setOverwriteMode}
                        data-testid="sc-radio"
                        options={[
                          { value: 'ask', label: 'Tanya' },
                          { value: 'overwrite', label: 'Timpa' },
                          { value: 'skip', label: 'Lewati' },
                        ]}
                      />

                      <Stack direction="row" align="center" gap="8px" wrap="wrap">
                        <Button variant="primary" icon="archive" shortcut="Ctrl+Enter">
                          Mulai kompres
                        </Button>
                        <Button variant="secondary">Simpan preset</Button>
                        <Button variant="ghost">Reset</Button>
                        <IconButton icon="pause" label="Jeda pekerjaan" />
                      </Stack>

                      <DropZone
                        label="Seret file atau folder ke sini"
                        hint="atau"
                        actionLabel="Pilih file"
                        onActivate={() =>
                          pushToast({
                            tone: 'info',
                            title: 'DropZone aktif',
                            description: 'Siap menerima file drag & drop atau dialog.',
                          })
                        }
                      />
                    </Stack>
                  </Box>
                </Grid>
              </ScrollArea>
            ),
          },
          {
            value: 'data',
            label: 'Data & Layout',
            content: (
              <ScrollArea style={{ height: '560px', paddingRight: '14px' }}>
                <Stack gap="14px">
                  <Stack direction="row" align="center" justify="space-between">
                    <Breadcrumb
                      segments={[
                        { id: 'root', label: 'proyek-desain.7z' },
                        { id: 'assets', label: 'assets' },
                        { id: 'img', label: 'img' },
                      ]}
                    />
                    <Text variant="caption" tone="muted">
                      Klik kanan baris tabel untuk membuka ContextMenu custom
                    </Text>
                  </Stack>

                  <Box style={{ height: '320px' }}>
                    <SplitPane
                      defaultSecondarySize={280}
                      minSecondarySize={220}
                      maxSecondarySize={420}
                      primary={
                        <DataTable
                          columns={columns}
                          rows={SAMPLE_ENTRIES}
                          getRowKey={(r) => r.id}
                          selectedKey={selectedRow}
                          onSelectRow={(r) => setSelectedRow(r.id)}
                          onRowContextMenu={(_row, x, y) => setCtxMenu({ open: true, x, y })}
                          height={280}
                          data-testid="sc-table"
                        />
                      }
                      secondary={
                        <Box className="ap-card" style={{ height: '100%' }}>
                          <Stack gap="10px" style={{ height: '100%' }}>
                            <Text weight="semibold">TreeView</Text>
                            <ScrollArea style={{ flex: 1 }}>
                              <TreeView
                                nodes={SAMPLE_TREE}
                                selectedId={selectedTree}
                                onSelect={(node) => setSelectedTree(node.id)}
                                defaultExpandedIds={['assets', 'img']}
                                data-testid="sc-tree"
                              />
                            </ScrollArea>
                          </Stack>
                        </Box>
                      }
                    />
                  </Box>

                  <Grid columns={2} gap="16px">
                    <Box className="ap-card">
                      <Stack gap="8px">
                        <Text weight="semibold">VirtualList (250 item)</Text>
                        <VirtualList
                          items={virtualItems}
                          height={150}
                          itemHeight={36}
                          getKey={(item) => item.id}
                          selectedKey={selectedVirtual}
                          onSelect={(item) => setSelectedVirtual(item.id)}
                          data-testid="sc-virtuallist"
                          renderItem={(item) => (
                            <Stack direction="row" justify="space-between" style={{ width: '100%' }}>
                              <Text truncate>{item.name}</Text>
                              <Text variant="caption" tone="muted">
                                {item.size}
                              </Text>
                            </Stack>
                          )}
                        />
                      </Stack>
                    </Box>

                    <Box className="ap-card">
                      <Stack gap="8px">
                        <Text weight="semibold">VirtualTree</Text>
                        <VirtualTree
                          nodes={SAMPLE_TREE}
                          selectedId={selectedTree}
                          onSelect={(node) => setSelectedTree(node.id)}
                          defaultExpandedIds={['assets', 'img']}
                          height={150}
                          data-testid="sc-virtualtree"
                        />
                      </Stack>
                    </Box>
                  </Grid>
                </Stack>
              </ScrollArea>
            ),
          },
          {
            value: 'overlay',
            label: 'Overlay & Umpan Balik',
            content: (
              <ScrollArea style={{ height: '560px', paddingRight: '14px' }}>
                <Stack gap="16px">
                  {bannerOpen ? (
                    <Banner
                      tone="info"
                      title="Pemeriksaan integritas siap"
                      description="Semua overlay menggunakan usePresence dan focus trap dengan inert pada root."
                      onDismiss={() => setBannerOpen(false)}
                    />
                  ) : null}

                  <Grid columns={2} gap="16px">
                    <Box className="ap-card">
                      <Stack gap="14px">
                        <Text variant="title">Progres, Badge & Skeleton</Text>
                        <ProgressBar value={62} label="Kompresi berlangsung" />
                        <ProgressBar value={0} indeterminate label="Memindai berkas" />
                        <Stack direction="row" align="center" gap="12px" wrap="wrap">
                          <CircularProgress value={74} />
                          <Badge tone="running">Berjalan</Badge>
                          <Badge tone="paused">Dijeda</Badge>
                          <Badge tone="waiting">Menunggu</Badge>
                          <Badge tone="success">Selesai</Badge>
                          <Badge tone="danger">Gagal</Badge>
                        </Stack>
                        <Stack gap="8px">
                          <Skeleton height="14px" width="70%" />
                          <Skeleton height="14px" width="45%" />
                        </Stack>
                      </Stack>
                    </Box>

                    <Box className="ap-card">
                      <Stack gap="14px">
                        <Text variant="title">Overlay & Notifikasi</Text>
                        <Stack direction="row" gap="8px" wrap="wrap">
                          <Button onClick={() => setModalOpen(true)} data-testid="sc-open-modal">
                            Buka Modal
                          </Button>
                          <Button onClick={() => setDrawerOpen(true)} data-testid="sc-open-drawer">
                            Buka Drawer
                          </Button>
                          <Button
                            variant="danger"
                            onClick={() => setConfirmOpen(true)}
                            data-testid="sc-open-confirm"
                          >
                            ConfirmDialog
                          </Button>
                          <Popover
                            open={popoverOpen}
                            onOpenChange={setPopoverOpen}
                            data-testid="sc-popover"
                            trigger={
                              <Button
                                onClick={() => setPopoverOpen((v) => !v)}
                                data-testid="sc-open-popover"
                              >
                                Popover
                              </Button>
                            }
                            content={
                              <Stack gap="6px">
                                <Text weight="semibold">Ringkasan Arsip</Text>
                                <Text variant="caption" tone="muted">
                                  Estimasi rasio hemat 67% dengan LZMA2.
                                </Text>
                              </Stack>
                            }
                          />
                          <Tooltip content="Tampilkan toast sukses di pojok kanan bawah">
                            <Button
                              variant="primary"
                              onClick={() =>
                                pushToast({
                                  tone: 'success',
                                  title: 'Selesai',
                                  description: 'arsip-lama.7z lolos uji integritas',
                                })
                              }
                              data-testid="sc-trigger-toast"
                            >
                              Kirim Toast
                            </Button>
                          </Tooltip>
                        </Stack>

                        <Spacer size="4px" />

                        <EmptyState
                          icon="folder"
                          title="Belum ada file dipilih"
                          description="Seret file atau folder ke jendela ini, atau tekan Ctrl+K untuk membuka aksi cepat."
                        />
                      </Stack>
                    </Box>
                  </Grid>
                </Stack>
              </ScrollArea>
            ),
          },
        ]}
      />

      <ContextMenu
        open={ctxMenu.open}
        x={ctxMenu.x}
        y={ctxMenu.y}
        onClose={() => setCtxMenu((m) => ({ ...m, open: false }))}
        data-testid="sc-context-menu"
        items={[
          { id: 'preview', label: 'Pratinjau', shortcut: 'Space', onSelect: () => {} },
          { id: 'extract', label: 'Ekstrak ke…', shortcut: 'Ctrl E', onSelect: () => {} },
          { id: 'rename', label: 'Ganti nama', shortcut: 'F2', onSelect: () => {} },
          { id: 'copy', label: 'Salin path', shortcut: 'Ctrl C', onSelect: () => {} },
          { id: 'delete', label: 'Hapus', shortcut: 'Del', danger: true, dividerBefore: true, onSelect: () => {} },
        ]}
      />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Masukkan Password Arsip"
        description="Arsip ini dienkripsi dengan AES-256."
        data-testid="sc-modal"
        footer={
          <>
            <Button onClick={() => setModalOpen(false)}>Batal</Button>
            <Button variant="primary" onClick={() => setModalOpen(false)}>
              Buka Arsip
            </Button>
          </>
        }
      >
        <PasswordField label="Password" value={password} onChange={setPassword} />
      </Modal>

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Detail Berkas"
        data-testid="sc-drawer"
      >
        <Stack gap="12px">
          <Text tone="muted">Pratinjau metadata berkas terpilih di panel samping.</Text>
          <Divider />
          <Stack direction="row" justify="space-between">
            <Text tone="muted">Metode</Text>
            <Text>LZMA2</Text>
          </Stack>
          <Stack direction="row" justify="space-between">
            <Text tone="muted">CRC32</Text>
            <Text variant="mono">9A3F21C7</Text>
          </Stack>
        </Stack>
      </Drawer>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() =>
          pushToast({
            tone: 'warning',
            title: 'Dikonfirmasi',
            description: 'Aksi destruktif telah dikonfirmasi.',
          })
        }
        title="Hapus file asli?"
        description="File asli akan dihapus secara permanen setelah arsip selesai dibuat."
        confirmLabel="Hapus permanen"
        destructive
        data-testid="sc-confirm"
      />
    </Stack>
  );
}
