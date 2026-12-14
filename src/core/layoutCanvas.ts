import type {
  LayoutOrientation,
  LayoutPreset,
  LayoutSettings,
  Pt,
  Size,
} from '../types/annotation';
import { exportSize, type SceneSize } from './exportBase';

/**
 * 版式画布与 DPI 导出（Phase 4 D · ZWORK-25，基准 ref-12 MULTI RATIO）。
 *
 * 两套导出口径并存、互不干扰：
 * - 自适应（= 旧口径，拍板②）：导出＝画布显示尺寸（场景尺寸）× 倍率，裁剪超出部分；
 * - 固定版式（A0/A3/A4/16:9/1:1，横竖切换）：导出＝版式尺寸（pt）× DPI / 72。
 *
 * 版式尺寸表以 pt（1pt = 1/72 in）为基准：A 系列按 ISO 216 毫米尺寸换算
 * （210mm = 595.2756pt，A4 纵向 300 DPI ≈ 2480×3508px）；16:9 / 1:1 为屏幕向版式基准。
 */

/** 导出 DPI 下限（72 = 1:1 pt 口径） */
export const DPI_MIN = 72;
/** 导出 DPI 上限（600） */
export const DPI_MAX = 600;
/** 导出 DPI 默认值 */
export const DPI_DEFAULT = 300;

/** 版式预设顺序（版式面板九宫格顺序：自适应 / A0 / A3 / A4 / 16:9 / 1:1） */
export const LAYOUT_PRESETS: LayoutPreset[] = [
  'adaptive',
  'a0',
  'a3',
  'a4',
  '16:9',
  '1:1',
];

/** 版式预设展示名（版式面板 / 导出弹窗共用） */
export const LAYOUT_LABEL: Record<LayoutPreset, string> = {
  adaptive: '自适应',
  a0: 'A0',
  a3: 'A3',
  a4: 'A4',
  '16:9': '16:9',
  '1:1': '1:1',
};

/** 方向展示名 */
export const ORIENTATION_LABEL: Record<LayoutOrientation, string> = {
  landscape: '横向',
  portrait: '纵向',
};

const MM_TO_PT = 72 / 25.4;

/** 版式尺寸表（pt，纵向基准 = 宽×高；横向 = 对调，1:1 与方向无关） */
const LAYOUT_PT: Record<Exclude<LayoutPreset, 'adaptive'>, Size> = {
  // ISO 216 A 系列（短边×长边，mm → pt）
  a0: { w: 841 * MM_TO_PT, h: 1189 * MM_TO_PT },
  a3: { w: 297 * MM_TO_PT, h: 420 * MM_TO_PT },
  a4: { w: 210 * MM_TO_PT, h: 297 * MM_TO_PT },
  // 屏幕向版式：16:9 纵向 9:16（540×960pt = 7.5×13⅓in）；1:1 = 720×720pt（10in 平方）
  '16:9': { w: 540, h: 960 },
  '1:1': { w: 720, h: 720 },
};

/** 版式尺寸（pt）：纵向 = 基准，横向 = 宽高对调 */
export function layoutSizePt(
  preset: Exclude<LayoutPreset, 'adaptive'>,
  orientation: LayoutOrientation,
): Size {
  const base = LAYOUT_PT[preset];
  return orientation === 'landscape'
    ? { w: base.h, h: base.w }
    : { w: base.w, h: base.h };
}

/** DPI 钳制到 72–600 并取整（非法值回默认 300） */
export function clampDpi(dpi: number): number {
  if (!Number.isFinite(dpi)) return DPI_DEFAULT;
  return Math.min(DPI_MAX, Math.max(DPI_MIN, Math.round(dpi)));
}

/** 固定版式导出像素尺寸 = 版式尺寸（pt）× DPI / 72（四舍五入） */
export function dpiExportSize(sizePt: Size, dpi: number): SceneSize {
  const d = clampDpi(dpi);
  return {
    width: Math.round((sizePt.w * d) / 72),
    height: Math.round((sizePt.h * d) / 72),
  };
}

/**
 * 统一导出像素尺寸（Phase 4 D）：
 * - 自适应（或未传版式）＝旧口径 画布显示尺寸×倍率，输出与既往完全一致；
 * - 固定版式＝版式尺寸×DPI/72。
 */
export function exportPixelSize(
  scene: SceneSize,
  opts: { scale: number; layout?: LayoutSettings },
): SceneSize {
  const layout = opts.layout;
  if (!layout || layout.preset === 'adaptive') {
    return exportSize(scene, opts.scale);
  }
  return dpiExportSize(layoutSizePt(layout.preset, layout.orientation), layout.dpi);
}

/**
 * 版式内容适配框：场景坐标 → 版式页坐标（page = scene × k + o）。
 * 固定版式把整幅内容（图＋卡＋引线，场景坐标）contain 适配居中铺进版式页，
 * 不裁剪、不重排；自适应 = 场景即版式页（k=1, o=0，与旧口径逐像素一致）。
 */
export interface PageFrame {
  /** 版式页尺寸（pt；画布基准 1pt = 1px） */
  page: Size;
  /** 场景 → 版式页缩放（contain） */
  k: number;
  /** 场景 → 版式页偏移（内容居中） */
  ox: number;
  oy: number;
}

export function contentFrame(scene: SceneSize, layout?: LayoutSettings | null): PageFrame {
  const sw = scene.width;
  const sh = scene.height;
  if (!layout || layout.preset === 'adaptive' || sw <= 0 || sh <= 0) {
    return { page: { w: sw, h: sh }, k: 1, ox: 0, oy: 0 };
  }
  const page = layoutSizePt(layout.preset, layout.orientation);
  const k = Math.min(page.w / sw, page.h / sh);
  return { page, k, ox: (page.w - sw * k) / 2, oy: (page.h - sh * k) / 2 };
}

/** 场景坐标 → 版式页坐标 */
export function frameToPage(p: Pt, f: PageFrame): Pt {
  return { x: p.x * f.k + f.ox, y: p.y * f.k + f.oy };
}

/** 版式页坐标 → 场景坐标（打点/取色/拖卡命中换算用） */
export function frameToScene(p: Pt, f: PageFrame): Pt {
  return { x: (p.x - f.ox) / f.k, y: (p.y - f.oy) / f.k };
}
