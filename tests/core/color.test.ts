import { describe, expect, it } from 'vitest';
import {
  hexToRgb,
  meanColor,
  normalizeHex,
  parseHexInput,
  rgbToHex,
  sampleColor,
  type ImageDataLike,
} from '../../src/core/color';

function makeImage(width: number, height: number, fill: (x: number, y: number) => [number, number, number]): ImageDataLike {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = fill(x, y);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

describe('rgbToHex', () => {
  it('输出大写 #RRGGBB', () => {
    expect(rgbToHex({ r: 110, g: 127, b: 147 })).toBe('#6E7F93');
  });

  it('单字符分量补零', () => {
    expect(rgbToHex({ r: 0, g: 15, b: 255 })).toBe('#000FFF');
  });

  it('越界值钳制到 0..255', () => {
    expect(rgbToHex({ r: -5, g: 300, b: 12.4 })).toBe('#00FF0C');
  });
});

describe('hexToRgb / normalizeHex', () => {
  it('解析 6 位 HEX', () => {
    expect(hexToRgb('#6E7F93')).toEqual({ r: 110, g: 127, b: 147 });
  });

  it('解析 3 位 HEX', () => {
    expect(hexToRgb('#0fF')).toEqual({ r: 0, g: 255, b: 255 });
  });

  it('非法输入返回 null', () => {
    expect(hexToRgb('#12')).toBeNull();
    expect(hexToRgb('zzzzzz')).toBeNull();
  });

  it('normalizeHex 统一大写并允许省略 #', () => {
    expect(normalizeHex('6e7f93')).toBe('#6E7F93');
    expect(normalizeHex('  #0f0  ')).toBe('#00FF00');
    expect(normalizeHex('xyz')).toBeNull();
  });
});

describe('sampleColor（3×3 邻域均值）', () => {
  it('纯色区域返回原色', () => {
    const img = makeImage(5, 5, () => [110, 127, 147]);
    expect(sampleColor(img, 2, 2)).toEqual({ r: 110, g: 127, b: 147 });
  });

  it('按 3×3 邻域求平均', () => {
    // 3×3 中心为 255，周围为 0 → 均值 28.33 → 28
    const img = makeImage(3, 3, (x, y) => (x === 1 && y === 1 ? [255, 255, 255] : [0, 0, 0]));
    expect(sampleColor(img, 1, 1)).toEqual({ r: 28, g: 28, b: 28 });
  });

  it('边缘像素钳制取样（角点 3×3 全落在 2×2 内）', () => {
    const img = makeImage(2, 2, (x, y) => [x * 100, y * 100, 0]);
    // 角点 (0,0)：像素 (0,0),(1,0),(0,1),(1,1) 各出现多次，钳制后均值
    const c = sampleColor(img, 0, 0);
    // 3×3 钳制：r 分量 x=0 出现 6 次、x=1 出现 3 次 → (0*6 + 100*3)/9 = 33.3
    expect(c.r).toBe(33);
    expect(c.g).toBe(33);
    expect(c.b).toBe(0);
  });

  it('非整数坐标先取整', () => {
    const img = makeImage(4, 4, (x, y) => (x < 2 && y < 2 ? [10, 10, 10] : [20, 20, 20]));
    expect(sampleColor(img, 0.4, 0.4)).toEqual({ r: 10, g: 10, b: 10 });
  });
});

describe('parseHexInput（ZWORK-16 手改 HEX 校验）', () => {
  it('#RGB 三位展开为大写 6 位', () => {
    expect(parseHexInput('#abc')).toEqual({ valid: true, normalized: '#AABBCC' });
  });

  it('省略 # 的六位同样合法并归一化', () => {
    expect(parseHexInput('6e7f93')).toEqual({ valid: true, normalized: '#6E7F93' });
  });

  it('非法字符与空串不合法', () => {
    expect(parseHexInput('#12G456')).toEqual({ valid: false, normalized: null });
    expect(parseHexInput('')).toEqual({ valid: false, normalized: null });
    expect(parseHexInput('red')).toEqual({ valid: false, normalized: null });
  });

  it('输入中间态（#12G / #1234）不合法但由 UI 保留输入', () => {
    expect(parseHexInput('#12G').valid).toBe(false);
    expect(parseHexInput('#1234').valid).toBe(false);
    expect(parseHexInput('#1234').normalized).toBeNull();
  });
});

describe('meanColor（ZWORK-16 框选区域均值取色）', () => {
  it('纯色区域返回原色', () => {
    const img = makeImage(8, 8, () => [110, 127, 147]);
    expect(meanColor(img, { x: 2, y: 2, w: 4, h: 4 })).toEqual({ r: 110, g: 127, b: 147 });
  });

  it('混合区域按像素均值', () => {
    // 2×2：(0,0)=255 其余 0 → 均值 63.75 → 64
    const img = makeImage(2, 2, (x, y) => (x === 0 && y === 0 ? [255, 255, 255] : [0, 0, 0]));
    expect(meanColor(img, { x: 0, y: 0, w: 2, h: 2 })).toEqual({ r: 64, g: 64, b: 64 });
  });

  it('越界矩形钳制、空矩形退化为 1px', () => {
    const img = makeImage(4, 4, () => [10, 20, 30]);
    expect(meanColor(img, { x: -50, y: -50, w: 200, h: 200 })).toEqual({ r: 10, g: 20, b: 30 });
    expect(meanColor(img, { x: 1, y: 1, w: 0, h: 0 })).toEqual({ r: 10, g: 20, b: 30 });
  });

  it('超 1M 像素步进采样不溢出且结果合法', () => {
    const img = makeImage(1200, 1000, (x) => (x % 2 === 0 ? [0, 0, 0] : [200, 200, 200]));
    const c = meanColor(img, { x: 0, y: 0, w: 1200, h: 1000 });
    expect(c.r).toBeGreaterThanOrEqual(0);
    expect(c.r).toBeLessThanOrEqual(255);
  });
});
