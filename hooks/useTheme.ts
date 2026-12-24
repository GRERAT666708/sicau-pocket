import { useColorScheme } from 'react-native';
import { useThemeSetting } from '@/lib/store';
import { themes, type Theme } from '@/constants/theme';

export function useTheme(): Theme {
  const theme = useThemeSetting();
  const system = useColorScheme();
  const scheme = theme === 'system' ? ((system ?? 'light') as 'light' | 'dark') : theme;
  return themes[scheme] ?? themes.light;
}
