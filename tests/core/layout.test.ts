import { describe, expect, it } from 'vitest';
import { placeCard } from '../../src/core/layout';
import { CARD_GAP, CARD_H, CARD_W } from '../../src/core/constants';
import type { Rect } from '../../src/types/annotation';

const SIZE = { w: CARD_W, h: CARD_H };
const BIG = { w: 1200, h: 800 };
const M = 24; // CARD_EDGE_MARGIN

describe('placeCard（拍板①：偏移 → 边缘翻转 → 夹紧 → 垂直顺延）', () => {
  it('空间充足时落在锚点右上偏移 (24, −24)', () => {
    const r = placeCard({ x: 600, y: 400 }, SIZE, BIG, []);
    expect(r).toEqual({ x: 624, y: 376, w: CARD_W, h: CARD_H });
  });

  it('靠近右边缘：水平翻转到锚点左侧（右边缘距锚点 24px）', () => {
    const anchor = { x: 1150, y: 400 };
    const r = placeCard(anchor, SIZE, BIG, []);
    expect(r.x).toBe(anchor.x - 24 - CARD_W);
    expect(r.y).toBe(anchor.y - 24);
  });

  it('靠近上边缘：垂直翻转到锚点下方（顶边缘距锚点 24px）', () => {
    const anchor = { x: 600, y: 10 };
    const r = placeCard(anchor, SIZE, BIG, []);
    expect(r.y).toBe(anchor.y + 24);
    expect(r.x).toBe(anchor.x + 24);
  });

  it('放不下时夹紧回边界内（含 24px 边距）', () => {
    const bounds = { w: 400, h: 300 };
    const r = placeCard({ x: 200, y: 150 }, SIZE, bounds, []);
    expect(r.x).toBe(M);
    expect(r.y).toBe(Math.max(M, bounds.h - CARD_H - M));
    expect(r.x + r.w).toBeLessThanOrEqual(bounds.w - M);
  });

  it('与已有卡片 x 区间重叠时向下顺延至间距 ≥ 16px', () => {
    const first = placeCard({ x: 600, y: 400 }, SIZE, BIG, []);
    const occupied: Rect[] = [first];
    const second = placeCard({ x: 640, y: 420 }, SIZE, BIG, occupied);
    expect(second.x).toBe(664);
    expect(second.y).toBe(first.y + first.h + CARD_GAP);
  });

  it('x 区间不重叠时不顺延', () => {
    const first = placeCard({ x: 600, y: 400 }, SIZE, BIG, []);
    const second = placeCard({ x: 200, y: 420 }, SIZE, BIG, [first]);
    expect(second.y).toBe(396); // 期望位置不受影响
  });

  it('多卡依次顺延且两两间距 ≥ 16px', () => {
    const occupied: Rect[] = [];
    let last = placeCard({ x: 600, y: 400 }, SIZE, BIG, occupied);
    occupied.push(last);
    for (let i = 0; i < 3; i++) {
      const next = placeCard({ x: 620 + i * 4, y: 410 + i * 4 }, SIZE, BIG, occupied);
      expect(next.y).toBeGreaterThanOrEqual(last.y + last.h + CARD_GAP);
      occupied.push(next);
      last = next;
    }
  });
});
