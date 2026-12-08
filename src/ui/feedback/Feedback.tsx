import React from 'react';
import { Box } from '@/ui/primitives/Box';
import { Stack } from '@/ui/primitives/Stack';
import { Text } from '@/ui/primitives/Text';
import { Icon, type IconName } from '@/ui/primitives/Icon';
import { IconButton } from '@/ui/inputs/Button';
import './Feedback.css';

export interface ProgressBarProps {
  value: number;
  max?: number;
  tone?: 'accent' | 'warning' | 'success';
  indeterminate?: boolean;
  label?: string;
  'data-testid'?: string;
}

export function ProgressBar({
  value,
  max = 100,
  tone = 'accent',
  indeterminate = false,
  label = 'Progres',
  'data-testid': testId,
}: ProgressBarProps) {
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;

  return (
    <Box
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={indeterminate ? undefined : Math.round(value)}
      data-testid={testId}
      className="ap-progress-track"
    >
      {indeterminate ? (
        <Box className="ap-progress-indeterminate" aria-hidden="true" />
      ) : (
        <Box
          className="ap-progress-fill"
          data-tone={tone}
          style={{ transform: `scaleX(${ratio})` }}
          aria-hidden="true"
        />
      )}
    </Box>
  );
}

export interface CircularProgressProps {
  value: number;
  size?: number;
  strokeWidth?: number;
  label?: string;
  'data-testid'?: string;
}

export function CircularProgress({
  value,
  size = 36,
  strokeWidth = 3.5,
  label = 'Progres',
  'data-testid': testId,
}: CircularProgressProps) {
  const clamped = Math.min(100, Math.max(0, value));
  const r = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * r;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <Box
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      data-testid={testId}
      style={{
        width: size,
        height: size,
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flex: 'none',
      }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--border-default)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: 'stroke-dashoffset var(--duration-base) var(--ease-out)' }}
        />
      </svg>
      <Text
        variant="caption"
        style={{
          position: 'absolute',
          fontSize: '10px',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {Math.round(clamped)}%
      </Text>
    </Box>
  );
}

export type BadgeTone = 'running' | 'paused' | 'waiting' | 'success' | 'danger' | 'neutral';

export interface BadgeProps {
  children: React.ReactNode;
  tone?: BadgeTone;
  'data-testid'?: string;
}

export function Badge({ children, tone = 'neutral', 'data-testid': testId }: BadgeProps) {
  return (
    <Box as="span" className="ap-badge" data-tone={tone} data-testid={testId}>
      {children}
    </Box>
  );
}

export interface SkeletonProps {
  width?: string | number;
  height?: string | number;
  radius?: string;
}

export function Skeleton({ width = '100%', height = '16px', radius }: SkeletonProps) {
  return (
    <Box
      aria-hidden="true"
      className="ap-skeleton"
      style={{
        width,
        height,
        ...(radius ? { borderRadius: radius } : {}),
      }}
    />
  );
}

export interface EmptyStateProps {
  icon?: IconName;
  title: string;
  description: string;
  chips?: string[];
  action?: React.ReactNode;
  surface?: 'default' | 'dropzone' | 'quiet';
  'data-testid'?: string;
}

export function EmptyState({
  icon = 'archive',
  title,
  description,
  chips,
  action,
  surface = 'default',
  'data-testid': testId,
}: EmptyStateProps) {
  return (
    <Box className="ap-empty-state" data-surface={surface} data-testid={testId}>
      <Box className="ap-empty-icon" aria-hidden="true">
        <Icon name={icon} size={22} />
      </Box>
      <Text variant="title">{title}</Text>
      <Text tone="muted" style={{ maxWidth: '380px' }}>
        {description}
      </Text>
      {chips && chips.length > 0 ? (
        <Box className="ap-format-chips" aria-hidden="true">
          {chips.map((c) => (
            <Box as="span" key={c} className="ap-format-chip">
              {c}
            </Box>
          ))}
        </Box>
      ) : null}
      {action ? <Box style={{ marginTop: '4px' }}>{action}</Box> : null}
    </Box>
  );
}

export type BannerTone = 'info' | 'success' | 'warning' | 'danger';

export interface BannerProps {
  tone?: BannerTone;
  title: string;
  description?: string;
  action?: React.ReactNode;
  onDismiss?: () => void;
  'data-testid'?: string;
}

const bannerIcons: Record<BannerTone, IconName> = {
  info: 'info',
  success: 'check',
  warning: 'warning',
  danger: 'error',
};

const bannerColors: Record<BannerTone, string> = {
  info: 'var(--accent)',
  success: 'var(--status-success-fg)',
  warning: 'var(--status-paused-fg)',
  danger: 'var(--status-danger-fg)',
};

export function Banner({
  tone = 'info',
  title,
  description,
  action,
  onDismiss,
  'data-testid': testId,
}: BannerProps) {
  return (
    <Box
      role={tone === 'danger' ? 'alert' : 'status'}
      className="ap-banner"
      data-tone={tone}
      data-testid={testId}
    >
      <Stack direction="row" align="center" gap="10px" flex={1}>
        <Icon name={bannerIcons[tone]} size={18} style={{ color: bannerColors[tone] }} />
        <Stack gap="2px">
          <Text weight="semibold">{title}</Text>
          {description ? (
            <Text variant="caption" tone="muted">
              {description}
            </Text>
          ) : null}
        </Stack>
      </Stack>
      <Stack direction="row" align="center" gap="8px">
        {action}
        {onDismiss ? <IconButton icon="close" label="Tutup pesan" size="sm" onClick={onDismiss} /> : null}
      </Stack>
    </Box>
  );
}
