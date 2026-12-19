import type { LayoutSettings, Pt, Size } from '../types/annotation';
import type { SceneSize } from './exportBase';

/**
 * 纸面与 DPI 导出（Phase 4 D · ZWORK-25；ZWORK-42 修订①收敛为固定 A4 横版）。
 *
 * 一口径（三处统一：画布纸面页底 / 规格书 / 独立导出）：
 * - 纸面固定 A4 横向（297×210mm = 841.89×595.28pt）；
 * - 导出 = 纸面（pt）× DPI / 72（300 DPI = 3508×2480px）。
 *
 * 版式比例（自适应/A0/A3/A4/16:9/1:1）与方向切换随修订退役：preset/orientation 换算
 * 收敛为下方固定 A4 横常量 PAGE_PT。内容经适配框 contain 铺进纸面（不裁剪、不重排）。
 */

/** 导出 DPI 下限（72 = 1:1 pt 口径） */
export const DPI_MIN = 72;
/** 导出 DPI 上限（600） */
export const DPI_MAX = 600;
/** 导出 DPI 默认值 */
export const DPI_DEFAULT = 300;

const MM_TO_PT = 72 / 25.4;

/** 固定纸面：A4 横向（297×210mm，ISO 216）；画布 / 规格书 / 导出三处同一张纸 */
export const PAGE_PT: Size = { w: 297 * MM_TO_PT, h: 210 * MM_TO_PT };

/** DPI 钳制到 72–600 并取整（非法值回默认 300） */
export function clampDpi(dpi: number): number {
  if (!Number.isFinite(dpi)) return DPI_DEFAULT;
  return Math.min(DPI_MAX, Math.max(DPI_MIN, Math.round(dpi)));
}

/** 版式尺寸（pt）× DPI / 72（四舍五入） */
export function dpiExportSize(sizePt: Size, dpi: number): SceneSize {
  const d = clampDpi(dpi);
  return {
    width: Math.round((sizePt.w * d) / 72),
    height: Math.round((sizePt.h * d) / 72),
  };
}

/**
 * 导出像素尺寸（一口径）：A4 横版纸面 × DPI / 72（300 DPI = 3508×2480px）。
 */
export function exportPixelSize(dpi: number): SceneSize {
  return dpiExportSize(PAGE_PT, dpi);
}

/**
 * 纸面内容适配框：场景坐标 → 纸面坐标（page = scene × k + o）。
 * 整幅内容（图＋卡＋引线，场景坐标）contain 适配居中铺进 A4 横版纸面，不裁剪、不重排。
 */
export interface PageFrame {
  /** 纸面尺寸（pt；画布基准 1pt = 1px） */
  page: Size;
  /** 场景 → 纸面缩放（contain） */
  k: number;
  /** 场景 → 纸面偏移（内容居中） */
  ox: number;
  oy: number;
}

export function contentFrame(scene: SceneSize): PageFrame {
  const sw = scene.width;
  const sh = scene.height;
  const page = PAGE_PT;
  if (sw <= 0 || sh <= 0) {
    return { page, k: 1, ox: 0, oy: 0 };
  }
  const k = Math.min(page.w / sw, page.h / sh);
  return { page, k, ox: (page.w - sw * k) / 2, oy: (page.h - sh * k) / 2 };
}

/** 场景坐标 → 纸面坐标 */
export function frameToPage(p: Pt, f: PageFrame): Pt {
  return { x: p.x * f.k + f.ox, y: p.y * f.k + f.oy };
}

/** 纸面坐标 → 场景坐标（打点/取色/拖卡命中换算用） */
export function frameToScene(p: Pt, f: PageFrame): Pt {
  return { x: (p.x - f.ox) / f.k, y: (p.y - f.oy) / f.k };
}

/** 版式设置缺省（ZWORK-42 修订①：只剩导出 DPI） */
export function defaultLayout(): LayoutSettings {
  return { dpi: DPI_DEFAULT };
}
