import { useEffect, useState } from 'react';
import {
  Badge,
  Banner,
  Box,
  Button,
  Grid,
  Icon,
  IconButton,
  PasswordField,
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
  cascadeVaultDecrypt,
  cascadeVaultEncrypt,
  computeChecksum,
  convertArchiveJob,
  generateEd25519Keypair,
  getPerfHardwareProfile,
  mergeArchivesJob,
  runGpuComputeBenchmark,
  saveSha256ChecksumFile,
  signArchiveEd25519,
  testArchiveJob,
  verifyArchiveEd25519,
  verifyChecksumManifest,
  type ArchiveFormatKind,
  type BatchChecksumEntry,
  type BenchmarkEntry,
  type ChecksumResult,
  type GpuComputeBenchmarkResult,
  type PerfHardwareProfile,
} from '@/ipc/archive';
import { copyTextToClipboard, pickFilesDialog, pickSaveArchiveDialog } from '@/ipc/dialog';
import { localizeError } from '@/i18n/errors';
import { useT } from '@/i18n/strings';
import { useAppStore } from '@/stores/useAppStore';
import { useJobStore } from '@/stores/useJobStore';
import { isTauriRuntime } from '@/utils/env';
import { formatBytes, splitPathDirAndName } from '@/utils/format';

export type ToolsTab = 'checksum' | 'test' | 'convert' | 'merge' | 'benchmark' | 'security';

export interface ToolsViewProps {
  initialTab?: ToolsTab;
  externalHashTarget?: string | null;
  onConsumeHashTarget?: () => void;
}

export function ToolsView({
  initialTab = 'checksum',
  externalHashTarget,
  onConsumeHashTarget,
}: ToolsViewProps) {
  const locale = useAppStore((s) => s.locale);
  const t = useT(locale);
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

  // Batch manifest verifier (.sha256 / .sfv)
  const [batchManifestPath, setBatchManifestPath] = useState('D:\\Arsip\\CHECKSUMS.sha256');
  const [batchResults, setBatchResults] = useState<BatchChecksumEntry[]>([]);
  const [batchLoading, setBatchLoading] = useState(false);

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
  const [hwProfile, setHwProfile] = useState<PerfHardwareProfile | null>(null);
  const [gpuBenchResult, setGpuBenchResult] = useState<GpuComputeBenchmarkResult | null>(null);
  const [gpuBenchRunning, setGpuBenchRunning] = useState(false);

  // [OPTIMASI-20] Ed25519 Archive Signing & Dual-Cipher Cascade Vault state
  const [edTargetFile, setEdTargetFile] = useState('D:\\Arsip\\proyek-desain.7z');
  const [edSigPath, setEdSigPath] = useState('D:\\Arsip\\proyek-desain.7z.apsig');
  const [edPublicKeyHex, setEdPublicKeyHex] = useState('');
  const [edSecretKeyHex, setEdSecretKeyHex] = useState('');
  const [edStatus, setEdStatus] = useState<{ valid: boolean; text: string } | null>(null);
  const [vaultInputPath, setVaultInputPath] = useState('D:\\Arsip\\proyek-desain.7z');
  const [vaultPassword, setVaultPassword] = useState('ArchivePeakVault#2026');
  const [cascadeStatus, setCascadeStatus] = useState('');

  const runChecksum = async () => {
    if (!csFile.trim()) return;
    setCsLoading(true);
    if (!isTauriRuntime()) {
      const b3 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff00';
      const s256 = '7f83b1657ff1fc53b92dc18148a1d65dfc2d4b1fa3d677284addd200126d9069';
      const s512 = 'b1d2e3f4'.repeat(16);
      const s1 = 'a9993e364706816aba3e25717850c26c9cd0d89d';
      const md5 = '900150983cd24fb0d6963f7d28e17f72';
      const c32 = '9a3f21c7';
      const c64 = '8c4f1901a7e23c1b';
      const exp = csExpected.trim().toLowerCase();
      setCsResult({
        filePath: csFile,
        sizeBytes: 214 * 1024 * 1024,
        itemCount: 1,
        blake3: b3,
        sha256: s256,
        sha512: s512,
        sha1: s1,
        md5,
        crc32: c32,
        crc64: c64,
        matchesExpected: exp
          ? [b3, s256, s512, s1, md5, c32, c64].includes(exp)
          : null,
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

  useEffect(() => {
    if (tab !== 'benchmark') return;
    if (!isTauriRuntime()) {
      setHwProfile({
        arch: 'x86_64',
        logicalCpus: navigator.hardwareConcurrency || 8,
        recommendedWorkers: Math.max(2, (navigator.hardwareConcurrency || 8) - 1),
        simdFeatures: ['AVX2', 'SSE4.2', 'AES-NI', 'PCLMULQDQ'],
        hardwareAes: true,
        hardwareCrcClmul: true,
        storageKind: 'nvmeOrSsd',
        adaptiveBufferBytes: 4 * 1024 * 1024,
        gpu: {
          devices: [
            {
              index: 0,
              name: 'NVIDIA GeForce GTX 1050 (Preview)',
              vendor: 'NVIDIA',
              backend: 'CUDA Driver + OpenCL',
              totalVramMb: 3072,
              freeVramMb: 2800,
              computeUnits: 5,
              computeCapability: 'SM 6.1',
            },
          ],
          cudaDriverAvailable: true,
          cudaDriverVersion: 13000,
          nvcompAvailable: false,
          nvcompLibraryPath: null,
          openclAvailable: true,
          vulkanAvailable: true,
          dx12Available: true,
          multiGpuCapable: false,
          recommendedVramBudgetMb: 1536,
          activeSummary:
            'NVIDIA GeForce GTX 1050 (3072 MB VRAM) · OpenCL GPU pre-screen + CPU SIMD fallback',
        },
      });
      return;
    }
    void getPerfHardwareProfile(benchSample || undefined)
      .then(setHwProfile)
      .catch(() => {
        // Ignore non-critical hardware profile error cleanly
      });
  }, [tab, benchSample]);

  const handleRunGpuKernelBench = async () => {
    setGpuBenchRunning(true);
    if (!isTauriRuntime()) {
      setGpuBenchResult({
        deviceName: 'NVIDIA GeForce GTX 1050 (Preview)',
        backendUsed: 'OpenCL C99 GPU Kernel',
        payloadBytes: 16 * 1024 * 1024,
        elapsedMs: 12.4,
        throughputGbPerSec: 1.35,
        entropyBitsPerByte: 7.98,
        incompressibleDetected: true,
        verified: true,
        note: 'Simulated OpenCL GPU entropy histogram benchmark in headless preview.',
      });
      setGpuBenchRunning(false);
      return;
    }
    try {
      const res = await runGpuComputeBenchmark();
      setGpuBenchResult(res);
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    } finally {
      setGpuBenchRunning(false);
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
      const [rows, prof] = await Promise.all([
        benchmarkCompression(benchSample || undefined),
        getPerfHardwareProfile(benchSample || undefined).catch(() => null),
      ]);
      setBenchRows(rows);
      if (prof) setHwProfile(prof);
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    } finally {
      setBenchRunning(false);
    }
  };

  useEffect(() => {
    if (externalHashTarget) {
      setTab('checksum');
      setCsFile(externalHashTarget);
      onConsumeHashTarget?.();
    }
  }, [externalHashTarget, onConsumeHashTarget]);

  const handleSaveSha256 = async () => {
    if (!csFile.trim()) return;
    if (!isTauriRuntime()) {
      pushToast({
        tone: 'success',
        title: t.tools.saveSha256Btn,
        description: `${csFile}.sha256`,
      });
      return;
    }
    try {
      const outPath = await saveSha256ChecksumFile(csFile);
      pushToast({ tone: 'success', title: t.tools.saveSha256Btn, description: outPath });
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  // [OPTIMASI-17] Batch verify multi-entry .sha256 / .sha512 / .blake3 / .sfv manifest files
  const runBatchManifestVerify = async () => {
    if (!batchManifestPath.trim()) return;
    setBatchLoading(true);
    if (!isTauriRuntime()) {
      setBatchResults([
        {
          path: 'proyek-desain.7z',
          algorithm: 'SHA-256',
          expectedHash: '7f83b1657ff1fc53b92dc18148a1d65dfc2d4b1fa3d677284addd200126d9069',
          actualHash: '7f83b1657ff1fc53b92dc18148a1d65dfc2d4b1fa3d677284addd200126d9069',
          status: 'ok',
        },
        {
          path: 'catatan-rilis.txt',
          algorithm: 'SHA-256',
          expectedHash: 'a9993e364706816aba3e25717850c26c9cd0d89d000000000000000000000000',
          actualHash: 'a9993e364706816aba3e25717850c26c9cd0d89d000000000000000000000000',
          status: 'ok',
        },
      ]);
      setBatchLoading(false);
      return;
    }

    try {
      const rows = await verifyChecksumManifest(batchManifestPath);
      setBatchResults(rows);
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    } finally {
      setBatchLoading(false);
    }
  };

  const maxBenchSpeed = Math.max(1, ...benchRows.map((r) => r.compressMbPerSec));

  const handleGenerateKeypair = async () => {
    if (!isTauriRuntime()) {
      setEdPublicKeyHex('d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a');
      setEdSecretKeyHex('9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60');
      pushToast({ tone: 'success', title: locale === 'en' ? 'Ed25519 keypair ready' : 'Pasangan kunci Ed25519 dibuat' });
      return;
    }
    const kp = await generateEd25519Keypair();
    setEdPublicKeyHex(kp.publicKeyHex);
    setEdSecretKeyHex(kp.secretKeyHex);
    pushToast({ tone: 'success', title: locale === 'en' ? 'Ed25519 keypair ready' : 'Pasangan kunci Ed25519 dibuat' });
  };

  const handleSignEd25519 = async () => {
    if (!edTargetFile.trim() || !edSecretKeyHex.trim()) return;
    if (!isTauriRuntime()) {
      setEdSigPath(`${edTargetFile}.apsig`);
      setEdStatus({ valid: true, text: `Signed -> ${edTargetFile}.apsig` });
      return;
    }
    try {
      const res = await signArchiveEd25519(edTargetFile, edSecretKeyHex);
      setEdSigPath(res.signaturePath);
      setEdPublicKeyHex(res.publicKeyHex);
      setEdStatus({ valid: true, text: `Signed -> ${res.signaturePath}` });
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  const handleVerifyEd25519 = async () => {
    if (!edTargetFile.trim() || !edSigPath.trim()) return;
    if (!isTauriRuntime()) {
      setEdStatus({ valid: true, text: 'Valid (Ed25519 + BLAKE3)' });
      return;
    }
    try {
      const res = await verifyArchiveEd25519(edTargetFile, edSigPath, edPublicKeyHex || undefined);
      setEdStatus({ valid: res.valid, text: res.valid ? `Valid — ${res.message}` : res.message });
    } catch (err) {
      const loc = localizeError(err, locale);
      setEdStatus({ valid: false, text: loc.description });
    }
  };

  const handleCascadeEncrypt = async () => {
    if (!vaultInputPath.trim() || !vaultPassword.trim()) return;
    const out = `${vaultInputPath}.apvault`;
    if (!isTauriRuntime()) {
      setCascadeStatus(`Cascade AES-256-GCM + BLAKE3 → ${out}`);
      return;
    }
    try {
      const saved = await cascadeVaultEncrypt(vaultInputPath, out, vaultPassword);
      setCascadeStatus(`Cascade Vault → ${saved}`);
      pushToast({ tone: 'success', title: 'Cascade Vault dibuat', description: saved });
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  const handleCascadeDecrypt = async () => {
    if (!vaultInputPath.trim() || !vaultPassword.trim()) return;
    const vaultFile = vaultInputPath.endsWith('.apvault') ? vaultInputPath : `${vaultInputPath}.apvault`;
    const outFile = vaultFile.replace(/\.apvault$/i, '.restored');
    if (!isTauriRuntime()) {
      setCascadeStatus(`Decrypted Cascade Vault → ${outFile}`);
      return;
    }
    try {
      const restored = await cascadeVaultDecrypt(vaultFile, outFile, vaultPassword);
      setCascadeStatus(`Decrypted → ${restored}`);
      pushToast({ tone: 'success', title: 'Cascade Vault dibuka', description: restored });
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  return (
    <Stack gap="16px" flex={1} style={{ minHeight: 0 }} data-testid="tools-view">
      <Stack direction="row" align="center" justify="space-between" gap="12px">
        <Stack gap="4px">
          <Text as="h1" variant="h1">
            {t.tools.title}
          </Text>
          <Text tone="muted">{t.tools.subtitle}</Text>
        </Stack>
        <Button size="sm" icon="queue" onClick={() => setActiveNav('queue')}>
          {t.tools.backToQueue}
        </Button>
      </Stack>

      <Tabs
        value={tab}
        onChange={setTab}
        data-testid="tools-tabs"
        items={[
          {
            value: 'checksum',
            label: t.tools.checksumTab,
            content: (
              <Box className="ap-card" style={{ padding: '18px' }}>
                <Stack gap="14px">
                  <Stack direction="row" align="end" gap="8px">
                    <Box style={{ flex: 1 }}>
                      <PathField
                        label={locale === 'en' ? 'File or folder to hash' : 'File atau folder yang akan diperiksa'}
                        value={csFile}
                        onChange={setCsFile}
                        onBrowse={() =>
                          void pickFilesDialog({ multiple: false }).then((p) => p[0] && setCsFile(p[0]))
                        }
                      />
                    </Box>
                    <Button
                      size="sm"
                      icon="folder"
                      onClick={() =>
                        void pickFilesDialog({ multiple: false, directory: true }).then(
                          (p) => p[0] && setCsFile(p[0])
                        )
                      }
                    >
                      Folder
                    </Button>
                  </Stack>
                  <TextField
                    label={locale === 'en' ? 'Compare expected hash (optional)' : 'Bandingkan dengan hash (opsional)'}
                    value={csExpected}
                    onChange={setCsExpected}
                    placeholder="BLAKE3, SHA-256, SHA-512, SHA-1, MD5, CRC64, CRC32…"
                  />
                  <Stack direction="row" gap="10px">
                    <Button
                      variant="primary"
                      loading={csLoading}
                      onClick={() => void runChecksum()}
                      data-testid="tools-checksum-run"
                    >
                      {locale === 'en' ? 'Compute Hash' : 'Hitung Checksum'}
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => void handleSaveSha256()}
                      data-testid="tools-save-sha256"
                    >
                      {t.tools.saveSha256Btn}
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
                          {locale === 'en' ? 'Result' : 'Hasil'} ({formatBytes(csResult.sizeBytes, locale)} · {csResult.itemCount} file)
                        </Text>
                        {csResult.matchesExpected === true ? (
                          <Badge tone="success">{locale === 'en' ? 'Hash Matched' : 'Hash Cocok'}</Badge>
                        ) : csResult.matchesExpected === false ? (
                          <Badge tone="danger">{locale === 'en' ? 'Hash Mismatch' : 'Hash Tidak Cocok'}</Badge>
                        ) : null}
                      </Stack>
                      {(
                        [
                          ['BLAKE3', csResult.blake3],
                          ['SHA-256', csResult.sha256],
                          ['SHA-512', csResult.sha512],
                          ['SHA-1', csResult.sha1],
                          ['MD5', csResult.md5],
                          ['CRC64', csResult.crc64.toUpperCase()],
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

                  <Box
                    className="ap-advanced-panel"
                    style={{ marginTop: '6px' }}
                  >
                    <Stack gap="10px">
                      <Text weight="semibold">
                        {locale === 'en'
                          ? 'Batch Manifest Verifier (.sha256 / .sfv)'
                          : 'Verifikasi Batch Manifest (.sha256 / .sfv)'}
                      </Text>
                      <PathField
                        label={locale === 'en' ? 'Manifest file path' : 'File manifest checksum'}
                        value={batchManifestPath}
                        onChange={setBatchManifestPath}
                        data-testid="tools-batch-manifest-input"
                        onBrowse={() =>
                          void pickFilesDialog({
                            multiple: false,
                            filters: [{ name: 'Checksums', extensions: ['sha256', 'sha512', 'blake3', 'md5', 'sfv', 'txt'] }],
                          }).then((p) => p[0] && setBatchManifestPath(p[0]))
                        }
                      />
                      <Stack direction="row" gap="10px">
                        <Button
                          variant="secondary"
                          loading={batchLoading}
                          onClick={() => void runBatchManifestVerify()}
                          data-testid="tools-batch-verify-btn"
                        >
                          {locale === 'en' ? 'Verify Manifest Batch' : 'Verifikasi Batch'}
                        </Button>
                      </Stack>
                      {batchResults.length > 0 ? (
                        <Stack gap="6px" data-testid="tools-batch-result">
                          {batchResults.map((row) => (
                            <Stack key={`${row.path}-${row.algorithm}`} direction="row" align="center" justify="space-between" gap="8px">
                              <Text truncate style={{ flex: 1 }}>
                                {row.path}
                              </Text>
                              <Text variant="caption" tone="muted">
                                {row.algorithm}
                              </Text>
                              <Badge
                                tone={
                                  row.status === 'ok'
                                    ? 'success'
                                    : row.status === 'mismatch'
                                      ? 'danger'
                                      : 'waiting'
                                }
                              >
                                {row.status === 'ok'
                                  ? 'OK'
                                  : row.status === 'mismatch'
                                    ? 'Mismatch'
                                    : 'Missing'}
                              </Badge>
                            </Stack>
                          ))}
                        </Stack>
                      ) : null}
                    </Stack>
                  </Box>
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
                    label="Arsip sumber (ZIP, 7z, RAR, ISO, TAR.*)"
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
                        { value: 'iso', label: 'ISO (ISO 9660 + Joliet)' },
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
                          if (picked.length > 0) {
                            setMergeSources((prev) => Array.from(new Set([...prev, ...picked])));
                          }
                        })
                      }
                    >
                      Tambah arsip
                    </Button>
                  </Stack>
                  <Stack gap="6px">
                    {mergeSources.map((src, idx) => (
                      <Box key={src} className="ap-file-row" style={{ height: '40px' }}>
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
                        { value: 'iso', label: 'ISO (ISO 9660 + Joliet)' },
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
                    <Button
                      variant="secondary"
                      loading={gpuBenchRunning}
                      onClick={() => void handleRunGpuKernelBench()}
                      data-testid="tools-gpu-bench-btn"
                    >
                      Uji Kernel GPU
                    </Button>
                  </Stack>

                  {gpuBenchResult ? (
                    <Banner
                      tone={gpuBenchResult.verified ? 'success' : 'warning'}
                      title={`${gpuBenchResult.deviceName} · ${gpuBenchResult.backendUsed} (${gpuBenchResult.throughputGbPerSec} GB/s)`}
                      description={`Payload ${formatBytes(gpuBenchResult.payloadBytes, locale)} · ${gpuBenchResult.elapsedMs} ms · Entropy ${gpuBenchResult.entropyBitsPerByte} b/B · ${gpuBenchResult.note}`}
                      data-testid="tools-gpu-bench-result"
                    />
                  ) : null}

                  {hwProfile ? (
                    <Box
                      className="ap-advanced-panel"
                      style={{ padding: '10px 12px', gap: '8px' }}
                      data-testid="tools-perf-profile"
                    >
                      <Stack direction="row" justify="space-between" align="center" wrap="wrap" gap="8px">
                        <Text variant="caption" weight="semibold">
                          Hardware Acceleration ({hwProfile.arch.toUpperCase()} · {hwProfile.recommendedWorkers}/{hwProfile.logicalCpus} threads)
                        </Text>
                        <Stack direction="row" gap="6px" wrap="wrap">
                          {hwProfile.simdFeatures.map((feat) => (
                            <Badge key={feat} tone="success">
                              {feat}
                            </Badge>
                          ))}
                          {hwProfile.gpu?.devices[0] ? (
                            <Badge tone="running">
                              GPU: {hwProfile.gpu.devices[0].name} ({hwProfile.gpu.devices[0].totalVramMb} MB)
                            </Badge>
                          ) : null}
                          <Badge tone="neutral">
                            {hwProfile.storageKind === 'nvmeOrSsd'
                              ? `NVMe/SSD · ${Math.round(hwProfile.adaptiveBufferBytes / (1024 * 1024))} MB Buf`
                              : `HDD · ${Math.round(hwProfile.adaptiveBufferBytes / (1024 * 1024))} MB Buf`}
                          </Badge>
                        </Stack>
                      </Stack>
                    </Box>
                  ) : null}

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
          {
            value: 'security',
            label: locale === 'en' ? 'Vault & Ed25519' : 'Brankas & Ed25519',
            content: (
              <Stack gap="14px">
                <Box className="ap-card" style={{ padding: '18px' }}>
                  <Stack gap="12px">
                    <Stack direction="row" align="center" justify="space-between">
                      <Text variant="title">
                        {locale === 'en' ? 'Ed25519 Digital Signature (.apsig)' : 'Tanda Tangan Digital Ed25519 (.apsig)'}
                      </Text>
                      {edStatus ? (
                        <Badge tone={edStatus.valid ? 'success' : 'danger'} data-testid="tools-ed25519-status">
                          {edStatus.text}
                        </Badge>
                      ) : null}
                    </Stack>
                    <PathField
                      label={locale === 'en' ? 'Archive file' : 'Berkas arsip'}
                      value={edTargetFile}
                      onChange={setEdTargetFile}
                      onBrowse={() => void pickFilesDialog({ multiple: false }).then((p) => p[0] && setEdTargetFile(p[0]))}
                    />
                    <TextField
                      label={locale === 'en' ? 'Public key (hex)' : 'Public key (hex)'}
                      value={edPublicKeyHex}
                      onChange={setEdPublicKeyHex}
                      placeholder="64-hex Ed25519 public key…"
                    />
                    <TextField
                      label={locale === 'en' ? 'Signature file (.apsig)' : 'File tanda tangan (.apsig)'}
                      value={edSigPath}
                      onChange={setEdSigPath}
                    />
                    <Stack direction="row" gap="8px" wrap="wrap">
                      <Button size="sm" variant="secondary" onClick={() => void handleGenerateKeypair()} data-testid="tools-ed25519-gen-btn">
                        {locale === 'en' ? 'Generate Ed25519 Key' : 'Buat Kunci Ed25519'}
                      </Button>
                      <Button size="sm" variant="primary" onClick={() => void handleSignEd25519()} data-testid="tools-ed25519-sign-btn">
                        {locale === 'en' ? 'Sign Archive' : 'Tandatangani Arsip'}
                      </Button>
                      <Button size="sm" onClick={() => void handleVerifyEd25519()} data-testid="tools-ed25519-verify-btn">
                        {locale === 'en' ? 'Verify .apsig' : 'Verifikasi .apsig'}
                      </Button>
                    </Stack>
                  </Stack>
                </Box>

                <Box className="ap-card" style={{ padding: '18px' }}>
                  <Stack gap="12px">
                    <Stack direction="row" align="center" justify="space-between">
                      <Text variant="title">
                        {locale === 'en' ? 'Cascade Vault (AES-256-GCM + BLAKE3)' : 'Brankas Cascade (AES-256-GCM + BLAKE3)'}
                      </Text>
                      {cascadeStatus ? (
                        <Badge tone="success" data-testid="tools-cascade-status">
                          {cascadeStatus}
                        </Badge>
                      ) : null}
                    </Stack>
                    <PathField
                      label={locale === 'en' ? 'File or .apvault path' : 'File atau brankas .apvault'}
                      value={vaultInputPath}
                      onChange={setVaultInputPath}
                      onBrowse={() => void pickFilesDialog({ multiple: false }).then((p) => p[0] && setVaultInputPath(p[0]))}
                    />
                    <PasswordField
                      label="Password Vault"
                      value={vaultPassword}
                      onChange={setVaultPassword}
                      showStrengthMeter={false}
                    />
                    <Stack direction="row" gap="8px">
                      <Button size="sm" variant="primary" onClick={() => void handleCascadeEncrypt()} data-testid="tools-cascade-encrypt-btn">
                        {locale === 'en' ? 'Lock into .apvault' : 'Enkripsi ke .apvault'}
                      </Button>
                      <Button size="sm" onClick={() => void handleCascadeDecrypt()} data-testid="tools-cascade-decrypt-btn">
                        {locale === 'en' ? 'Unlock .apvault' : 'Buka .apvault'}
                      </Button>
                    </Stack>
                  </Stack>
                </Box>
              </Stack>
            ),
          },
        ]}
      />
    </Stack>
  );
}
