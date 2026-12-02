import { useEffect, useState, type KeyboardEvent } from 'react';
import {
  Badge,
  Banner,
  Box,
  Button,
  ConfirmDialog,
  Divider,
  Grid,
  NumberField,
  PathField,
  ScrollArea,
  Select,
  Stack,
  Switch,
  Text,
  useToastStore,
} from '@/ui';
import { pickFilesDialog } from '@/ipc/dialog';
import {
  getOsIntegrationStatus,
  setExplorerContextMenu as syncExplorerContextMenu,
  setFileAssociations as syncFileAssociations,
} from '@/ipc/system';
import { localizeError } from '@/i18n/errors';
import { useT, type Locale } from '@/i18n/strings';
import {
  useAppStore,
  type AccentPreset,
  type DefaultExtractConflict,
  type DefaultPreset,
  type DensityMode,
  type ThemeMode,
} from '@/stores/useAppStore';

const THEMES: Array<{ id: ThemeMode; labelId: string; labelEn: string }> = [
  { id: 'dark', labelId: 'Dark', labelEn: 'Dark' },
  { id: 'light', labelId: 'Light', labelEn: 'Light' },
  { id: 'system', labelId: 'Sistem', labelEn: 'System' },
];

const ACCENTS: Array<{ id: AccentPreset; label: string }> = [
  { id: 'blue', label: 'Blue' },
  { id: 'emerald', label: 'Emerald' },
  { id: 'violet', label: 'Violet' },
  { id: 'amber', label: 'Amber' },
  { id: 'rose', label: 'Rose' },
];

const DENSITIES: Array<{ id: DensityMode; labelId: string; labelEn: string }> = [
  { id: 'comfortable', labelId: 'Nyaman', labelEn: 'Comfortable' },
  { id: 'compact', labelId: 'Padat', labelEn: 'Compact' },
];

const LOCALES: Array<{ id: Locale; label: string }> = [
  { id: 'id', label: 'Indonesia' },
  { id: 'en', label: 'English' },
];

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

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
  const explorerContextMenu = useAppStore((s) => s.explorerContextMenu);
  const fileAssociations = useAppStore((s) => s.fileAssociations);
  const runtimeMeta = useAppStore((s) => s.runtimeMeta);

  const setActiveNav = useAppStore((s) => s.setActiveNav);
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
  const setExplorerContextMenu = useAppStore((s) => s.setExplorerContextMenu);
  const setFileAssociations = useAppStore((s) => s.setFileAssociations);
  const resetSettingsToDefault = useAppStore((s) => s.resetSettingsToDefault);

  const [osSupported, setOsSupported] = useState(true);
  const [osStatusMessage, setOsStatusMessage] = useState('');
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  useEffect(() => {
    let active = true;
    void getOsIntegrationStatus().then((status) => {
      if (!active) return;
      setOsSupported(status.supported);
      setOsStatusMessage(status.message);
      if (isTauriRuntime()) {
        setExplorerContextMenu(status.explorerContextMenu);
        setFileAssociations(status.fileAssociations);
      }
    });
    return () => {
      active = false;
    };
  }, [setExplorerContextMenu, setFileAssociations]);

  const handleChipKeyDown = (event: KeyboardEvent<HTMLElement>, onActivate: () => void) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      onActivate();
    } else if (event.key === ' ') {
      event.preventDefault();
    }
  };

  const handleChipKeyUp = (event: KeyboardEvent<HTMLElement>, onActivate: () => void) => {
    if (event.key === ' ') {
      event.preventDefault();
      onActivate();
    }
  };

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
          <Text as="h1" variant="h1">
            {t.settings.title}
          </Text>
          <Text tone="muted">{t.settings.subtitle}</Text>
        </Stack>
        <Stack direction="row" gap="8px">
          <Button
            variant="secondary"
            size="sm"
            icon="sparkles"
            onClick={() => setActiveNav('showcase')}
            data-testid="open-showcase-btn"
          >
            {t.settings.openShowcase}
          </Button>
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
          {/* 1. Appearance & Accessibility */}
          <Box className="ap-card" style={{ padding: '18px' }}>
            <Stack gap="14px">
              <Text variant="title">{t.settings.appearanceTitle}</Text>

              <Stack direction="row" align="center" gap="12px" wrap="wrap">
                <Text tone="muted" style={{ minWidth: '130px' }}>
                  {t.shell.themeLabel}
                </Text>
                <Stack direction="row" gap="8px" wrap="wrap">
                  {THEMES.map((item) => (
                    <Box
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={theme === item.id}
                      data-testid={`preview-theme-${item.id}`}
                      data-active={theme === item.id ? 'true' : 'false'}
                      className="ap-chip"
                      onClick={() => setTheme(item.id)}
                      onKeyDown={(e) => handleChipKeyDown(e, () => setTheme(item.id))}
                      onKeyUp={(e) => handleChipKeyUp(e, () => setTheme(item.id))}
                    >
                      <Text>{locale === 'en' ? item.labelEn : item.labelId}</Text>
                    </Box>
                  ))}
                </Stack>
              </Stack>

              <Stack direction="row" align="center" gap="12px" wrap="wrap">
                <Text tone="muted" style={{ minWidth: '130px' }}>
                  {t.settings.accentLabel}
                </Text>
                <Stack direction="row" gap="8px" wrap="wrap">
                  {ACCENTS.map((item) => (
                    <Box
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={accent === item.id}
                      data-testid={`preview-accent-${item.id}`}
                      data-active={accent === item.id ? 'true' : 'false'}
                      className="ap-chip"
                      onClick={() => setAccent(item.id)}
                      onKeyDown={(e) => handleChipKeyDown(e, () => setAccent(item.id))}
                      onKeyUp={(e) => handleChipKeyUp(e, () => setAccent(item.id))}
                    >
                      <Text>{item.label}</Text>
                    </Box>
                  ))}
                </Stack>
              </Stack>

              <Stack direction="row" align="center" gap="12px" wrap="wrap">
                <Text tone="muted" style={{ minWidth: '130px' }}>
                  {t.shell.densityLabel}
                </Text>
                <Stack direction="row" gap="8px" wrap="wrap">
                  {DENSITIES.map((item) => (
                    <Box
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={density === item.id}
                      data-testid={`preview-density-${item.id}`}
                      data-active={density === item.id ? 'true' : 'false'}
                      className="ap-chip"
                      onClick={() => setDensity(item.id)}
                      onKeyDown={(e) => handleChipKeyDown(e, () => setDensity(item.id))}
                      onKeyUp={(e) => handleChipKeyUp(e, () => setDensity(item.id))}
                    >
                      <Text>{locale === 'en' ? item.labelEn : item.labelId}</Text>
                    </Box>
                  ))}
                </Stack>
              </Stack>

              <Stack direction="row" align="center" gap="12px" wrap="wrap">
                <Text tone="muted" style={{ minWidth: '130px' }}>
                  {t.shell.motionLabel}
                </Text>
                <Box
                  role="button"
                  tabIndex={0}
                  aria-pressed={reducedMotion}
                  data-testid="preview-reduced-motion"
                  data-active={reducedMotion ? 'true' : 'false'}
                  className="ap-chip"
                  onClick={() => setReducedMotion(!reducedMotion)}
                  onKeyDown={(e) => handleChipKeyDown(e, () => setReducedMotion(!reducedMotion))}
                  onKeyUp={(e) => handleChipKeyUp(e, () => setReducedMotion(!reducedMotion))}
                >
                  <Text>{reducedMotion ? 'Reduced' : 'Standard'}</Text>
                </Box>

                <Text tone="muted" style={{ marginLeft: '12px' }}>
                  {t.shell.langLabel}
                </Text>
                {LOCALES.map((item) => (
                  <Box
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    aria-pressed={locale === item.id}
                    data-testid={`preview-locale-${item.id}`}
                    data-active={locale === item.id ? 'true' : 'false'}
                    className="ap-chip"
                    onClick={() => setLocale(item.id)}
                    onKeyDown={(e) => handleChipKeyDown(e, () => setLocale(item.id))}
                    onKeyUp={(e) => handleChipKeyUp(e, () => setLocale(item.id))}
                  >
                    <Text>{item.label}</Text>
                  </Box>
                ))}
              </Stack>
            </Stack>
          </Box>

          {/* 2. Compression & Extract Defaults */}
          <Box className="ap-card" style={{ padding: '18px' }}>
            <Stack gap="14px">
              <Text variant="title">{t.settings.defaultsTitle}</Text>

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

              <Grid columns={3} gap="12px">
                <Select<DefaultPreset>
                  label={t.settings.defaultPresetLabel}
                  value={defaultPreset}
                  onChange={setDefaultPreset}
                  data-testid="settings-default-preset"
                  options={[
                    { value: 'fast', label: locale === 'en' ? 'Fast' : 'Cepat' },
                    { value: 'balanced', label: locale === 'en' ? 'Balanced (Default)' : 'Seimbang (Default)' },
                    { value: 'maximum', label: locale === 'en' ? 'Maximum' : 'Maksimal' },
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
              </Grid>
            </Stack>
          </Box>

          {/* 3. Safety & Confirmation Behavior */}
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
            </Stack>
          </Box>

          {/* 4. Windows Explorer & File Associations */}
          <Box className="ap-card" style={{ padding: '18px' }}>
            <Stack gap="12px">
              <Stack direction="row" align="center" justify="space-between">
                <Text variant="title">{t.settings.systemTitle}</Text>
                <Badge tone={osSupported ? 'success' : 'waiting'}>
                  {runtimeMeta.platform} · {runtimeMeta.arch}
                </Badge>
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
