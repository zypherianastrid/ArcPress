import React, { useState } from 'react';
import { Box } from '@/ui/primitives/Box';
import { Stack } from '@/ui/primitives/Stack';
import { Text } from '@/ui/primitives/Text';
import { Icon } from '@/ui/primitives/Icon';
import './DropZone.css';

export interface DropZoneProps {
  label: string;
  actionLabel?: string;
  hint?: string;
  disabled?: boolean;
  onActivate?: () => void;
  onFilesDropped?: (files: File[]) => void;
  className?: string;
  'data-testid'?: string;
}

export function DropZone({
  label,
  actionLabel,
  hint,
  disabled = false,
  onActivate,
  onFilesDropped,
  className,
  'data-testid': testId,
}: DropZoneProps) {
  const [dragOver, setDragOver] = useState(false);

  const handleDragOver = (event: React.DragEvent<HTMLElement>) => {
    if (disabled) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    if (!dragOver) setDragOver(true);
  };

  const handleDragLeave = (event: React.DragEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDragOver(false);
  };

  const handleDrop = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragOver(false);
    if (disabled) return;
    const dropped = Array.from(event.dataTransfer.files);
    if (dropped.length > 0 && onFilesDropped) {
      onFilesDropped(dropped);
    }
  };

  return (
    <Box
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled ? 'true' : undefined}
      data-testid={testId}
      data-drag-over={dragOver ? 'true' : 'false'}
      data-disabled={disabled ? 'true' : 'false'}
      className={`ap-dropzone ${className ?? ''}`}
      onClick={() => {
        if (!disabled) onActivate?.();
      }}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          onActivate?.();
        } else if (e.key === ' ') {
          e.preventDefault();
        }
      }}
      onKeyUp={(e) => {
        if (disabled) return;
        if (e.key === ' ') {
          e.preventDefault();
          onActivate?.();
        }
      }}
      onDragEnter={handleDragOver}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <Icon name="upload" size={18} />
      <Stack direction="row" align="center" gap="8px" wrap="wrap">
        <Text tone={dragOver ? 'primary' : 'muted'}>{label}</Text>
        {hint ? (
          <Text variant="caption" tone="muted">
            {hint}
          </Text>
        ) : null}
        {actionLabel ? (
          <Box
            as="span"
            style={{
              height: '32px',
              padding: '0 12px',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
              boxShadow: 'var(--inset-specular)',
              color: 'var(--text-primary)',
              fontWeight: 'var(--font-medium)',
              display: 'inline-flex',
              alignItems: 'center',
            }}
          >
            {actionLabel}
          </Box>
        ) : null}
      </Stack>
    </Box>
  );
}
