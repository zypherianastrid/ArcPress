import React, { forwardRef } from 'react';
import { Box, type BoxProps } from './Box';

export interface StackProps extends BoxProps {
  direction?: 'row' | 'column';
  gap?: React.CSSProperties['gap'];
  align?: React.CSSProperties['alignItems'];
  justify?: React.CSSProperties['justifyContent'];
  wrap?: React.CSSProperties['flexWrap'];
  flex?: React.CSSProperties['flex'];
}

export const Stack = forwardRef<HTMLElement, StackProps>(function Stack(
  {
    direction = 'column',
    gap,
    align,
    justify,
    wrap,
    flex,
    style,
    ...rest
  },
  ref
) {
  const mergedStyle: React.CSSProperties = {
    display: 'flex',
    flexDirection: direction,
    ...(gap !== undefined ? { gap } : {}),
    ...(align !== undefined ? { alignItems: align } : {}),
    ...(justify !== undefined ? { justifyContent: justify } : {}),
    ...(wrap !== undefined ? { flexWrap: wrap } : {}),
    ...(flex !== undefined ? { flex } : {}),
    ...style,
  };

  return <Box ref={ref} style={mergedStyle} {...rest} />;
});
