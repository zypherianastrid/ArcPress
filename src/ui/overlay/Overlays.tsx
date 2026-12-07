import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Box } from '@/ui/primitives/Box';
import { Stack } from '@/ui/primitives/Stack';
import { Text } from '@/ui/primitives/Text';
import { Divider } from '@/ui/primitives/LayoutPrimitives';
import { ScrollArea } from '@/ui/primitives/ScrollArea';
import { Button, IconButton } from '@/ui/inputs/Button';
import { usePresence } from '@/motion/useMotion';
import { useModalFocusTrap } from './focusTrap';
import { Modal } from './Modal';
import './Overlay.css';

/* ---------------- Drawer ---------------- */

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  side?: 'right' | 'left';
  children: React.ReactNode;
  footer?: React.ReactNode;
  'data-testid'?: string;
}

export function Drawer({
  open,
  onClose,
  title,
  side = 'right',
  children,
  footer,
  'data-testid': testId,
}: DrawerProps) {
  const { isPresent, phase, onAnimationEnd } = usePresence(open, 240);
  const panelRef = useRef<HTMLElement | null>(null);
  const titleId = useId();

  useModalFocusTrap(open, panelRef, onClose);

  if (!isPresent || typeof document === 'undefined') return null;

  return createPortal(
    <Box
      className="ap-drawer-backdrop"
      data-side={side}
      data-phase={phase}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <Box
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-side={side}
        data-phase={phase}
        data-testid={testId}
        className="ap-drawer-panel"
        onAnimationEnd={onAnimationEnd}
      >
        <Stack direction="row" align="center" justify="space-between" gap="12px">
          <Text as="h2" id={titleId} variant="h2">
            {title}
          </Text>
          <IconButton icon="close" label="Tutup panel" size="sm" onClick={onClose} />
        </Stack>
        <ScrollArea style={{ flex: 1 }}>{children}</ScrollArea>
        {footer ? (
          <Stack direction="row" justify="flex-end" gap="8px">
            {footer}
          </Stack>
        ) : null}
      </Box>
    </Box>,
    document.body
  );
}

/* ---------------- ConfirmDialog ---------------- */

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  'data-testid'?: string;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Lanjutkan',
  cancelLabel = 'Batal',
  destructive = false,
  'data-testid': testId,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      maxWidth={420}
      data-testid={testId}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} data-testid={testId ? `${testId}-cancel` : undefined}>
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? 'danger' : 'primary'}
            onClick={() => {
              onConfirm();
              onClose();
            }}
            data-testid={testId ? `${testId}-confirm` : undefined}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <Box />
    </Modal>
  );
}

/* ---------------- ContextMenu ---------------- */

export interface ContextMenuItem {
  id: string;
  label: string;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  onSelect: () => void;
}

export interface ContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
  'data-testid'?: string;
}

export function ContextMenu({
  open,
  x,
  y,
  items,
  onClose,
  'data-testid': testId,
}: ContextMenuProps) {
  const { isPresent, phase, onAnimationEnd } = usePresence(open, 200);
  const [focusedIdx, setFocusedIdx] = useState(0);
  const menuRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setFocusedIdx(0);
    const timer = window.setTimeout(() => menuRef.current?.focus(), 0);
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('mousedown', onOutside);
    };
  }, [open, onClose]);

  if (!isPresent || typeof document === 'undefined') return null;

  const clampedX = Math.min(x, Math.max(12, window.innerWidth - 236));
  const clampedY = Math.min(y, Math.max(12, window.innerHeight - items.length * 38 - 20));

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setFocusedIdx((i) => (i + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setFocusedIdx((i) => (i - 1 + items.length) % items.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setFocusedIdx(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setFocusedIdx(items.length - 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const item = items[focusedIdx];
      if (item && !item.disabled) {
        item.onSelect();
        onClose();
      }
    }
  };

  return createPortal(
    <Box
      ref={menuRef}
      role="menu"
      tabIndex={-1}
      data-phase={phase}
      data-testid={testId}
      className="ap-context-menu"
      style={{ left: `${clampedX}px`, top: `${clampedY}px` }}
      onAnimationEnd={onAnimationEnd}
      onKeyDown={handleKeyDown}
    >
      {items.map((item, idx) => (
        <React.Fragment key={item.id}>
          {item.dividerBefore ? <Divider style={{ margin: '4px 0' }} /> : null}
          <Box
            role="menuitem"
            aria-disabled={item.disabled ? 'true' : undefined}
            data-danger={item.danger ? 'true' : 'false'}
            data-focused={focusedIdx === idx ? 'true' : 'false'}
            data-testid={testId ? `${testId}-${item.id}` : undefined}
            className="ap-context-item"
            onMouseEnter={() => setFocusedIdx(idx)}
            onClick={() => {
              if (item.disabled) return;
              item.onSelect();
              onClose();
            }}
          >
            <Text style={{ color: 'inherit' }}>{item.label}</Text>
            {item.shortcut ? (
              <Text variant="caption" tone={item.danger ? 'danger' : 'muted'}>
                {item.shortcut}
              </Text>
            ) : null}
          </Box>
        </React.Fragment>
      ))}
    </Box>,
    document.body
  );
}

/* ---------------- Popover ---------------- */

export interface PopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: React.ReactElement;
  content: React.ReactNode;
  'data-testid'?: string;
}

export function Popover({
  open,
  onOpenChange,
  trigger,
  content,
  'data-testid': testId,
}: PopoverProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const { isPresent, phase, onAnimationEnd } = usePresence(open, 240);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        onOpenChange(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [open, onOpenChange]);

  return (
    <Box ref={rootRef} className="ap-popover-anchor">
      {trigger}
      {isPresent ? (
        <Box
          role="dialog"
          data-phase={phase}
          data-testid={testId}
          className="ap-popover-panel"
          onAnimationEnd={onAnimationEnd}
        >
          {content}
        </Box>
      ) : null}
    </Box>
  );
}
