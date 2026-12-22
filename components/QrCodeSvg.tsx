import React, { useMemo } from 'react';
import { View } from 'react-native';
import qrcode from 'qrcode-generator';
import Svg, { Path, Rect } from 'react-native-svg';

export function QrCodeSvg({ value, size = 188 }: { value: string; size?: number }) {
  const { count, path } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(value);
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
    return { count: n, path: cmds.join('') };
  }, [value]);

  const quiet = 2;
  const total = count + quiet * 2;
  return (
    <View style={{ width: size, height: size, borderRadius: 12, overflow: 'hidden', backgroundColor: '#FFFFFF' }}>
      <Svg width={size} height={size} viewBox={`${-quiet} ${-quiet} ${total} ${total}`}>
        <Rect x={-quiet} y={-quiet} width={total} height={total} fill="#FFFFFF" />
        <Path d={path} fill="#111816" />
      </Svg>
    </View>
  );
}
