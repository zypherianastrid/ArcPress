import { create } from 'zustand';
import type { Locale } from '@/i18n/strings';
import {
  setGpuAccelerationPolicy,
  type GpuBackendKind,
  type ProcessingEngineMode,
} from '@/ipc/archive';
import { isTauriRuntime } from '@/utils/env';

export type NavSection = 'create' | 'extract' | 'browse' | 'queue' | 'history' | 'settings' | 'tools';
export type ThemeMode = 'dark' | 'light' | 'system';
export type AccentPreset = 'windows' | 'blue' | 'emerald' | 'violet' | 'amber' | 'rose';
export type DensityMode = 'comfortable' | 'compact';
export type DefaultPreset = 'fast' | 'balanced' | 'maximum';
export type DefaultExtractConflict = 'ask' | 'overwrite' | 'skip' | 'rename';

export interface CustomCompressionPreset {
  id: string;
  name: string;
  format: string;
  level: number;
  method: string;
  solidArchive: boolean;
  threads: number;
}

export interface ScheduledBackupProfile {
  id: string;
  name: string;
  sourcePath: string;
  outputDir: string;
  retentionCount: number;
  intervalMinutes: number;
  lastRunAt: number | null;
}

export interface AppRuntimeMeta {
  version: string;
  platform: string;
  arch: string;
  threads: number;
}

export interface PersistedSettings {
  theme: ThemeMode;
  accent: AccentPreset;
  density: DensityMode;
  reducedMotion: boolean;
  locale: Locale;
  defaultExtractDir: string;
  defaultPreset: DefaultPreset;
  defaultThreads: number;
  confirmDeleteOriginal: boolean;
  confirmClearHistory: boolean;
  defaultConflictPolicy: DefaultExtractConflict;
  explorerContextMenu: boolean;
  fileAssociations: boolean;
  // [OPTIMASI-NANAZIP] NanaZip Smart Extraction, Dup Root elimination, MoTW Zone.Identifier, Auto-open folder
  smartExtract: boolean;
  eliminateDupRoot: boolean;
  preserveZoneId: boolean;
  openFolderAfterExtract: boolean;
  // [OPTIMASI-GPU] Hybrid CPU + GPU Hardware Acceleration settings
  accelMode: ProcessingEngineMode;
  gpuBackend: GpuBackendKind;
  maxVramPercent: number;
  gpuCpuFallback: boolean;
  gpuAdaptiveBalance: boolean;
  multiGpuEnabled: boolean;
}

const SETTINGS_STORAGE_KEY = 'arcpress.settings.v1';
const CUSTOM_PRESETS_STORAGE_KEY = 'arcpress.customPresets.v1';
const BACKUP_PROFILES_STORAGE_KEY = 'arcpress.backupProfiles.v1';
const LEGACY_SETTINGS_KEY = 'archivepeak.settings.v1';
const LEGACY_CUSTOM_PRESETS_KEY = 'archivepeak.customPresets.v1';
const LEGACY_BACKUP_PROFILES_KEY = 'archivepeak.backupProfiles.v1';

function readStorageWithLegacyMigration(primaryKey: string, legacyKey: string): string | null {
  const current = window.localStorage.getItem(primaryKey);
  if (current !== null) return current;
  const legacy = window.localStorage.getItem(legacyKey);
  if (legacy !== null) {
    try {
      window.localStorage.setItem(primaryKey, legacy);
    } catch {
      // Ignore storage quota errors cleanly
    }
  }
  return legacy;
}

const VALID_THEMES = new Set<ThemeMode>(['dark', 'light', 'system']);
const VALID_ACCENTS = new Set<AccentPreset>(['windows', 'blue', 'emerald', 'violet', 'amber', 'rose']);
const VALID_DENSITIES = new Set<DensityMode>(['comfortable', 'compact']);
const VALID_LOCALES = new Set<Locale>(['id', 'en']);
const VALID_PRESETS = new Set<DefaultPreset>(['fast', 'balanced', 'maximum']);
const VALID_CONFLICTS = new Set<DefaultExtractConflict>(['ask', 'overwrite', 'skip', 'rename']);
const VALID_ACCEL_MODES = new Set<ProcessingEngineMode>(['auto', 'cpuOnly', 'gpuPreferred', 'hybrid']);
const VALID_GPU_BACKENDS = new Set<GpuBackendKind>(['auto', 'nvcomp', 'opencl', 'directCompute', 'vulkan', 'cpuFallback']);

export const DEFAULT_SETTINGS: PersistedSettings = {
  theme: 'light',
  accent: 'windows',
  density: 'comfortable',
  reducedMotion: false,
  locale: 'id',
  defaultExtractDir: '',
  defaultPreset: 'balanced',
  defaultThreads: 0,
  confirmDeleteOriginal: true,
  confirmClearHistory: true,
  defaultConflictPolicy: 'rename',
  explorerContextMenu: false,
  fileAssociations: false,
  smartExtract: true,
  eliminateDupRoot: true,
  preserveZoneId: true,
  openFolderAfterExtract: false,
  accelMode: 'auto',
  gpuBackend: 'auto',
  maxVramPercent: 50,
  gpuCpuFallback: true,
  gpuAdaptiveBalance: true,
  multiGpuEnabled: false,
};

// [OPTIMASI-08] Validate every enum/primitive read from localStorage against allowed sets
function loadPersistedSettings(): PersistedSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = readStorageWithLegacyMigration(SETTINGS_STORAGE_KEY, LEGACY_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const p = JSON.parse(raw) as Partial<PersistedSettings>;
    return {
      theme: p.theme && VALID_THEMES.has(p.theme) ? p.theme : DEFAULT_SETTINGS.theme,
      accent: p.accent && VALID_ACCENTS.has(p.accent) ? p.accent : DEFAULT_SETTINGS.accent,
      density: p.density && VALID_DENSITIES.has(p.density) ? p.density : DEFAULT_SETTINGS.density,
      reducedMotion: typeof p.reducedMotion === 'boolean' ? p.reducedMotion : DEFAULT_SETTINGS.reducedMotion,
      locale: p.locale && VALID_LOCALES.has(p.locale) ? p.locale : DEFAULT_SETTINGS.locale,
      defaultExtractDir:
        typeof p.defaultExtractDir === 'string' ? p.defaultExtractDir : DEFAULT_SETTINGS.defaultExtractDir,
      defaultPreset:
        p.defaultPreset && VALID_PRESETS.has(p.defaultPreset)
          ? p.defaultPreset
          : DEFAULT_SETTINGS.defaultPreset,
      defaultThreads:
        typeof p.defaultThreads === 'number' && Number.isFinite(p.defaultThreads)
          ? Math.max(0, Math.min(128, Math.round(p.defaultThreads)))
          : DEFAULT_SETTINGS.defaultThreads,
      confirmDeleteOriginal:
        typeof p.confirmDeleteOriginal === 'boolean'
          ? p.confirmDeleteOriginal
          : DEFAULT_SETTINGS.confirmDeleteOriginal,
      confirmClearHistory:
        typeof p.confirmClearHistory === 'boolean'
          ? p.confirmClearHistory
          : DEFAULT_SETTINGS.confirmClearHistory,
      defaultConflictPolicy:
        p.defaultConflictPolicy && VALID_CONFLICTS.has(p.defaultConflictPolicy)
          ? p.defaultConflictPolicy
          : DEFAULT_SETTINGS.defaultConflictPolicy,
      explorerContextMenu:
        typeof p.explorerContextMenu === 'boolean'
          ? p.explorerContextMenu
          : DEFAULT_SETTINGS.explorerContextMenu,
      fileAssociations:
        typeof p.fileAssociations === 'boolean'
          ? p.fileAssociations
          : DEFAULT_SETTINGS.fileAssociations,
      smartExtract:
        typeof p.smartExtract === 'boolean' ? p.smartExtract : DEFAULT_SETTINGS.smartExtract,
      eliminateDupRoot:
        typeof p.eliminateDupRoot === 'boolean'
          ? p.eliminateDupRoot
          : DEFAULT_SETTINGS.eliminateDupRoot,
      preserveZoneId:
        typeof p.preserveZoneId === 'boolean' ? p.preserveZoneId : DEFAULT_SETTINGS.preserveZoneId,
      openFolderAfterExtract:
        typeof p.openFolderAfterExtract === 'boolean'
          ? p.openFolderAfterExtract
          : DEFAULT_SETTINGS.openFolderAfterExtract,
      accelMode:
        p.accelMode && VALID_ACCEL_MODES.has(p.accelMode)
          ? p.accelMode
          : DEFAULT_SETTINGS.accelMode,
      gpuBackend:
        p.gpuBackend && VALID_GPU_BACKENDS.has(p.gpuBackend)
          ? p.gpuBackend
          : DEFAULT_SETTINGS.gpuBackend,
      maxVramPercent:
        typeof p.maxVramPercent === 'number' && Number.isFinite(p.maxVramPercent)
          ? Math.max(25, Math.min(90, Math.round(p.maxVramPercent)))
          : DEFAULT_SETTINGS.maxVramPercent,
      gpuCpuFallback:
        typeof p.gpuCpuFallback === 'boolean' ? p.gpuCpuFallback : DEFAULT_SETTINGS.gpuCpuFallback,
      gpuAdaptiveBalance:
        typeof p.gpuAdaptiveBalance === 'boolean'
          ? p.gpuAdaptiveBalance
          : DEFAULT_SETTINGS.gpuAdaptiveBalance,
      multiGpuEnabled:
        typeof p.multiGpuEnabled === 'boolean'
          ? p.multiGpuEnabled
          : DEFAULT_SETTINGS.multiGpuEnabled,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function savePersistedSettings(next: PersistedSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

// [OPTIMASI-15] Load/save validated custom compression presets from localStorage
function loadCustomPresets(): CustomCompressionPreset[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = readStorageWithLegacyMigration(CUSTOM_PRESETS_STORAGE_KEY, LEGACY_CUSTOM_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is CustomCompressionPreset =>
        Boolean(p) &&
        typeof p.id === 'string' &&
        typeof p.name === 'string' &&
        typeof p.format === 'string' &&
        typeof p.level === 'number' &&
        Number.isFinite(p.level) &&
        typeof p.method === 'string' &&
        typeof p.solidArchive === 'boolean' &&
        typeof p.threads === 'number'
    );
  } catch {
    return [];
  }
}

function saveCustomPresetsToStorage(presets: CustomCompressionPreset[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CUSTOM_PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // Ignore storage quota errors
  }
}

// [OPTIMASI-21] Persistent offline scheduled backup profiles
function loadBackupProfiles(): ScheduledBackupProfile[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = readStorageWithLegacyMigration(BACKUP_PROFILES_STORAGE_KEY, LEGACY_BACKUP_PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (b): b is ScheduledBackupProfile =>
        Boolean(b) &&
        typeof b.id === 'string' &&
        typeof b.name === 'string' &&
        typeof b.sourcePath === 'string' &&
        typeof b.outputDir === 'string' &&
        typeof b.retentionCount === 'number' &&
        typeof b.intervalMinutes === 'number'
    );
  } catch {
    return [];
  }
}

function saveBackupProfilesToStorage(list: ScheduledBackupProfile[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BACKUP_PROFILES_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

function extractPersisted(state: PersistedSettings): PersistedSettings {
  return {
    theme: state.theme,
    accent: state.accent,
    density: state.density,
    reducedMotion: state.reducedMotion,
    locale: state.locale,
    defaultExtractDir: state.defaultExtractDir,
    defaultPreset: state.defaultPreset,
    defaultThreads: state.defaultThreads,
    confirmDeleteOriginal: state.confirmDeleteOriginal,
    confirmClearHistory: state.confirmClearHistory,
    defaultConflictPolicy: state.defaultConflictPolicy,
    explorerContextMenu: state.explorerContextMenu,
    fileAssociations: state.fileAssociations,
    smartExtract: state.smartExtract,
    eliminateDupRoot: state.eliminateDupRoot,
    preserveZoneId: state.preserveZoneId,
    openFolderAfterExtract: state.openFolderAfterExtract,
    accelMode: state.accelMode,
    gpuBackend: state.gpuBackend,
    maxVramPercent: state.maxVramPercent,
    gpuCpuFallback: state.gpuCpuFallback,
    gpuAdaptiveBalance: state.gpuAdaptiveBalance,
    multiGpuEnabled: state.multiGpuEnabled,
  };
}

interface AppState extends PersistedSettings {
  activeNav: NavSection;
  isMaximized: boolean;
  runtimeMeta: AppRuntimeMeta;
  setActiveNav: (nav: NavSection) => void;
  setTheme: (theme: ThemeMode) => void;
  setAccent: (accent: AccentPreset) => void;
  setDensity: (density: DensityMode) => void;
  setReducedMotion: (reduced: boolean) => void;
  setLocale: (locale: Locale) => void;
  setDefaultExtractDir: (dir: string) => void;
  setDefaultPreset: (preset: DefaultPreset) => void;
  setDefaultThreads: (threads: number) => void;
  setConfirmDeleteOriginal: (v: boolean) => void;
  setConfirmClearHistory: (v: boolean) => void;
  setDefaultConflictPolicy: (policy: DefaultExtractConflict) => void;
  setExplorerContextMenu: (enabled: boolean) => void;
  setFileAssociations: (enabled: boolean) => void;
  setSmartExtract: (enabled: boolean) => void;
  setEliminateDupRoot: (enabled: boolean) => void;
  setPreserveZoneId: (enabled: boolean) => void;
  setOpenFolderAfterExtract: (enabled: boolean) => void;
  setAccelMode: (mode: ProcessingEngineMode) => void;
  setGpuBackend: (backend: GpuBackendKind) => void;
  setMaxVramPercent: (pct: number) => void;
  setGpuCpuFallback: (v: boolean) => void;
  setGpuAdaptiveBalance: (v: boolean) => void;
  setMultiGpuEnabled: (v: boolean) => void;
  resetSettingsToDefault: () => void;
  customPresets: CustomCompressionPreset[];
  saveCustomPreset: (preset: Omit<CustomCompressionPreset, 'id'>) => CustomCompressionPreset;
  deleteCustomPreset: (id: string) => void;
  backupProfiles: ScheduledBackupProfile[];
  addBackupProfile: (profile: Omit<ScheduledBackupProfile, 'id' | 'lastRunAt'>) => ScheduledBackupProfile;
  markBackupRun: (id: string) => void;
  deleteBackupProfile: (id: string) => void;
  setIsMaximized: (maximized: boolean) => void;
  setRuntimeMeta: (meta: AppRuntimeMeta) => void;
}

const initialSettings = loadPersistedSettings();
const initialCustomPresets = loadCustomPresets();
const initialBackupProfiles = loadBackupProfiles();

export const useAppStore = create<AppState>((set) => {
  const updatePersisted = (patch: Partial<PersistedSettings>) =>
    set((state) => {
      const merged = extractPersisted({ ...state, ...patch });
      savePersistedSettings(merged);
      if (isTauriRuntime()) {
        void setGpuAccelerationPolicy({
          mode: merged.accelMode,
          backend: merged.gpuBackend,
          maxVramPercent: merged.maxVramPercent,
          allowCpuFallback: merged.gpuCpuFallback,
          adaptiveBalance: merged.gpuAdaptiveBalance,
          multiGpu: merged.multiGpuEnabled,
        }).catch(() => {});
      }
      return patch;
    });

  return {
    ...initialSettings,
    customPresets: initialCustomPresets,
    backupProfiles: initialBackupProfiles,
    activeNav: 'create',
    isMaximized: false,
    runtimeMeta: {
      version: '1.5.0',
      platform: 'windows',
      arch: 'x86_64',
      threads: 8,
    },
    setActiveNav: (activeNav) => set({ activeNav }),
    setTheme: (theme) => updatePersisted({ theme }),
    setAccent: (accent) => updatePersisted({ accent }),
    setDensity: (density) => updatePersisted({ density }),
    setReducedMotion: (reducedMotion) => updatePersisted({ reducedMotion }),
    setLocale: (locale) => updatePersisted({ locale }),
    setDefaultExtractDir: (defaultExtractDir) => updatePersisted({ defaultExtractDir }),
    setDefaultPreset: (defaultPreset) => updatePersisted({ defaultPreset }),
    setDefaultThreads: (defaultThreads) => updatePersisted({ defaultThreads }),
    setConfirmDeleteOriginal: (confirmDeleteOriginal) => updatePersisted({ confirmDeleteOriginal }),
    setConfirmClearHistory: (confirmClearHistory) => updatePersisted({ confirmClearHistory }),
    setDefaultConflictPolicy: (defaultConflictPolicy) => updatePersisted({ defaultConflictPolicy }),
    setExplorerContextMenu: (explorerContextMenu) => updatePersisted({ explorerContextMenu }),
    setFileAssociations: (fileAssociations) => updatePersisted({ fileAssociations }),
    setSmartExtract: (smartExtract) => updatePersisted({ smartExtract }),
    setEliminateDupRoot: (eliminateDupRoot) => updatePersisted({ eliminateDupRoot }),
    setPreserveZoneId: (preserveZoneId) => updatePersisted({ preserveZoneId }),
    setOpenFolderAfterExtract: (openFolderAfterExtract) => updatePersisted({ openFolderAfterExtract }),
    setAccelMode: (accelMode) => updatePersisted({ accelMode }),
    setGpuBackend: (gpuBackend) => updatePersisted({ gpuBackend }),
    setMaxVramPercent: (maxVramPercent) => updatePersisted({ maxVramPercent }),
    setGpuCpuFallback: (gpuCpuFallback) => updatePersisted({ gpuCpuFallback }),
    setGpuAdaptiveBalance: (gpuAdaptiveBalance) => updatePersisted({ gpuAdaptiveBalance }),
    setMultiGpuEnabled: (multiGpuEnabled) => updatePersisted({ multiGpuEnabled }),
    resetSettingsToDefault: () => {
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.removeItem(SETTINGS_STORAGE_KEY);
          window.localStorage.removeItem(LEGACY_SETTINGS_KEY);
        } catch {
          // Ignore storage removal errors
        }
      }
      set({ ...DEFAULT_SETTINGS });
    },
    saveCustomPreset: (input) => {
      const created: CustomCompressionPreset = {
        ...input,
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      };
      set((state) => {
        const filtered = state.customPresets.filter(
          (p) => p.name.toLowerCase() !== created.name.toLowerCase()
        );
        const next = [...filtered, created];
        saveCustomPresetsToStorage(next);
        return { customPresets: next };
      });
      return created;
    },
    deleteCustomPreset: (id) =>
      set((state) => {
        const next = state.customPresets.filter((p) => p.id !== id);
        saveCustomPresetsToStorage(next);
        return { customPresets: next };
      }),
    addBackupProfile: (input) => {
      const created: ScheduledBackupProfile = {
        ...input,
        id: `bk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        lastRunAt: null,
      };
      set((state) => {
        const next = [...state.backupProfiles, created];
        saveBackupProfilesToStorage(next);
        return { backupProfiles: next };
      });
      return created;
    },
    markBackupRun: (id) =>
      set((state) => {
        const next = state.backupProfiles.map((b) =>
          b.id === id ? { ...b, lastRunAt: Date.now() } : b
        );
        saveBackupProfilesToStorage(next);
        return { backupProfiles: next };
      }),
    deleteBackupProfile: (id) =>
      set((state) => {
        const next = state.backupProfiles.filter((b) => b.id !== id);
        saveBackupProfilesToStorage(next);
        return { backupProfiles: next };
      }),
    setIsMaximized: (isMaximized) => set({ isMaximized }),
    setRuntimeMeta: (runtimeMeta) => set({ runtimeMeta }),
  };
});
