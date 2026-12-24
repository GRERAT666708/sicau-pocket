import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/hooks/useTheme';

const EMBLEM_LIGHT = require('../assets/images/emblem-watermark-green.png');
const EMBLEM_DARK = require('../assets/images/emblem-watermark-white.png');

/**
 * 页面统一背景：柔和渐变 + 金牛水印。
 *
 * 水印在正中间（水平垂直都居中），统一 7% 透明度，460×460，不抢内容，只给页面一点"学校感"。
 */
export function AppBackground({
  children,
  style,
  watermark = true,
  maxWidth,
}: {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  watermark?: boolean;
  /** 宽屏下居中限制内容最大宽度，同时保留全屏渐变与校徽水印 */
  maxWidth?: number;
}) {
  const t = useTheme();

  return (
    <View style={[{ flex: 1, backgroundColor: t.bg }, style]}>
      <LinearGradient
        colors={t.bgGradient}
        locations={[0, 0.55, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      {watermark ? (
        <View style={styles.watermarkWrap} pointerEvents="none">
          <Image
            source={t.scheme === 'dark' ? EMBLEM_DARK : EMBLEM_LIGHT}
            style={[styles.watermark, { opacity: t.scheme === 'dark' ? 0.045 : 0.07 }]}
          />
        </View>
      ) : null}
      <View style={{ flex: 1, width: '100%', maxWidth, alignSelf: maxWidth ? 'center' : undefined }}>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  watermarkWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  watermark: {
    width: 460,
    height: 460,
    resizeMode: 'contain',
  },
});
