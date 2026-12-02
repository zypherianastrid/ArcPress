import React from 'react';

export type IconName =
  | 'archive'
  | 'extract'
  | 'folder'
  | 'queue'
  | 'history'
  | 'settings'
  | 'search'
  | 'file'
  | 'close'
  | 'chevron-down'
  | 'chevron-right'
  | 'chevron-up'
  | 'eye'
  | 'eye-off'
  | 'minimize'
  | 'maximize'
  | 'restore'
  | 'pause'
  | 'play'
  | 'check'
  | 'plus'
  | 'minus'
  | 'trash'
  | 'edit'
  | 'copy'
  | 'upload'
  | 'shield'
  | 'info'
  | 'warning'
  | 'error'
  | 'sun'
  | 'moon'
  | 'sparkles'
  | 'sort-asc'
  | 'sort-desc'
  | 'more';

export interface IconProps {
  name: IconName;
  size?: number;
  label?: string;
  className?: string;
  style?: React.CSSProperties;
}

const iconPaths: Record<IconName, string> = {
  archive: 'M3 7h18v4H3zM5 11v9h14v-9M10 15h4',
  extract: 'M12 3v12m-5-5 5 5 5-5M4 20h16',
  folder: 'M3 6h6l2 2h10v11H3z',
  queue: 'M4 6h16M4 12h16M4 18h10',
  history: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  settings: 'M4 8h10M18 8h2M4 16h2M10 16h10',
  search: 'M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zM20 20l-4-4',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  close: 'M6 6l12 12M18 6 6 18',
  'chevron-down': 'M6 9l6 6 6-6',
  'chevron-right': 'M9 6l6 6-6 6',
  'chevron-up': 'M18 15l-6-6-6 6',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  'eye-off': 'M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10.4 10.4 0 0 1 12 5c6 0 10 7 10 7a16.8 16.8 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s4 7 10 7c1.8 0 3.4-.5 4.8-1.3',
  minimize: 'M5 12h14',
  maximize: 'M5 5h14v14H5z',
  restore: 'M8 8h11v11H8zM5 15V5h10',
  pause: 'M9 5v14M15 5v14',
  play: 'M7 5l12 7-12 7z',
  check: 'M5 12l5 5 9-10',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  upload: 'M12 15V3m-5 5 5-5 5 5M4 20h16',
  shield: 'M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6z',
  info: 'M12 16v-4M12 8h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  warning: 'M12 9v4M12 17h.01M10.3 3.9L1.8 18.5A2 2 0 0 0 3.5 21h17a2 2 0 0 0 1.7-2.5L13.7 3.9a2 2 0 0 0-3.4 0z',
  error: 'M15 9l-6 6M9 9l6 6M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  sun: 'M12 4v2M12 18v2M4 12h2M18 12h2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M17.7 6.3l-1.4 1.4M7.7 16.3l-1.4 1.4M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  sparkles: 'M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8z',
  'sort-asc': 'M12 19V5m-5 5 5-5 5 5',
  'sort-desc': 'M12 5v14m-5-5 5 5 5-5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
};

export function Icon({ name, size = 18, label, className, style }: IconProps) {
  const isDecorative = !label;

  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={isDecorative ? true : undefined}
      role={isDecorative ? undefined : 'img'}
      aria-label={label}
      style={{
        flex: 'none',
        display: 'block',
        ...style,
      }}
    >
      <path d={iconPaths[name]} />
    </svg>
  );
}
