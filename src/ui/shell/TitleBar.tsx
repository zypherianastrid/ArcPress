import React from 'react';
import { Box } from '@/ui/primitives/Box';
import { Stack } from '@/ui/primitives/Stack';
import { Text } from '@/ui/primitives/Text';
import { Icon } from '@/ui/primitives/Icon';
import { Kbd } from '@/ui/primitives/Kbd';
import { useT } from '@/i18n/strings';
import { useAppStore } from '@/stores/useAppStore';
import './TitleBar.css';

export interface TitleBarProps {
  subtitle: string;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onClose: () => void;
  onOpenCommandPalette: () => void;
}

function handleButtonKeyDown(event: React.KeyboardEvent<HTMLElement>, onActivate: () => void) {
  if (event.key === 'Enter') {
    event.preventDefault();
    onActivate();
  } else if (event.key === ' ') {
    event.preventDefault();
  }
}

function handleButtonKeyUp(event: React.KeyboardEvent<HTMLElement>, onActivate: () => void) {
  if (event.key === ' ') {
    event.preventDefault();
    onActivate();
  }
}

export function TitleBar({
  subtitle,
  onMinimize,
  onToggleMaximize,
  onClose,
  onOpenCommandPalette,
}: TitleBarProps) {
  const locale = useAppStore((s) => s.locale);
  const isMaximized = useAppStore((s) => s.isMaximized);
  const t = useT(locale);

  return (
    <Box
      as="header"
      className="ap-titlebar"
      data-testid="custom-titlebar"
      onDoubleClick={(event) => {
        const target = event.target as HTMLElement;
        if (target.closest('[data-no-drag="true"]')) return;
        onToggleMaximize();
      }}
    >
      <Box className="ap-titlebar-left" data-tauri-drag-region="">
        <Stack
          direction="row"
          align="center"
          gap="10px"
          className="ap-titlebar-brand"
          data-tauri-drag-region=""
        >
          {/* [OPTIMASI-00] Brand logo using archivepeak-icon.svg */}
          <Box className="ap-titlebar-logo" aria-hidden="true" data-tauri-drag-region="">
            <svg viewBox="0 0 512 512" width="20" height="20" fill="none" data-tauri-drag-region="">
              <defs>
                <linearGradient id="apBrandBg" x1="0" y1="0" x2="512" y2="512" gradientUnits="userSpaceOnUse">
                  <stop offset="0" stopColor="#6366F1" />
                  <stop offset="1" stopColor="#22D3EE" />
                </linearGradient>
              </defs>
              <rect width="512" height="512" rx="116" fill="url(#apBrandBg)" />
              <g stroke="#FFFFFF" strokeWidth="16" strokeLinejoin="round">
                <polygon points="256,112 256,372 106,372" fill="#FFFFFF" />
                <polygon points="256,112 406,372 256,372" fill="#FFFFFF" fillOpacity="0.78" strokeOpacity="0.78" />
              </g>
              <g fill="#4F46E5">
                <rect x="240" y="196" width="16" height="14" rx="3" />
                <rect x="256" y="220" width="16" height="14" rx="3" />
                <rect x="240" y="244" width="16" height="14" rx="3" />
                <rect x="256" y="268" width="16" height="14" rx="3" />
                <rect x="240" y="292" width="16" height="14" rx="3" />
                <rect x="256" y="316" width="16" height="14" rx="3" />
                <rect x="240" y="340" width="16" height="14" rx="3" />
                <rect x="244" y="138" width="24" height="44" rx="12" />
              </g>
              <circle cx="256" cy="160" r="5.5" fill="#FFFFFF" />
              <rect x="106" y="394" width="300" height="14" rx="7" fill="#FFFFFF" fillOpacity="0.55" />
            </svg>
          </Box>
          <Text weight="semibold" tone="primary" data-tauri-drag-region="">
            {t.app.name}
          </Text>
          <Text tone="muted" truncate data-tauri-drag-region="">
            {subtitle}
          </Text>
        </Stack>
        <Box
          className="ap-titlebar-drag-spacer"
          data-testid="titlebar-drag-region"
          data-tauri-drag-region=""
        />
      </Box>

      <Box
        role="button"
        tabIndex={0}
        aria-label={t.titlebar.openCommandPalette}
        data-testid="titlebar-command-trigger"
        data-no-drag="true"
        className="ap-titlebar-command"
        onClick={onOpenCommandPalette}
        onKeyDown={(e) => handleButtonKeyDown(e, onOpenCommandPalette)}
        onKeyUp={(e) => handleButtonKeyUp(e, onOpenCommandPalette)}
      >
        <Icon name="search" size={16} />
        <Text tone="muted" truncate style={{ flex: 1 }}>
          {t.titlebar.searchPlaceholder}
        </Text>
        <Kbd>{t.titlebar.searchShortcut}</Kbd>
      </Box>

      <Box className="ap-titlebar-right" data-tauri-drag-region="">
        <Box className="ap-titlebar-drag-spacer" data-tauri-drag-region="" />
        <Stack
          direction="row"
          align="center"
          className="ap-titlebar-controls"
          data-no-drag="true"
        >
        <Box
          role="button"
          tabIndex={0}
          aria-label={t.titlebar.minimize}
          data-testid="window-minimize"
          data-no-drag="true"
          className="ap-titlebar-winbtn"
          onClick={onMinimize}
          onKeyDown={(e) => handleButtonKeyDown(e, onMinimize)}
          onKeyUp={(e) => handleButtonKeyUp(e, onMinimize)}
        >
          <Icon name="minimize" size={16} />
        </Box>

        <Box
          role="button"
          tabIndex={0}
          aria-label={isMaximized ? t.titlebar.restore : t.titlebar.maximize}
          data-testid="window-maximize"
          data-no-drag="true"
          className="ap-titlebar-winbtn"
          onClick={onToggleMaximize}
          onKeyDown={(e) => handleButtonKeyDown(e, onToggleMaximize)}
          onKeyUp={(e) => handleButtonKeyUp(e, onToggleMaximize)}
        >
          <Icon name={isMaximized ? 'restore' : 'maximize'} size={15} />
        </Box>

        <Box
          role="button"
          tabIndex={0}
          aria-label={t.titlebar.close}
          data-testid="window-close"
          data-variant="close"
          data-no-drag="true"
          className="ap-titlebar-winbtn"
          onClick={onClose}
          onKeyDown={(e) => handleButtonKeyDown(e, onClose)}
          onKeyUp={(e) => handleButtonKeyUp(e, onClose)}
        >
          <Icon name="close" size={16} />
        </Box>
        </Stack>
      </Box>
    </Box>
  );
}
