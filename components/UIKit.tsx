import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, spacing } from '@/constants/theme';
import { useLayout } from '@/hooks/useLayout';
import { useTheme } from '@/hooks/useTheme';
import { AppBackground } from './AppBackground';
import { GlassPressable, GlassSurface } from './Glass';
import { PressScale } from './motion';

export function Screen({
  children,
  scroll = true,
  padded = true,
  background,
  contentStyle,
  maxWidth,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  padded?: boolean;
  background?: string;
  contentStyle?: StyleProp<ViewStyle>;
  /** 宽屏下内容区最大宽度；传 false 关闭限宽，默认跟随 useLayout().contentMaxWidth */
  maxWidth?: number | false;
}) {
  const t = useTheme();
  const layout = useLayout();
  const insets = useSafeAreaInsets();
  const resolvedMaxWidth = maxWidth === false ? undefined : (maxWidth ?? layout.contentMaxWidth);
  const inner = (
    <View
      style={[
        {
          width: '100%',
          maxWidth: resolvedMaxWidth,
          alignSelf: 'center',
          paddingHorizontal: padded ? (layout.isWide ? layout.pagePadding : spacing.lg) : 0,
          paddingBottom: 120,
        },
        contentStyle,
      ]}
    >
      {children}
    </View>
  );
  if (!scroll) {
    return (
      <AppBackground style={background ? { backgroundColor: background } : undefined}>
        <View style={{ flex: 1, paddingTop: insets.top }}>{inner}</View>
      </AppBackground>
    );
  }
  return (
    <AppBackground style={background ? { backgroundColor: background } : undefined}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: insets.top + spacing.sm }}
        showsVerticalScrollIndicator={false}
      >
        {inner}
      </ScrollView>
    </AppBackground>
  );
}

const INNER_CARD_KEYS = new Set<keyof ViewStyle>([
  'gap',
  'rowGap',
  'columnGap',
  'flexDirection',
  'flexWrap',
  'alignItems',
  'alignContent',
  'justifyContent',
  'padding',
  'paddingTop',
  'paddingBottom',
  'paddingLeft',
  'paddingRight',
  'paddingHorizontal',
  'paddingVertical',
  'paddingStart',
  'paddingEnd',
]);

function splitCardStyle(style?: StyleProp<ViewStyle>): {
  outer: ViewStyle;
  inner: ViewStyle;
  toneColor?: string;
  borderColor?: string;
} {
  const flat = (StyleSheet.flatten(style) ?? {}) as ViewStyle;
  const outer: Record<string, unknown> = {};
  const inner: Record<string, unknown> = { padding: spacing.lg };
  let toneColor: string | undefined;
  let borderColor: string | undefined;
  for (const [k, v] of Object.entries(flat)) {
    if (k === 'backgroundColor' && typeof v === 'string') {
      toneColor = v;
    } else if (k === 'borderColor' && typeof v === 'string') {
      borderColor = v;
    } else if (INNER_CARD_KEYS.has(k as keyof ViewStyle)) {
      inner[k] = v;
    } else {
      outer[k] = v;
    }
  }
  return { outer: outer as ViewStyle, inner: inner as ViewStyle, toneColor, borderColor };
}

export function Card({
  children,
  style,
  onPress,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
}) {
  const { outer, inner, toneColor, borderColor } = splitCardStyle(style);
  if (onPress) {
    return (
      <GlassPressable onPress={onPress} style={outer} contentStyle={inner} toneColor={toneColor} borderColor={borderColor}>
        {children}
      </GlassPressable>
    );
  }
  return (
    <GlassSurface style={outer} contentStyle={inner} toneColor={toneColor} borderColor={borderColor}>
      {children}
    </GlassSurface>
  );
}

export function SectionTitle({
  title,
  action,
  onAction,
  style,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md }, style]}>
      <Text style={{ fontSize: 17, fontWeight: '700', color: t.text, letterSpacing: 0.2 }}>{title}</Text>
      {action ? (
        onAction ? (
          <Pressable onPress={onAction} hitSlop={10} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            <Text style={{ fontSize: 13, color: t.textSecondary }}>{action}</Text>
            <Ionicons name="chevron-forward" size={13} color={t.textTertiary} />
          </Pressable>
        ) : (
          <Text style={{ fontSize: 12.5, color: t.textTertiary }}>{action}</Text>
        )
      ) : null}
    </View>
  );
}

export function Chip({
  label,
  active,
  onPress,
  tone = 'default',
}: {
  label: string;
  active?: boolean;
  onPress?: () => void;
  tone?: 'default' | 'primary';
}) {
  const t = useTheme();
  const bg = active ? (tone === 'primary' ? t.primary : t.primarySoft) : t.surfaceAlt;
  const fg = active ? (tone === 'primary' ? t.onPrimary : t.primary) : t.textSecondary;
  return (
    <PressScale
      onPress={onPress}
      scaleTo={0.94}
      contentStyle={{
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: radius.pill,
        backgroundColor: bg,
      }}
    >
      <Text style={{ fontSize: 13, fontWeight: active ? '600' : '500', color: fg }}>{label}</Text>
    </PressScale>
  );
}

export function Badge({ text, tone = 'soft' }: { text: string; tone?: 'soft' | 'warn' | 'primary' }) {
  const t = useTheme();
  const bg = tone === 'warn' ? t.accentSoft : tone === 'primary' ? t.primary : t.primarySoft;
  const fg =
    tone === 'warn'
      ? t.accent
      : tone === 'primary'
        ? t.onPrimary
        : t.scheme === 'light'
          ? t.primaryDark
          : t.primary;
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: bg }}>
      <Text style={{ fontSize: 11, fontWeight: '600', color: fg }}>{text}</Text>
    </View>
  );
}

export function PrimaryButton({
  label,
  onPress,
  icon,
  loading,
  disabled,
  tone = 'primary',
  style,
}: {
  label: string;
  onPress?: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  loading?: boolean;
  disabled?: boolean;
  tone?: 'primary' | 'danger';
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const isDanger = tone === 'danger';
  const gradColors: [string, string] = disabled
    ? [t.surfaceAlt, t.surfaceAlt]
    : isDanger
      ? [t.danger, t.scheme === 'dark' ? '#C95A52' : '#962A22']
      : [t.primary, t.primaryDark];
  const fgColor = disabled ? t.textTertiary : isDanger ? t.onDanger : t.onPrimary;
  const shadowBg = disabled ? t.surfaceAlt : isDanger ? gradColors[1] : t.primaryDark;
  return (
    <PressScale
      haptic
      scaleTo={0.975}
      onPress={onPress}
      disabled={disabled || loading}
      style={[
        {
          borderRadius: radius.pill,
          // 外层给实色底，确保 iOS CoreAnimation 按胶囊形状渲染阴影而非矩形裁剪框
          backgroundColor: shadowBg,
          shadowColor: shadowBg,
          shadowOpacity: disabled ? 0 : 0.22,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 4 },
          elevation: disabled ? 0 : 3,
        },
        style,
      ]}
      contentStyle={{ borderRadius: radius.pill, overflow: 'hidden' }}
    >
      <LinearGradient
        colors={gradColors}
        start={{ x: 0.08, y: 0 }}
        end={{ x: 0.92, y: 1 }}
        style={{
          paddingVertical: 14,
          paddingHorizontal: 18,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          gap: 8,
        }}
      >
        {!disabled ? (
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(255,255,255,0.18)', 'rgba(255,255,255,0)']}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 0.72 }}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        {loading ? (
          <ActivityIndicator color={fgColor} />
        ) : (
          <>
            {icon ? <Ionicons name={icon} size={18} color={fgColor} /> : null}
            <Text style={{ color: fgColor, fontSize: 15, fontWeight: '700' }}>{label}</Text>
          </>
        )}
      </LinearGradient>
    </PressScale>
  );
}

export function GhostButton({
  label,
  onPress,
  icon,
  style,
  disabled,
}: {
  label: string;
  onPress?: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
}) {
  const t = useTheme();
  return (
    <PressScale
      scaleTo={0.97}
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      style={[style, disabled ? { opacity: 0.55 } : null]}
      contentStyle={{
        paddingVertical: 14,
        paddingHorizontal: 16,
        borderRadius: radius.pill,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        gap: 8,
        backgroundColor: t.surfaceAlt,
      }}
    >
      {icon ? <Ionicons name={icon} size={18} color={disabled ? t.textTertiary : t.text} /> : null}
      <Text style={{ color: disabled ? t.textTertiary : t.text, fontSize: 15, fontWeight: '600' }}>{label}</Text>
    </PressScale>
  );
}

export function ListRow({
  icon,
  title,
  subtitle,
  right,
  onPress,
  danger,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  onPress?: () => void;
  danger?: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 13,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      {icon ? (
        <View
          style={{
            width: 34,
            height: 34,
            borderRadius: 11,
            backgroundColor: danger ? t.dangerSoft : t.surfaceAlt,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Ionicons name={icon} size={18} color={danger ? t.danger : t.primary} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, color: danger ? t.danger : t.text, fontWeight: '500' }}>{title}</Text>
        {subtitle ? <Text style={{ fontSize: 12, color: t.textTertiary, marginTop: 2 }}>{subtitle}</Text> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={16} color={t.textTertiary} /> : null)}
    </Pressable>
  );
}

export function EmptyState({
  icon = 'sparkles-outline',
  title,
  desc,
  action,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  title: string;
  desc?: string;
  action?: React.ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: 36, gap: 8 }}>
      <View
        style={{
          width: 54,
          height: 54,
          borderRadius: 27,
          backgroundColor: t.primarySoft,
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: 4,
        }}
      >
        <Ionicons name={icon} size={26} color={t.primary} />
      </View>
      <Text style={{ fontSize: 15, fontWeight: '600', color: t.text }}>{title}</Text>
      {desc ? <Text style={{ fontSize: 13, color: t.textTertiary, textAlign: 'center', maxWidth: 260 }}>{desc}</Text> : null}
      {action ? <View style={{ marginTop: 8 }}>{action}</View> : null}
    </View>
  );
}
