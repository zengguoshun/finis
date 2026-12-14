import { describe, expect, it } from 'vitest';
import {
  clampZoom,
  fitViewport,
  screenDeltaToScene,
  screenToScene,
  sceneToScreen,
  zoomAt,
  zoomBy,
  ZOOM_MAX,
  ZOOM_MIN,
  type Viewport,
} from '../../src/core/viewport';
import { sampleColor, type ImageDataLike } from '../../src/core/color';
import { buildLeader } from '../../src/core/geometry';
import { CARD_H, CARD_W } from '../../src/core/constants';

/** 造一张 4×4 渐变图（每个像素 RGB 各不相同） */
function makeImage(): ImageDataLike {
  const width = 4;
  const height = 4;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      data[i] = x * 60 + y * 5;
      data[i + 1] = y * 60 + x * 5;
      data[i + 2] = (x + y) * 30;
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

const ZOOMS = [ZOOM_MIN, 0.37, 0.5, 1, 2, 3.3, ZOOM_MAX];
const PANS: Array<{ x: number; y: number }> = [
  { x: 0, y: 0 },
  { x: -321.5, y: 123.25 },
  { x: 1024, y: -768 },
];

describe('clampZoom（25% ~ 400%）', () => {
  it('区间内保持不变', () => {
    expect(clampZoom(0.25)).toBe(0.25);
    expect(clampZoom(1)).toBe(1);
    expect(clampZoom(4)).toBe(4);
    expect(clampZoom(2.34)).toBe(2.34);
  });

  it('超出区间钳制', () => {
    expect(clampZoom(0.01)).toBe(ZOOM_MIN);
    expect(clampZoom(99)).toBe(ZOOM_MAX);
  });
});

describe('screenToScene / sceneToScreen（屏幕与标注层同源换算）', () => {
  it('任意缩放与平移下互为逆运算', () => {
    const p = { x: 123.456, y: -78.9 };
    for (const zoom of ZOOMS) {
      for (const pan of PANS) {
        const view: Viewport = { zoom, pan };
        const back = screenToScene(sceneToScreen(p, view), view);
        expect(back.x).toBeCloseTo(p.x, 6);
        expect(back.y).toBeCloseTo(p.y, 6);

        const s = { x: -42.2, y: 314.15 };
        const back2 = sceneToScreen(screenToScene(s, view), view);
        expect(back2.x).toBeCloseTo(s.x, 6);
        expect(back2.y).toBeCloseTo(s.y, 6);
      }
    }
  });

  it('1:1 且无平移时为恒等', () => {
    const view: Viewport = { zoom: 1, pan: { x: 0, y: 0 } };
    expect(screenToScene({ x: 50, y: 60 }, view)).toEqual({ x: 50, y: 60 });
    expect(sceneToScreen({ x: 50, y: 60 }, view)).toEqual({ x: 50, y: 60 });
  });
});

describe('zoomAt / zoomBy（以屏幕点为锚，滚轮缩放不漂移）', () => {
  it('锚点下的场景点缩放前后停留在同一屏幕位置', () => {
    const start: Viewport = { zoom: 1, pan: { x: -20, y: 40 } };
    const anchorScreen = { x: 333, y: 222 };
    for (const target of ZOOMS) {
      const next = zoomAt(start, target, anchorScreen);
      const scenePt = screenToScene(anchorScreen, start);
      const after = sceneToScreen(scenePt, next);
      expect(after.x).toBeCloseTo(anchorScreen.x, 6);
      expect(after.y).toBeCloseTo(anchorScreen.y, 6);
    }
  });

  it('zoomBy = zoomAt(zoom × factor)', () => {
    const start: Viewport = { zoom: 1.6, pan: { x: 10, y: -30 } };
    const pt = { x: 200, y: 100 };
    const byStep = zoomBy(start, 1.25, pt);
    const byTarget = zoomAt(start, 1.6 * 1.25, pt);
    expect(byStep.zoom).toBeCloseTo(byTarget.zoom, 10);
    expect(byStep.pan.x).toBeCloseTo(byTarget.pan.x, 10);
    expect(byStep.pan.y).toBeCloseTo(byTarget.pan.y, 10);
  });

  it('超出 25%~400% 钳制，锚点仍不漂移', () => {
    const start: Viewport = { zoom: 1, pan: { x: 0, y: 0 } };
    const pt = { x: 120, y: 80 };
    const zoomedIn = zoomAt(start, 999, pt);
    expect(zoomedIn.zoom).toBe(ZOOM_MAX);
    const zoomedOut = zoomAt(start, 0.001, pt);
    expect(zoomedOut.zoom).toBe(ZOOM_MIN);
    const scenePt = screenToScene(pt, start);
    expect(sceneToScreen(scenePt, zoomedIn).x).toBeCloseTo(pt.x, 6);
    expect(sceneToScreen(scenePt, zoomedOut).y).toBeCloseTo(pt.y, 6);
  });
});

describe('fitViewport（导入「适应窗口」与「适应」按钮同口径）', () => {
  it('场景小于舞台：不超过 100%，居中', () => {
    const v = fitViewport({ w: 800, h: 600 }, { w: 1600, h: 1000 });
    expect(v.zoom).toBe(1);
    expect(v.pan).toEqual({ x: 400, y: 200 });
  });

  it('场景大于舞台：等比缩小至完整可见并居中', () => {
    const v = fitViewport({ w: 2000, h: 1000 }, { w: 1000, h: 800 });
    expect(v.zoom).toBeCloseTo(0.5, 6);
    expect(v.pan.x).toBeCloseTo(0, 6);
    expect(v.pan.y).toBeCloseTo(150, 6);
    // 场景四角落在舞台内
    const tl = sceneToScreen({ x: 0, y: 0 }, v);
    const br = sceneToScreen({ x: 2000, y: 1000 }, v);
    expect(tl.x).toBeGreaterThanOrEqual(0);
    expect(tl.y).toBeGreaterThanOrEqual(0);
    expect(br.x).toBeLessThanOrEqual(1000);
    expect(br.y).toBeLessThanOrEqual(800);
  });

  it('退化尺寸返回不抛错', () => {
    const v = fitViewport({ w: 0, h: 0 }, { w: 100, h: 100 });
    expect(v.zoom).toBe(1);
  });
});

describe('打点取色：25%~400% 与 1:1 一致（验收）', () => {
  it('同一场景点在任意缩放/平移下取样 HEX 完全一致', () => {
    const img = makeImage();
    const fitScale = 0.25; // 图片自然像素 → 场景坐标
    const scenePt = { x: 91.2, y: 47.8 }; // 场景坐标下的打点位置

    // 1:1 基准（sampleAt 口径：场景坐标 ÷ fitScale → 自然像素 3×3 均色）
    const baseline = sampleColor(img, scenePt.x / fitScale, scenePt.y / fitScale);

    for (const zoom of ZOOMS) {
      for (const pan of PANS) {
        const view: Viewport = { zoom, pan };
        // 屏幕点击位置 → 场景坐标（CanvasStage.toScene 同款换算）
        const clicked = screenToScene(sceneToScreen(scenePt, view), view);
        const sampled = sampleColor(img, clicked.x / fitScale, clicked.y / fitScale);
        expect(sampled).toEqual(baseline);
      }
    }
  });
});

describe('拖卡：引线跟随无跳动（验收）', () => {
  it('任意缩放下屏幕位移折算场景位移，引线 P2 始终钉在卡片朝锚点一侧边缘中点', () => {
    const anchor = { x: 400, y: 300 };
    const cardStart = { x: 500, y: 200, w: CARD_W, h: CARD_H };
    const screenDelta = { x: -137.5, y: 64.25 };

    for (const zoom of ZOOMS) {
      const delta = screenDeltaToScene(screenDelta, zoom);
      const moved = {
        x: cardStart.x + delta.x,
        y: cardStart.y + delta.y,
        w: CARD_W,
        h: CARD_H,
      };
      const { points } = buildLeader(anchor, moved);
      // P2 = 卡片朝锚点一侧边缘中点（拖动跨过锚点时自动翻边），精确跟随、无跳动
      const cardOnRight = moved.x >= anchor.x;
      const expectP2X = cardOnRight ? moved.x : moved.x + moved.w;
      expect(points[2].x).toBeCloseTo(expectP2X, 10);
      expect(points[2].y).toBeCloseTo(moved.y + moved.h / 2, 10);
      // 第一段始终水平（锚点 → P1）
      expect(points[0].y).toBe(points[1].y);
    }
  });

  it('同一屏幕位移在不同缩放下折算出的场景位移与缩放成反比', () => {
    const d = { x: 100, y: -50 };
    const at1 = screenDeltaToScene(d, 1);
    const at4 = screenDeltaToScene(d, 4);
    const at25 = screenDeltaToScene(d, 0.25);
    expect(at1.x).toBeCloseTo(4 * at4.x, 10);
    expect(at25.x).toBeCloseTo(4 * at1.x, 10);
  });
});
