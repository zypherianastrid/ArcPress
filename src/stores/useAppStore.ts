import { create } from 'zustand';
import type { Locale } from '@/i18n/strings';

export type NavSection = 'create' | 'extract' | 'browse' | 'queue' | 'history' | 'settings' | 'tools' | 'showcase';
export type ThemeMode = 'dark' | 'light' | 'system';
export type AccentPreset = 'blue' | 'emerald' | 'violet' | 'amber' | 'rose';
export type DensityMode = 'comfortable' | 'compact';
export type DefaultPreset = 'fast' | 'balanced' | 'maximum';
export type DefaultExtractConflict = 'ask' | 'overwrite' | 'skip' | 'rename';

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
}

const SETTINGS_STORAGE_KEY = 'archivepeak.settings.v1';

export const DEFAULT_SETTINGS: PersistedSettings = {
  theme: 'dark',
  accent: 'blue',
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
};

function loadPersistedSettings(): PersistedSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<PersistedSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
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
  };
}

interface AppState extends PersistedSettings {
  activeNav: NavSection;
  isMaximized: boolean;
  commandPaletteOpen: boolean;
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
  resetSettingsToDefault: () => void;
  setIsMaximized: (maximized: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setRuntimeMeta: (meta: AppRuntimeMeta) => void;
}

const initialSettings = loadPersistedSettings();

export const useAppStore = create<AppState>((set) => {
  const updatePersisted = (patch: Partial<PersistedSettings>) =>
    set((state) => {
      const merged = extractPersisted({ ...state, ...patch });
      savePersistedSettings(merged);
      return patch;
    });

  return {
    ...initialSettings,
    activeNav: 'create',
    isMaximized: false,
    commandPaletteOpen: false,
    runtimeMeta: {
      version: '1.0.0',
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
    resetSettingsToDefault: () => {
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.removeItem(SETTINGS_STORAGE_KEY);
        } catch {
          // Ignore storage removal errors
        }
      }
      set({ ...DEFAULT_SETTINGS });
    },
    setIsMaximized: (isMaximized) => set({ isMaximized }),
    setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
    setRuntimeMeta: (runtimeMeta) => set({ runtimeMeta }),
  };
});
