import { useId, useState } from 'react';
import { Box } from '@/ui/primitives/Box';
import { Stack } from '@/ui/primitives/Stack';
import { Text } from '@/ui/primitives/Text';
import { Icon, type IconName } from '@/ui/primitives/Icon';
import { IconButton } from './Button';
import { EditableSurface } from './TextField';
import './Inputs.css';

export interface PasswordFieldProps {
  label?: string;
  labelIcon?: IconName;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  error?: string;
  disabled?: boolean;
  showStrengthMeter?: boolean;
  toggleLabelShow?: string;
  toggleLabelHide?: string;
  'data-testid'?: string;
}

export function computePasswordStrength(password: string): 0 | 1 | 2 | 3 | 4 {
  if (!password) return 0;
  let score = 0;
  if (password.length >= 6) score += 1;
  if (password.length >= 10) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) score += 1;
  return Math.min(4, Math.max(1, score)) as 0 | 1 | 2 | 3 | 4;
}

const strengthColors: Record<number, string> = {
  1: 'var(--status-danger-fg)',
  2: 'var(--status-paused-fg)',
  3: 'var(--accent)',
  4: 'var(--status-success-fg)',
};

export function PasswordField({
  label,
  labelIcon,
  value,
  onChange,
  placeholder = '••••••••••',
  error,
  disabled = false,
  showStrengthMeter = true,
  toggleLabelShow = 'Tampilkan kata sandi',
  toggleLabelHide = 'Sembunyikan kata sandi',
  'data-testid': testId,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const labelId = useId();
  const errorId = useId();
  const strength = computePasswordStrength(value);

  return (
    <Box className="ap-field-wrapper">
      {label ? (
        <Stack direction="row" align="center" gap="6px">
          {labelIcon ? <Icon name={labelIcon} size={15} style={{ color: 'var(--text-muted)' }} /> : null}
          <Text id={labelId} variant="caption" tone="muted">
            {label}
          </Text>
        </Stack>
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
          masked={!visible}
          style={{ fontFamily: 'var(--font-mono)' }}
          ariaLabel={label ? undefined : placeholder}
          ariaLabelledBy={label ? labelId : undefined}
          ariaDescribedBy={error ? errorId : undefined}
          ariaInvalid={Boolean(error)}
          testId={testId}
        />
        <IconButton
          icon={visible ? 'eye-off' : 'eye'}
          label={visible ? toggleLabelHide : toggleLabelShow}
          size="sm"
          disabled={disabled}
          data-testid={testId ? `${testId}-toggle` : undefined}
          onClick={() => setVisible((v) => !v)}
        />
      </Box>
      {showStrengthMeter && value.length > 0 ? (
        <Stack direction="row" gap="4px" className="ap-strength-bars" aria-hidden="true">
          {[1, 2, 3, 4].map((seg) => (
            <Box key={seg} className="ap-strength-seg">
              <Box
                className="ap-strength-seg-fill"
                data-active={strength >= seg ? 'true' : 'false'}
                style={{
                  backgroundColor: strength >= seg ? strengthColors[strength] : 'transparent',
                }}
              />
            </Box>
          ))}
        </Stack>
      ) : null}
      {error ? (
        <Text id={errorId} variant="caption" tone="danger" role="alert">
          {error}
        </Text>
      ) : null}
    </Box>
  );
}
