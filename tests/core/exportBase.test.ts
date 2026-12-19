import { describe, expect, it } from 'vitest';
import {
  buildExportFilename,
  withExportExt,
} from '../../src/core/exportBase';

// ZWORK-42 修订①：exportSize（画布显示尺寸×倍率）随倍率口径退役——纸面固定 A4 横后
// 导出尺寸一口径为 A4 横版纸面 × DPI/72（断言见 tests/core/layoutCanvas.test.ts）。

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
