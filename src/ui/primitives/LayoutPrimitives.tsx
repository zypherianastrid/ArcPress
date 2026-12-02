import React, { forwardRef } from 'react';
import { Box, type BoxProps } from './Box';

export interface GridProps extends BoxProps {
  columns?: string | number;
  rows?: string;
  gap?: React.CSSProperties['gap'];
  align?: React.CSSProperties['alignItems'];
}

export const Grid = forwardRef<HTMLElement, GridProps>(function Grid(
  { columns = 2, rows, gap = 'var(--space-3)', align, style, ...rest },
  ref
) {
  const templateCols = typeof columns === 'number' ? `repeat(${columns}, minmax(0, 1fr))` : columns;
  return (
    <Box
      ref={ref}
      style={{
        display: 'grid',
        gridTemplateColumns: templateCols,
        ...(rows ? { gridTemplateRows: rows } : {}),
        gap,
        ...(align ? { alignItems: align } : {}),
        ...style,
      }}
      {...rest}
    />
  );
});

export interface DividerProps extends BoxProps {
  orientation?: 'horizontal' | 'vertical';
}

export function Divider({ orientation = 'horizontal', style, ...rest }: DividerProps) {
  const isVertical = orientation === 'vertical';
  return (
    <Box
      role="separator"
      aria-orientation={orientation}
      style={{
        flex: 'none',
        backgroundColor: 'var(--border-subtle)',
        ...(isVertical
          ? { width: '1px', alignSelf: 'stretch' }
          : { height: '1px', width: '100%' }),
        ...style,
      }}
      {...rest}
    />
  );
}

export interface SpacerProps {
  size?: string | number;
  flex?: boolean;
}

export function Spacer({ size, flex = true }: SpacerProps) {
  return (
    <Box
      aria-hidden="true"
      style={{
        flex: flex && size === undefined ? 1 : 'none',
        ...(size !== undefined ? { width: size, height: size } : {}),
      }}
    />
  );
}

export interface AvatarProps {
  name: string;
  size?: number;
  tone?: 'accent' | 'neutral' | 'success';
  className?: string;
}

export function Avatar({ name, size = 32, tone = 'accent', className }: AvatarProps) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'AP';

  const bgMap = {
    accent: 'var(--accent-subtle)',
    neutral: 'var(--bg-elevated)',
    success: 'var(--status-success-bg)',
  };
  const fgMap = {
    accent: 'var(--accent)',
    neutral: 'var(--text-primary)',
    success: 'var(--status-success-fg)',
  };

  return (
    <Box
      role="img"
      aria-label={name}
      className={className}
      style={{
        width: size,
        height: size,
        borderRadius: 'var(--radius-pill)',
        backgroundColor: bgMap[tone],
        color: fgMap[tone],
        border: '1px solid var(--border-control)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: Math.max(10, Math.round(size * 0.38)),
        fontWeight: 'var(--font-semibold)',
        flex: 'none',
      }}
    >
      {initials}
    </Box>
  );
}

export interface ImageViewProps {
  src: string;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
}

export function ImageView({ src, alt, className, style }: ImageViewProps) {
  return (
    <img
      src={src}
      alt={alt}
      className={className}
      style={{
        maxWidth: '100%',
        maxHeight: '100%',
        objectFit: 'contain',
        display: 'block',
        ...style,
      }}
    />
  );
}
