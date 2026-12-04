import React, { useEffect, useId, useRef, useState } from 'react';
import { Box } from '@/ui/primitives/Box';
import { Stack } from '@/ui/primitives/Stack';
import { Text } from '@/ui/primitives/Text';
import { Icon } from '@/ui/primitives/Icon';
import { usePresence } from '@/motion/useMotion';
import './Choices.css';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

export interface SelectProps<T extends string> {
  label?: string;
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
  'data-testid'?: string;
}

export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
  className,
  'data-testid': testId,
}: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [focusedIdx, setFocusedIdx] = useState(() =>
    Math.max(0, options.findIndex((o) => o.value === value))
  );
  const rootRef = useRef<HTMLElement | null>(null);
  const labelId = useId();
  const listId = useId();
  const { isPresent, phase, onAnimationEnd } = usePresence(open, 240);

  const selected = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onOutside = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [open]);

  const commitIdx = (idx: number) => {
    const opt = options[idx];
    if (opt) {
      onChange(opt.value);
      setOpen(false);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (disabled) return;
    if (!open) {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
        event.preventDefault();
        setFocusedIdx(Math.max(0, options.findIndex((o) => o.value === value)));
        setOpen(true);
      }
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setFocusedIdx((i) => (i + 1) % options.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setFocusedIdx((i) => (i - 1 + options.length) % options.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setFocusedIdx(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setFocusedIdx(options.length - 1);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      commitIdx(focusedIdx);
    }
  };

  return (
    <Box ref={rootRef} className={`ap-select-root ${className ?? ''}`}>
      {label ? (
        <Text id={labelId} variant="caption" tone="muted" style={{ display: 'block', marginBottom: '6px' }}>
          {label}
        </Text>
      ) : null}
      <Box
        role="combobox"
        tabIndex={disabled ? -1 : 0}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listId}
        aria-labelledby={label ? labelId : undefined}
        aria-label={label ? undefined : selected?.label}
        aria-disabled={disabled ? 'true' : undefined}
        data-testid={testId}
        className="ap-select-trigger"
        onClick={() => {
          if (!disabled) setOpen((o) => !o);
        }}
        onKeyDown={handleKeyDown}
      >
        <Text truncate>{selected?.label ?? ''}</Text>
        <Icon name="chevron-down" size={16} className="ap-select-chevron" />
      </Box>

      {isPresent ? (
        <Box
          id={listId}
          role="listbox"
          data-phase={phase}
          className="ap-select-menu"
          onAnimationEnd={onAnimationEnd}
        >
          {options.map((opt, idx) => (
            <Box
              key={opt.value}
              role="option"
              aria-selected={opt.value === value}
              data-focused={focusedIdx === idx ? 'true' : 'false'}
              data-testid={testId ? `${testId}-option-${opt.value}` : undefined}
              className="ap-select-option"
              onMouseEnter={() => setFocusedIdx(idx)}
              onClick={() => commitIdx(idx)}
            >
              <Text>{opt.label}</Text>
              {opt.value === value ? <Icon name="check" size={14} /> : null}
            </Box>
          ))}
        </Box>
      ) : null}
    </Box>
  );
}

export interface SliderProps {
  label?: string;
  valueLabel?: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  'data-testid'?: string;
}

export function Slider({
  label,
  valueLabel,
  value,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  disabled = false,
  'data-testid': testId,
}: SliderProps) {
  const trackRef = useRef<HTMLElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const ratio = max > min ? (value - min) / (max - min) : 0;
  const clampedRatio = Math.min(1, Math.max(0, ratio));

  const updateFromClientXRef = useRef<(clientX: number) => void>(() => {});
  updateFromClientXRef.current = (clientX: number) => {
    const track = trackRef.current;
    if (!track || disabled) return;
    const rect = track.getBoundingClientRect();
    const rawRatio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
    const stepped = Math.round((min + rawRatio * (max - min)) / step) * step;
    onChange(Math.min(max, Math.max(min, stepped)));
  };
  const updateFromClientX = (clientX: number) => updateFromClientXRef.current(clientX);

  // [OPTIMASI-08] Add explicit [dragging] dependency array to prevent re-binding listeners every render
  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => updateFromClientXRef.current(e.clientX);
    const onUp = () => setDragging(false);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragging]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (disabled) return;
    const bigStep = step * 5;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onChange(Math.min(max, value + step));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onChange(Math.max(min, value - step));
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      onChange(Math.min(max, value + bigStep));
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      onChange(Math.max(min, value - bigStep));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(min);
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(max);
    }
  };

  return (
    <Stack gap="4px">
      {label || valueLabel ? (
        <Stack direction="row" justify="space-between" align="center">
          <Text>{label}</Text>
          <Text tone="muted">{valueLabel ?? String(value)}</Text>
        </Stack>
      ) : null}
      <Box
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label ?? 'Slider'}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={valueLabel}
        aria-disabled={disabled ? 'true' : undefined}
        data-testid={testId}
        data-dragging={dragging ? 'true' : 'false'}
        className="ap-slider-track"
        onMouseDown={(e) => {
          if (disabled) return;
          setDragging(true);
          updateFromClientX(e.clientX);
        }}
        onKeyDown={handleKeyDown}
      >
        <Box className="ap-slider-rail" aria-hidden="true">
          <Box
            className="ap-slider-fill"
            style={{ transform: `scaleX(${clampedRatio})` }}
          />
        </Box>
        <Box
          className="ap-slider-thumb"
          style={{ left: `${clampedRatio * 100}%` }}
          aria-hidden="true"
        />
      </Box>
    </Stack>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  testId?: string;
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
  'data-testid'?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel = 'Pilihan segmen',
  className,
  'data-testid': testId,
}: SegmentedControlProps<T>) {
  const itemRefs = useRef<Array<HTMLElement | null>>([]);

  const handleKeyDown = (idx: number, e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = (idx + 1) % options.length;
      const opt = options[next];
      if (opt) onChange(opt.value);
      itemRefs.current[next]?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = (idx - 1 + options.length) % options.length;
      const opt = options[prev];
      if (opt) onChange(opt.value);
      itemRefs.current[prev]?.focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const opt = options[idx];
      if (opt) onChange(opt.value);
    } else if (e.key === ' ') {
      e.preventDefault();
    }
  };

  return (
    <Box
      role="tablist"
      aria-label={ariaLabel}
      className={className ? `ap-segmented ${className}` : 'ap-segmented'}
      data-testid={testId}
    >
      {options.map((opt, idx) => {
        const selected = opt.value === value;
        return (
          <Box
            key={opt.value}
            ref={(el) => {
              itemRefs.current[idx] = el;
            }}
            role="tab"
            tabIndex={0}
            aria-selected={selected}
            data-testid={opt.testId ?? (testId ? `${testId}-${opt.value}` : undefined)}
            className="ap-segmented-item"
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => handleKeyDown(idx, e)}
            onKeyUp={(e) => {
              if (e.key === ' ') {
                e.preventDefault();
                onChange(opt.value);
              }
            }}
          >
            <Text style={{ color: 'inherit', fontWeight: 'inherit' }}>{opt.label}</Text>
          </Box>
        );
      })}
    </Box>
  );
}

export interface TabItem<T extends string> {
  value: T;
  label: string;
  content: React.ReactNode;
}

export interface TabsProps<T extends string> {
  items: TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  'data-testid'?: string;
}

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel = 'Tab navigasi',
  'data-testid': testId,
}: TabsProps<T>) {
  const tabRefs = useRef<Array<HTMLElement | null>>([]);
  const active = items.find((i) => i.value === value) ?? items[0];

  const handleKeyDown = (idx: number, e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = (idx + 1) % items.length;
      const item = items[next];
      if (item) onChange(item.value);
      tabRefs.current[next]?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = (idx - 1 + items.length) % items.length;
      const item = items[prev];
      if (item) onChange(item.value);
      tabRefs.current[prev]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      const item = items[0];
      if (item) onChange(item.value);
      tabRefs.current[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      const item = items[items.length - 1];
      if (item) onChange(item.value);
      tabRefs.current[items.length - 1]?.focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const item = items[idx];
      if (item) onChange(item.value);
    } else if (e.key === ' ') {
      e.preventDefault();
    }
  };

  return (
    <Box data-testid={testId}>
      <Box role="tablist" aria-label={ariaLabel} className="ap-tabs-list">
        {items.map((item, idx) => {
          const selected = item.value === value;
          return (
            <Box
              key={item.value}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              role="tab"
              tabIndex={0}
              aria-selected={selected}
              data-testid={testId ? `${testId}-${item.value}` : undefined}
              className="ap-tab-item"
              onClick={() => onChange(item.value)}
              onKeyDown={(e) => handleKeyDown(idx, e)}
              onKeyUp={(e) => {
                if (e.key === ' ') {
                  e.preventDefault();
                  onChange(item.value);
                }
              }}
            >
              <Text style={{ color: 'inherit', fontWeight: 'inherit' }}>{item.label}</Text>
            </Box>
          );
        })}
      </Box>
      {active ? (
        <Box key={active.value} role="tabpanel" className="ap-tab-panel">
          {active.content}
        </Box>
      ) : null}
    </Box>
  );
}
