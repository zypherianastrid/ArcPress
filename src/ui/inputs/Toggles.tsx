import React, { useRef } from 'react';
import { Box } from '@/ui/primitives/Box';
import { Stack } from '@/ui/primitives/Stack';
import { Text } from '@/ui/primitives/Text';
import { Icon, type IconName } from '@/ui/primitives/Icon';
import './Toggles.css';

function bindToggleKeys(disabled: boolean, onToggle: () => void) {
  return {
    onClick: () => {
      if (!disabled) onToggle();
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (disabled) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        onToggle();
      } else if (e.key === ' ') {
        e.preventDefault();
      }
    },
    onKeyUp: (e: React.KeyboardEvent<HTMLElement>) => {
      if (disabled) return;
      if (e.key === ' ') {
        e.preventDefault();
        onToggle();
      }
    },
  };
}

export interface CheckboxProps {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  disabled?: boolean;
  'data-testid'?: string;
}

export function Checkbox({
  checked,
  indeterminate = false,
  onChange,
  label,
  disabled = false,
  'data-testid': testId,
}: CheckboxProps) {
  const isActive = checked || indeterminate;
  return (
    <Box
      role="checkbox"
      tabIndex={disabled ? -1 : 0}
      aria-checked={indeterminate ? 'mixed' : checked}
      aria-disabled={disabled ? 'true' : undefined}
      aria-label={label}
      data-testid={testId}
      className="ap-toggle-row"
      {...bindToggleKeys(disabled, () => onChange(!checked))}
    >
      <Box className="ap-checkbox-box" data-checked={isActive ? 'true' : 'false'}>
        <Icon
          name={indeterminate ? 'minus' : 'check'}
          size={12}
          className="ap-checkbox-mark"
        />
      </Box>
      {label ? <Text>{label}</Text> : null}
    </Box>
  );
}

export interface RadioOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface RadioProps {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onSelect: () => void;
  onKeyNav?: (event: React.KeyboardEvent<HTMLElement>) => void;
  itemRef?: (el: HTMLElement | null) => void;
  'data-testid'?: string;
}

export function Radio({
  checked,
  label,
  disabled = false,
  onSelect,
  onKeyNav,
  itemRef,
  'data-testid': testId,
}: RadioProps) {
  return (
    <Box
      ref={itemRef}
      role="radio"
      tabIndex={disabled ? -1 : 0}
      aria-checked={checked}
      aria-disabled={disabled ? 'true' : undefined}
      data-testid={testId}
      className="ap-toggle-row"
      onClick={() => {
        if (!disabled) onSelect();
      }}
      onKeyDown={(e) => {
        onKeyNav?.(e);
        if (disabled || e.defaultPrevented) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          onSelect();
        } else if (e.key === ' ') {
          e.preventDefault();
        }
      }}
      onKeyUp={(e) => {
        if (disabled) return;
        if (e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
    >
      <Box className="ap-radio-circle" data-checked={checked ? 'true' : 'false'}>
        <Box className="ap-radio-dot" aria-hidden="true" />
      </Box>
      <Text>{label}</Text>
    </Box>
  );
}

export interface RadioGroupProps<T extends string> {
  label?: string;
  value: T;
  options: RadioOption<T>[];
  onChange: (value: T) => void;
  direction?: 'row' | 'column';
  'data-testid'?: string;
}

export function RadioGroup<T extends string>({
  label,
  value,
  options,
  onChange,
  direction = 'row',
  'data-testid': testId,
}: RadioGroupProps<T>) {
  const refs = useRef<Array<HTMLElement | null>>([]);

  const handleKeyNav = (idx: number, event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      event.preventDefault();
      const next = (idx + 1) % options.length;
      const opt = options[next];
      if (opt && !opt.disabled) onChange(opt.value);
      refs.current[next]?.focus();
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const prev = (idx - 1 + options.length) % options.length;
      const opt = options[prev];
      if (opt && !opt.disabled) onChange(opt.value);
      refs.current[prev]?.focus();
    }
  };

  return (
    <Stack gap="8px" role="radiogroup" aria-label={label} data-testid={testId}>
      {label ? (
        <Text variant="caption" tone="muted">
          {label}
        </Text>
      ) : null}
      <Stack direction={direction} gap="14px" wrap="wrap">
        {options.map((opt, idx) => (
          <Radio
            key={opt.value}
            itemRef={(el) => {
              refs.current[idx] = el;
            }}
            checked={opt.value === value}
            label={opt.label}
            disabled={opt.disabled}
            onSelect={() => onChange(opt.value)}
            onKeyNav={(e) => handleKeyNav(idx, e)}
            data-testid={testId ? `${testId}-${opt.value}` : undefined}
          />
        ))}
      </Stack>
    </Stack>
  );
}

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  icon?: IconName;
  disabled?: boolean;
  'data-testid'?: string;
}

export function Switch({
  checked,
  onChange,
  label,
  icon,
  disabled = false,
  'data-testid': testId,
}: SwitchProps) {
  return (
    <Box
      role="switch"
      tabIndex={disabled ? -1 : 0}
      aria-checked={checked}
      aria-disabled={disabled ? 'true' : undefined}
      aria-label={label}
      data-testid={testId}
      className="ap-switch-row"
      {...bindToggleKeys(disabled, () => onChange(!checked))}
    >
      {label ? (
        <Stack direction="row" align="center" gap="8px">
          {icon ? <Icon name={icon} size={15} style={{ color: 'var(--text-muted)' }} /> : null}
          <Text style={{ color: checked ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
            {label}
          </Text>
        </Stack>
      ) : null}
      <Box className="ap-switch-track" data-checked={checked ? 'true' : 'false'}>
        <Box className="ap-switch-thumb" aria-hidden="true" />
      </Box>
    </Box>
  );
}
