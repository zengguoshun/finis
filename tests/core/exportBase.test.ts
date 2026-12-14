import { describe, expect, it } from 'vitest';
import {
  buildExportFilename,
  exportSize,
  withExportExt,
} from '../../src/core/exportBase';

describe('exportSize（拍板②：导出分辨率 = 画布显示尺寸 × 倍率，裁剪超出部分）', () => {
  const scene = { width: 1125, height: 844 };

  it('1x 与画布显示尺寸一致', () => {
    expect(exportSize(scene, 1)).toEqual({ width: 1125, height: 844 });
  });

  it('2x（默认）放大一倍', () => {
    expect(exportSize(scene, 2)).toEqual({ width: 2250, height: 1688 });
  });

  it('4x 放大三倍于 1x', () => {
    expect(exportSize(scene, 4)).toEqual({ width: 4500, height: 3376 });
  });

  it('小数场景尺寸取整', () => {
    expect(exportSize({ width: 1125.5, height: 844.4 }, 2)).toEqual({
      width: 2251,
      height: 1689,
    });
  });

  it('分辨率只取决于场景尺寸与倍率（不因卡片越界而扩展画布）', () => {
    const a = exportSize(scene, 2);
    const b = exportSize(scene, 2);
    expect(a).toEqual(b);
    expect(a.width).toBe(scene.width * 2);
  });
});

describe('buildExportFilename（三格式统一规则 ${basename}-Finis-${YYYYMMDD}.${format}）', () => {
  it('PNG：格式为 ${basename}-Finis-${YYYYMMDD}.png', () => {
    const name = buildExportFilename('产品图', 'png', new Date(2026, 11, 9));
    expect(name).toBe('产品图-Finis-20261209.png');
  });

  it('SVG 同规则换扩展名', () => {
    const name = buildExportFilename('产品图', 'svg', new Date(2026, 11, 9));
    expect(name).toBe('产品图-Finis-20261209.svg');
  });

  it('PDF 同规则换扩展名', () => {
    const name = buildExportFilename('demo', 'pdf', new Date(2026, 11, 9));
    expect(name).toBe('demo-Finis-20261209.pdf');
  });

  it('日期补零', () => {
    const name = buildExportFilename('demo', 'png', new Date(2026, 0, 5));
    expect(name).toBe('demo-Finis-20260105.png');
  });

  it('缺省格式为 png（兼容旧调用）', () => {
    const name = buildExportFilename('demo', undefined, new Date(2026, 11, 9));
    expect(name).toBe('demo-Finis-20261209.png');
  });
});

describe('withExportExt（手输文件名统一扩展名）', () => {
  it('无扩展名追加当前格式扩展名', () => {
    expect(withExportExt('我的图', 'svg')).toBe('我的图.svg');
  });

  it('已知导出扩展名被替换为目标格式', () => {
    expect(withExportExt('a.png', 'pdf')).toBe('a.pdf');
    expect(withExportExt('a.SVG', 'png')).toBe('a.png');
  });

  it('其余点号保留，仅补扩展名', () => {
    expect(withExportExt('产品图.v2', 'png')).toBe('产品图.v2.png');
  });

  it('去首尾空白', () => {
    expect(withExportExt('  a  ', 'pdf')).toBe('a.pdf');
  });
});
