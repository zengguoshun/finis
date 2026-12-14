import type { RgbColor } from '../types/annotation';

/** ImageData 的最小结构（便于纯函数单测） */
export interface ImageDataLike {
  data: Uint8ClampedArray | number[];
  width: number;
  height: number;
}

/** RGB → 大写 #RRGGBB */
export function rgbToHex(c: RgbColor): string {
  const part = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0').toUpperCase();
  return `#${part(c.r)}${part(c.g)}${part(c.b)}`;
}

/** #RRGGBB / #RGB → RGB；非法返回 null */
export function hexToRgb(hex: string): RgbColor | null {
  const s = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(s)) {
    return {
      r: parseInt(s.slice(0, 2), 16),
      g: parseInt(s.slice(2, 4), 16),
      b: parseInt(s.slice(4, 6), 16),
    };
  }
  if (/^[0-9a-fA-F]{3}$/.test(s)) {
    return {
      r: parseInt(s[0] + s[0], 16),
      g: parseInt(s[1] + s[1], 16),
      b: parseInt(s[2] + s[2], 16),
    };
  }
  return null;
}

/** 规范化手输色值：合法返回大写 #RRGGBB，否则 null */
export function normalizeHex(input: string): string | null {
  const rgb = hexToRgb(input);
  return rgb ? rgbToHex(rgb) : null;
}

/**
 * 取色：点击点（自然像素坐标）3×3 邻域均值，越界钳制。
 */
export function sampleColor(img: ImageDataLike, x: number, y: number): RgbColor {
  const px = Math.round(x);
  const py = Math.round(y);
  let r = 0;
  let g = 0;
  let b = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const sx = Math.max(0, Math.min(img.width - 1, px + dx));
      const sy = Math.max(0, Math.min(img.height - 1, py + dy));
      const i = (sy * img.width + sx) * 4;
      r += img.data[i];
      g += img.data[i + 1];
      b += img.data[i + 2];
    }
  }
  return { r: Math.round(r / 9), g: Math.round(g / 9), b: Math.round(b / 9) };
}

/**
 * 手改 HEX 校验（纯函数，ZWORK-16）：
 * 合法（#RGB / #RRGGBB，# 可省、大小写不敏感）→ valid=true 且 normalized=大写 6 位；
 * 非法或输入中间态（如 `#12G`）→ valid=false、normalized=null，由 UI 决定保留输入或回滚。
 */
export function parseHexInput(input: string): { valid: boolean; normalized: string | null } {
  const normalized = normalizeHex(input);
  return { valid: normalized !== null, normalized };
}

/**
 * 框选区域均值取色（ZWORK-16 点选取色升级）：
 * 矩形按自然像素坐标给出（越界钳制、至少 1px）；区域超 1M 像素时等距步进采样。
 */
export function meanColor(
  img: ImageDataLike,
  rect: { x: number; y: number; w: number; h: number },
): RgbColor {
  const x0 = Math.max(0, Math.min(img.width - 1, Math.round(rect.x)));
  const y0 = Math.max(0, Math.min(img.height - 1, Math.round(rect.y)));
  const x1 = Math.max(x0 + 1, Math.min(img.width, Math.round(rect.x + rect.w)));
  const y1 = Math.max(y0 + 1, Math.min(img.height, Math.round(rect.y + rect.h)));
  const w = x1 - x0;
  const h = y1 - y0;
  const step = Math.max(1, Math.ceil(Math.sqrt((w * h) / 1_000_000)));
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let y = y0; y < y1; y += step) {
    for (let x = x0; x < x1; x += step) {
      const i = (y * img.width + x) * 4;
      r += img.data[i];
      g += img.data[i + 1];
      b += img.data[i + 2];
      n++;
    }
  }
  return {
    r: Math.round(r / (n || 1)),
    g: Math.round(g / (n || 1)),
    b: Math.round(b / (n || 1)),
  };
}
