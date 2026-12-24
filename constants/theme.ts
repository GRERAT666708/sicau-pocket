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
  dangerSoft: string;
  onDanger: string;
  /** 考试卡 100% 不透明高对比色系 */
  examBg: string;
  examFg: string;
  examBorder: string;
  examBadgeBg: string;
  examBadgeFg: string;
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
  textTertiary: '#52665F',
  border: '#DDE7E2',
  primary: '#267A60',
  primaryDark: '#1C5E4A',
  primarySoft: '#E2F0EB',
  onPrimary: '#FFFFFF',
  accent: '#965414',
  accentSoft: '#FBEDDC',
  danger: '#B8362D',
  dangerSoft: '#FCECEB',
  onDanger: '#FFFFFF',
  examBg: '#FCEBEA',
  examFg: '#9E231B',
  examBorder: '#D9483B',
  examBadgeBg: '#C83B30',
  examBadgeFg: '#FFFFFF',
  shadow: 'rgba(18, 46, 38, 0.08)',
  bgGradient: ['#F7FBFA', '#EEF5F2', '#E4EEEA'],
  glassTint: 'rgba(255, 255, 255, 0.74)',
  glassBorder: 'rgba(255, 255, 255, 0.88)',
  glassHighlight: 'rgba(255, 255, 255, 0.78)',
  glassStrong: 'rgba(255, 255, 255, 0.88)',
};

const dark: Theme = {
  scheme: 'dark',
  bg: '#0B1210',
  bgSoft: '#111B18',
  surface: '#16221E',
  surfaceAlt: '#20302A',
  text: '#F0F6F3',
  textSecondary: '#B6CAC3',
  textTertiary: '#8FA8A0',
  border: '#2F433B',
  primary: '#6ED1AE',
  primaryDark: '#4EB693',
  primarySoft: '#1C3B31',
  onPrimary: '#062017',
  accent: '#F0B06A',
  accentSoft: '#3A2B18',
  danger: '#F28B82',
  dangerSoft: '#3B1E1F',
  onDanger: '#210909',
  examBg: '#3A1F21',
  examFg: '#FFC2BC',
  examBorder: '#E56B60',
  examBadgeBg: '#C23B31',
  examBadgeFg: '#FFFFFF',
  shadow: 'rgba(0, 0, 0, 0.5)',
  bgGradient: ['#101916', '#0B1210', '#070C0A'],
  glassTint: 'rgba(26, 40, 35, 0.78)',
  glassBorder: 'rgba(255, 255, 255, 0.16)',
  glassHighlight: 'rgba(255, 255, 255, 0.14)',
  glassStrong: 'rgba(22, 34, 30, 0.92)',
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

/** 课程色板（10 色）：浅色底 + 深色前景；深色模式下采用高明度差莫兰迪色块与清晰亮色前景（避开考试红） */
export const coursePalette: { bg: string; fg: string; darkBg: string; darkFg: string }[] = [
  { bg: '#DCEEE7', fg: '#1F634D', darkBg: '#1E4639', darkFg: '#B4F2DC' }, // 0 青玉绿
  { bg: '#FBE7D3', fg: '#82460F', darkBg: '#473119', darkFg: '#FFD6A6' }, // 1 暖杏橙
  { bg: '#E4E3F7', fg: '#3A3592', darkBg: '#312D58', darkFg: '#D6D3FF' }, // 2 薰衣紫
  { bg: '#FADDE3', fg: '#912941', darkBg: '#4A2330', darkFg: '#FFC0CF' }, // 3 莓果粉
  { bg: '#D9EEF4', fg: '#135468', darkBg: '#1A3E4C', darkFg: '#B2EAF9' }, // 4 晴空蓝
  { bg: '#F3ECD3', fg: '#645112', darkBg: '#42391C', darkFg: '#F6E7AB' }, // 5 麦芽黄
  { bg: '#E2EFD8', fg: '#365B13', darkBg: '#2E4420', darkFg: '#D2F2B6' }, // 6 橄榄青
  { bg: '#EFE0F2', fg: '#6A2D78', darkBg: '#402648', darkFg: '#EAC6F5' }, // 7 梅子紫
  { bg: '#D7F0EC', fg: '#0E5B52', darkBg: '#17423E', darkFg: '#A8EFE6' }, // 8 海沫青
  { bg: '#DCE7FA', fg: '#1F4788', darkBg: '#203556', darkFg: '#BDD6FF' }, // 9 雾蓝
];

export function courseColors(index: number, scheme: ColorScheme) {
  const c = coursePalette[Math.abs(index) % coursePalette.length];
  return scheme === 'dark' ? { bg: c.darkBg, fg: c.darkFg } : { bg: c.bg, fg: c.fg };
}
