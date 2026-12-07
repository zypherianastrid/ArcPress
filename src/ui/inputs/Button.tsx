import React, { forwardRef } from 'react';
import { Box } from '@/ui/primitives/Box';
import { Text } from '@/ui/primitives/Text';
import { Icon, type IconName } from '@/ui/primitives/Icon';
import { Kbd } from '@/ui/primitives/Kbd';
import './Button.css';

export type ButtonVariant = 'secondary' | 'primary' | 'ghost' | 'danger';
export type ButtonSize = 'lg' | 'md' | 'sm';

export interface ButtonProps {
  children: React.ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  shortcut?: string;
  active?: boolean;
  disabled?: boolean;
  loading?: boolean;
  onClick?: () => void;
  className?: string;
  style?: React.CSSProperties;
  'aria-label'?: string;
  'data-testid'?: string;
}

export const Button = forwardRef<HTMLElement, ButtonProps>(function Button(
  {
    children,
    variant = 'secondary',
    size = 'md',
    icon,
    shortcut,
    active = false,
    disabled = false,
    loading = false,
    onClick,
    className,
    style,
    'aria-label': ariaLabel,
    'data-testid': testId,
  },
  ref
) {
  const isDisabled = disabled || loading;

  const activate = () => {
    if (!isDisabled) onClick?.();
  };

  return (
    <Box
      ref={ref}
      role="button"
      tabIndex={isDisabled ? -1 : 0}
      aria-disabled={isDisabled ? 'true' : undefined}
      aria-busy={loading ? 'true' : undefined}
      aria-label={ariaLabel}
      data-testid={testId}
      data-variant={variant}
      data-size={size}
      data-active={active ? 'true' : undefined}
      className={`ap-btn ${className ?? ''}`}
      style={style}
      onClick={activate}
      onKeyDown={(e) => {
        if (isDisabled) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          activate();
        } else if (e.key === ' ') {
          e.preventDefault();
        }
      }}
      onKeyUp={(e) => {
        if (isDisabled) return;
        if (e.key === ' ') {
          e.preventDefault();
          activate();
        }
      }}
    >
      {loading ? (
        <Icon name="history" size={16} className="ap-spinner-icon" />
      ) : icon ? (
        <Icon name={icon} size={16} />
      ) : null}
      <Text weight="semibold" style={{ color: 'inherit' }}>
        {children}
      </Text>
      {shortcut ? <Kbd>{shortcut}</Kbd> : null}
    </Box>
  );
});

export interface IconButtonProps {
  icon: IconName;
  label: string;
  variant?: 'default' | 'danger';
  size?: 'md' | 'sm';
  disabled?: boolean;
  onClick?: () => void;
  className?: string;
  style?: React.CSSProperties;
  'data-testid'?: string;
}

export const IconButton = forwardRef<HTMLElement, IconButtonProps>(function IconButton(
  {
    icon,
    label,
    variant = 'default',
    size = 'md',
    disabled = false,
    onClick,
    className,
    style,
    'data-testid': testId,
  },
  ref
) {
  const activate = () => {
    if (!disabled) onClick?.();
  };

  return (
    <Box
      ref={ref}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-disabled={disabled ? 'true' : undefined}
      data-testid={testId}
      data-variant={variant}
      data-size={size}
      className={`ap-icon-btn ${className ?? ''}`}
      style={style}
      onClick={activate}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          activate();
        } else if (e.key === ' ') {
          e.preventDefault();
        }
      }}
      onKeyUp={(e) => {
        if (disabled) return;
        if (e.key === ' ') {
          e.preventDefault();
          activate();
        }
      }}
    >
      <Icon name={icon} size={size === 'sm' ? 14 : 16} />
    </Box>
  );
});
