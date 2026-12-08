import React from 'react';
import { Box } from './Box';
import { Text } from './Text';

export interface KbdProps {
  children: React.ReactNode;
  className?: string;
}

export function Kbd({ children, className }: KbdProps) {
  return (
    <Box
      as="span"
      className={`ap-kbd ${className ?? ''}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '2px 6px',
        borderRadius: 'var(--radius-xs)',
        backgroundColor: 'var(--bg-dim)',
        border: '1px solid var(--border-subtle)',
        color: 'var(--text-muted)',
        lineHeight: 1.2,
      }}
    >
      <Text variant="mono" style={{ fontSize: '12px', color: 'inherit' }}>
        {children}
      </Text>
    </Box>
  );
}
