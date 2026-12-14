import { describe, expect, it } from 'vitest';
import {
  clampDpi,
  contentFrame,
  dpiExportSize,
  DPI_DEFAULT,
  DPI_MAX,
  DPI_MIN,
  exportPixelSize,
  frameToPage,
  frameToScene,
  layoutSizePt,
} from '../../src/core/layoutCanvas';
import { exportSize } from '../../src/core/exportBase';
import type { LayoutSettings } from '../../src/types/annotation';

const adaptive: LayoutSettings = {
  preset: 'adaptive',
  orientation: 'portrait',
  dpi: DPI_DEFAULT,
};
const a4Portrait: LayoutSettings = {
  preset: 'a4',
  orientation: 'portrait',
  dpi: 300,
};

/** mm → pt（与版式尺寸表同口径：1mm = 72/25.4 pt） */
const mm = (v: number): number => (v * 72) / 25.4;

describe('版式尺寸表（Phase 4 D）', () => {
  it('A 系列按 ISO 216 毫米尺寸换算为 pt（纵向基准）', () => {
    expect(layoutSizePt('a0', 'portrait').w).toBeCloseTo(mm(841), 6);
    expect(layoutSizePt('a0', 'portrait').h).toBeCloseTo(mm(1189), 6);
    expect(layoutSizePt('a3', 'portrait').w).toBeCloseTo(mm(297), 6);
    expect(layoutSizePt('a3', 'portrait').h).toBeCloseTo(mm(420), 6);
    expect(layoutSizePt('a4', 'portrait').w).toBeCloseTo(mm(210), 6);
    expect(layoutSizePt('a4', 'portrait').h).toBeCloseTo(mm(297), 6);
  });

  it('横向 = 纵向宽高对调（1:1 与方向无关）', () => {
    expect(layoutSizePt('a4', 'landscape')).toEqual({
      w: layoutSizePt('a4', 'portrait').h,
      h: layoutSizePt('a4', 'portrait').w,
    });
    expect(layoutSizePt('16:9', 'landscape')).toEqual({ w: 960, h: 540 });
    expect(layoutSizePt('16:9', 'portrait')).toEqual({ w: 540, h: 960 });
    expect(layoutSizePt('1:1', 'landscape')).toEqual({ w: 720, h: 720 });
    expect(layoutSizePt('1:1', 'portrait')).toEqual({ w: 720, h: 720 });
  });
});

describe('DPI 换算（版式尺寸 × DPI / 72）', () => {
  it('A4 纵向 300 DPI = 2480×3508px（验收口径），横向对调', () => {
    expect(dpiExportSize(layoutSizePt('a4', 'portrait'), 300)).toEqual({
      width: 2480,
      height: 3508,
    });
    expect(dpiExportSize(layoutSizePt('a4', 'landscape'), 300)).toEqual({
      width: 3508,
      height: 2480,
    });
  });

  it('16:9 / 1:1 各一例尺寸正确', () => {
    // 16:9 横向 960×540pt @300DPI = 4000×2250px
    expect(dpiExportSize(layoutSizePt('16:9', 'landscape'), 300)).toEqual({
      width: 4000,
      height: 2250,
    });
    // 1:1 720×720pt @300DPI = 3000×3000px
    expect(dpiExportSize(layoutSizePt('1:1', 'portrait'), 300)).toEqual({
      width: 3000,
      height: 3000,
    });
  });

  it('72 DPI = 版式 pt 值取整；600 DPI 按换算放大', () => {
    // 72 DPI：px = pt（1:1pt 口径）
    const a4 = layoutSizePt('a4', 'portrait');
    expect(dpiExportSize(a4, 72)).toEqual({
      width: Math.round(mm(210)),
      height: Math.round(mm(297)),
    });
    // 600 DPI：A4 纵向 = 210/25.4×600 ≈ 4961，297/25.4×600 ≈ 7016
    expect(dpiExportSize(a4, 600)).toEqual({ width: 4961, height: 7016 });
    expect(dpiExportSize(layoutSizePt('16:9', 'landscape'), 600)).toEqual({
      width: 8000,
      height: 4500,
    });
  });

  it('DPI 钳制 72–600、取整、非法回默认 300', () => {
    expect(clampDpi(0)).toBe(DPI_MIN);
    expect(clampDpi(71)).toBe(DPI_MIN);
    expect(clampDpi(601)).toBe(DPI_MAX);
    expect(clampDpi(1000)).toBe(DPI_MAX);
    expect(clampDpi(299.6)).toBe(300);
    expect(clampDpi(Number.NaN)).toBe(DPI_DEFAULT);
    // 换算同样吃钳制后的 DPI
    const a4 = layoutSizePt('a4', 'portrait');
    expect(dpiExportSize(a4, 10000)).toEqual(dpiExportSize(a4, DPI_MAX));
    expect(dpiExportSize(a4, 1)).toEqual(dpiExportSize(a4, DPI_MIN));
  });
});

describe('自适应 = 旧倍率口径（输出一致）', () => {
  const scene = { width: 1125, height: 844 };

  it('自适应版式下 exportPixelSize 与 exportSize（画布显示尺寸×倍率）完全一致', () => {
    for (const scale of [1, 2, 4] as const) {
      expect(exportPixelSize(scene, { scale, layout: adaptive })).toEqual(
        exportSize(scene, scale),
      );
    }
  });

  it('未传版式同样回退旧口径', () => {
    for (const scale of [1, 2, 4] as const) {
      expect(exportPixelSize(scene, { scale })).toEqual(exportSize(scene, scale));
    }
  });

  it('固定版式走 DPI 口径（不乘倍率）', () => {
    expect(exportPixelSize(scene, { scale: 2, layout: a4Portrait })).toEqual({
      width: 2480,
      height: 3508,
    });
    expect(exportPixelSize(scene, { scale: 4, layout: a4Portrait })).toEqual({
      width: 2480,
      height: 3508,
    });
  });
});

describe('版式内容适配框（contain 居中）', () => {
  it('自适应 = 场景即版式页（恒等）', () => {
    const f = contentFrame({ width: 1125, height: 844 }, adaptive);
    expect(f).toEqual({ page: { w: 1125, h: 844 }, k: 1, ox: 0, oy: 0 });
    expect(contentFrame({ width: 1125, height: 844 }, null).k).toBe(1);
  });

  it('固定版式 contain 适配：内容完整落在版式页内且居中', () => {
    const f = contentFrame({ width: 1125, height: 844 }, a4Portrait);
    const page = layoutSizePt('a4', 'portrait');
    expect(f.page).toEqual(page);
    expect(f.k).toBeCloseTo(Math.min(page.w / 1125, page.h / 844), 10);
    expect(1125 * f.k).toBeLessThanOrEqual(page.w + 1e-9);
    expect(844 * f.k).toBeLessThanOrEqual(page.h + 1e-9);
    // 居中：两侧留白相等
    expect(f.ox).toBeCloseTo((page.w - 1125 * f.k) / 2, 10);
    expect(f.oy).toBeCloseTo((page.h - 844 * f.k) / 2, 10);
  });

  it('frameToPage / frameToScene 互逆（打点命中不漂移）', () => {
    const f = contentFrame({ width: 1125, height: 844 }, a4Portrait);
    const p = { x: 123.4, y: 567.8 };
    const back = frameToScene(frameToPage(p, f), f);
    expect(back.x).toBeCloseTo(p.x, 8);
    expect(back.y).toBeCloseTo(p.y, 8);
  });
});
