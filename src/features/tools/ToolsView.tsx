import { useEffect, useState } from 'react';
import {
  Badge,
  Banner,
  Box,
  Button,
  Grid,
  Icon,
  IconButton,
  PathField,
  ScrollArea,
  Select,
  Slider,
  Stack,
  Tabs,
  Text,
  TextField,
  useToastStore,
} from '@/ui';
import {
  benchmarkCompression,
  computeChecksum,
  convertArchiveJob,
  mergeArchivesJob,
  testArchiveJob,
  type ArchiveFormatKind,
  type BenchmarkEntry,
  type ChecksumResult,
} from '@/ipc/archive';
import { copyTextToClipboard, pickFilesDialog, pickSaveArchiveDialog } from '@/ipc/dialog';
import { localizeError } from '@/i18n/errors';
import { useAppStore } from '@/stores/useAppStore';
import { useJobStore } from '@/stores/useJobStore';
import { formatBytes, splitPathDirAndName } from '@/utils/format';

export type ToolsTab = 'checksum' | 'test' | 'convert' | 'merge' | 'benchmark';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export interface ToolsViewProps {
  initialTab?: ToolsTab;
}

export function ToolsView({ initialTab = 'checksum' }: ToolsViewProps) {
  const locale = useAppStore((s) => s.locale);
  const setActiveNav = useAppStore((s) => s.setActiveNav);
  const pushToast = useToastStore((s) => s.push);
  const upsertEvent = useJobStore((s) => s.upsertEvent);

  const [tab, setTab] = useState<ToolsTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  // Checksum state
  const [csFile, setCsFile] = useState('D:\\Arsip\\proyek-desain.7z');
  const [csExpected, setCsExpected] = useState('');
  const [csResult, setCsResult] = useState<ChecksumResult | null>(null);
  const [csLoading, setCsLoading] = useState(false);

  // Integrity Test state
  const [testPath, setTestPath] = useState('');
  const [testBanner, setTestBanner] = useState<{ ok: boolean; text: string } | null>(null);

  // Convert state
  const [convSource, setConvSource] = useState('D:\\Arsip\\laporan-2025.zip');
  const [convFormat, setConvFormat] = useState<ArchiveFormatKind>('sevenZ');
  const [convTarget, setConvTarget] = useState('D:\\Arsip\\laporan-2025.7z');
  const [convLevel, setConvLevel] = useState(5);

  // Merge state
  const [mergeSources, setMergeSources] = useState<string[]>([
    'D:\\Arsip\\bagian-1.zip',
    'D:\\Arsip\\bagian-2.zip',
  ]);
  const [mergeFormat, setMergeFormat] = useState<ArchiveFormatKind>('zip');
  const [mergeTarget, setMergeTarget] = useState('D:\\Arsip\\gabungan.zip');

  // Benchmark state
  const [benchSample, setBenchSample] = useState('');
  const [benchRows, setBenchRows] = useState<BenchmarkEntry[]>([]);
  const [benchRunning, setBenchRunning] = useState(false);

  const runChecksum = async () => {
    if (!csFile.trim()) return;
    setCsLoading(true);
    if (!isTauriRuntime()) {
      const b3 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff00';
      const s256 = '7f83b1657ff1fc53b92dc18148a1d65dfc2d4b1fa3d677284addd200126d9069';
      const c32 = '9a3f21c7';
      const exp = csExpected.trim().toLowerCase();
      setCsResult({
        filePath: csFile,
        sizeBytes: 214 * 1024 * 1024,
        blake3: b3,
        sha256: s256,
        crc32: c32,
        matchesExpected: exp ? exp === b3 || exp === s256 || exp === c32 : null,
      });
      setCsLoading(false);
      return;
    }

    try {
      const res = await computeChecksum(csFile, csExpected || undefined);
      setCsResult(res);
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    } finally {
      setCsLoading(false);
    }
  };

  const runIntegrityTest = async () => {
    if (!testPath.trim()) return;
    setTestBanner(null);
    if (!isTauriRuntime()) {
      setTestBanner({ ok: true, text: `${splitPathDirAndName(testPath).name} lolos uji integritas (0 error).` });
      return;
    }
    try {
      await testArchiveJob(testPath, (ev) => {
        upsertEvent(ev);
        if (ev.status === 'completed') {
          setTestBanner({ ok: true, text: `${splitPathDirAndName(testPath).name} lolos uji integritas.` });
        } else if (ev.status === 'failed' && ev.error) {
          setTestBanner({ ok: false, text: localizeError(ev.error, locale).description });
        }
      });
    } catch (err) {
      setTestBanner({ ok: false, text: localizeError(err, locale).description });
    }
  };

  const runConvert = async () => {
    if (!convSource.trim() || !convTarget.trim()) return;
    if (!isTauriRuntime()) {
      pushToast({
        tone: 'success',
        title: 'Konversi selesai',
        description: `${splitPathDirAndName(convTarget).name} berhasil dibuat`,
      });
      return;
    }
    try {
      await convertArchiveJob(
        {
          sourcePath: convSource,
          targetPath: convTarget,
          targetFormat: convFormat,
          level: convLevel,
        },
        (ev) => {
          upsertEvent(ev);
          if (ev.status === 'completed') {
            pushToast({ tone: 'success', title: 'Konversi selesai', description: convTarget });
          } else if (ev.status === 'failed' && ev.error) {
            const loc = localizeError(ev.error, locale);
            pushToast({ tone: 'danger', title: loc.title, description: loc.description });
          }
        }
      );
      pushToast({ tone: 'info', title: 'Konversi masuk antrian', description: convTarget });
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  const runMerge = async () => {
    if (mergeSources.length < 2 || !mergeTarget.trim()) return;
    if (!isTauriRuntime()) {
      pushToast({
        tone: 'success',
        title: 'Penggabungan arsip selesai',
        description: mergeTarget,
      });
      return;
    }
    try {
      await mergeArchivesJob(
        {
          sourceArchives: mergeSources,
          targetPath: mergeTarget,
          targetFormat: mergeFormat,
          level: 5,
        },
        (ev) => {
          upsertEvent(ev);
          if (ev.status === 'completed') {
            pushToast({ tone: 'success', title: 'Gabung arsip selesai', description: mergeTarget });
          } else if (ev.status === 'failed' && ev.error) {
            const loc = localizeError(ev.error, locale);
            pushToast({ tone: 'danger', title: loc.title, description: loc.description });
          }
        }
      );
      pushToast({ tone: 'info', title: 'Penggabungan masuk antrian', description: mergeTarget });
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  const runBenchmark = async () => {
    setBenchRunning(true);
    if (!isTauriRuntime()) {
      setBenchRows([
        { label: '7z (LZMA2)', format: 'sevenZ', inputBytes: 2097152, outputBytes: 420000, ratioPercent: 80, compressMbPerSec: 34, decompressMbPerSec: 185 },
        { label: 'TAR.ZST (Zstd)', format: 'tarZst', inputBytes: 2097152, outputBytes: 510000, ratioPercent: 75.7, compressMbPerSec: 210, decompressMbPerSec: 640 },
        { label: 'ZIP (Deflate)', format: 'zip', inputBytes: 2097152, outputBytes: 630000, ratioPercent: 70, compressMbPerSec: 95, decompressMbPerSec: 320 },
        { label: 'TAR.GZ (Gzip)', format: 'tarGz', inputBytes: 2097152, outputBytes: 640000, ratioPercent: 69.5, compressMbPerSec: 88, decompressMbPerSec: 290 },
        { label: 'LZ4 (Fast)', format: 'lz4', inputBytes: 2097152, outputBytes: 980000, ratioPercent: 53.3, compressMbPerSec: 520, decompressMbPerSec: 1450 },
      ]);
      setBenchRunning(false);
      return;
    }

    try {
      const rows = await benchmarkCompression(benchSample || undefined);
      setBenchRows(rows);
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    } finally {
      setBenchRunning(false);
    }
  };

  const maxBenchSpeed = Math.max(1, ...benchRows.map((r) => r.compressMbPerSec));

  return (
    <Stack gap="16px" flex={1} style={{ minHeight: 0 }} data-testid="tools-view">
      <Stack direction="row" align="center" justify="space-between" gap="12px">
        <Stack gap="4px">
          <Text as="h1" variant="h1">
            Alat Tambahan
          </Text>
          <Text tone="muted">
            Hitung checksum, uji integritas, konversi format, gabung arsip, dan benchmark kecepatan.
          </Text>
        </Stack>
        <Button size="sm" icon="queue" onClick={() => setActiveNav('queue')}>
          Lihat Antrian
        </Button>
      </Stack>

      <Tabs
        value={tab}
        onChange={setTab}
        data-testid="tools-tabs"
        items={[
          {
            value: 'checksum',
            label: 'Checksum',
            content: (
              <Box className="ap-card" style={{ padding: '18px' }}>
                <Stack gap="14px">
                  <PathField
                    label="File yang akan diperiksa"
                    value={csFile}
                    onChange={setCsFile}
                    onBrowse={() =>
                      void pickFilesDialog({ multiple: false }).then((p) => p[0] && setCsFile(p[0]))
                    }
                  />
                  <TextField
                    label="Bandingkan dengan hash (opsional)"
                    value={csExpected}
                    onChange={setCsExpected}
                    placeholder="Tempel hash BLAKE3, SHA-256, atau CRC32…"
                  />
                  <Stack direction="row" gap="10px">
                    <Button
                      variant="primary"
                      loading={csLoading}
                      onClick={() => void runChecksum()}
                      data-testid="tools-checksum-run"
                    >
                      Hitung Checksum
                    </Button>
                  </Stack>

                  {csResult ? (
                    <Box
                      className="ap-advanced-panel"
                      data-testid="tools-checksum-result"
                      style={{ marginTop: '6px' }}
                    >
                      <Stack direction="row" align="center" justify="space-between">
                        <Text weight="semibold">
                          Hasil ({formatBytes(csResult.sizeBytes, locale)})
                        </Text>
                        {csResult.matchesExpected === true ? (
                          <Badge tone="success">Hash Cocok</Badge>
                        ) : csResult.matchesExpected === false ? (
                          <Badge tone="danger">Hash Tidak Cocok</Badge>
                        ) : null}
                      </Stack>
                      {(
                        [
                          ['BLAKE3', csResult.blake3],
                          ['SHA-256', csResult.sha256],
                          ['CRC32', csResult.crc32.toUpperCase()],
                        ] as const
                      ).map(([alg, hex]) => (
                        <Stack key={alg} direction="row" align="center" justify="space-between" gap="8px">
                          <Text tone="muted" style={{ minWidth: '72px' }}>
                            {alg}
                          </Text>
                          <Text variant="mono" truncate style={{ flex: 1 }}>
                            {hex}
                          </Text>
                          <IconButton
                            icon="copy"
                            label={`Salin ${alg}`}
                            size="sm"
                            onClick={() => {
                              void copyTextToClipboard(hex);
                              pushToast({ tone: 'info', title: `${alg} disalin` });
                            }}
                          />
                        </Stack>
                      ))}
                    </Box>
                  ) : null}
                </Stack>
              </Box>
            ),
          },
          {
            value: 'test',
            label: 'Uji Integritas',
            content: (
              <Box className="ap-card" style={{ padding: '18px' }}>
                <Stack gap="14px">
                  <PathField
                    label="Pilih arsip"
                    value={testPath}
                    onChange={setTestPath}
                    placeholder="D:\\Arsip\\proyek-desain.7z"
                    onBrowse={() =>
                      void pickFilesDialog({ multiple: false }).then((p) => p[0] && setTestPath(p[0]))
                    }
                  />
                  <Button
                    variant="primary"
                    icon="shield"
                    disabled={!testPath.trim()}
                    onClick={() => void runIntegrityTest()}
                  >
                    Uji Integritas Arsip
                  </Button>
                  {testBanner ? (
                    <Banner
                      tone={testBanner.ok ? 'success' : 'danger'}
                      title={testBanner.ok ? 'Integritas valid' : 'Verifikasi gagal'}
                      description={testBanner.text}
                    />
                  ) : null}
                </Stack>
              </Box>
            ),
          },
          {
            value: 'convert',
            label: 'Konversi',
            content: (
              <Box className="ap-card" style={{ padding: '18px' }}>
                <Stack gap="14px">
                  <PathField
                    label="Arsip sumber (ZIP, 7z, RAR, TAR.*)"
                    value={convSource}
                    onChange={setConvSource}
                    onBrowse={() =>
                      void pickFilesDialog({ multiple: false }).then((p) => p[0] && setConvSource(p[0]))
                    }
                  />
                  <Grid columns={2} gap="12px">
                    <Select
                      label="Format tujuan"
                      value={convFormat}
                      onChange={setConvFormat}
                      options={[
                        { value: 'sevenZ', label: '7z' },
                        { value: 'zip', label: 'ZIP' },
                        { value: 'tarZst', label: 'TAR.ZST' },
                        { value: 'tarGz', label: 'TAR.GZ' },
                      ]}
                    />
                    <Slider
                      label="Level kompresi"
                      valueLabel={`Level ${convLevel}`}
                      value={convLevel}
                      min={1}
                      max={9}
                      onChange={setConvLevel}
                    />
                  </Grid>
                  <PathField
                    label="Simpan hasil konversi ke"
                    value={convTarget}
                    onChange={setConvTarget}
                    onBrowse={() =>
                      void pickSaveArchiveDialog(convTarget).then((p) => p && setConvTarget(p))
                    }
                  />
                  <Button
                    variant="primary"
                    onClick={() => void runConvert()}
                    data-testid="tools-convert-run"
                  >
                    Mulai Konversi
                  </Button>
                </Stack>
              </Box>
            ),
          },
          {
            value: 'merge',
            label: 'Gabung Arsip',
            content: (
              <Box className="ap-card" style={{ padding: '18px' }}>
                <Stack gap="14px">
                  <Stack direction="row" align="center" justify="space-between">
                    <Text weight="medium">Daftar arsip sumber ({mergeSources.length})</Text>
                    <Button
                      size="sm"
                      icon="plus"
                      onClick={() =>
                        void pickFilesDialog({ multiple: true }).then((picked) => {
                          if (picked.length > 0) setMergeSources((prev) => [...prev, ...picked]);
                        })
                      }
                    >
                      Tambah arsip
                    </Button>
                  </Stack>
                  <Stack gap="6px">
                    {mergeSources.map((src, idx) => (
                      <Box key={`${src}-${idx}`} className="ap-file-row" style={{ height: '40px' }}>
                        <Icon name="archive" size={16} style={{ color: 'var(--accent)' }} />
                        <Text truncate style={{ flex: 1 }}>
                          {src}
                        </Text>
                        <IconButton
                          icon="close"
                          label="Hapus"
                          size="sm"
                          onClick={() =>
                            setMergeSources((prev) => prev.filter((_, i) => i !== idx))
                          }
                        />
                      </Box>
                    ))}
                  </Stack>
                  <Grid columns={2} gap="12px">
                    <Select
                      label="Format gabungan"
                      value={mergeFormat}
                      onChange={setMergeFormat}
                      options={[
                        { value: 'zip', label: 'ZIP' },
                        { value: 'sevenZ', label: '7z' },
                        { value: 'tarZst', label: 'TAR.ZST' },
                      ]}
                    />
                    <PathField
                      label="Output gabungan"
                      value={mergeTarget}
                      onChange={setMergeTarget}
                      onBrowse={() =>
                        void pickSaveArchiveDialog(mergeTarget).then((p) => p && setMergeTarget(p))
                      }
                    />
                  </Grid>
                  <Button
                    variant="primary"
                    disabled={mergeSources.length < 2}
                    onClick={() => void runMerge()}
                    data-testid="tools-merge-run"
                  >
                    Gabung Sekarang
                  </Button>
                </Stack>
              </Box>
            ),
          },
          {
            value: 'benchmark',
            label: 'Benchmark',
            content: (
              <Box className="ap-card" style={{ padding: '18px' }}>
                <Stack gap="14px">
                  <Stack direction="row" align="flex-end" gap="12px">
                    <Box style={{ flex: 1 }}>
                      <PathField
                        label="File sampel (kosongkan untuk sampel 2 MB otomatis)"
                        value={benchSample}
                        onChange={setBenchSample}
                        placeholder="Opsional: pilih file Anda untuk benchmark nyata"
                        onBrowse={() =>
                          void pickFilesDialog({ multiple: false }).then(
                            (p) => p[0] && setBenchSample(p[0])
                          )
                        }
                      />
                    </Box>
                    <Button
                      variant="primary"
                      loading={benchRunning}
                      onClick={() => void runBenchmark()}
                      data-testid="tools-benchmark-run"
                    >
                      Jalankan Benchmark
                    </Button>
                  </Stack>

                  {benchRows.length > 0 ? (
                    <ScrollArea style={{ maxHeight: '340px' }}>
                      <Stack gap="12px" data-testid="tools-benchmark-chart">
                        <Text weight="semibold">Perbandingan Rasio Hemat vs Kecepatan (MB/s)</Text>
                        {benchRows.map((row) => (
                          <Box
                            key={row.label}
                            className="ap-advanced-panel"
                            style={{ padding: '10px 12px', gap: '6px' }}
                          >
                            <Stack direction="row" justify="space-between" align="center">
                              <Text weight="medium">{row.label}</Text>
                              <Text variant="caption" tone="muted">
                                Hemat {row.ratioPercent}% · {formatBytes(row.outputBytes, locale)} · Kompres{' '}
                                {row.compressMbPerSec} MB/s · Ekstrak {row.decompressMbPerSec} MB/s
                              </Text>
                            </Stack>
                            <Grid columns={2} gap="10px">
                              <Stack gap="3px">
                                <Text variant="caption" tone="muted">
                                  Rasio kompresi ({row.ratioPercent}%)
                                </Text>
                                <Box
                                  style={{
                                    height: '6px',
                                    borderRadius: '3px',
                                    backgroundColor: 'var(--border-default)',
                                    overflow: 'hidden',
                                  }}
                                >
                                  <Box
                                    style={{
                                      height: '100%',
                                      width: '100%',
                                      backgroundColor: 'var(--accent)',
                                      transformOrigin: 'left center',
                                      transform: `scaleX(${Math.min(1, Math.max(0.05, row.ratioPercent / 100))})`,
                                    }}
                                  />
                                </Box>
                              </Stack>
                              <Stack gap="3px">
                                <Text variant="caption" tone="muted">
                                  Kecepatan ({row.compressMbPerSec} MB/s)
                                </Text>
                                <Box
                                  style={{
                                    height: '6px',
                                    borderRadius: '3px',
                                    backgroundColor: 'var(--border-default)',
                                    overflow: 'hidden',
                                  }}
                                >
                                  <Box
                                    style={{
                                      height: '100%',
                                      width: '100%',
                                      backgroundColor: 'var(--status-success-fg)',
                                      transformOrigin: 'left center',
                                      transform: `scaleX(${Math.max(0.05, row.compressMbPerSec / maxBenchSpeed)})`,
                                    }}
                                  />
                                </Box>
                              </Stack>
                            </Grid>
                          </Box>
                        ))}
                      </Stack>
                    </ScrollArea>
                  ) : null}
                </Stack>
              </Box>
            ),
          },
        ]}
      />
    </Stack>
  );
}
