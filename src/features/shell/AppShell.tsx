import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box } from '@/ui/primitives/Box';
import { Text } from '@/ui/primitives/Text';
import { Icon, type IconName } from '@/ui/primitives/Icon';
import { Skeleton } from '@/ui/feedback/Feedback';
import { ToastViewport } from '@/ui/feedback/Toast';
import { CommandPalette, type CommandItem } from '@/ui/overlay/Overlays';
import { TitleBar } from '@/ui/shell/TitleBar';
import { CreateView } from '@/features/create/CreateView';
import { QuickCompressView } from '@/features/create/QuickCompressView';
import { BatchExtractView } from '@/features/extract/BatchExtractView';
import { ExtractView } from '@/features/extract/ExtractView';
import { BrowseView } from '@/features/browse/BrowseView';
import { MiniArchiveView } from '@/features/browse/MiniArchiveView';
import { QueueView } from '@/features/queue/QueueView';
import { HistoryView } from '@/features/history/HistoryView';
import { SettingsView } from '@/features/settings/SettingsView';
import { ToolsView, type ToolsTab } from '@/features/tools/ToolsView';
import { useT } from '@/i18n/strings';
import { useAppStore, type NavSection } from '@/stores/useAppStore';
import { useJobStore } from '@/stores/useJobStore';
import { isTauriRuntime } from '@/utils/env';

// [OPTIMASI-08] Lazy-load ShowcaseView so developer component preview is not in the initial bundle
const ShowcaseView = lazy(() =>
  import('@/features/showcase/ShowcaseView').then((m) => ({ default: m.ShowcaseView }))
);
import { subscribeNativeDragDrop } from '@/ipc/dialog';
import { runBackupProfile } from '@/ipc/archive';
import {
  getWindowsAccentColor,
  subscribeSecondInstanceAction,
  takeStartupAction,
  type StartupAction,
} from '@/ipc/system';
import {
  closeAppWindow,
  enterMiniWindowMode,
  exitMiniWindowMode,
  fetchAppMeta,
  getIsWindowMaximized,
  minimizeAppWindow,
  showMainWindow,
  subscribeWindowResize,
  toggleMaximizeAppWindow,
} from '@/ipc/window';
import { formatEta, formatSpeed, isArchiveFileName } from '@/utils/format';
import './AppShell.css';

interface NavConfig {
  id: Exclude<NavSection, 'showcase' | 'tools'>;
  icon: IconName;
  labelKey: keyof Omit<ReturnType<typeof useT>['nav'], 'landmarkLabel'>;
  subtitleKey: keyof ReturnType<typeof useT>['app'];
}

const NAV_ITEMS: NavConfig[] = [
  { id: 'create', icon: 'archive', labelKey: 'create', subtitleKey: 'subtitleCreate' },
  { id: 'extract', icon: 'extract', labelKey: 'extract', subtitleKey: 'subtitleExtract' },
  { id: 'browse', icon: 'folder', labelKey: 'browse', subtitleKey: 'subtitleBrowse' },
  { id: 'queue', icon: 'queue', labelKey: 'queue', subtitleKey: 'subtitleQueue' },
  { id: 'history', icon: 'history', labelKey: 'history', subtitleKey: 'subtitleHistory' },
  { id: 'settings', icon: 'settings', labelKey: 'settings', subtitleKey: 'subtitleSettings' },
];

const DYNAMIC_ACCENT_PROPS = [
  '--accent',
  '--accent-hover',
  '--accent-active',
  '--accent-contrast',
  '--accent-subtle',
  '--accent-nav-bg',
  '--accent-nav-fg',
  '--status-running-fg',
  '--status-running-bg',
] as const;

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => clampByte(v).toString(16).padStart(2, '0')).join('')}`;
}

function mixRgb(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function channelLum(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(rgb: [number, number, number]): number {
  return 0.2126 * channelLum(rgb[0]) + 0.7152 * channelLum(rgb[1]) + 0.0722 * channelLum(rgb[2]);
}

function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function ensureAccessibleFg(
  base: [number, number, number],
  bg: [number, number, number],
  isDark: boolean,
  minRatio = 5.0
): [number, number, number] {
  const target: [number, number, number] = isDark ? [255, 255, 255] : [0, 0, 0];
  for (let step = 0; step <= 20; step += 1) {
    const candidate = mixRgb(base, target, step / 20);
    if (contrastRatio(candidate, bg) >= minRatio) {
      return candidate;
    }
  }
  return target;
}

function applyDynamicWindowsAccent(hex: string, themeMode: 'dark' | 'light' | 'system'): void {
  const root = document.documentElement;
  const rgb = parseHexRgb(hex);
  if (!rgb) return;
  const isDark =
    themeMode === 'dark' ||
    (themeMode === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);

  const [r, g, b] = rgb;
  // Ensure legible saturation/luminance on dark surfaces and WCAG AA contrast on nav/status pills
  const primary = isDark ? mixRgb(rgb, [255, 255, 255], 0.28) : rgb;
  const hover = isDark ? mixRgb(primary, [255, 255, 255], 0.16) : mixRgb(primary, [0, 0, 0], 0.12);
  const active = isDark ? mixRgb(primary, [0, 0, 0], 0.14) : mixRgb(primary, [0, 0, 0], 0.22);
  const contrastRgb: [number, number, number] =
    contrastRatio(primary, [255, 255, 255]) >= contrastRatio(primary, [11, 13, 20])
      ? [255, 255, 255]
      : [11, 13, 20];
  const contrast = rgbToHex(contrastRgb[0], contrastRgb[1], contrastRgb[2]);
  const subtleAlpha = isDark ? 0.2 : 0.12;
  const navAlpha = isDark ? 0.24 : 0.14;
  const subtle = `rgba(${clampByte(r)}, ${clampByte(g)}, ${clampByte(b)}, ${subtleAlpha})`;
  const navBg = `rgba(${clampByte(r)}, ${clampByte(g)}, ${clampByte(b)}, ${navAlpha})`;
  const surfaceRgb: [number, number, number] = isDark ? [21, 23, 27] : [255, 255, 255];
  const navBgComposite = mixRgb(surfaceRgb, rgb, navAlpha);
  const navFgBase = isDark ? mixRgb(rgb, [255, 255, 255], 0.48) : mixRgb(rgb, [0, 0, 0], 0.22);
  const navFgRgb = ensureAccessibleFg(navFgBase, navBgComposite, isDark, 5.2);

  const primaryHex = rgbToHex(primary[0], primary[1], primary[2]);
  const navFgHex = rgbToHex(navFgRgb[0], navFgRgb[1], navFgRgb[2]);
  root.style.setProperty('--accent', primaryHex);
  root.style.setProperty('--accent-hover', rgbToHex(hover[0], hover[1], hover[2]));
  root.style.setProperty('--accent-active', rgbToHex(active[0], active[1], active[2]));
  root.style.setProperty('--accent-contrast', contrast);
  root.style.setProperty('--accent-subtle', subtle);
  root.style.setProperty('--accent-nav-bg', navBg);
  root.style.setProperty('--accent-nav-fg', navFgHex);
  root.style.setProperty('--status-running-fg', navFgHex);
  root.style.setProperty('--status-running-bg', navBg);
}

function clearDynamicWindowsAccent(): void {
  const root = document.documentElement;
  for (const prop of DYNAMIC_ACCENT_PROPS) {
    root.style.removeProperty(prop);
  }
}

export function AppShell() {
  const activeNav = useAppStore((s) => s.activeNav);
  const theme = useAppStore((s) => s.theme);
  const accent = useAppStore((s) => s.accent);
  const density = useAppStore((s) => s.density);
  const reducedMotion = useAppStore((s) => s.reducedMotion);
  const locale = useAppStore((s) => s.locale);
  const isMaximized = useAppStore((s) => s.isMaximized);
  const commandPaletteOpen = useAppStore((s) => s.commandPaletteOpen);
  const runtimeMeta = useAppStore((s) => s.runtimeMeta);

  const setActiveNav = useAppStore((s) => s.setActiveNav);
  const setTheme = useAppStore((s) => s.setTheme);
  const setReducedMotion = useAppStore((s) => s.setReducedMotion);
  const setIsMaximized = useAppStore((s) => s.setIsMaximized);
  const setCommandPaletteOpen = useAppStore((s) => s.setCommandPaletteOpen);
  const setRuntimeMeta = useAppStore((s) => s.setRuntimeMeta);

  const jobs = useJobStore((s) => s.jobs);

  const [droppedCreatePaths, setDroppedCreatePaths] = useState<string[]>([]);
  const [droppedExtractArchive, setDroppedExtractArchive] = useState<string | null>(null);
  const [droppedExtractBatch, setDroppedExtractBatch] = useState<string[]>([]);
  const [droppedExtractMode, setDroppedExtractMode] = useState<'smart' | 'here' | 'archiveFolder' | undefined>(undefined);
  const [droppedBrowseArchive, setDroppedBrowseArchive] = useState<string | null>(null);
  const [miniArchivePath, setMiniArchivePath] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    if (params.get('mini') === '1' && params.get('archive')) {
      return params.get('archive');
    }
    return null;
  });
  const [quickCompressTask, setQuickCompressTask] = useState<{
    paths: string[];
    format: 'zip' | 'sevenZ' | 'rar' | 'tarZst';
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const qFmt = params.get('quick');
    const qPaths = params.get('paths')?.split('|').filter(Boolean) ?? [];
    const qPath = params.get('path');
    const allPaths = qPaths.length > 0 ? qPaths : qPath ? [qPath] : [];
    if (
      allPaths.length > 0 &&
      (qFmt === 'zip' || qFmt === 'sevenZ' || qFmt === 'rar' || qFmt === 'tarZst')
    ) {
      return { paths: allPaths, format: qFmt };
    }
    return null;
  });
  const [batchExtractTask, setBatchExtractTask] = useState<{
    paths: string[];
    mode: 'smart' | 'here';
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const bMode = params.get('batchExtract');
    const bPaths = params.get('paths')?.split('|').filter(Boolean) ?? [];
    if (bPaths.length > 0 && (bMode === 'smart' || bMode === 'here')) {
      return { paths: bPaths, mode: bMode };
    }
    return null;
  });
  const [hashTargetPath, setHashTargetPath] = useState<string | null>(null);
  const [toolsTab, setToolsTab] = useState<ToolsTab>('checksum');

  const t = useT(locale);
  const navRefs = useRef<Array<HTMLElement | null>>([]);

  useEffect(() => {
    const root = document.documentElement;
    root.lang = locale;
    root.dataset.theme = theme;
    root.dataset.accent = accent;
    root.dataset.density = density;
    root.dataset.reducedMotion = reducedMotion ? 'true' : 'false';

    if (accent !== 'windows') {
      clearDynamicWindowsAccent();
      return;
    }

    let cancelled = false;
    const syncWindowsAccent = () => {
      void getWindowsAccentColor().then((hex) => {
        if (!cancelled) {
          applyDynamicWindowsAccent(hex, theme);
        }
      });
    };
    syncWindowsAccent();
    window.addEventListener('focus', syncWindowsAccent);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', syncWindowsAccent);
    };
  }, [locale, theme, accent, density, reducedMotion]);

  const applyStartupAction = useCallback(
    (action: StartupAction | null) => {
      if (!action || action.paths.length === 0) return;
      if (action.mode === 'openBrowse') {
        // [OPTIMASI-MINIWIN] Double-clicking an archive opens WinRAR-style compact Mini-Window
        setQuickCompressTask(null);
        setBatchExtractTask(null);
        setMiniArchivePath(action.paths[0]!);
        void enterMiniWindowMode();
      } else if (
        action.mode === 'quickCompressZip' ||
        action.mode === 'quickCompress7z' ||
        action.mode === 'quickCompressRar' ||
        action.mode === 'quickCompressTarZst'
      ) {
        const formatMap = {
          quickCompressZip: 'zip',
          quickCompress7z: 'sevenZ',
          quickCompressRar: 'rar',
          quickCompressTarZst: 'tarZst',
        } as const;
        const targetFmt = formatMap[action.mode];
        setMiniArchivePath(null);
        setBatchExtractTask(null);
        setQuickCompressTask((prev) => {
          if (prev && prev.format === targetFmt) {
            const merged = [...prev.paths];
            for (const p of action.paths) {
              if (!merged.includes(p)) merged.push(p);
            }
            return { format: targetFmt, paths: merged };
          }
          return { format: targetFmt, paths: action.paths };
        });
        void enterMiniWindowMode();
      } else if (
        (action.mode === 'extractSmart' || action.mode === 'extractHere') &&
        action.paths.length > 1
      ) {
        const bMode = action.mode === 'extractSmart' ? 'smart' : 'here';
        setMiniArchivePath(null);
        setQuickCompressTask(null);
        setBatchExtractTask((prev) => {
          if (prev && prev.mode === bMode) {
            const merged = [...prev.paths];
            for (const p of action.paths) {
              if (!merged.includes(p)) merged.push(p);
            }
            return { mode: bMode, paths: merged };
          }
          return { mode: bMode, paths: action.paths };
        });
        void enterMiniWindowMode();
      } else if (action.mode === 'extractSmart') {
        setDroppedExtractMode('smart');
        setDroppedExtractBatch(action.paths);
        setDroppedExtractArchive(action.paths[0]!);
        setActiveNav('extract');
      } else if (action.mode === 'extractHere') {
        setDroppedExtractMode('here');
        setDroppedExtractBatch(action.paths);
        setDroppedExtractArchive(action.paths[0]!);
        setActiveNav('extract');
      } else if (action.mode === 'extractTo') {
        setDroppedExtractMode('archiveFolder');
        setDroppedExtractBatch(action.paths);
        setDroppedExtractArchive(action.paths[0]!);
        setActiveNav('extract');
      } else if (action.mode === 'hashFile') {
        setHashTargetPath(action.paths[0]!);
        setToolsTab('checksum');
        setActiveNav('tools');
      } else {
        setDroppedCreatePaths((prev) => {
          const merged = [...prev];
          for (const p of action.paths) {
            if (!merged.includes(p)) merged.push(p);
          }
          return merged;
        });
        setActiveNav('create');
      }
    },
    [setActiveNav]
  );

  useEffect(() => {
    let active = true;
    let cleanupResize: (() => void) | undefined;
    let cleanupDrop: (() => void) | undefined;
    let cleanupSingleInstance: (() => void) | undefined;

    void fetchAppMeta().then((meta) => {
      if (active) setRuntimeMeta(meta);
    });

    void takeStartupAction()
      .then((action) => {
        if (active) applyStartupAction(action);
      })
      .finally(() => {
        if (!active) return;
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            if (active) void showMainWindow();
          });
        });
      });

    void subscribeSecondInstanceAction((action) => {
      if (active) applyStartupAction(action);
    }).then((unlisten) => {
      if (active) cleanupSingleInstance = unlisten;
      else unlisten();
    });

    void getIsWindowMaximized().then((maximized) => {
      if (active) setIsMaximized(maximized);
    });

    void subscribeWindowResize((maximized) => {
      if (active) setIsMaximized(maximized);
    }).then((unlisten) => {
      if (active) cleanupResize = unlisten;
      else unlisten();
    });

    void subscribeNativeDragDrop((paths) => {
      if (!active || paths.length === 0) return;
      const currentNav = useAppStore.getState().activeNav;
      if (paths.length === 1 && isArchiveFileName(paths[0]!) && currentNav === 'extract') {
        setDroppedExtractArchive(paths[0]!);
      } else if (paths.length === 1 && isArchiveFileName(paths[0]!) && currentNav === 'browse') {
        setDroppedBrowseArchive(paths[0]!);
      } else {
        setActiveNav('create');
        setDroppedCreatePaths(paths);
      }
    }).then((unlisten) => {
      if (active) cleanupDrop = unlisten;
      else unlisten();
    });

    return () => {
      active = false;
      cleanupResize?.();
      cleanupDrop?.();
      cleanupSingleInstance?.();
    };
  }, [applyStartupAction, setActiveNav, setIsMaximized, setRuntimeMeta]);

  // [OPTIMASI-21] Background offline backup scheduler loop when running as desktop app
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      try {
        const state = useAppStore.getState();
        const now = Date.now();
        for (const prof of state.backupProfiles) {
          const intervalMs = Math.max(1, prof.intervalMinutes) * 60_000;
          if (prof.lastRunAt !== null && now - prof.lastRunAt < intervalMs) {
            continue;
          }
          try {
            await runBackupProfile({
              name: prof.name,
              sources: [prof.sourcePath],
              outputDir: prof.outputDir,
              format: 'sevenZ',
              retentionCount: prof.retentionCount,
            });
            state.markBackupRun(prof.id);
          } catch {
            // Skip failed backup cycle without crashing timer
          }
        }
      } finally {
        running = false;
      }
    };
    const timer = window.setInterval(() => {
      void tick();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const onGlobalKeyDown = (event: KeyboardEvent) => {
      // [OPTIMASI-08] Do not toggle CommandPalette behind an inert modal overlay
      if (!commandPaletteOpen && document.getElementById('root')?.hasAttribute('inert')) {
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  const handleToggleMaximize = useCallback(async () => {
    if (isTauriRuntime()) {
      const next = await toggleMaximizeAppWindow();
      setIsMaximized(next);
    } else {
      setIsMaximized(!isMaximized);
    }
  }, [isMaximized, setIsMaximized]);

  const sidebarIndex = NAV_ITEMS.findIndex((item) => item.id === activeNav);
  const isSidebarNav = sidebarIndex >= 0;
  const activeIndex = isSidebarNav ? sidebarIndex : 0;
  const currentNavConfig = NAV_ITEMS[activeIndex] ?? NAV_ITEMS[0]!;
  const currentSubtitle = miniArchivePath
    ? t.app.subtitleBrowse
    : quickCompressTask
      ? t.app.subtitleCreate
      : batchExtractTask
        ? t.app.subtitleExtract
        : activeNav === 'showcase'
          ? t.app.subtitleShowcase
          : activeNav === 'tools'
            ? t.app.subtitleTools
            : t.app[currentNavConfig.subtitleKey];

  const commands: CommandItem[] = useMemo(
    () => [
      {
        id: 'tool-checksum',
        label: 'Hitung Checksum (BLAKE3, SHA-256, CRC32)',
        category: 'Alat',
        icon: 'shield',
        onSelect: () => {
          setToolsTab('checksum');
          setActiveNav('tools');
        },
      },
      {
        id: 'tool-test',
        label: 'Uji Integritas Arsip',
        category: 'Alat',
        icon: 'check',
        onSelect: () => {
          setToolsTab('test');
          setActiveNav('tools');
        },
      },
      {
        id: 'tool-convert',
        label: 'Konversi Format Arsip',
        category: 'Alat',
        icon: 'archive',
        onSelect: () => {
          setToolsTab('convert');
          setActiveNav('tools');
        },
      },
      {
        id: 'tool-merge',
        label: 'Gabung Beberapa Arsip',
        category: 'Alat',
        icon: 'plus',
        onSelect: () => {
          setToolsTab('merge');
          setActiveNav('tools');
        },
      },
      {
        id: 'tool-benchmark',
        label: 'Benchmark Metode Kompresi',
        category: 'Alat',
        icon: 'sparkles',
        onSelect: () => {
          setToolsTab('benchmark');
          setActiveNav('tools');
        },
      },
      {
        id: 'nav-showcase',
        label: 'Buka Showcase Komponen UI',
        category: 'Developer',
        icon: 'sparkles',
        shortcut: 'UI',
        onSelect: () => setActiveNav('showcase'),
      },
      ...NAV_ITEMS.map((item) => ({
        id: `nav-${item.id}`,
        label: t.nav[item.labelKey],
        category: 'Navigasi',
        icon: item.icon,
        onSelect: () => setActiveNav(item.id),
      })),
      {
        id: 'theme-dark',
        label: 'Tema Dark',
        category: 'Tampilan',
        icon: 'moon',
        onSelect: () => setTheme('dark'),
      },
      {
        id: 'theme-light',
        label: 'Tema Light',
        category: 'Tampilan',
        icon: 'sun',
        onSelect: () => setTheme('light'),
      },
      {
        id: 'toggle-motion',
        label: reducedMotion ? 'Aktifkan Animasi' : 'Kurangi Animasi',
        category: 'Aksesibilitas',
        icon: 'sparkles',
        onSelect: () => setReducedMotion(!reducedMotion),
      },
    ],
    [t, reducedMotion, setActiveNav, setTheme, setReducedMotion]
  );

  const handleNavKeyDown = (index: number, event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = (index + 1) % NAV_ITEMS.length;
      navRefs.current[next]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prev = (index - 1 + NAV_ITEMS.length) % NAV_ITEMS.length;
      navRefs.current[prev]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      navRefs.current[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      navRefs.current[NAV_ITEMS.length - 1]?.focus();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      setActiveNav(NAV_ITEMS[index]!.id);
    } else if (event.key === ' ') {
      event.preventDefault();
    }
  };

  const runningJobs = useMemo(
    () => Object.values(jobs).filter((j) => j.status === 'running' || j.status === 'queued'),
    [jobs]
  );
  const primaryRunning = runningJobs[0];

  const paneStyle = (nav: NavSection): React.CSSProperties => ({
    display: activeNav === nav ? 'flex' : 'none',
    flexDirection: 'column',
    flex: 1,
    minHeight: 0,
  });

  // [OPTIMASI-08] Keep primary feature views mounted across tab switches so queued files/browse sessions persist
  const renderMainContent = () => (
    <>
      <Box style={paneStyle('create')}>
        <CreateView
          active={activeNav === 'create'}
          externalDroppedPaths={droppedCreatePaths}
          onConsumeExternalPaths={() => setDroppedCreatePaths([])}
        />
      </Box>
      <Box style={paneStyle('extract')}>
        <ExtractView
          active={activeNav === 'extract'}
          externalArchivePath={droppedExtractArchive}
          externalArchivePaths={droppedExtractBatch}
          externalExtractMode={droppedExtractMode}
          onConsumeExternalArchive={() => {
            setDroppedExtractArchive(null);
            setDroppedExtractBatch([]);
            setDroppedExtractMode(undefined);
          }}
        />
      </Box>
      <Box style={paneStyle('browse')}>
        <BrowseView
          active={activeNav === 'browse'}
          externalArchivePath={droppedBrowseArchive}
          onConsumeExternalArchive={() => setDroppedBrowseArchive(null)}
        />
      </Box>
      <Box style={paneStyle('queue')}>
        <QueueView />
      </Box>
      <Box style={paneStyle('history')}>
        <HistoryView
          onOpenInBrowse={(path) => {
            setDroppedBrowseArchive(path);
            setActiveNav('browse');
          }}
        />
      </Box>
      <Box style={paneStyle('tools')}>
        <ToolsView
          initialTab={toolsTab}
          externalHashTarget={hashTargetPath}
          onConsumeHashTarget={() => setHashTargetPath(null)}
        />
      </Box>
      <Box style={paneStyle('settings')}>
        <SettingsView />
      </Box>
      {activeNav === 'showcase' ? (
        <Suspense fallback={<Skeleton height="240px" />}>
          <ShowcaseView />
        </Suspense>
      ) : null}
    </>
  );

  const isCompactMode = Boolean(miniArchivePath || quickCompressTask || batchExtractTask);

  return (
    <Box
      className="ap-window"
      data-maximized={isMaximized ? 'true' : 'false'}
      data-mini={isCompactMode ? 'true' : 'false'}
    >
      <TitleBar
        subtitle={currentSubtitle}
        onMinimize={() => void minimizeAppWindow()}
        onToggleMaximize={() => void handleToggleMaximize()}
        onClose={() => void closeAppWindow()}
        onOpenCommandPalette={() => setCommandPaletteOpen(!commandPaletteOpen)}
      />

      <Box className="ap-main-shell">
        {!isCompactMode ? (
          <Box as="nav" aria-label={t.nav.landmarkLabel} className="ap-sidebar">
            <Box className="ap-sidebar-nav-list" role="tablist" aria-orientation="vertical">
              {isSidebarNav ? (
                <Box
                  aria-hidden="true"
                  className="ap-sidebar-indicator"
                  style={{
                    transform: `translateY(calc(${activeIndex} * (var(--nav-item-height) + var(--nav-gap, 4px))))`,
                  }}
                />
              ) : null}
              {NAV_ITEMS.map((item, idx) => {
                const isActive = item.id === activeNav;
                return (
                  <Box
                    key={item.id}
                    ref={(el) => {
                      navRefs.current[idx] = el;
                    }}
                    role="tab"
                    tabIndex={0}
                    aria-selected={isActive}
                    data-testid={`sidebar-nav-${item.id}`}
                    data-active={isActive ? 'true' : 'false'}
                    className="ap-nav-item"
                    onClick={() => setActiveNav(item.id)}
                    onKeyDown={(e) => handleNavKeyDown(idx, e)}
                    onKeyUp={(e) => {
                      if (e.key === ' ') {
                        e.preventDefault();
                        setActiveNav(item.id);
                      }
                    }}
                  >
                    <Icon name={item.icon} size={18} />
                    <Text truncate>{t.nav[item.labelKey]}</Text>
                  </Box>
                );
              })}
            </Box>
          </Box>
        ) : null}

        <Box as="main" className="ap-workspace">
          <Box className="ap-view-panel">
            {miniArchivePath ? (
              <MiniArchiveView
                archivePath={miniArchivePath}
                onExpandToFull={(path) => {
                  setMiniArchivePath(null);
                  setDroppedBrowseArchive(path);
                  setActiveNav('browse');
                  void exitMiniWindowMode();
                }}
              />
            ) : quickCompressTask ? (
              <QuickCompressView
                paths={quickCompressTask.paths}
                format={quickCompressTask.format}
                onExpandToFull={() => {
                  const pathsToKeep = quickCompressTask.paths;
                  setQuickCompressTask(null);
                  setDroppedCreatePaths(pathsToKeep);
                  setActiveNav('create');
                  void exitMiniWindowMode();
                }}
              />
            ) : batchExtractTask ? (
              <BatchExtractView
                paths={batchExtractTask.paths}
                mode={batchExtractTask.mode}
                onExpandToFull={() => {
                  const batchToKeep = batchExtractTask.paths;
                  const modeToKeep = batchExtractTask.mode;
                  setBatchExtractTask(null);
                  setDroppedExtractMode(modeToKeep);
                  setDroppedExtractBatch(batchToKeep);
                  setDroppedExtractArchive(batchToKeep[0] ?? null);
                  setActiveNav('extract');
                  void exitMiniWindowMode();
                }}
              />
            ) : (
              renderMainContent()
            )}
          </Box>
        </Box>
      </Box>

      <Box as="footer" className="ap-statusbar" data-testid="app-statusbar">
        <Text variant="caption" tone="muted">
          {primaryRunning
            ? `${runningJobs.length} ${t.statusbar.activeJobs} · ${formatSpeed(primaryRunning.speedBytesPerSec, locale)} · ETA ${formatEta(primaryRunning.etaSeconds)}`
            : `${t.statusbar.ready} · ${runtimeMeta.threads} ${t.statusbar.threads}`}
        </Text>
        <Text variant="caption" tone="muted">
          v{runtimeMeta.version} · {t.statusbar.stageHint}
        </Text>
      </Box>

      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        commands={commands}
      />
      <ToastViewport />
    </Box>
  );
}
