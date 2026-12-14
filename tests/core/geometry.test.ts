import { describe, expect, it } from 'vitest';
import { buildLeader, imageToScene, sceneToImage } from '../../src/core/geometry';
import { CARD_H, CARD_W, LEAD_OUT } from '../../src/core/constants';
import { badgeCenter, cardRect } from '../../src/render/cardRenderer';
import type { Annotation } from '../../src/types/annotation';

describe('坐标换算', () => {
  it('imageToScene 按 fitScale 缩放', () => {
    expect(imageToScene({ x: 100, y: 50 }, 0.5)).toEqual({ x: 50, y: 25 });
    expect(imageToScene({ x: 100, y: 50 }, 1)).toEqual({ x: 100, y: 50 });
  });

  it('sceneToImage 是 imageToScene 的逆运算', () => {
    const p = { x: 123.4, y: 56.7 };
    const fitScale = 0.37;
    const back = sceneToImage(imageToScene(p, fitScale), fitScale);
    expect(back.x).toBeCloseTo(p.x, 6);
    expect(back.y).toBeCloseTo(p.y, 6);
  });
});

describe('buildLeader（拍板②：水平段 + 转折段）', () => {
  const anchor = { x: 400, y: 300 };

  it('卡片在锚点右侧：P1 水平引出 24px，P2 为卡片左边缘中点', () => {
    const card = { x: 500, y: 200, w: CARD_W, h: CARD_H };
    const { points } = buildLeader(anchor, card);
    expect(points[0]).toEqual(anchor);
    expect(points[1]).toEqual({ x: anchor.x + LEAD_OUT, y: anchor.y });
    expect(points[2]).toEqual({ x: card.x, y: card.y + card.h / 2 });
    // 第一段严格水平
    expect(points[0].y).toBe(points[1].y);
  });

  it('卡片被翻到锚点左侧：P1 向左引出，P2 为卡片右边缘中点', () => {
    const card = { x: 100, y: 200, w: CARD_W, h: CARD_H };
    const { points } = buildLeader(anchor, card);
    expect(points[1]).toEqual({ x: anchor.x - LEAD_OUT, y: anchor.y });
    expect(points[2]).toEqual({ x: card.x + card.w, y: card.y + card.h / 2 });
  });

  it('水平段长度恒为 LEAD_OUT（24px）', () => {
    const card = { x: 900, y: 10, w: CARD_W, h: CARD_H };
    const { points } = buildLeader(anchor, card);
    expect(Math.abs(points[1].x - points[0].x)).toBe(LEAD_OUT);
  });
});

describe('引线终点 = 边缘编号圆徽中心（ZWORK-16 卡片 2.0 映射 #3/#8）', () => {
  const ann = (cardPos: { x: number; y: number }): Annotation => ({
    id: 'a1',
    index: 1,
    anchor: { x: 400, y: 300 },
    color: { hex: '#6E7F93', r: 110, g: 127, b: 147 },
    material: '',
    process: '',
    note: '',
    cardPos,
    collapsed: false,
  });

  it('卡片在锚点右侧：圆徽压左边缘，引线终点与圆徽中心重合', () => {
    const a = ann({ x: 500, y: 200 });
    const { points } = buildLeader(a.anchor, cardRect(a));
    expect(points[2]).toEqual(badgeCenter(a));
  });

  it('卡片在锚点左侧：圆徽压右边缘，同样重合', () => {
    const a = ann({ x: 40, y: 200 });
    const { points } = buildLeader(a.anchor, cardRect(a));
    expect(points[2]).toEqual(badgeCenter(a));
    expect(badgeCenter(a).x).toBe(a.cardPos.x + CARD_W);
    expect(badgeCenter(a).y).toBe(a.cardPos.y + CARD_H / 2);
  });
});
