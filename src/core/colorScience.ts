import type { RgbColor } from '../types/annotation';

/**
 * CIELAB 色彩科学纯函数（Phase 2 E · 拾色荐色）。
 *
 * - sRGB（IEC 61966-2-1）→ XYZ（D65）→ CIELAB（D65 白点 95.047/100/108.883）；
 * - 色差：ΔE*ab（CIE76，Lab 欧氏距离）与 ΔE00（CIEDE2000，Sharma/Wu/Dalal 2005 参考实现口径，
 *   kL = kC = kH = 1）；
 * - 全部纯函数、无副作用，Vitest 直接覆盖（含 Sharma 34 对参考测试数据）。
 *
 * 取舍：Lab 统一用 D65（sRGB 原生白点），不引入 D50 印刷白点换算（色卡库对照为屏色口径）。
 */

export interface LabColor {
  /** 明度 0..100 */
  L: number;
  /** 红-绿轴 */
  a: number;
  /** 黄-蓝轴 */
  b: number;
}

/** D65 白点（sRGB 观察者 2°） */
const D65 = { X: 95.047, Y: 100, Z: 108.883 };

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function linearToSrgb(v: number): number {
  const c = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(c * 255)));
}

function labF(t: number): number {
  const d = 6 / 29;
  return t > d * d * d ? Math.cbrt(t) : t / (3 * d * d) + 4 / 29;
}

function labFInv(t: number): number {
  const d = 6 / 29;
  return t > d ? t * t * t : 3 * d * d * (t - 4 / 29);
}

/** sRGB（0..255）→ XYZ（D65，Y=100 标度） */
export function rgbToXyz(rgb: RgbColor): { X: number; Y: number; Z: number } {
  const r = srgbToLinear(rgb.r);
  const g = srgbToLinear(rgb.g);
  const b = srgbToLinear(rgb.b);
  return {
    X: 100 * (0.4124564 * r + 0.3575761 * g + 0.1804375 * b),
    Y: 100 * (0.2126729 * r + 0.7151522 * g + 0.072175 * b),
    Z: 100 * (0.0193339 * r + 0.119192 * g + 0.9503041 * b),
  };
}

/** XYZ（D65，Y=100 标度）→ sRGB（0..255，逐通道钳制到色域） */
export function xyzToRgb(xyz: { X: number; Y: number; Z: number }): RgbColor {
  const X = xyz.X / 100;
  const Y = xyz.Y / 100;
  const Z = xyz.Z / 100;
  return {
    r: linearToSrgb(3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z),
    g: linearToSrgb(-0.969266 * X + 1.8760108 * Y + 0.041556 * Z),
    b: linearToSrgb(0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z),
  };
}

/** sRGB → CIELAB */
export function rgbToLab(rgb: RgbColor): LabColor {
  const { X, Y, Z } = rgbToXyz(rgb);
  const fx = labF(X / D65.X);
  const fy = labF(Y / D65.Y);
  const fz = labF(Z / D65.Z);
  return {
    L: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz),
  };
}

/** CIELAB → sRGB（越界钳制；配合 rgbToLab 做色域/往返校验） */
export function labToRgb(lab: LabColor): RgbColor {
  const fy = (lab.L + 16) / 116;
  const fx = fy + lab.a / 500;
  const fz = fy - lab.b / 200;
  return xyzToRgb({
    X: D65.X * labFInv(fx),
    Y: D65.Y * labFInv(fy),
    Z: D65.Z * labFInv(fz),
  });
}

/** #RRGGBB → CIELAB；非法色值返回 null */
export function hexToLab(hex: string): LabColor | null {
  const s = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
  return rgbToLab({
    r: parseInt(s.slice(0, 2), 16),
    g: parseInt(s.slice(2, 4), 16),
    b: parseInt(s.slice(4, 6), 16),
  });
}

/** CIELAB → 大写 #RRGGBB（超出 sRGB 色域时钳制） */
export function labToHex(lab: LabColor): string {
  const { r, g, b } = labToRgb(lab);
  const part = (v: number) => v.toString(16).padStart(2, '0').toUpperCase();
  return `#${part(r)}${part(g)}${part(b)}`;
}

/** ΔE*ab（CIE76）：Lab 欧氏距离 */
export function deltaE76(x: LabColor, y: LabColor): number {
  return Math.hypot(x.L - y.L, x.a - y.a, x.b - y.b);
}

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/**
 * ΔE00（CIEDE2000）。
 * 参考实现口径：Sharma, Wu & Dalal (2005) "The CIEDE2000 Color-Difference Formula:
 * Implementation Notes, Supplementary Test Data, and Mathematical Observations"，
 * kL = kC = kH = 1（测试数据即该文 Table I 的 34 对）。
 */
export function deltaE2000(x: LabColor, y: LabColor): number {
  const { L: L1, a: a1, b: b1 } = x;
  const { L: L2, a: a2, b: b2 } = y;

  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;
  const Cbar7 = Math.pow(Cbar, 7);
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + Math.pow(25, 7))));

  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);

  /** 色相角（度，0..360）；a'=b'=0 时约定 0 */
  const hueDeg = (ap: number, bp: number): number => {
    if (ap === 0 && bp === 0) return 0;
    const h = Math.atan2(bp, ap) * DEG;
    return h >= 0 ? h : h + 360;
  };
  const h1p = hueDeg(a1p, b1);
  const h2p = hueDeg(a2p, b2);

  const dLp = L2 - L1;
  const dCp = C2p - C1p;

  let dhp = 0;
  if (C1p * C2p !== 0) {
    const diff = h2p - h1p;
    if (Math.abs(diff) <= 180) dhp = diff;
    else if (diff > 180) dhp = diff - 360;
    else dhp = diff + 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * RAD);

  const Lbarp = (L1 + L2) / 2;
  const Cbarp = (C1p + C2p) / 2;

  let hbarp = h1p + h2p;
  if (C1p * C2p !== 0) {
    const sum = h1p + h2p;
    const diff = Math.abs(h1p - h2p);
    if (diff <= 180) hbarp = sum / 2;
    else if (sum < 360) hbarp = (sum + 360) / 2;
    else hbarp = (sum - 360) / 2;
  }

  const T =
    1 -
    0.17 * Math.cos((hbarp - 30) * RAD) +
    0.24 * Math.cos(2 * hbarp * RAD) +
    0.32 * Math.cos((3 * hbarp + 6) * RAD) -
    0.2 * Math.cos((4 * hbarp - 63) * RAD);

  const dTheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2));
  const Cbarp7 = Math.pow(Cbarp, 7);
  const Rc = 2 * Math.sqrt(Cbarp7 / (Cbarp7 + Math.pow(25, 7)));

  const SL = 1 + (0.015 * Math.pow(Lbarp - 50, 2)) / Math.sqrt(20 + Math.pow(Lbarp - 50, 2));
  const SC = 1 + 0.045 * Cbarp;
  const SH = 1 + 0.015 * Cbarp * T;
  const RT = -Math.sin(2 * dTheta * RAD) * Rc;

  const t1 = dLp / SL;
  const t2 = dCp / SC;
  const t3 = dHp / SH;
  return Math.sqrt(t1 * t1 + t2 * t2 + t3 * t3 + RT * t2 * t3);
}
