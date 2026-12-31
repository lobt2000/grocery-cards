import type { TextStyle } from 'react-native';

/**
 * "Fresh green" palette. Colors are named by ROLE, not by hue:
 * - primary: actions and selection (buttons, active tab, links, toggles)
 * - success: good news (savings, price drops, "not due yet", logged in)
 * - warn: needs attention; kept orange so it never reads as ATB gold
 * - info: neutral notes such as sync results
 * Store accents (silpo, atb) are brand colors and must not be reused for states.
 */
export const colors = {
  bg: '#0A0F0D',
  surface: '#121A17',
  surfaceAlt: '#1A2420',
  text: '#ECF3EF',
  muted: '#8FA19A',
  border: '#26332E',
  primary: '#34D399',
  /** Text and spinners drawn on a primary fill. */
  onPrimary: '#052E1F',
  /** Text drawn on a store-colored fill (Silpo / ATB buttons). */
  onAccent: '#111111',
  success: '#4ADE80',
  warn: '#FB923C',
  danger: '#F87171',
  info: '#93C5FD',
  silpo: '#E85D04',
  atb: '#C4A035',
};

/** Store accents dark enough (AA) for text on the white code screens. */
export const onWhite = { silpo: '#B84A03', atb: '#7A6110' };

/** Selected-state tint: a color at ~13% alpha, e.g. tint(colors.primary). */
export const tint = (hex: string) => `${hex}22`;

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
    color: colors.primary,
    fontWeight: '600',
  } satisfies TextStyle,
};
