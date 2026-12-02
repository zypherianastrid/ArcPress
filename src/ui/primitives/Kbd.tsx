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
      className={className}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '2px 6px',
        borderRadius: 'var(--radius-xs)',
        backgroundColor: 'var(--bg-elevated)',
        color: 'var(--text-muted)',
        lineHeight: 1.2,
      }}
    >
      <Text variant="caption" style={{ fontSize: 'var(--text-xs)' }}>
        {children}
      </Text>
    </Box>
  );
}
