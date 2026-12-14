import type { RgbColor } from '../types/annotation';
import { sampleColor, rgbToHex, type ImageDataLike } from '../core/color';

export const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_EDGE = 4096;

export const ERR_FORMAT = '仅支持 JPG/PNG/WebP，且不超过 20MB';
export const ERR_EDGE = '图片最长边不能超过 4096px';

export type ValidateResult = { ok: true } | { ok: false; message: string };

export function validateFile(file: { name: string; size: number; type: string }): ValidateResult {
  const extOk = /\.(jpe?g|png|webp)$/i.test(file.name);
  if (!(ACCEPTED_TYPES.includes(file.type) || extOk)) {
    return { ok: false, message: ERR_FORMAT };
  }
  if (file.size > MAX_FILE_BYTES) {
    return { ok: false, message: ERR_FORMAT };
  }
  return { ok: true };
}

export function basenameOf(filename: string): string {
  return filename.replace(/\.[^.]+$/, '');
}

export interface LoadedImage {
  bitmap: ImageBitmap;
  natural: { w: number; h: number };
  /** 自然像素采样数据（3×3 均色取样用） */
  sampleData: ImageDataLike;
  basename: string;
}

/** 读取文件（带进度）→ 解码 → 准备采样数据 */
export async function loadImageFile(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<LoadedImage> {
  const buf = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    };
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'));
    reader.readAsArrayBuffer(file);
  });
  onProgress?.(100);

  const blob = new Blob([buf], { type: file.type });
  const bitmap = await createImageBitmap(blob);
  const natural = { w: bitmap.width, h: bitmap.height };
  if (natural.w > MAX_EDGE || natural.h > MAX_EDGE) {
    bitmap.close();
    throw new Error(ERR_EDGE);
  }

  const off = document.createElement('canvas');
  off.width = natural.w;
  off.height = natural.h;
  const ctx = off.getContext('2d');
  if (!ctx) throw new Error('无法创建画布上下文');
  ctx.drawImage(bitmap, 0, 0);
  const sampleData = ctx.getImageData(0, 0, natural.w, natural.h);

  return { bitmap, natural, sampleData, basename: basenameOf(file.name) };
}

/** 点击点（场景坐标）→ 取色（采样数据 = 场景同源 sampleData，多视图各视图各自取色） */
export function sampleAt(
  sampleData: ImageDataLike,
  scenePt: { x: number; y: number },
  fitScale: number,
): RgbColor {
  return sampleColor(
    sampleData,
    scenePt.x / fitScale,
    scenePt.y / fitScale,
  );
}

export function sampleHexAt(
  sampleData: ImageDataLike,
  scenePt: { x: number; y: number },
  fitScale: number,
): string {
  return rgbToHex(sampleAt(sampleData, scenePt, fitScale));
}
