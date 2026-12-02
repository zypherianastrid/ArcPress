import React, { useEffect, useId, useState } from 'react';
import { create } from 'zustand';
import { Box } from '@/ui/primitives/Box';
import { Stack } from '@/ui/primitives/Stack';
import { Text } from '@/ui/primitives/Text';
import { Icon, type IconName } from '@/ui/primitives/Icon';
import { IconButton } from '@/ui/inputs/Button';
import { usePresence } from '@/motion/useMotion';
import './Feedback.css';

export interface TooltipProps {
  content: string;
  placement?: 'top' | 'bottom';
  children: React.ReactElement;
}

export function Tooltip({ content, placement = 'top', children }: TooltipProps) {
  const [open, setOpen] = useState(false);
  const tooltipId = useId();
  const { isPresent, phase, onAnimationEnd } = usePresence(open, 120);

  return (
    <Box
      className="ap-tooltip-wrapper"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      aria-describedby={open ? tooltipId : undefined}
    >
      {children}
      {isPresent ? (
        <Box
          id={tooltipId}
          role="tooltip"
          data-placement={placement}
          data-phase={phase}
          className="ap-tooltip-bubble"
          onAnimationEnd={onAnimationEnd}
        >
          {content}
        </Box>
      ) : null}
    </Box>
  );
}

export type ToastTone = 'info' | 'success' | 'warning' | 'danger';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
  durationMs: number;
}

interface ToastStore {
  toasts: ToastItem[];
  push: (toast: Omit<ToastItem, 'id' | 'durationMs'> & { durationMs?: number }) => string;
  dismiss: (id: string) => void;
}

export const useToastStore = create<ToastStore>((set) => ({
  toasts: [],
  push: (item) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const next: ToastItem = {
      id,
      title: item.title,
      description: item.description,
      tone: item.tone,
      durationMs: item.durationMs ?? 4000,
    };
    set((s) => ({ toasts: [...s.toasts.slice(-4), next] }));
    return id;
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

const toastIconMap: Record<ToastTone, IconName> = {
  info: 'info',
  success: 'check',
  warning: 'warning',
  danger: 'error',
};

const toastColorMap: Record<ToastTone, { fg: string; bg: string }> = {
  info: { fg: 'var(--status-running-fg)', bg: 'var(--status-running-bg)' },
  success: { fg: 'var(--status-success-fg)', bg: 'var(--status-success-bg)' },
  warning: { fg: 'var(--status-paused-fg)', bg: 'var(--status-paused-bg)' },
  danger: { fg: 'var(--status-danger-fg)', bg: 'var(--status-danger-bg)' },
};

export interface ToastProps {
  toast: ToastItem;
  onRemove: (id: string) => void;
}

export function Toast({ toast, onRemove }: ToastProps) {
  const [open, setOpen] = useState(true);
  const [hovered, setHovered] = useState(false);
  const { isPresent, phase, onAnimationEnd } = usePresence(open, 150);

  useEffect(() => {
    if (!open || hovered || toast.durationMs <= 0) return;
    const id = window.setTimeout(() => setOpen(false), toast.durationMs);
    return () => window.clearTimeout(id);
  }, [open, hovered, toast.durationMs]);

  useEffect(() => {
    if (!isPresent && !open) {
      onRemove(toast.id);
    }
  }, [isPresent, open, onRemove, toast.id]);

  if (!isPresent) return null;

  const colors = toastColorMap[toast.tone];

  return (
    <Box
      role={toast.tone === 'danger' ? 'alert' : 'status'}
      data-testid={`toast-${toast.id}`}
      data-phase={phase}
      className="ap-toast-card"
      onAnimationEnd={onAnimationEnd}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <Box
        style={{
          width: '32px',
          height: '32px',
          borderRadius: 'var(--radius-md)',
          backgroundColor: colors.bg,
          color: colors.fg,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flex: 'none',
        }}
      >
        <Icon name={toastIconMap[toast.tone]} size={16} />
      </Box>
      <Stack gap="2px" flex={1} style={{ minWidth: 0 }}>
        <Text weight="semibold" truncate>
          {toast.title}
        </Text>
        {toast.description ? (
          <Text variant="caption" tone="muted" truncate>
            {toast.description}
          </Text>
        ) : null}
      </Stack>
      <IconButton
        icon="close"
        label="Tutup notifikasi"
        size="sm"
        onClick={() => setOpen(false)}
      />
    </Box>
  );
}

export function ToastViewport() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  return (
    <Box className="ap-toast-viewport" aria-live="polite" data-testid="toast-viewport">
      {toasts.map((t) => (
        <Toast key={t.id} toast={t} onRemove={dismiss} />
      ))}
    </Box>
  );
}
