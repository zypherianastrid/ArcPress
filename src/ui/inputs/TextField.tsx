import React, { useEffect, useId, useRef } from 'react';
import { Box } from '@/ui/primitives/Box';
import { Text } from '@/ui/primitives/Text';
import './Inputs.css';

export interface EditableSurfaceProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
  masked?: boolean;
  role?: 'textbox' | 'searchbox' | 'spinbutton';
  ariaLabel?: string;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  ariaInvalid?: boolean;
  ariaValueNow?: number;
  ariaValueMin?: number;
  ariaValueMax?: number;
  onKeyDown?: (event: React.KeyboardEvent<HTMLElement>) => void;
  onSubmit?: () => void;
  style?: React.CSSProperties;
  testId?: string;
}

/**
 * Shared single-line contentEditable surface that replaces native <input> cleanly
 * while preserving accessibility roles, keyboard navigation, and controlled state.
 */
export function EditableSurface({
  value,
  onChange,
  placeholder,
  disabled = false,
  readOnly = false,
  masked = false,
  role = 'textbox',
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  ariaInvalid,
  ariaValueNow,
  ariaValueMin,
  ariaValueMax,
  onKeyDown,
  onSubmit,
  style,
  testId,
}: EditableSurfaceProps) {
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.textContent !== value) {
      el.textContent = value;
    }
  }, [value]);

  const syncValue = () => {
    const el = ref.current;
    if (!el) return;
    const raw = (el.textContent ?? '').replace(/[\r\n]+/g, '');
    if (el.textContent !== raw) {
      el.textContent = raw;
    }
    if (raw !== value) {
      onChange(raw);
    }
  };

  return (
    <Box className="ap-editable-wrap">
      {value.length === 0 && placeholder ? (
        <Text className="ap-editable-placeholder" aria-hidden="true">
          {placeholder}
        </Text>
      ) : null}
      <Box
        ref={ref}
        role={role}
        tabIndex={disabled ? -1 : 0}
        aria-multiline="false"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid ? 'true' : undefined}
        aria-disabled={disabled ? 'true' : undefined}
        aria-readonly={readOnly ? 'true' : undefined}
        aria-valuenow={ariaValueNow}
        aria-valuemin={ariaValueMin}
        aria-valuemax={ariaValueMax}
        data-testid={testId}
        data-masked={masked ? 'true' : 'false'}
        contentEditable={!disabled && !readOnly}
        suppressContentEditableWarning
        spellCheck={false}
        className="ap-editable"
        style={style}
        onInput={syncValue}
        onPaste={(e) => {
          if (disabled || readOnly) {
            e.preventDefault();
            return;
          }
          e.preventDefault();
          const text = e.clipboardData.getData('text/plain').replace(/[\r\n]+/g, ' ');
          const sel = window.getSelection();
          if (sel && sel.rangeCount > 0) {
            const range = sel.getRangeAt(0);
            range.deleteContents();
            const node = document.createTextNode(text);
            range.insertNode(node);
            range.setStartAfter(node);
            range.collapse(true);
            sel.removeAllRanges();
            sel.addRange(range);
          } else if (ref.current) {
            ref.current.textContent = `${ref.current.textContent ?? ''}${text}`;
          }
          syncValue();
        }}
        onCopy={(e) => {
          if (masked) e.preventDefault();
        }}
        onCut={(e) => {
          if (masked) e.preventDefault();
        }}
        onKeyDown={(e) => {
          onKeyDown?.(e);
          if (e.defaultPrevented) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            onSubmit?.();
          }
        }}
      />
    </Box>
  );
}

export interface TextFieldProps {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
  error?: string;
  disabled?: boolean;
  readOnly?: boolean;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  onSubmit?: () => void;
  className?: string;
  'data-testid'?: string;
}

export function TextField({
  label,
  value,
  onChange,
  placeholder,
  hint,
  error,
  disabled = false,
  readOnly = false,
  leading,
  trailing,
  onSubmit,
  className,
  'data-testid': testId,
}: TextFieldProps) {
  const labelId = useId();
  const descId = useId();
  const hasDesc = Boolean(error || hint);

  return (
    <Box className={`ap-field-wrapper ${className ?? ''}`}>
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
        {leading}
        <EditableSurface
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          disabled={disabled}
          readOnly={readOnly}
          ariaLabel={label ? undefined : placeholder}
          ariaLabelledBy={label ? labelId : undefined}
          ariaDescribedBy={hasDesc ? descId : undefined}
          ariaInvalid={Boolean(error)}
          onSubmit={onSubmit}
          testId={testId}
        />
        {trailing}
      </Box>
      {error ? (
        <Text id={descId} variant="caption" tone="danger" role="alert">
          {error}
        </Text>
      ) : hint ? (
        <Text id={descId} variant="caption" tone="muted">
          {hint}
        </Text>
      ) : null}
    </Box>
  );
}
