import React from 'react';

export type IconName =
  | 'archive'
  | 'extract'
  | 'folder'
  | 'folder-plus'
  | 'queue'
  | 'history'
  | 'settings'
  | 'search'
  | 'file'
  | 'json'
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
  | 'paste'
  | 'upload'
  | 'shield'
  | 'info'
  | 'warning'
  | 'error'
  | 'sun'
  | 'moon'
  | 'desktop'
  | 'sparkles'
  | 'sort-asc'
  | 'sort-desc'
  | 'more'
  | 'palette'
  | 'contrast'
  | 'memory'
  | 'cloud-check'
  | 'tag'
  | 'merge'
  | 'swap'
  | 'cleaning'
  | 'key'
  | 'checklist'
  | 'arrow-up'
  | 'speed'
  | 'lock'
  | 'layers'
  | 'split'
  | 'tree'
  | 'table'
  | 'columns'
  | 'expand'
  | 'place'
  | 'language'
  | 'bolt'
  | 'compress';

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
  'folder-plus': 'M3 6h6l2 2h10v11H3zM12 11v6M9 14h6',
  queue: 'M4 6h16M4 12h16M4 18h10',
  history: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  settings: 'M4 8h10M18 8h2M4 16h2M10 16h10M14 6v4M8 14v4',
  search: 'M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zM20 20l-4-4',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h4',
  json: 'M8 5c-1.5 0-2 .8-2 2v3c0 1-.8 2-1.5 2 .7 0 1.5 1 1.5 2v3c0 1.2.5 2 2 2M16 5c1.5 0 2 .8 2 2v3c0 1 .8 2 1.5 2-.7 0-1.5 1-1.5 2v3c0 1.2-.5 2-2 2',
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
  paste: 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 2h6v4H9z',
  upload: 'M12 15V3m-5 5 5-5 5 5M4 20h16',
  shield: 'M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6z',
  info: 'M12 16v-4M12 8h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  warning: 'M12 9v4M12 17h.01M10.3 3.9L1.8 18.5A2 2 0 0 0 3.5 21h17a2 2 0 0 0 1.7-2.5L13.7 3.9a2 2 0 0 0-3.4 0z',
  error: 'M15 9l-6 6M9 9l6 6M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  sun: 'M12 4v2M12 18v2M4 12h2M18 12h2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M17.7 6.3l-1.4 1.4M7.7 16.3l-1.4 1.4M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  desktop: 'M3 5h18v11H3zM8 20h8M12 16v4',
  sparkles: 'M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8z',
  'sort-asc': 'M12 19V5m-5 5 5-5 5 5',
  'sort-desc': 'M12 5v14m-5-5 5 5 5-5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  palette: 'M12 3a9 9 0 1 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4A4.6 4.6 0 0 0 21 9.8C21 6 17 3 12 3z',
  contrast: 'M12 3a9 9 0 1 0 0 18V3zM12 21a9 9 0 1 0 0-18',
  memory: 'M7 7h10v10H7zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4',
  'cloud-check': 'M17.5 19H7a4 4 0 0 1-.8-7.9A5.5 5.5 0 0 1 17 9.5a3.5 3.5 0 0 1 .5 9.5zM9.5 14.5l2 2 4-4',
  tag: 'M4 9h16M4 15h16M10 3L8 21M16 3l-2 18',
  merge: 'M6 4v6l6 4v6M18 4v6l-6 4',
  swap: 'M7 8h13l-3-3M17 16H4l3 3',
  cleaning: 'M18 4l-6 6M6 20l4-8h4l4 8H6zM4 20h16',
  key: 'M14 10a4 4 0 1 1-1.2-2.8L20 14.4V18h-3v-2h-2v-2l-1-1',
  checklist: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2',
  'arrow-up': 'M12 19V5M5 12l7-7 7 7',
  speed: 'M12 13l4-4M4.6 17A9 9 0 1 1 19.4 17',
  lock: 'M5 11h14v9H5zM8 11V7a4 4 0 1 1 8 0v4',
  layers: 'M12 3l9 5-9 5-9-5 9-5zM3 12l9 5 9-5M3 16l9 5 9-5',
  split: 'M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5',
  tree: 'M6 4v16M6 8h6M6 16h6M12 6h6v4h-6zM12 14h6v4h-6z',
  table: 'M3 5h18v14H3zM3 10h18M9 10v9',
  columns: 'M3 5h18v14H3zM12 5v14',
  expand: 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7',
  place: 'M12 21s-6-5.5-6-10a6 6 0 1 1 12 0c0 4.5-6 10-6 10zM12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  language: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.7 4 5.8 4 9s-1.5 6.3-4 9c-2.5-2.7-4-5.8-4-9s1.5-6.3 4-9z',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7l1-8z',
  compress: 'M4 8h16M8 4l4 4 4-4M4 16h16M8 20l4-4 4 4',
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
