import React, { useEffect, useRef, useState } from 'react';
import { Box } from './Box';
import './SplitPane.css';

export interface SplitPaneProps {
  direction?: 'horizontal' | 'vertical';
  primary: React.ReactNode;
  secondary: React.ReactNode;
  defaultSecondarySize?: number;
  minSecondarySize?: number;
  maxSecondarySize?: number;
  secondaryOpen?: boolean;
  className?: string;
}

export function SplitPane({
  direction = 'horizontal',
  primary,
  secondary,
  defaultSecondarySize = 300,
  minSecondarySize = 220,
  maxSecondarySize = 520,
  secondaryOpen = true,
  className,
}: SplitPaneProps) {
  const [secondarySize, setSecondarySize] = useState(defaultSecondarySize);
  const [dragging, setDragging] = useState(false);
  const containerRef = useRef<HTMLElement | null>(null);
  const dragOriginRef = useRef({ pos: 0, startSize: defaultSecondarySize });

  const clampSize = (next: number) => Math.min(maxSecondarySize, Math.max(minSecondarySize, next));

  useEffect(() => {
    if (!dragging) return;
    const onMove = (event: MouseEvent) => {
      const currentPos = direction === 'horizontal' ? event.clientX : event.clientY;
      const delta = dragOriginRef.current.pos - currentPos;
      setSecondarySize(clampSize(dragOriginRef.current.startSize + delta));
    };
    const onUp = () => setDragging(false);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragging, direction, minSecondarySize, maxSecondarySize]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    const step = event.shiftKey ? 32 : 12;
    if (
      (direction === 'horizontal' && event.key === 'ArrowLeft') ||
      (direction === 'vertical' && event.key === 'ArrowUp')
    ) {
      event.preventDefault();
      setSecondarySize((s) => clampSize(s + step));
    } else if (
      (direction === 'horizontal' && event.key === 'ArrowRight') ||
      (direction === 'vertical' && event.key === 'ArrowDown')
    ) {
      event.preventDefault();
      setSecondarySize((s) => clampSize(s - step));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setSecondarySize(minSecondarySize);
    } else if (event.key === 'End') {
      event.preventDefault();
      setSecondarySize(maxSecondarySize);
    }
  };

  return (
    <Box
      ref={containerRef}
      className={`ap-splitpane ${className ?? ''}`}
      data-direction={direction}
    >
      <Box className="ap-splitpane-pane" style={{ flex: 1 }}>
        {primary}
      </Box>

      {secondaryOpen ? (
        <>
          <Box
            role="separator"
            tabIndex={0}
            aria-label="Ubah ukuran panel"
            aria-orientation={direction === 'horizontal' ? 'vertical' : 'horizontal'}
            aria-valuemin={minSecondarySize}
            aria-valuemax={maxSecondarySize}
            aria-valuenow={secondarySize}
            data-dragging={dragging ? 'true' : 'false'}
            className="ap-splitpane-handle"
            onMouseDown={(e) => {
              e.preventDefault();
              dragOriginRef.current = {
                pos: direction === 'horizontal' ? e.clientX : e.clientY,
                startSize: secondarySize,
              };
              setDragging(true);
            }}
            onDoubleClick={() => setSecondarySize(defaultSecondarySize)}
            onKeyDown={handleKeyDown}
          >
            <Box className="ap-splitpane-handle-bar" aria-hidden="true" />
          </Box>
          <Box
            className="ap-splitpane-secondary"
            style={
              direction === 'horizontal'
                ? { width: `${secondarySize}px`, flex: 'none' }
                : { height: `${secondarySize}px`, flex: 'none' }
            }
          >
            {secondary}
          </Box>
        </>
      ) : null}
    </Box>
  );
}
