import React, { useId, useState } from 'react';
import { Box } from '@/ui/primitives/Box';
import { Stack } from '@/ui/primitives/Stack';
import { Text } from '@/ui/primitives/Text';
import { Icon } from '@/ui/primitives/Icon';
import { IconButton } from './Button';
import { EditableSurface } from './TextField';
import './Inputs.css';

export interface NumberFieldProps {
  label?: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  disabled?: boolean;
  'data-testid'?: string;
}

export function NumberField({
  label,
  value,
  onChange,
  min = 0,
  max = 9999,
  step = 1,
  suffix,
  disabled = false,
  'data-testid': testId,
}: NumberFieldProps) {
  const labelId = useId();
  const clamp = (n: number) => Math.min(max, Math.max(min, n));

  const handleTextChange = (raw: string) => {
    const cleaned = raw.replace(/[^\d-]/g, '');
    if (cleaned === '' || cleaned === '-') return;
    const parsed = Number.parseInt(cleaned, 10);
    if (!Number.isNaN(parsed)) {
      onChange(clamp(parsed));
    }
  };

  return (
    <Box className="ap-field-wrapper">
      {label ? (
        <Text id={labelId} variant="caption" tone="muted">
          {label}
        </Text>
      ) : null}
      <Box className="ap-field-box" data-disabled={disabled ? 'true' : 'false'}>
        <EditableSurface
          value={String(value)}
          onChange={handleTextChange}
          disabled={disabled}
          style={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' }}
          role="spinbutton"
          ariaLabel={label ? undefined : 'Number'}
          ariaLabelledBy={label ? labelId : undefined}
          ariaValueNow={value}
          ariaValueMin={min}
          ariaValueMax={max}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              onChange(clamp(value + step));
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              onChange(clamp(value - step));
            } else if (e.key === 'Home') {
              e.preventDefault();
              onChange(min);
            } else if (e.key === 'End') {
              e.preventDefault();
              onChange(max);
            }
          }}
          testId={testId}
        />
        {suffix ? (
          <Text variant="caption" tone="muted">
            {suffix}
          </Text>
        ) : null}
        <Stack direction="row" gap="4px">
          <IconButton
            icon="minus"
            label="Kurangi"
            size="sm"
            disabled={disabled || value <= min}
            data-testid={testId ? `${testId}-dec` : undefined}
            onClick={() => onChange(clamp(value - step))}
          />
          <IconButton
            icon="plus"
            label="Tambah"
            size="sm"
            disabled={disabled || value >= max}
            data-testid={testId ? `${testId}-inc` : undefined}
            onClick={() => onChange(clamp(value + step))}
          />
        </Stack>
      </Box>
    </Box>
  );
}

export interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  onSubmit?: () => void;
  'data-testid'?: string;
}

export function SearchField({
  value,
  onChange,
  placeholder = 'Cari…',
  disabled = false,
  onSubmit,
  'data-testid': testId,
}: SearchFieldProps) {
  return (
    <Box className="ap-field-box" data-disabled={disabled ? 'true' : 'false'}>
      <Icon name="search" size={16} style={{ color: 'var(--text-muted)' }} />
      <EditableSurface
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        disabled={disabled}
        role="searchbox"
        ariaLabel={placeholder}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value.length > 0) {
            e.preventDefault();
            onChange('');
          }
        }}
        onSubmit={onSubmit}
        testId={testId}
      />
      {value.length > 0 ? (
        <IconButton
          icon="close"
          label="Bersihkan pencarian"
          size="sm"
          onClick={() => onChange('')}
        />
      ) : null}
    </Box>
  );
}

export interface PathFieldProps {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  error?: string;
  disabled?: boolean;
  onBrowse?: () => void;
  browseLabel?: string;
  'data-testid'?: string;
}

export function PathField({
  label,
  value,
  onChange,
  placeholder = 'D:\\Arsip\\output.7z',
  error,
  disabled = false,
  onBrowse,
  browseLabel = 'Pilih folder atau file',
  'data-testid': testId,
}: PathFieldProps) {
  const labelId = useId();
  const errorId = useId();

  return (
    <Box className="ap-field-wrapper">
      {label ? (
        <Text id={labelId} variant="caption" tone="muted">
          {label}
        </Text>
      ) : null}
      <Box
        className="ap-field-box"
        data-disabled={disabled ? 'true' : 'false'}
        data-invalid={error ? 'true' : 'false'}
      >
        <EditableSurface
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          disabled={disabled}
          style={{ fontFamily: 'var(--font-mono)' }}
          ariaLabel={label ? undefined : placeholder}
          ariaLabelledBy={label ? labelId : undefined}
          ariaDescribedBy={error ? errorId : undefined}
          ariaInvalid={Boolean(error)}
          testId={testId}
        />
        <IconButton
          icon="folder"
          label={browseLabel}
          size="sm"
          disabled={disabled}
          data-testid={testId ? `${testId}-browse` : undefined}
          onClick={() => onBrowse?.()}
        />
      </Box>
      {error ? (
        <Text id={errorId} variant="caption" tone="danger" role="alert">
          {error}
        </Text>
      ) : null}
    </Box>
  );
}

export interface TagInputProps {
  label?: string;
  tags: string[];
  onChange: (tags: string[]) => void;
  placeholder?: string;
  disabled?: boolean;
  'data-testid'?: string;
}

export function TagInput({
  label,
  tags,
  onChange,
  placeholder = 'Tambah pola lalu tekan Enter…',
  disabled = false,
  'data-testid': testId,
}: TagInputProps) {
  const [draft, setDraft] = useState('');
  const labelId = useId();

  const commitDraft = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    if (!tags.includes(trimmed)) {
      onChange([...tags, trimmed]);
    }
    setDraft('');
  };

  const removeTag = (tag: string) => {
    if (disabled) return;
    onChange(tags.filter((t) => t !== tag));
  };

  return (
    <Box className="ap-field-wrapper">
      {label ? (
        <Text id={labelId} variant="caption" tone="muted">
          {label}
        </Text>
      ) : null}
      <Box className="ap-tag-list" data-testid={testId}>
        {tags.map((tag) => (
          <Box key={tag} className="ap-tag-chip">
            <Text variant="caption">{tag}</Text>
            <Box
              role="button"
              tabIndex={disabled ? -1 : 0}
              aria-label={`Hapus ${tag}`}
              className="ap-tag-remove"
              onClick={() => removeTag(tag)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  removeTag(tag);
                }
              }}
            >
              <Icon name="close" size={12} />
            </Box>
          </Box>
        ))}
        <Box style={{ flex: '1 1 140px', minWidth: '120px' }}>
          <EditableSurface
            value={draft}
            onChange={(next) => {
              if (next.endsWith(',')) {
                const candidate = next.slice(0, -1).trim();
                if (candidate && !tags.includes(candidate)) {
                  onChange([...tags, candidate]);
                }
                setDraft('');
                return;
              }
              setDraft(next);
            }}
            placeholder={tags.length === 0 ? placeholder : ''}
            disabled={disabled}
            ariaLabel={label ?? placeholder}
            ariaLabelledBy={label ? labelId : undefined}
            onKeyDown={(e: React.KeyboardEvent<HTMLElement>) => {
              if (e.key === 'Backspace' && draft.length === 0 && tags.length > 0) {
                e.preventDefault();
                onChange(tags.slice(0, -1));
              }
            }}
            onSubmit={commitDraft}
            testId={testId ? `${testId}-input` : undefined}
          />
        </Box>
      </Box>
    </Box>
  );
}
