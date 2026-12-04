import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box, type BoxProps } from './Box';
import './ScrollArea.css';

export interface ScrollAreaProps extends BoxProps {
  maxHeight?: string | number;
  viewportRef?: React.MutableRefObject<HTMLElement | null>;
  onScrollViewport?: (scrollTop: number, scrollLeft: number) => void;
  containerRole?: React.AriaRole;
  viewportRole?: React.AriaRole;
}

export function ScrollArea({
  children,
  maxHeight,
  className,
  style,
  viewportRef: externalRef,
  onScrollViewport,
  containerRole,
  viewportRole,
  ...rest
}: ScrollAreaProps) {
  const internalRef = useRef<HTMLElement | null>(null);
  const resolvedRef = externalRef ?? internalRef;
  const trackRef = useRef<HTMLElement | null>(null);

  const [thumbHeight, setThumbHeight] = useState(0);
  const [thumbTop, setThumbTop] = useState(0);
  const [hasOverflow, setHasOverflow] = useState(false);
  const [isScrolling, setIsScrolling] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const scrollTimerRef = useRef<number | null>(null);
  const dragStartYRef = useRef(0);
  const dragStartScrollTopRef = useRef(0);

  const updateMetrics = useCallback(() => {
    const vp = resolvedRef.current;
    if (!vp) return;
    const { scrollHeight, clientHeight, scrollTop } = vp;
    if (scrollHeight <= clientHeight + 1) {
      setHasOverflow(false);
      setThumbHeight(0);
      setThumbTop(0);
      return;
    }
    setHasOverflow(true);
    const trackH = Math.max(24, clientHeight - 8);
    const calculatedH = Math.max(24, Math.round((clientHeight / scrollHeight) * trackH));
    const maxScroll = scrollHeight - clientHeight;
    const maxThumbTop = trackH - calculatedH;
    const top = maxScroll > 0 ? (scrollTop / maxScroll) * maxThumbTop : 0;
    setThumbHeight(calculatedH);
    setThumbTop(top);
  }, [resolvedRef]);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    updateMetrics();
    const vp = resolvedRef.current;
    if (!vp || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => updateMetrics());
    ro.observe(vp);
    if (vp.firstElementChild) {
      ro.observe(vp.firstElementChild);
    }
    return () => ro.disconnect();
  }, [resolvedRef, updateMetrics, children]);

  const handleScroll = useCallback(() => {
    updateMetrics();
    const vp = resolvedRef.current;
    if (vp && onScrollViewport) {
      onScrollViewport(vp.scrollTop, vp.scrollLeft);
    }
    setIsScrolling(true);
    if (scrollTimerRef.current !== null) {
      window.clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = window.setTimeout(() => {
      setIsScrolling(false);
    }, 700);
  }, [onScrollViewport, resolvedRef, updateMetrics]);

  useEffect(() => {
    if (!isDragging) return;
    const onMouseMove = (event: MouseEvent) => {
      const vp = resolvedRef.current;
      const track = trackRef.current;
      if (!vp || !track) return;
      const trackH = Math.max(24, track.clientHeight);
      const maxThumb = Math.max(1, trackH - thumbHeight);
      const deltaY = event.clientY - dragStartYRef.current;
      const maxScroll = vp.scrollHeight - vp.clientHeight;
      vp.scrollTop = dragStartScrollTopRef.current + (deltaY / maxThumb) * maxScroll;
    };
    const onMouseUp = () => setIsDragging(false);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [isDragging, resolvedRef, thumbHeight]);

  const handleTrackMouseDown = (event: React.MouseEvent<HTMLElement>) => {
    const vp = resolvedRef.current;
    const track = trackRef.current;
    if (!vp || !track) return;
    if ((event.target as HTMLElement).dataset.thumb === 'true') return;
    const rect = track.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    vp.scrollTop = ratio * (vp.scrollHeight - vp.clientHeight);
  };

  return (
    <Box
      role={containerRole}
      className={`ap-scrollarea ${className ?? ''}`}
      data-scrolling={isScrolling ? 'true' : 'false'}
      style={{
        ...(maxHeight !== undefined ? { maxHeight } : {}),
        ...style,
      }}
      {...rest}
    >
      <Box
        ref={(el) => {
          resolvedRef.current = el;
        }}
        role={viewportRole}
        className="ap-scrollarea-viewport"
        onScroll={handleScroll}
        tabIndex={hasOverflow ? 0 : undefined}
        aria-label={hasOverflow || !viewportRole ? (rest['aria-label'] ?? 'Area gulir') : undefined}
      >
        {children}
      </Box>

      {hasOverflow ? (
        <Box
          ref={(el) => {
            trackRef.current = el;
          }}
          className="ap-scrollbar-track"
          data-dragging={isDragging ? 'true' : 'false'}
          aria-hidden="true"
          onMouseDown={handleTrackMouseDown}
        >
          <Box
            data-thumb="true"
            className="ap-scrollbar-thumb"
            style={{
              height: `${thumbHeight}px`,
              transform: `translateY(${thumbTop}px)`,
            }}
            onMouseDown={(e) => {
              e.stopPropagation();
              dragStartYRef.current = e.clientY;
              dragStartScrollTopRef.current = resolvedRef.current?.scrollTop ?? 0;
              setIsDragging(true);
            }}
          />
        </Box>
      ) : null}
    </Box>
  );
}
