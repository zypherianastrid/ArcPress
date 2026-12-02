import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box } from '@/ui/primitives/Box';
import { Text } from '@/ui/primitives/Text';
import { Icon, type IconName } from '@/ui/primitives/Icon';
import { ToastViewport } from '@/ui/feedback/Toast';
import { CommandPalette, type CommandItem } from '@/ui/overlay/Overlays';
import { TitleBar } from '@/ui/shell/TitleBar';
import { CreateView } from '@/features/create/CreateView';
import { ExtractView } from '@/features/extract/ExtractView';
import { BrowseView } from '@/features/browse/BrowseView';
import { QueueView } from '@/features/queue/QueueView';
import { HistoryView } from '@/features/history/HistoryView';
import { SettingsView } from '@/features/settings/SettingsView';
import { ToolsView, type ToolsTab } from '@/features/tools/ToolsView';
import { ShowcaseView } from '@/features/showcase/ShowcaseView';
import { useT } from '@/i18n/strings';
import { useAppStore, type NavSection } from '@/stores/useAppStore';
import { useJobStore } from '@/stores/useJobStore';
import { subscribeNativeDragDrop } from '@/ipc/dialog';
import {
  subscribeSecondInstanceAction,
  takeStartupAction,
  type StartupAction,
} from '@/ipc/system';
import {
  closeAppWindow,
  fetchAppMeta,
  getIsWindowMaximized,
  minimizeAppWindow,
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
  const [droppedBrowseArchive, setDroppedBrowseArchive] = useState<string | null>(null);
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
  }, [locale, theme, accent, density, reducedMotion]);

  const applyStartupAction = useCallback(
    (action: StartupAction | null) => {
      if (!action || action.paths.length === 0) return;
      if (action.mode === 'openBrowse') {
        setDroppedBrowseArchive(action.paths[0]!);
        setActiveNav('browse');
      } else if (action.mode === 'extractHere' || action.mode === 'extractTo') {
        setDroppedExtractArchive(action.paths[0]!);
        setActiveNav('extract');
      } else {
        setDroppedCreatePaths(action.paths);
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

    void takeStartupAction().then((action) => {
      if (active) applyStartupAction(action);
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

  useEffect(() => {
    const onGlobalKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  const handleToggleMaximize = useCallback(async () => {
    if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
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
  const currentSubtitle =
    activeNav === 'showcase'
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

  const runningJobs = Object.values(jobs).filter(
    (j) => j.status === 'running' || j.status === 'queued'
  );
  const primaryRunning = runningJobs[0];

  const renderMainContent = () => {
    if (activeNav === 'create') {
      return (
        <CreateView
          externalDroppedPaths={droppedCreatePaths}
          onConsumeExternalPaths={() => setDroppedCreatePaths([])}
        />
      );
    }
    if (activeNav === 'extract') {
      return (
        <ExtractView
          externalArchivePath={droppedExtractArchive}
          onConsumeExternalArchive={() => setDroppedExtractArchive(null)}
        />
      );
    }
    if (activeNav === 'browse') {
      return (
        <BrowseView
          externalArchivePath={droppedBrowseArchive}
          onConsumeExternalArchive={() => setDroppedBrowseArchive(null)}
        />
      );
    }
    if (activeNav === 'queue') {
      return <QueueView />;
    }
    if (activeNav === 'history') {
      return (
        <HistoryView
          onOpenInBrowse={(path) => {
            setDroppedBrowseArchive(path);
            setActiveNav('browse');
          }}
        />
      );
    }
    if (activeNav === 'tools') {
      return <ToolsView initialTab={toolsTab} />;
    }
    if (activeNav === 'showcase') {
      return <ShowcaseView />;
    }

    return <SettingsView />;
  };

  return (
    <Box className="ap-window" data-maximized={isMaximized ? 'true' : 'false'}>
      <TitleBar
        subtitle={currentSubtitle}
        onMinimize={() => void minimizeAppWindow()}
        onToggleMaximize={() => void handleToggleMaximize()}
        onClose={() => void closeAppWindow()}
        onOpenCommandPalette={() => setCommandPaletteOpen(!commandPaletteOpen)}
      />

      <Box className="ap-main-shell">
        <Box as="nav" aria-label={t.nav.landmarkLabel} className="ap-sidebar">
          <Box className="ap-sidebar-nav-list" role="tablist" aria-orientation="vertical">
            {isSidebarNav ? (
              <Box
                aria-hidden="true"
                className="ap-sidebar-indicator"
                style={{
                  transform: `translateY(calc(${activeIndex} * (var(--nav-item-height) + 2px)))`,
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

        <Box as="main" className="ap-workspace">
          <Box key={activeNav} className="ap-view-panel">
            {renderMainContent()}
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
