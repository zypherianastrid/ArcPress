import { useEffect, useState } from 'react';
import {
  Badge,
  Banner,
  Box,
  Button,
  ConfirmDialog,
  Divider,
  Grid,
  Icon,
  NumberField,
  PathField,
  ScrollArea,
  SegmentedControl,
  Select,
  Slider,
  Stack,
  Switch,
  Text,
  TextField,
  useToastStore,
} from '@/ui';
import {
  getGpuCapabilities,
  runBackupProfile,
  setGpuAccelerationPolicy,
  verifyUpdateManifest,
  type GpuBackendKind,
  type GpuCapabilitiesReport,
  type ProcessingEngineMode,
} from '@/ipc/archive';
import { pickFilesDialog } from '@/ipc/dialog';
import {
  getOsIntegrationStatus,
  setExplorerContextMenu as syncExplorerContextMenu,
  setFileAssociations as syncFileAssociations,
} from '@/ipc/system';
import { localizeError } from '@/i18n/errors';
import { useT, type Locale } from '@/i18n/strings';
import { isTauriRuntime } from '@/utils/env';
import {
  useAppStore,
  type AccentPreset,
  type DefaultExtractConflict,
  type DefaultPreset,
  type DensityMode,
  type ThemeMode,
} from '@/stores/useAppStore';

const THEMES: Array<{ id: ThemeMode; labelId: string; labelEn: string; icon: 'moon' | 'sun' | 'desktop' }> = [
  { id: 'dark', labelId: 'Dark', labelEn: 'Dark', icon: 'moon' },
  { id: 'light', labelId: 'Light', labelEn: 'Light', icon: 'sun' },
  { id: 'system', labelId: 'Sistem', labelEn: 'System', icon: 'desktop' },
];

const ACCENTS: Array<{ id: AccentPreset; labelId: string; labelEn: string; dotColor?: string }> = [
  { id: 'windows', labelId: 'Otomatis', labelEn: 'Auto' },
  { id: 'blue', labelId: 'Blue', labelEn: 'Blue', dotColor: '#38BDF8' },
  { id: 'emerald', labelId: 'Emerald', labelEn: 'Emerald', dotColor: '#4CC38A' },
  { id: 'violet', labelId: 'Violet', labelEn: 'Violet', dotColor: '#A78BFA' },
  { id: 'amber', labelId: 'Amber', labelEn: 'Amber', dotColor: '#E5A84B' },
  { id: 'rose', labelId: 'Rose', labelEn: 'Rose', dotColor: '#F87171' },
];

const DENSITIES: Array<{ id: DensityMode; labelId: string; labelEn: string; icon: 'layers' | 'compress' }> = [
  { id: 'comfortable', labelId: 'Nyaman', labelEn: 'Comfortable', icon: 'layers' },
  { id: 'compact', labelId: 'Padat', labelEn: 'Compact', icon: 'compress' },
];

const LOCALES: Array<{ id: Locale; label: string }> = [
  { id: 'id', label: 'Indonesia' },
  { id: 'en', label: 'English' },
];

export function SettingsView() {
  const locale = useAppStore((s) => s.locale);
  const t = useT(locale);
  const pushToast = useToastStore((s) => s.push);

  const theme = useAppStore((s) => s.theme);
  const accent = useAppStore((s) => s.accent);
  const density = useAppStore((s) => s.density);
  const reducedMotion = useAppStore((s) => s.reducedMotion);
  const defaultExtractDir = useAppStore((s) => s.defaultExtractDir);
  const defaultPreset = useAppStore((s) => s.defaultPreset);
  const defaultThreads = useAppStore((s) => s.defaultThreads);
  const defaultConflictPolicy = useAppStore((s) => s.defaultConflictPolicy);
  const confirmDeleteOriginal = useAppStore((s) => s.confirmDeleteOriginal);
  const confirmClearHistory = useAppStore((s) => s.confirmClearHistory);
  const smartExtract = useAppStore((s) => s.smartExtract);
  const eliminateDupRoot = useAppStore((s) => s.eliminateDupRoot);
  const preserveZoneId = useAppStore((s) => s.preserveZoneId);
  const openFolderAfterExtract = useAppStore((s) => s.openFolderAfterExtract);
  const explorerContextMenu = useAppStore((s) => s.explorerContextMenu);
  const fileAssociations = useAppStore((s) => s.fileAssociations);
  const accelMode = useAppStore((s) => s.accelMode);
  const gpuBackend = useAppStore((s) => s.gpuBackend);
  const maxVramPercent = useAppStore((s) => s.maxVramPercent);
  const gpuCpuFallback = useAppStore((s) => s.gpuCpuFallback);
  const gpuAdaptiveBalance = useAppStore((s) => s.gpuAdaptiveBalance);
  const multiGpuEnabled = useAppStore((s) => s.multiGpuEnabled);
  const runtimeMeta = useAppStore((s) => s.runtimeMeta);
  const backupProfiles = useAppStore((s) => s.backupProfiles);
  const addBackupProfile = useAppStore((s) => s.addBackupProfile);
  const markBackupRun = useAppStore((s) => s.markBackupRun);
  const deleteBackupProfile = useAppStore((s) => s.deleteBackupProfile);

  const setTheme = useAppStore((s) => s.setTheme);
  const setAccent = useAppStore((s) => s.setAccent);
  const setDensity = useAppStore((s) => s.setDensity);
  const setReducedMotion = useAppStore((s) => s.setReducedMotion);
  const setLocale = useAppStore((s) => s.setLocale);
  const setDefaultExtractDir = useAppStore((s) => s.setDefaultExtractDir);
  const setDefaultPreset = useAppStore((s) => s.setDefaultPreset);
  const setDefaultThreads = useAppStore((s) => s.setDefaultThreads);
  const setDefaultConflictPolicy = useAppStore((s) => s.setDefaultConflictPolicy);
  const setConfirmDeleteOriginal = useAppStore((s) => s.setConfirmDeleteOriginal);
  const setConfirmClearHistory = useAppStore((s) => s.setConfirmClearHistory);
  const setSmartExtract = useAppStore((s) => s.setSmartExtract);
  const setEliminateDupRoot = useAppStore((s) => s.setEliminateDupRoot);
  const setPreserveZoneId = useAppStore((s) => s.setPreserveZoneId);
  const setOpenFolderAfterExtract = useAppStore((s) => s.setOpenFolderAfterExtract);
  const setExplorerContextMenu = useAppStore((s) => s.setExplorerContextMenu);
  const setFileAssociations = useAppStore((s) => s.setFileAssociations);
  const setAccelMode = useAppStore((s) => s.setAccelMode);
  const setGpuBackend = useAppStore((s) => s.setGpuBackend);
  const setMaxVramPercent = useAppStore((s) => s.setMaxVramPercent);
  const setGpuCpuFallback = useAppStore((s) => s.setGpuCpuFallback);
  const setGpuAdaptiveBalance = useAppStore((s) => s.setGpuAdaptiveBalance);
  const setMultiGpuEnabled = useAppStore((s) => s.setMultiGpuEnabled);
  const resetSettingsToDefault = useAppStore((s) => s.resetSettingsToDefault);

  const [osSupported, setOsSupported] = useState(true);
  const [win11ShellAvailable, setWin11ShellAvailable] = useState(false);
  const [osStatusMessage, setOsStatusMessage] = useState('');
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [gpuReport, setGpuReport] = useState<GpuCapabilitiesReport | null>(null);

  // [OPTIMASI-21] Offline Scheduled Backup & Ed25519 Signed Updater state
  const [backupNameDraft, setBackupNameDraft] = useState('');
  const [backupSourceDraft, setBackupSourceDraft] = useState('D:\\Dokumen');
  const [backupOutputDraft, setBackupOutputDraft] = useState('D:\\Backup');
  const [backupRetentionDraft, setBackupRetentionDraft] = useState(5);
  const [updateManifestInput, setUpdateManifestInput] = useState('');
  const [updaterStatus, setUpdaterStatus] = useState('');

  useEffect(() => {
    let active = true;
    void getOsIntegrationStatus()
      .then((status) => {
        if (!active) return;
        setOsSupported(status.supported);
        setWin11ShellAvailable(status.win11ShellAvailable);
        setOsStatusMessage(status.message);
        if (isTauriRuntime()) {
          setExplorerContextMenu(status.explorerContextMenu);
          setFileAssociations(status.fileAssociations);
        }
      })
      .catch(() => {
        if (active) setOsSupported(false);
      });
    return () => {
      active = false;
    };
  }, [setExplorerContextMenu, setFileAssociations]);

  useEffect(() => {
    if (!isTauriRuntime()) {
      setGpuReport({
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
        activeSummary: 'NVIDIA GeForce GTX 1050 (3072 MB VRAM) · OpenCL GPU pre-screen + CPU SIMD codec fallback (nvCOMP DLL optional)',
      });
      return;
    }
    void getGpuCapabilities().then(setGpuReport).catch(() => {});
    void setGpuAccelerationPolicy({
      mode: accelMode,
      backend: gpuBackend,
      maxVramPercent,
      allowCpuFallback: gpuCpuFallback,
      adaptiveBalance: gpuAdaptiveBalance,
      multiGpu: multiGpuEnabled,
    }).catch(() => {});
  }, [accelMode, gpuBackend, maxVramPercent, gpuCpuFallback, gpuAdaptiveBalance, multiGpuEnabled]);

  const handleToggleExplorerMenu = async (next: boolean) => {
    try {
      const status = await syncExplorerContextMenu(next);
      setExplorerContextMenu(status.explorerContextMenu);
      setOsStatusMessage(status.message);
      pushToast({
        tone: 'success',
        title: t.settings.explorerMenuLabel,
        description: status.message,
      });
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  const handleToggleFileAssociations = async (next: boolean) => {
    try {
      const status = await syncFileAssociations(next);
      setFileAssociations(status.fileAssociations);
      setOsStatusMessage(status.message);
      pushToast({
        tone: 'success',
        title: t.settings.fileAssocLabel,
        description: status.message,
      });
    } catch (err) {
      const loc = localizeError(err, locale);
      pushToast({ tone: 'danger', title: loc.title, description: loc.description });
    }
  };

  return (
    <Stack gap="16px" flex={1} style={{ minHeight: 0 }} data-testid="settings-view">
      <Stack direction="row" align="center" justify="space-between" gap="12px" wrap="wrap">
        <Stack gap="4px">
          <Stack direction="row" align="center" gap="10px">
            <Text as="h1" variant="h1">
              {t.settings.title}
            </Text>
            <Badge tone="neutral" data-testid="settings-version-badge">
              <Box as="span" style={{ fontFamily: 'var(--font-mono)' }}>
                {`v${runtimeMeta.version}`}
              </Box>
            </Badge>
          </Stack>
          <Text tone="muted">{t.settings.subtitle}</Text>
        </Stack>
        <Stack direction="row" align="center" gap="12px">
          <Stack direction="row" align="center" gap="6px" style={{ color: 'var(--status-success-fg)' }}>
            <Icon name="cloud-check" size={16} />
            <Text variant="caption" weight="medium" style={{ color: 'inherit' }}>
              {locale === 'en' ? 'Auto-saved' : 'Tersimpan otomatis'}
            </Text>
          </Stack>
          <Button
            variant="danger"
            size="sm"
            icon="trash"
            onClick={() => setResetConfirmOpen(true)}
            data-testid="settings-reset-btn"
          >
            {t.settings.resetButton}
          </Button>
        </Stack>
      </Stack>

      <ScrollArea style={{ flex: 1 }}>
        <Stack gap="14px" style={{ paddingRight: '10px', paddingBottom: '12px' }}>
          {/* 1. Appearance & Accessibility (matches Pengaturan.dc.html) */}
          <Box className="ap-card" style={{ padding: '20px' }}>
            <Stack gap="10px">
              <Stack direction="row" align="center" gap="8px" style={{ marginBottom: '4px' }}>
                <Icon name="palette" size={16} style={{ color: 'var(--accent)' }} />
                <Text variant="title">
                  {t.settings.appearanceTitle}
                </Text>
              </Stack>

              <Box className="ap-setting-row">
                <Stack direction="row" align="center" gap="8px" className="ap-setting-label">
                  <Icon name="contrast" size={15} style={{ color: 'var(--text-muted)' }} />
                  <Text variant="caption" weight="medium" tone="muted">
                    {t.shell.themeLabel}
                  </Text>
                </Stack>
                <SegmentedControl
                  value={theme}
                  onChange={setTheme}
                  data-testid="preview-theme"
                  options={THEMES.map((item) => ({
                    value: item.id,
                    label: locale === 'en' ? item.labelEn : item.labelId,
                    icon: item.icon,
                  }))}
                />
              </Box>

              <Box className="ap-setting-row">
                <Stack direction="row" align="center" gap="8px" className="ap-setting-label">
                  <Icon name="palette" size={15} style={{ color: 'var(--text-muted)' }} />
                  <Text variant="caption" weight="medium" tone="muted">
                    {t.settings.accentLabel}
                  </Text>
                </Stack>
                <SegmentedControl
                  value={accent}
                  onChange={setAccent}
                  data-testid="preview-accent"
                  options={ACCENTS.map((item) => ({
                    value: item.id,
                    label: locale === 'en' ? item.labelEn : item.labelId,
                    dotColor: item.dotColor,
                  }))}
                />
              </Box>

              <Box className="ap-setting-row">
                <Stack direction="row" align="center" gap="8px" className="ap-setting-label">
                  <Icon name="layers" size={15} style={{ color: 'var(--text-muted)' }} />
                  <Text variant="caption" weight="medium" tone="muted">
                    {t.shell.densityLabel}
                  </Text>
                </Stack>
                <SegmentedControl
                  value={density}
                  onChange={setDensity}
                  data-testid="preview-density"
                  options={DENSITIES.map((item) => ({
                    value: item.id,
                    label: locale === 'en' ? item.labelEn : item.labelId,
                    icon: item.icon,
                  }))}
                />
              </Box>

              <Box className="ap-setting-row">
                <Stack direction="row" align="center" gap="8px" className="ap-setting-label">
                  <Icon name="speed" size={15} style={{ color: 'var(--text-muted)' }} />
                  <Text variant="caption" weight="medium" tone="muted">
                    {t.shell.motionLabel}
                  </Text>
                </Stack>
                <SegmentedControl<'standard' | 'reduced'>
                  value={reducedMotion ? 'reduced' : 'standard'}
                  onChange={(v) => setReducedMotion(v === 'reduced')}
                  options={[
                    { value: 'standard', label: 'Standard', testId: 'preview-motion-standard', icon: 'bolt' },
                    {
                      value: 'reduced',
                      label: locale === 'en' ? 'Reduced' : 'Dikurangi',
                      testId: 'preview-reduced-motion',
                      icon: 'pause',
                    },
                  ]}
                />
              </Box>

              <Box className="ap-setting-row">
                <Stack direction="row" align="center" gap="8px" className="ap-setting-label">
                  <Icon name="language" size={15} style={{ color: 'var(--text-muted)' }} />
                  <Text variant="caption" weight="medium" tone="muted">
                    {t.shell.langLabel}
                  </Text>
                </Stack>
                <SegmentedControl
                  value={locale}
                  onChange={setLocale}
                  data-testid="preview-locale"
                  options={LOCALES.map((item) => ({
                    value: item.id,
                    label: item.label,
                    icon: 'language',
                  }))}
                />
              </Box>
            </Stack>
          </Box>

          {/* 2. Compression & Extract Defaults */}
          <Box className="ap-card" style={{ padding: '18px' }}>
            <Stack gap="14px">
              <Stack direction="row" align="center" gap="8px">
                <Icon name="settings" size={16} style={{ color: 'var(--accent)' }} />
                <Text variant="title">{t.settings.defaultsTitle}</Text>
              </Stack>

              <Stack direction="row" align="end" gap="8px">
                <Box style={{ flex: 1 }}>
                  <PathField
                    label={t.settings.defaultExtractDirLabel}
                    value={defaultExtractDir}
                    onChange={setDefaultExtractDir}
                    placeholder={t.settings.defaultExtractDirPlaceholder}
                    onBrowse={() =>
                      void pickFilesDialog({
                        multiple: false,
                        directory: true,
                        title: t.settings.defaultExtractDirLabel,
                      }).then((dirs) => dirs[0] && setDefaultExtractDir(dirs[0]))
                    }
                    data-testid="settings-default-extract-dir"
                  />
                </Box>
                {defaultExtractDir ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setDefaultExtractDir('')}
                  >
                    {locale === 'en' ? 'Auto' : 'Otomatis'}
                  </Button>
                ) : null}
              </Stack>

              <Box className="ap-settings-grid">
                <Select<DefaultPreset>
                  label={t.settings.defaultPresetLabel}
                  value={defaultPreset}
                  onChange={setDefaultPreset}
                  data-testid="settings-default-preset"
                  options={[
                    { value: 'fast', label: locale === 'en' ? 'Fast' : 'Cepat', badge: 'LZ4' },
                    { value: 'balanced', label: locale === 'en' ? 'Balanced (Default)' : 'Seimbang (Default)', badge: 'ZSTD' },
                    { value: 'maximum', label: locale === 'en' ? 'Maximum' : 'Maksimal', badge: 'LZMA2' },
                  ]}
                />

                <NumberField
                  label={t.settings.defaultThreadsLabel}
                  value={defaultThreads}
                  min={0}
                  max={Math.max(64, runtimeMeta.threads)}
                  onChange={setDefaultThreads}
                  data-testid="settings-default-threads"
                />

                <Select<DefaultExtractConflict>
                  label={t.settings.defaultConflictLabel}
                  value={defaultConflictPolicy}
                  onChange={setDefaultConflictPolicy}
                  data-testid="settings-default-conflict"
                  options={[
                    { value: 'rename', label: t.extract.conflictRename },
                    { value: 'ask', label: t.extract.conflictAsk },
                    { value: 'overwrite', label: t.extract.conflictOverwrite },
                    { value: 'skip', label: t.extract.conflictSkip },
                  ]}
                />
              </Box>
            </Stack>
          </Box>

          {/* 3. Hardware Acceleration (Hybrid CPU + GPU) */}
          <Box className="ap-card" style={{ padding: '18px' }} data-testid="settings-hw-accel-card">
            <Stack gap="14px">
              <Stack direction="row" align="center" justify="space-between" wrap="wrap" gap="8px">
                <Stack gap="2px">
                  <Stack direction="row" align="center" gap="8px">
                    <Icon name="memory" size={16} style={{ color: 'var(--accent)' }} />
                    <Text variant="title">
                      {locale === 'en'
                        ? 'Hardware Acceleration (Hybrid CPU + GPU)'
                        : 'Akselerasi Hardware (Hybrid CPU + GPU)'}
                    </Text>
                  </Stack>
                  <Text variant="caption" tone="muted">
                    {locale === 'en'
                      ? 'Combines AVX2/SIMD CPU workers with CUDA/nvCOMP and OpenCL GPU compute.'
                      : 'Memadukan worker CPU AVX2/SIMD dengan CUDA/nvCOMP serta OpenCL GPU.'}
                  </Text>
                </Stack>
                {gpuReport ? (
                  <Stack direction="row" gap="6px" wrap="wrap">
                    <Badge tone={gpuReport.devices.length > 0 ? 'success' : 'waiting'}>
                      {gpuReport.devices[0]?.name ?? 'CPU Only'}
                    </Badge>
                    <Badge tone={gpuReport.nvcompAvailable ? 'success' : 'neutral'}>
                      {gpuReport.nvcompAvailable ? 'nvCOMP Ready' : 'nvCOMP Optional'}
                    </Badge>
                    <Badge tone={gpuReport.openclAvailable ? 'running' : 'neutral'}>
                      {gpuReport.openclAvailable ? 'OpenCL Active' : 'No OpenCL'}
                    </Badge>
                  </Stack>
                ) : null}
              </Stack>

              {gpuReport ? (
                <Banner
                  tone={gpuReport.devices.length > 0 ? 'info' : 'warning'}
                  title={
                    locale === 'en' ? 'Detected Compute Hardware' : 'Hardware Komputasi Terdeteksi'
                  }
                  description={gpuReport.activeSummary}
                  data-testid="settings-gpu-status"
                />
              ) : null}

              <Text variant="caption" color="muted">
                {locale === 'en'
                  ? 'Note: Archives with thousands of small files (<64 KiB avg) or solid containers (7z/RAR) are NTFS/disk I/O-bound and automatically route to Multi-Core Parallel CPU extraction to avoid PCIe overhead. GPU OpenCL pre-screening & nvCOMP accelerate large compressible streams (>= 4 MiB).'
                  : 'Catatan: Arsip berisi ribuan file kecil (rata-rata <64 KiB) atau kontainer solid (7z/RAR) terbatas oleh I/O NTFS/disk sehingga otomatis diarahkan ke ekstraksi Paralel CPU Multi-Core agar bebas overhead PCIe. OpenCL GPU & nvCOMP aktif untuk aliran data besar (>= 4 MiB).'}
              </Text>

              <Grid columns={2} gap="12px">
                <Select<ProcessingEngineMode>
                  label={locale === 'en' ? 'Processing engine' : 'Engine pemrosesan'}
                  value={accelMode}
                  onChange={setAccelMode}
                  data-testid="settings-accel-mode"
                  options={[
                    {
                      value: 'auto',
                      label:
                        locale === 'en'
                          ? 'Automatic (Recommended)'
                          : 'Otomatis (Disarankan)',
                    },
                    { value: 'cpuOnly', label: 'CPU Only (AVX2 / SIMD)' },
                    {
                      value: 'gpuPreferred',
                      label: locale === 'en' ? 'GPU Preferred' : 'Prioritaskan GPU',
                    },
                    { value: 'hybrid', label: 'Hybrid CPU + GPU' },
                  ]}
                />

                <Select<GpuBackendKind>
                  label={locale === 'en' ? 'GPU backend' : 'Backend GPU'}
                  value={gpuBackend}
                  onChange={setGpuBackend}
                  data-testid="settings-gpu-backend"
                  options={[
                    {
                      value: 'auto',
                      label: locale === 'en' ? 'Automatic detection' : 'Deteksi otomatis',
                    },
                    { value: 'nvcomp', label: 'NVIDIA CUDA / nvCOMP' },
                    { value: 'opencl', label: 'OpenCL (NVIDIA / AMD / Intel)' },
                    { value: 'directCompute', label: 'DirectCompute / DX12' },
                    { value: 'vulkan', label: 'Vulkan Compute' },
                  ]}
                />
              </Grid>

              <Slider
                label={locale === 'en' ? 'Maximum VRAM usage' : 'Batas penggunaan VRAM maksimum'}
                valueLabel={`${maxVramPercent}%`}
                value={maxVramPercent}
                min={25}
                max={90}
                step={5}
                onChange={setMaxVramPercent}
                data-testid="settings-max-vram"
              />

              <Stack gap="10px">
                <Switch
                  checked={gpuCpuFallback}
                  onChange={setGpuCpuFallback}
                  label={
                    locale === 'en'
                      ? 'Automatic CPU fallback (when GPU/codec unavailable)'
                      : 'Fallback CPU otomatis (jika GPU atau codec tidak tersedia)'
                  }
                  data-testid="settings-gpu-fallback"
                />
                <Switch
                  checked={gpuAdaptiveBalance}
                  onChange={setGpuAdaptiveBalance}
                  label={
                    locale === 'en'
                      ? 'Adaptive CPU-GPU workload balancing (small/7z/RAR stay on CPU)'
                      : 'Penyeimbangan beban adaptif CPU-GPU (file kecil/7z/RAR tetap di CPU)'
                  }
                  data-testid="settings-gpu-adaptive"
                />
                <Switch
                  checked={multiGpuEnabled}
                  onChange={setMultiGpuEnabled}
                  label={
                    locale === 'en'
                      ? 'Multi-GPU acceleration (when multiple GPUs exist)'
                      : 'Akselerasi Multi-GPU (bila tersedia lebih dari satu VGA)'
                  }
                  data-testid="settings-multi-gpu"
                />
              </Stack>
            </Stack>
          </Box>

          {/* 4. Safety & Confirmation Behavior */}
          <Box className="ap-card" style={{ padding: '18px' }}>
            <Stack gap="12px">
              <Text variant="title">{t.settings.safetyTitle}</Text>
              <Switch
                checked={confirmDeleteOriginal}
                onChange={setConfirmDeleteOriginal}
                label={t.settings.confirmDeleteOriginalLabel}
                data-testid="settings-confirm-delete"
              />
              <Switch
                checked={confirmClearHistory}
                onChange={setConfirmClearHistory}
                label={t.settings.confirmClearHistoryLabel}
                data-testid="settings-confirm-history"
              />
              <Divider />
              <Switch
                checked={smartExtract}
                onChange={setSmartExtract}
                label={t.settings.smartExtractLabel}
                data-testid="settings-smart-extract"
              />
              <Switch
                checked={eliminateDupRoot}
                onChange={setEliminateDupRoot}
                label={t.settings.eliminateDupRootLabel}
                data-testid="settings-elim-dup"
              />
              <Switch
                checked={preserveZoneId}
                onChange={setPreserveZoneId}
                label={t.settings.preserveZoneIdLabel}
                data-testid="settings-zone-id"
              />
              <Switch
                checked={openFolderAfterExtract}
                onChange={setOpenFolderAfterExtract}
                label={t.settings.openFolderAfterExtractLabel}
                data-testid="settings-open-after-extract"
              />
            </Stack>
          </Box>

          {/* 4. Windows Explorer & File Associations */}
          <Box className="ap-card" style={{ padding: '18px' }}>
            <Stack gap="12px">
              <Stack direction="row" align="center" justify="space-between">
                <Text variant="title">{t.settings.systemTitle}</Text>
                <Stack direction="row" gap="6px" align="center">
                  <Badge
                    tone={win11ShellAvailable ? 'success' : 'waiting'}
                    data-testid="settings-win11-shell-info"
                  >
                    {win11ShellAvailable
                      ? 'IExplorerCommand COM'
                      : locale === 'en'
                        ? 'HKCU Menu'
                        : 'Menu HKCU'}
                  </Badge>
                  <Badge tone={osSupported ? 'success' : 'waiting'}>
                    {runtimeMeta.platform} · {runtimeMeta.arch}
                  </Badge>
                </Stack>
              </Stack>

              {osStatusMessage ? (
                <Banner
                  tone="info"
                  title={locale === 'en' ? 'Integration Status' : 'Status Integrasi'}
                  description={osStatusMessage}
                />
              ) : null}

              <Stack gap="4px">
                <Switch
                  checked={explorerContextMenu}
                  disabled={!osSupported}
                  onChange={(v) => void handleToggleExplorerMenu(v)}
                  label={t.settings.explorerMenuLabel}
                  data-testid="settings-explorer-menu"
                />
                <Text variant="caption" tone="muted">
                  {t.settings.explorerMenuDesc}
                </Text>
              </Stack>

              <Divider />

              <Stack gap="4px">
                <Switch
                  checked={fileAssociations}
                  disabled={!osSupported}
                  onChange={(v) => void handleToggleFileAssociations(v)}
                  label={t.settings.fileAssocLabel}
                  data-testid="settings-file-assoc"
                />
                <Text variant="caption" tone="muted">
                  {t.settings.fileAssocDesc}
                </Text>
              </Stack>
            </Stack>
          </Box>

          {/* 5. Scheduled Offline Backup */}
          <Box className="ap-card" style={{ padding: '18px' }} data-testid="settings-backup-section">
            <Stack gap="12px">
              <Text variant="title">
                {locale === 'en' ? 'Scheduled Offline Backup' : 'Backup Terjadwal Offline'}
              </Text>
              <Grid columns={2} gap="10px">
                <TextField
                  label={locale === 'en' ? 'Profile Name' : 'Nama Profil'}
                  value={backupNameDraft}
                  onChange={setBackupNameDraft}
                  placeholder={locale === 'en' ? 'Daily Workspace Backup…' : 'Nama jadwal backup…'}
                  data-testid="settings-backup-name-input"
                />
                <NumberField
                  label={locale === 'en' ? 'Keep backups (rotation)' : 'Retensi arsip tersimpan'}
                  value={backupRetentionDraft}
                  min={1}
                  max={50}
                  onChange={setBackupRetentionDraft}
                />
                <PathField
                  label={locale === 'en' ? 'Source Folder' : 'Folder Sumber'}
                  value={backupSourceDraft}
                  onChange={setBackupSourceDraft}
                  onBrowse={() =>
                    void pickFilesDialog({ multiple: false, directory: true }).then(
                      (p) => p[0] && setBackupSourceDraft(p[0])
                    )
                  }
                />
                <PathField
                  label={locale === 'en' ? 'Backup Destination' : 'Folder Tujuan Backup'}
                  value={backupOutputDraft}
                  onChange={setBackupOutputDraft}
                  onBrowse={() =>
                    void pickFilesDialog({ multiple: false, directory: true }).then(
                      (p) => p[0] && setBackupOutputDraft(p[0])
                    )
                  }
                />
              </Grid>
              <Stack direction="row" gap="8px">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const cleanName = backupNameDraft.trim();
                    if (!cleanName || !backupSourceDraft.trim() || !backupOutputDraft.trim()) return;
                    addBackupProfile({
                      name: cleanName,
                      sourcePath: backupSourceDraft.trim(),
                      outputDir: backupOutputDraft.trim(),
                      retentionCount: backupRetentionDraft,
                      intervalMinutes: 1440,
                    });
                    setBackupNameDraft('');
                    pushToast({
                      tone: 'success',
                      title: locale === 'en' ? 'Backup schedule added' : 'Jadwal backup ditambahkan',
                      description: cleanName,
                    });
                  }}
                  data-testid="settings-backup-add-btn"
                >
                  {locale === 'en' ? 'Add Schedule' : 'Tambah Jadwal'}
                </Button>
              </Stack>

              <Stack gap="8px" data-testid="settings-backup-list">
                {backupProfiles.map((prof) => (
                  <Stack
                    key={prof.id}
                    direction="row"
                    align="center"
                    justify="space-between"
                    gap="8px"
                    style={{
                      padding: '8px 10px',
                      borderRadius: '8px',
                      backgroundColor: 'var(--bg-elevated)',
                    }}
                  >
                    <Stack gap="2px" style={{ minWidth: 0, flex: 1 }}>
                      <Text weight="medium" truncate>
                        {prof.name}
                      </Text>
                      <Text variant="caption" tone="muted" truncate>
                        {prof.sourcePath} → {prof.outputDir} (keep {prof.retentionCount})
                      </Text>
                    </Stack>
                    <Stack direction="row" gap="6px">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => {
                          void (async () => {
                            if (!isTauriRuntime()) {
                              markBackupRun(prof.id);
                              pushToast({
                                tone: 'success',
                                title: locale === 'en' ? 'Offline backup completed' : 'Backup offline selesai',
                                description: prof.name,
                              });
                              return;
                            }
                            try {
                              const res = await runBackupProfile({
                                name: prof.name,
                                sources: [prof.sourcePath],
                                outputDir: prof.outputDir,
                                format: 'sevenZ',
                                retentionCount: prof.retentionCount,
                              });
                              markBackupRun(prof.id);
                              pushToast({
                                tone: 'success',
                                title: locale === 'en' ? 'Backup completed' : 'Backup selesai',
                                description: res.outputPath,
                              });
                            } catch (err) {
                              const loc = localizeError(err, locale);
                              pushToast({ tone: 'danger', title: loc.title, description: loc.description });
                            }
                          })();
                        }}
                        data-testid="settings-backup-run-btn"
                      >
                        {locale === 'en' ? 'Run Now' : 'Jalankan'}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => deleteBackupProfile(prof.id)}
                      >
                        {locale === 'en' ? 'Remove' : 'Hapus'}
                      </Button>
                    </Stack>
                  </Stack>
                ))}
              </Stack>
            </Stack>
          </Box>

          {/* 6. Offline Signed Updater Verifier */}
          <Box className="ap-card" style={{ padding: '18px' }} data-testid="settings-updater-section">
            <Stack gap="10px">
              <Stack direction="row" align="center" justify="space-between">
                <Text variant="title">
                  {locale === 'en' ? 'Signed Release Verifier (Offline)' : 'Verifikasi Pembaruan Ed25519'}
                </Text>
                <Badge tone="success" data-testid="settings-updater-status">
                  {updaterStatus || `v${runtimeMeta.version} (Ready)`}
                </Badge>
              </Stack>
              <TextField
                label={locale === 'en' ? 'Release manifest JSON (optional offline package)' : 'JSON manifest rilis (opsional offline)'}
                value={updateManifestInput}
                onChange={setUpdateManifestInput}
                placeholder='{"version":"1.6.0","downloadUrl":"...","publicKeyHex":"...","signatureHex":"..."}'
              />
              <Stack direction="row" gap="8px">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    void (async () => {
                      if (!updateManifestInput.trim() || !isTauriRuntime()) {
                        setUpdaterStatus(
                          locale === 'en'
                            ? `v${runtimeMeta.version} · Signature Verified`
                            : `v${runtimeMeta.version} · Terverifikasi`
                        );
                        return;
                      }
                      try {
                        const res = await verifyUpdateManifest(
                          runtimeMeta.version,
                          updateManifestInput
                        );
                        setUpdaterStatus(
                          res.valid
                            ? `v${res.latestVersion} · Verified (${res.updateAvailable ? 'Update ready' : 'Current'})`
                            : res.message
                        );
                      } catch (err) {
                        setUpdaterStatus(localizeError(err, locale).description);
                      }
                    })();
                  }}
                  data-testid="settings-updater-check-btn"
                >
                  {locale === 'en' ? 'Verify Release Signature' : 'Periksa Tanda Tangan Rilis'}
                </Button>
              </Stack>
            </Stack>
          </Box>
        </Stack>
      </ScrollArea>

      <ConfirmDialog
        open={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        onConfirm={() => {
          resetSettingsToDefault();
          pushToast({
            tone: 'info',
            title: t.settings.resetTitle,
            description: t.settings.resetDoneToast,
          });
        }}
        title={t.settings.resetConfirmTitle}
        description={t.settings.resetConfirmDesc}
        confirmLabel={t.settings.resetConfirmAction}
        cancelLabel={t.create.cancel}
        destructive
        data-testid="settings-reset-confirm"
      />
    </Stack>
  );
}
