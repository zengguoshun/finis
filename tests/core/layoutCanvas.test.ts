import { describe, expect, it } from 'vitest';
import {
  clampDpi,
  contentFrame,
  defaultLayout,
  dpiExportSize,
  DPI_DEFAULT,
  DPI_MAX,
  DPI_MIN,
  exportPixelSize,
  frameToPage,
  frameToScene,
  PAGE_PT,
} from '../../src/core/layoutCanvas';

/** mm → pt（与纸面常量同口径：1mm = 72/25.4 pt） */
const mm = (v: number): number => (v * 72) / 25.4;

describe('固定纸面（ZWORK-42 修订①：版式比例/方向退役，全局 A4 横）', () => {
  it('PAGE_PT = A4 横向 297×210mm = 841.89×595.28pt', () => {
    expect(PAGE_PT.w).toBeCloseTo(mm(297), 6);
    expect(PAGE_PT.h).toBeCloseTo(mm(210), 6);
    expect(PAGE_PT.w).toBeCloseTo(841.89, 1);
    expect(PAGE_PT.h).toBeCloseTo(595.28, 1);
  });

  it('LayoutSettings 简化为 { dpi }，缺省 300', () => {
    expect(defaultLayout()).toEqual({ dpi: DPI_DEFAULT });
  });
});

describe('DPI 换算（A4 横版纸面 × DPI / 72）', () => {
  it('300 DPI = 3508×2480px（验收口径，三处 A4 统一）', () => {
    expect(dpiExportSize(PAGE_PT, 300)).toEqual({ width: 3508, height: 2480 });
    expect(exportPixelSize(300)).toEqual({ width: 3508, height: 2480 });
  });

  it('72 DPI = 纸面 pt 值取整；600 DPI 按换算放大', () => {
    // 72 DPI：px = pt（1:1pt 口径）
    expect(dpiExportSize(PAGE_PT, 72)).toEqual({
      width: Math.round(mm(297)),
      height: Math.round(mm(210)),
    });
    // 600 DPI：A4 横向 = 297/25.4×600 ≈ 7016，210/25.4×600 ≈ 4961
    expect(exportPixelSize(600)).toEqual({ width: 7016, height: 4961 });
  });

  it('DPI 钳制 72–600、取整、非法回默认 300', () => {
    expect(clampDpi(0)).toBe(DPI_MIN);
    expect(clampDpi(71)).toBe(DPI_MIN);
    expect(clampDpi(601)).toBe(DPI_MAX);
    expect(clampDpi(1000)).toBe(DPI_MAX);
    expect(clampDpi(299.6)).toBe(300);
    expect(clampDpi(Number.NaN)).toBe(DPI_DEFAULT);
    // 换算同样吃钳制后的 DPI
    expect(dpiExportSize(PAGE_PT, 10000)).toEqual(dpiExportSize(PAGE_PT, DPI_MAX));
    expect(dpiExportSize(PAGE_PT, 1)).toEqual(dpiExportSize(PAGE_PT, DPI_MIN));
    expect(exportPixelSize(10000)).toEqual(exportPixelSize(DPI_MAX));
  });

  it('导出尺寸只取决于 DPI（纸面固定后旧倍率口径无锚点，倍率 seg 退役）', () => {
    expect(exportPixelSize(DPI_DEFAULT)).toEqual({ width: 3508, height: 2480 });
  });
});

describe('纸面内容适配框（contain 居中）', () => {
  it('contain 适配：内容完整落在 A4 横版纸面内且居中', () => {
    const scene = { width: 1125, height: 844 };
    const f = contentFrame(scene);
    expect(f.page).toEqual(PAGE_PT);
    expect(f.k).toBeCloseTo(Math.min(PAGE_PT.w / 1125, PAGE_PT.h / 844), 10);
    expect(1125 * f.k).toBeLessThanOrEqual(PAGE_PT.w + 1e-9);
    expect(844 * f.k).toBeLessThanOrEqual(PAGE_PT.h + 1e-9);
    // 居中：两侧留白相等
    expect(f.ox).toBeCloseTo((PAGE_PT.w - 1125 * f.k) / 2, 10);
    expect(f.oy).toBeCloseTo((PAGE_PT.h - 844 * f.k) / 2, 10);
  });

  it('frameToPage / frameToScene 互逆（打点命中不漂移）', () => {
    const f = contentFrame({ width: 1125, height: 844 });
    const p = { x: 123.4, y: 567.8 };
    const back = frameToScene(frameToPage(p, f), f);
    expect(back.x).toBeCloseTo(p.x, 8);
    expect(back.y).toBeCloseTo(p.y, 8);
  });

  it('退化场景尺寸不炸（k=1 占位）', () => {
    expect(contentFrame({ width: 0, height: 0 })).toEqual({
      page: PAGE_PT,
      k: 1,
      ox: 0,
      oy: 0,
    });
  });
});
