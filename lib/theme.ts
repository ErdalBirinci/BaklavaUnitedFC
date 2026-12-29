import { Platform, TextStyle, ViewStyle } from 'react-native';

export const colors = {
  bg: '#0B110D',
  bgDeep: '#07100B',
  surface: '#151E18',
  surfaceAlt: '#1B2820',
  surfaceHigh: '#223229',
  border: 'rgba(216, 180, 90, 0.22)',
  borderSoft: 'rgba(246, 245, 238, 0.08)',
  borderStrong: '#D8B45A',
  gold: '#D8B45A',
  goldSoft: '#F3D98D',
  goldDark: '#8E6E2B',
  green: '#39D878',
  greenDark: '#1D6B3F',
  text: '#F6F5EE',
  muted: '#A7B0A8',
  dim: '#748077',
  danger: '#FF6F6F',
  dangerBg: 'rgba(255, 111, 111, 0.12)',
  warning: '#F2B84B',
  warningBg: 'rgba(242, 184, 75, 0.12)',
  info: '#74C9FF',
  infoBg: 'rgba(116, 201, 255, 0.12)',
  greenBg: 'rgba(57, 216, 120, 0.12)',
  goldBg: 'rgba(216, 180, 90, 0.12)',
  overlay: 'rgba(4, 9, 6, 0.72)',
  white: '#FFFFFF',
};

export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 48,
};

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  pill: 999,
};

export const font = {
  display: Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia' }) as string,
  displayBold: Platform.select({ ios: 'Georgia-Bold', android: 'serif', default: 'Georgia' }) as string,
  body: Platform.select({ ios: 'System', android: 'sans-serif', default: 'System' }) as string,
  bodyMedium: Platform.select({ ios: 'System', android: 'sans-serif-medium', default: 'System' }) as string,
  mono: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }) as string,
};

export const shadow: ViewStyle = Platform.select({
  ios: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 16,
  },
  android: { elevation: 5 },
  default: { boxShadow: '0 8px 24px rgba(0,0,0,0.28)' } as ViewStyle,
}) as ViewStyle;

export const type = {
  hero: { fontFamily: font.displayBold, fontSize: 30, lineHeight: 36, color: colors.text, letterSpacing: 0.2 } as TextStyle,
  h1: { fontFamily: font.displayBold, fontSize: 24, lineHeight: 30, color: colors.text } as TextStyle,
  h2: { fontFamily: font.displayBold, fontSize: 20, lineHeight: 26, color: colors.text } as TextStyle,
  h3: { fontFamily: font.bodyMedium, fontSize: 16, lineHeight: 22, color: colors.text, fontWeight: '700' } as TextStyle,
  body: { fontFamily: font.body, fontSize: 15, lineHeight: 22, color: colors.text } as TextStyle,
  bodyMuted: { fontFamily: font.body, fontSize: 14, lineHeight: 21, color: colors.muted } as TextStyle,
  small: { fontFamily: font.body, fontSize: 13, lineHeight: 18, color: colors.muted } as TextStyle,
  label: { fontFamily: font.bodyMedium, fontSize: 11.5, lineHeight: 16, color: colors.muted, letterSpacing: 1.1, textTransform: 'uppercase', fontWeight: '700' } as TextStyle,
  statistic: { fontFamily: font.displayBold, fontSize: 28, lineHeight: 34, color: colors.gold } as TextStyle,
  button: { fontFamily: font.bodyMedium, fontSize: 15, lineHeight: 20, fontWeight: '700', letterSpacing: 0.2 } as TextStyle,
};
