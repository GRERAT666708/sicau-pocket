import React, { useMemo } from 'react';
import { Text, View } from 'react-native';
import qrcode from 'qrcode-generator';
import Svg, { Path, Rect } from 'react-native-svg';

export function QrCodeSvg({
  value,
  size = 188,
  level = 'M',
}: {
  value: string;
  size?: number;
  level?: 'L' | 'M';
}) {
  const trimmed = value?.trim() ?? '';
  const result = useMemo(() => {
    if (!trimmed) return { ok: false as const, empty: true as const };
    try {
      const qr = qrcode(0, level);
      qr.addData(trimmed);
      qr.make();
      const n = qr.getModuleCount();
      const cmds: string[] = [];
      for (let r = 0; r < n; r += 1) {
        for (let c = 0; c < n; c += 1) {
          if (qr.isDark(r, c)) {
            cmds.push(`M${c},${r}h1v1h-1z`);
          }
        }
      }
      return { ok: true as const, count: n, path: cmds.join('') };
    } catch {
      return { ok: false as const, empty: false as const };
    }
  }, [level, trimmed]);

  if (!result.ok) {
    if (result.empty) return null;
    return (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: 12,
          backgroundColor: '#F3F7F5',
          borderWidth: 1,
          borderColor: '#DDE7E2',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16,
        }}
      >
        <Text style={{ fontSize: 12, color: '#465A53', textAlign: 'center', lineHeight: 18 }}>
          二维码内容过长或无法生成，请改用文字口令发送
        </Text>
      </View>
    );
  }

  const quiet = 2;
  const total = result.count + quiet * 2;
  return (
    <View style={{ width: size, height: size, borderRadius: 12, overflow: 'hidden', backgroundColor: '#FFFFFF' }}>
      <Svg width={size} height={size} viewBox={`${-quiet} ${-quiet} ${total} ${total}`}>
        <Rect x={-quiet} y={-quiet} width={total} height={total} fill="#FFFFFF" />
        <Path d={result.path} fill="#111816" />
      </Svg>
    </View>
  );
}
