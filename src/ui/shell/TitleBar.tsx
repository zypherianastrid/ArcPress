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
          {/* Brand logo inside dynamic accent rounded square */}
          <Box className="ap-titlebar-logo" aria-hidden="true" data-tauri-drag-region="">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" data-tauri-drag-region="">
              <polygon points="12,4.5 12,18.5 4.8,18.5" fill="currentColor" />
              <polygon points="12,4.5 19.2,18.5 12,18.5" fill="currentColor" fillOpacity="0.72" />
              <rect x="4.8" y="19.8" width="14.4" height="1.6" rx="0.8" fill="currentColor" fillOpacity="0.6" />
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
