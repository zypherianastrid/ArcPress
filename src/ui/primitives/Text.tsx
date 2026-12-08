import React, { forwardRef } from 'react';
import { Box, type BoxProps } from './Box';

export type TextVariant = 'h1' | 'h2' | 'title' | 'body' | 'caption' | 'mono';
export type TextTone = 'primary' | 'muted' | 'accent' | 'danger' | 'success';
export type TextWeight = 'regular' | 'medium' | 'semibold' | 'bold';

export interface TextProps extends Omit<BoxProps, 'as'> {
  as?: 'span' | 'div' | 'h1' | 'h2' | 'h3';
  variant?: TextVariant;
  tone?: TextTone;
  weight?: TextWeight;
  truncate?: boolean;
}

const variantStyles: Record<TextVariant, React.CSSProperties> = {
  h1: {
    fontFamily: 'var(--font-headline)',
    fontSize: 'var(--text-xl)',
    fontWeight: 'var(--font-medium)',
    letterSpacing: '-0.25px',
    lineHeight: '30px',
  },
  h2: {
    fontFamily: 'var(--font-headline)',
    fontSize: 'var(--text-lg)',
    fontWeight: 'var(--font-medium)',
    lineHeight: '24px',
  },
  title: {
    fontSize: 'var(--text-md)',
    fontWeight: 'var(--font-medium)',
    lineHeight: '20px',
  },
  body: {
    fontSize: 'var(--text-base)',
    lineHeight: 'var(--leading-base)',
  },
  caption: {
    fontSize: 'var(--text-sm)',
    lineHeight: 'var(--leading-base)',
  },
  mono: {
    fontFamily: 'var(--font-mono)',
    fontSize: 'var(--text-sm)',
    lineHeight: 'var(--leading-base)',
    fontVariantNumeric: 'tabular-nums',
  },
};

const toneColors: Record<TextTone, string> = {
  primary: 'var(--text-primary)',
  muted: 'var(--text-muted)',
  accent: 'var(--accent)',
  danger: 'var(--status-danger-fg)',
  success: 'var(--status-success-fg)',
};

const weightMap: Record<TextWeight, string> = {
  regular: 'var(--font-regular)',
  medium: 'var(--font-medium)',
  semibold: 'var(--font-semibold)',
  bold: 'var(--font-bold)',
};

export const Text = forwardRef<HTMLElement, TextProps>(function Text(
  {
    as = 'span',
    variant = 'body',
    tone,
    weight,
    truncate = false,
    style,
    ...rest
  },
  ref
) {
  const mergedStyle: React.CSSProperties = {
    ...variantStyles[variant],
    ...(tone ? { color: toneColors[tone] } : {}),
    ...(weight ? { fontWeight: weightMap[weight] } : {}),
    ...(truncate
      ? {
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }
      : {}),
    ...style,
  };

  return <Box ref={ref} as={as} style={mergedStyle} {...rest} />;
});
