import React, { forwardRef } from 'react';

export type BoxElement =
  | 'div'
  | 'span'
  | 'header'
  | 'nav'
  | 'main'
  | 'aside'
  | 'footer'
  | 'section'
  | 'h1'
  | 'h2'
  | 'h3';

export interface BoxProps extends React.HTMLAttributes<HTMLElement> {
  as?: BoxElement;
  'data-tauri-drag-region'?: boolean | string;
}

/**
 * Internal DOM foundation primitive. Application code must never render raw HTML tags directly;
 * all layout and interactive components compose Box, Stack, Text, and Icon.
 */
export const Box = forwardRef<HTMLElement, BoxProps>(function Box(
  { as = 'div', children, ...rest },
  ref
) {
  return React.createElement(as, { ref, ...rest }, children);
});
