import { describe, expect, it } from 'vitest';
import {
  deltaE76,
  deltaE2000,
  hexToLab,
  labToHex,
  labToRgb,
  rgbToLab,
  type LabColor,
} from '../../src/core/colorScience';

describe('rgbToLab / hexToLab', () => {
  it('白色 → L=100, a=b=0', () => {
    const lab = hexToLab('#FFFFFF')!;
    expect(lab.L).toBeCloseTo(100, 2);
    expect(lab.a).toBeCloseTo(0, 2);
    expect(lab.b).toBeCloseTo(0, 2);
  });

  it('黑色 → L=0, a=b=0', () => {
    const lab = hexToLab('#000000')!;
    expect(lab.L).toBeCloseTo(0, 2);
    expect(lab.a).toBeCloseTo(0, 2);
    expect(lab.b).toBeCloseTo(0, 2);
  });

  it('中性灰 #808080 → L≈53.59, a=b=0（D65 参考值）', () => {
    const lab = hexToLab('#808080')!;
    expect(lab.L).toBeCloseTo(53.585, 2);
    expect(lab.a).toBeCloseTo(0, 2);
    expect(lab.b).toBeCloseTo(0, 2);
  });

  it('#FF0000 → Lab(53.24, 80.09, 67.20)（D65 参考值）', () => {
    const lab = hexToLab('#FF0000')!;
    expect(lab.L).toBeCloseTo(53.2408, 2);
    expect(lab.a).toBeCloseTo(80.0925, 2);
    expect(lab.b).toBeCloseTo(67.2032, 2);
  });

  it('非法色值返回 null', () => {
    expect(hexToLab('red')).toBeNull();
    expect(hexToLab('#12G456')).toBeNull();
    expect(hexToLab('')).toBeNull();
  });

  it('rgbToLab 与 hexToLab 同源', () => {
    const a = rgbToLab({ r: 110, g: 127, b: 147 });
    const b = hexToLab('#6E7F93')!;
    expect(a.L).toBeCloseTo(b.L, 6);
    expect(a.a).toBeCloseTo(b.a, 6);
    expect(a.b).toBeCloseTo(b.b, 6);
  });
});

describe('labToRgb / labToHex 往返', () => {
  const samples = [
    '#FFFFFF',
    '#000000',
    '#808080',
    '#FF0000',
    '#00FF00',
    '#0000FF',
    '#6E7F93',
    '#C6F24E',
    '#1B2A16',
  ];

  it('hex → lab → hex 往返一致', () => {
    for (const hex of samples) {
      expect(labToHex(hexToLab(hex)!)).toBe(hex);
    }
  });

  it('labToRgb 输出钳制到 0..255', () => {
    const rgb = labToRgb({ L: 200, a: 200, b: -200 });
    for (const v of [rgb.r, rgb.g, rgb.b]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(255);
    }
  });
});

describe('deltaE76（CIE76）', () => {
  it('同色 → 0', () => {
    expect(deltaE76({ L: 50, a: 2, b: -3 }, { L: 50, a: 2, b: -3 })).toBe(0);
  });

  it('简单直角距离', () => {
    expect(deltaE76({ L: 50, a: 0, b: 0 }, { L: 50, a: 3, b: 4 })).toBeCloseTo(5, 6);
  });

  it('对称', () => {
    const p: LabColor = { L: 30, a: 12, b: -7 };
    const q: LabColor = { L: 41, a: 8, b: 3 };
    expect(deltaE76(p, q)).toBeCloseTo(deltaE76(q, p), 12);
  });
});

/**
 * CIEDE2000 参考实现对照：Sharma, Wu & Dalal (2005) Table I 全部 34 对
 * （ciede2000testdata.txt，作者官网发布，期望值保留 4 位小数，实现误差 < 1e-4）。
 */
const SHARMA_PAIRS: [number, number, number, number, number, number, number][] = [
  [50, 2.6772, -79.7751, 50, 0, -82.7485, 2.0425],
  [50, 3.1571, -77.2803, 50, 0, -82.7485, 2.8615],
  [50, 2.8361, -74.02, 50, 0, -82.7485, 3.4412],
  [50, -1.3802, -84.2814, 50, 0, -82.7485, 1.0],
  [50, -1.1848, -84.8006, 50, 0, -82.7485, 1.0],
  [50, -0.9009, -85.5211, 50, 0, -82.7485, 1.0],
  [50, 0, 0, 50, -1, 2, 2.3669],
  [50, -1, 2, 50, 0, 0, 2.3669],
  [50, 2.49, -0.001, 50, -2.49, 0.0009, 7.1792],
  [50, 2.49, -0.001, 50, -2.49, 0.001, 7.1792],
  [50, 2.49, -0.001, 50, -2.49, 0.0011, 7.2195],
  [50, 2.49, -0.001, 50, -2.49, 0.0012, 7.2195],
  [50, -0.001, 2.49, 50, 0.0009, -2.49, 4.8045],
  [50, -0.001, 2.49, 50, 0.001, -2.49, 4.8045],
  [50, -0.001, 2.49, 50, 0.0011, -2.49, 4.7461],
  [50, 2.5, 0, 50, 0, -2.5, 4.3065],
  [50, 2.5, 0, 73, 25, -18, 27.1492],
  [50, 2.5, 0, 61, -5, 29, 22.8977],
  [50, 2.5, 0, 56, -27, -3, 31.903],
  [50, 2.5, 0, 58, 24, 15, 19.4535],
  [50, 2.5, 0, 50, 3.1736, 0.5854, 1.0],
  [50, 2.5, 0, 50, 3.2972, 0, 1.0],
  [50, 2.5, 0, 50, 1.8634, 0.5757, 1.0],
  [50, 2.5, 0, 50, 3.2592, 0.335, 1.0],
  [60.2574, -34.0099, 36.2677, 60.4626, -34.1751, 39.4387, 1.2644],
  [63.0109, -31.0961, -5.8663, 62.8187, -29.7946, -4.0864, 1.263],
  [61.2901, 3.7196, -5.3901, 61.4292, 2.248, -4.962, 1.8731],
  [35.0831, -44.1164, 3.7933, 35.0232, -40.0716, 1.5901, 1.8645],
  [22.7233, 20.0904, -46.694, 23.0331, 14.973, -42.5619, 2.0373],
  [36.4612, 47.858, 18.3852, 36.2715, 50.5065, 21.2231, 1.4146],
  [90.8027, -2.0831, 1.441, 91.1528, -1.6435, 0.0447, 1.4441],
  [90.9257, -0.5406, -0.9208, 88.6381, -0.8985, -0.7239, 1.5381],
  [6.7747, -0.2908, -2.4247, 5.8714, -0.0985, -2.2286, 0.6377],
  [2.0776, 0.0795, -1.135, 0.9033, -0.0636, -0.5514, 0.9082],
];

describe('deltaE2000（CIEDE2000，Sharma 参考数据）', () => {
  it.each(SHARMA_PAIRS.map((p, i) => [i + 1, ...p] as const))(
    '第 %i 对：(%f,%f,%f) vs (%f,%f,%f) = %f',
    (_i, L1, a1, b1, L2, a2, b2, expected) => {
      const got = deltaE2000({ L: L1, a: a1, b: b1 }, { L: L2, a: a2, b: b2 });
      expect(Math.abs(got - expected)).toBeLessThan(1e-4);
    },
  );

  it('同色 → 0', () => {
    const lab: LabColor = { L: 42, a: -7, b: 13 };
    expect(deltaE2000(lab, lab)).toBe(0);
  });

  it('对称性（交换输入结果一致）', () => {
    for (const [L1, a1, b1, L2, a2, b2] of SHARMA_PAIRS) {
      const p = deltaE2000({ L: L1, a: a1, b: b1 }, { L: L2, a: a2, b: b2 });
      const q = deltaE2000({ L: L2, a: a2, b: b2 }, { L: L1, a: a1, b: b1 });
      expect(Math.abs(p - q)).toBeLessThan(1e-9);
    }
  });
});
