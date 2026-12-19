import { describe, expect, it } from 'vitest';
import {
  buildClownAnnotations,
  segmentClown,
  type ClownRegion,
} from '../../src/core/clown';
import { rgbToHex, type ImageDataLike } from '../../src/core/color';
import { CARD_GAP, CARD_H, CARD_W } from '../../src/core/constants';

function makeImage(
  width: number,
  height: number,
  fill: (x: number, y: number) => [number, number, number],
): ImageDataLike {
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

interface Block {
  hex: string;
  rgb: [number, number, number];
  rect: [number, number, number, number];
  center: [number, number];
}

const B = (
  hex: string,
  rect: [number, number, number, number],
): Block => {
  const s = hex.replace(/^#/, '');
  return {
    hex,
    rgb: [
      parseInt(s.slice(0, 2), 16),
      parseInt(s.slice(2, 4), 16),
      parseInt(s.slice(4, 6), 16),
    ],
    rect,
    center: [(rect[0] + rect[2] - 1) / 2, (rect[1] + rect[3] - 1) / 2],
  };
};

/** 40×30 六色块分区图（A/F 贴左角、B 贴上边、D 贴下边、E 贴右角、C 内部） */
const PARTITION: Block[] = [
  B('#FF0000', [0, 0, 12, 18]), // A 贴左+上
  B('#AF52DE', [0, 18, 12, 30]), // F 贴左+下
  B('#00FF00', [12, 0, 28, 6]), // B 贴上边
  B('#FFFF00', [12, 6, 28, 14]), // C 内部
  B('#0000FF', [12, 14, 28, 30]), // D 贴下边
  B('#00FFFF', [28, 0, 40, 30]), // E 贴右+上+下
];

function partitionImage(): ImageDataLike {
  return makeImage(40, 30, (x, y) => {
    for (const b of PARTITION) {
      const [x0, y0, x1, y1] = b.rect;
      if (x >= x0 && x < x1 && y >= y0 && y < y1) return b.rgb;
    }
    throw new Error(`(${x},${y}) 未被分区覆盖`);
  });
}

function hexes(regions: ClownRegion[]): string[] {
  return regions.map((r) => r.hex);
}

describe('segmentClown（6 色块分区图：数量一致、边界块不漏不重）', () => {
  const regions = segmentClown(partitionImage());

  it('自动建标数量与色块数一致（含 4 个贴边/贴角块，不漏）', () => {
    expect(regions).toHaveLength(6);
  });

  it('每块恰好出现一次，不重：面积逐块精确、总和 = 图像像素数', () => {
    const byHex = new Map(regions.map((r) => [r.hex, r]));
    expect(new Set(hexes(regions)).size).toBe(6);
    for (const b of PARTITION) {
      const r = byHex.get(b.hex);
      expect(r, `色块 ${b.hex} 存在`).toBeDefined();
      const [x0, y0, x1, y1] = b.rect;
      expect(r!.area).toBe((x1 - x0) * (y1 - y0));
    }
    expect(regions.reduce((s, r) => s + r.area, 0)).toBe(40 * 30);
  });

  it('锚点落位准确：落在各自色块内、距块中心 ≤ 1px', () => {
    for (const r of regions) {
      const b = PARTITION.find((p) => p.hex === r.hex)!;
      expect(Math.abs(r.anchor.x - b.center[0])).toBeLessThanOrEqual(1);
      expect(Math.abs(r.anchor.y - b.center[1])).toBeLessThanOrEqual(1);
    }
  });

  it('输出按阅读顺序编号（锚点自上而下、从左到右）', () => {
    expect(hexes(regions)).toEqual([
      '#00FF00', // B (19,2)
      '#FF0000', // A (5,8)
      '#FFFF00', // C (19,9)
      '#00FFFF', // E (33,14)
      '#0000FF', // D (19,21)
      '#AF52DE', // F (5,23)
    ]);
  });

  it('主色 = 色块色（大写 #RRGGBB），外接矩形与色块一致', () => {
    for (const r of regions) {
      const b = PARTITION.find((p) => p.hex === r.hex)!;
      expect(r.hex).toBe(rgbToHex(r.color));
      expect([r.bounds.x, r.bounds.y, r.bounds.x + r.bounds.w, r.bounds.y + r.bounds.h]).toEqual(
        b.rect,
      );
    }
  });
});

describe('segmentClown（连通性与容差）', () => {
  it('同色不相连的区域分别建标（不合并、不重复）', () => {
    // 30×20：红 | 绿 | 红，两块红互不相连
    const img = makeImage(30, 20, (x) =>
      x < 10 ? [255, 0, 0] : x < 20 ? [0, 255, 0] : [255, 0, 0],
    );
    const regions = segmentClown(img);
    expect(regions).toHaveLength(3);
    expect(hexes(regions)).toEqual(['#FF0000', '#00FF00', '#FF0000']);
    const reds = regions.filter((r) => r.hex === '#FF0000');
    expect(reds[0].anchor.x).toBeLessThan(reds[1].anchor.x);
    expect(reds[0].area).toBe(200);
    expect(reds[1].area).toBe(200);
  });

  it('容差抗噪：±10 抖动的平色块不碎裂（seed 容差合并）', () => {
    // 30×20：左红右蓝，各通道 ±10 确定性抖动
    const jitter = (x: number, y: number) => ((x * 7 + y * 13) % 21) - 10;
    const img = makeImage(30, 20, (x, y) => {
      const j = jitter(x, y);
      return x < 15
        ? [255 + j, j, j]
        : [j, j, 255 + j];
    });
    const regions = segmentClown(img);
    expect(regions).toHaveLength(2);
    expect(regions[0].area).toBe(300);
    expect(regions[1].area).toBe(300);
  });
});

describe('segmentClown（碎屑剔除与吸收：完整划分）', () => {
  const speckImg = () => {
    // 30×20 纯红 + 中心偏右 2×2 绿噪点（不落在锚点上）
    const img = makeImage(30, 20, () => [255, 0, 0]);
    for (const [x, y] of [[26, 16], [27, 16], [26, 17], [27, 17]] as Array<[number, number]>) {
      const i = (y * 30 + x) * 4;
      img.data[i] = 0;
      img.data[i + 1] = 255;
      img.data[i + 2] = 0;
    }
    return img;
  };

  it('面积 < minArea 的噪点块剔除并就近并入邻块（面积完整划分）', () => {
    const regions = segmentClown(speckImg());
    expect(regions).toHaveLength(1);
    expect(regions[0].hex).toBe('#FF0000');
    expect(regions[0].area).toBe(600);
  });

  it('minArea / minThickness 可配置：放开后噪点块独立建标', () => {
    const regions = segmentClown(speckImg(), { minArea: 1, minThickness: 1 });
    expect(regions).toHaveLength(2);
    expect(hexes(regions).sort()).toEqual(['#00FF00', '#FF0000']);
  });

  it('最深内距 < minThickness 的细边条（抗锯齿残留）剔除并吸收', () => {
    // 44×40：红 | 2px 绿细条 | 蓝——细条面积 80 ≥ minArea，但厚度不足
    const img = makeImage(44, 40, (x) =>
      x < 20 ? [255, 0, 0] : x < 22 ? [0, 255, 0] : [0, 0, 255],
    );
    const regions = segmentClown(img);
    expect(regions).toHaveLength(2);
    expect(hexes(regions)).toEqual(['#FF0000', '#0000FF']);
    expect(regions.reduce((s, r) => s + r.area, 0)).toBe(44 * 40);
  });

  it('识别不到有效色块时返回空数组', () => {
    // 10×10 全是孤立噪点网格（每块面积 1）
    const img = makeImage(10, 10, (x, y) =>
      (x + y) % 2 === 0 ? [255, 0, 0] : [0, 0, 255],
    );
    expect(segmentClown(img)).toEqual([]);
  });
});

describe('segmentClown（凹形色块锚点落在块内）', () => {
  it('L 形色块锚点落在厚臂内（质心在缺口外也不落错）', () => {
    // 40×30 绿底 + 红 L 形：横臂 x[4,22) y[4,10)，竖臂 x[4,10) y[4,22)
    const inL = (x: number, y: number) =>
      (x >= 4 && x < 22 && y >= 4 && y < 10) || (x >= 4 && x < 10 && y >= 4 && y < 22);
    const img = makeImage(40, 30, (x, y) => (inL(x, y) ? [255, 0, 0] : [0, 255, 0]));
    const regions = segmentClown(img);
    expect(regions).toHaveLength(2);
    const red = regions.find((r) => r.hex === '#FF0000')!;
    const green = regions.find((r) => r.hex === '#00FF00')!;
    expect(red.area).toBe(180);
    // 锚点落在 L 形块内（取样像素即红色）
    expect(inL(red.anchor.x, red.anchor.y)).toBe(true);
    expect(inL(green.anchor.x, green.anchor.y)).toBe(false);
  });
});

describe('buildClownAnnotations（每色块一锚点＋标注卡，锚点取块中心色值并锁定）', () => {
  const img = partitionImage();
  const regions = segmentClown(img);
  let seq = 0;
  const annotations = buildClownAnnotations(img, regions, {
    fitScale: 0.5,
    bounds: { w: 400, h: 300 },
    nextIndex: 5,
    makeId: () => `clown-${seq++}`,
  });

  it('建标数量与色块数一致，编号从 nextIndex 连续递增', () => {
    expect(annotations).toHaveLength(6);
    expect(annotations.map((a) => a.index)).toEqual([5, 6, 7, 8, 9, 10]);
    expect(annotations.map((a) => a.id)).toEqual([
      'clown-0',
      'clown-1',
      'clown-2',
      'clown-3',
      'clown-4',
      'clown-5',
    ]);
  });

  it('锚点取色块中心色值（3×3 均色），场景坐标 = 自然像素序号 × fitScale', () => {
    annotations.forEach((a, i) => {
      const r = regions[i];
      expect(a.color.hex).toBe(r.hex);
      expect(a.anchor.x).toBeCloseTo(r.anchor.x * 0.5);
      expect(a.anchor.y).toBeCloseTo(r.anchor.y * 0.5);
    });
  });

  it('锚点默认锁定、卡片默认展开（可解锁微调）', () => {
    for (const a of annotations) {
      expect(a.anchorLocked).toBe(true);
      expect('collapsed' in a).toBe(false);
    }
  });

  it('默认级联落位：卡片互不重叠且在场景边距内', () => {
    for (const a of annotations) {
      expect(a.cardPos.x).toBeGreaterThanOrEqual(24);
      expect(a.cardPos.y).toBeGreaterThanOrEqual(24);
      expect(a.cardPos.x).toBeLessThanOrEqual(400 - CARD_W - 24);
    }
    for (let i = 0; i < annotations.length; i++) {
      for (let j = i + 1; j < annotations.length; j++) {
        const a = annotations[i].cardPos;
        const b = annotations[j].cardPos;
        const overlapX = a.x < b.x + CARD_W && b.x < a.x + CARD_W;
        const gapY = a.y < b.y + CARD_H + CARD_GAP && b.y < a.y + CARD_H + CARD_GAP;
        expect(overlapX && gapY).toBe(false);
      }
    }
  });

  it('自定义落位策略生效（如一键整理双列）', () => {
    const custom = buildClownAnnotations(img, regions.slice(0, 2), {
      fitScale: 1,
      bounds: { w: 400, h: 300 },
      place: (items) => new Map(items.map((it) => [it.id, { x: 8, y: 8 }])),
    });
    expect(custom.map((a) => a.cardPos)).toEqual([
      { x: 8, y: 8 },
      { x: 8, y: 8 },
    ]);
  });
});
