import React, { useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Box } from '@/ui/primitives/Box';
import { Stack } from '@/ui/primitives/Stack';
import { Text } from '@/ui/primitives/Text';
import { IconButton } from '@/ui/inputs/Button';
import { usePresence } from '@/motion/useMotion';
import { useModalFocusTrap } from './focusTrap';
import './Overlay.css';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: number;
  closeOnBackdrop?: boolean;
  'data-testid'?: string;
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  maxWidth = 480,
  closeOnBackdrop = true,
  'data-testid': testId,
}: ModalProps) {
  const { isPresent, phase, onAnimationEnd } = usePresence(open, 200);
  const panelRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descId = useId();

  useModalFocusTrap(open, panelRef, onClose);

  if (!isPresent || typeof document === 'undefined') return null;

  return createPortal(
    <Box
      className="ap-overlay-backdrop"
      data-phase={phase}
      data-testid={testId ? `${testId}-backdrop` : undefined}
      onMouseDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <Box
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        data-phase={phase}
        data-testid={testId}
        className="ap-modal-panel"
        style={{ maxWidth }}
        onAnimationEnd={onAnimationEnd}
      >
        <Stack direction="row" align="center" justify="space-between" gap="12px">
          <Stack gap="4px">
            <Text as="h2" id={titleId} variant="h2">
              {title}
            </Text>
            {description ? (
              <Text id={descId} tone="muted">
                {description}
              </Text>
            ) : null}
          </Stack>
          <IconButton icon="close" label="Tutup dialog" size="sm" onClick={onClose} />
        </Stack>

        <Box>{children}</Box>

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
