import { requireOptionalNativeModule } from 'expo-modules-core';

export type OcrLine = {
  text: string;
  /** 原图像素坐标 */
  x: number;
  y: number;
  w: number;
  h: number;
};

type Native = {
  recognize(uri: string): Promise<OcrLine[]>;
  recognizeRegion(uri: string, left: number, top: number, right: number, bottom: number): Promise<OcrLine[]>;
  release(): void;
};

const Native = requireOptionalNativeModule<Native>('MlkitOcr');

function requireOcr(): Native {
  if (!Native) {
    throw new Error('当前环境（如 Web / Expo Go）暂不支持离线截图 OCR，请在原生构建 App 中使用。');
  }
  return Native;
}

const clean = (lines: OcrLine[] | null | undefined) =>
  (lines ?? []).filter((l: OcrLine) => l && typeof l.text === 'string' && l.text.trim().length > 0);

/** 整图 OCR（中文，模型在 APK 内，可离线） */
export async function recognizeImage(uri: string): Promise<OcrLine[]> {
  return clean(await requireOcr().recognize(uri));
}

/** 只识别一块区域（原图像素坐标），返回的框仍是整图坐标 */
export async function recognizeRegion(
  uri: string,
  left: number,
  top: number,
  right: number,
  bottom: number,
): Promise<OcrLine[]> {
  return clean(
    await requireOcr().recognizeRegion(uri, Math.round(left), Math.round(top), Math.round(right), Math.round(bottom)),
  );
}

export function releaseImage() {
  Native?.release();
}
