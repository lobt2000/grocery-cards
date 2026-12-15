import type { TextStyle } from 'react-native';

export const colors = {
  bg: '#0B0F14',
  surface: '#151B24',
  surfaceAlt: '#1C2430',
  text: '#EEF2F7',
  muted: '#8B95A5',
  border: '#2A3340',
  ok: '#2DD4BF',
  silpo: '#E85D04',
  atb: '#C4A035',
  warn: '#F0B429',
  danger: '#F07167',
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
};

export const radius = {
  sm: 8,
  md: 12,
  lg: 14,
  xl: 16,
};

export const textStyles = {
  title: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '800',
  } satisfies TextStyle,
  screenTitle: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '800',
  } satisfies TextStyle,
  body: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 22,
  } satisfies TextStyle,
  caption: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
  } satisfies TextStyle,
  link: {
    color: colors.ok,
    fontWeight: '600',
  } satisfies TextStyle,
};
