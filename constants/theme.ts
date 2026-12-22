export type ColorScheme = 'light' | 'dark';

export type Theme = {
  scheme: ColorScheme;
  bg: string;
  bgSoft: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  border: string;
  primary: string;
  primaryDark: string;
  primarySoft: string;
  onPrimary: string;
  accent: string;
  accentSoft: string;
  danger: string;
  shadow: string;
  /** 背景渐变（自上而下柔和渐层） */
  bgGradient: [string, string, string];
  /** 玻璃材质底色（叠在模糊层上，半透明） */
  glassTint: string;
  /** 玻璃边缘高光 */
  glassBorder: string;
  /** 玻璃顶部镜面高光 */
  glassHighlight: string;
  /** 深色玻璃（给主按钮/浮层用） */
  glassStrong: string;
};

const light: Theme = {
  scheme: 'light',
  bg: '#F3F7F5',
  bgSoft: '#E7EFEA',
  surface: '#FFFFFF',
  surfaceAlt: '#EBF1EE',
  text: '#14221D',
  textSecondary: '#465A53',
  textTertiary: '#647972',
  border: '#DDE7E2',
  primary: '#2E8B6E',
  primaryDark: '#226D56',
  primarySoft: '#E2F0EB',
  onPrimary: '#FFFFFF',
  accent: '#C97B2E',
  accentSoft: '#FBEDDC',
  danger: '#C0443B',
  shadow: 'rgba(18, 46, 38, 0.08)',
  bgGradient: ['#F7FBFA', '#EEF5F2', '#E4EEEA'],
  glassTint: 'rgba(255, 255, 255, 0.72)',
  glassBorder: 'rgba(255, 255, 255, 0.88)',
  glassHighlight: 'rgba(255, 255, 255, 0.78)',
  glassStrong: 'rgba(255, 255, 255, 0.86)',
};

const dark: Theme = {
  scheme: 'dark',
  bg: '#0E1513',
  bgSoft: '#131C19',
  surface: '#17221E',
  surfaceAlt: '#1E2C27',
  text: '#ECF3F0',
  textSecondary: '#A8BDB6',
  textTertiary: '#869F96',
  border: '#273630',
  primary: '#6BC4A6',
  primaryDark: '#4DA88A',
  primarySoft: '#19322A',
  onPrimary: '#082018',
  accent: '#E3A25E',
  accentSoft: '#33261A',
  danger: '#E07A72',
  shadow: 'rgba(0, 0, 0, 0.45)',
  bgGradient: ['#111917', '#0D1412', '#080D0B'],
  glassTint: 'rgba(28, 42, 37, 0.66)',
  glassBorder: 'rgba(255, 255, 255, 0.14)',
  glassHighlight: 'rgba(255, 255, 255, 0.16)',
  glassStrong: 'rgba(24, 36, 32, 0.88)',
};

export const themes: Record<ColorScheme, Theme> = { light, dark };

export const radius = {
  sm: 10,
  md: 16,
  lg: 22,
  xl: 28,
  pill: 999,
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  xxl: 32,
};

/** 课程色板：浅色底 + 深色前景，深色模式下自动降饱和 */
export const coursePalette: { bg: string; fg: string; darkBg: string; darkFg: string }[] = [
  { bg: '#DCEEE7', fg: '#216852', darkBg: '#1B382F', darkFg: '#9ADCC6' },
  { bg: '#FBE7D3', fg: '#8A4B12', darkBg: '#3B2A19', darkFg: '#F0C48F' },
  { bg: '#E4E3F7', fg: '#3E3A99', darkBg: '#2A2745', darkFg: '#C2BEF5' },
  { bg: '#FADDE3', fg: '#9A2F47', darkBg: '#3D1F27', darkFg: '#F3A8B8' },
  { bg: '#D9EEF4', fg: '#155B70', darkBg: '#16323B', darkFg: '#9BD8E8' },
  { bg: '#F3ECD3', fg: '#6E5A16', darkBg: '#37301A', darkFg: '#E6D79B' },
  { bg: '#E2EFD8', fg: '#3D6417', darkBg: '#26361B', darkFg: '#BCE29A' },
];

export function courseColors(index: number, scheme: ColorScheme) {
  const c = coursePalette[Math.abs(index) % coursePalette.length];
  return scheme === 'dark' ? { bg: c.darkBg, fg: c.darkFg } : { bg: c.bg, fg: c.fg };
}
