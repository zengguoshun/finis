import { describe, expect, it } from 'vitest';
import {
  autoLayout,
  buildAlignedLeader,
  COLUMN_GAP,
  columnRects,
  NO_EXPAND,
  planLayout,
  TIDY_MIN_DUAL_W,
  type CanvasPlan,
  type LayoutItem,
} from '../../src/core/autoLayout';
import { buildLeader } from '../../src/core/geometry';
import { placeCard, placeCardInColumn, visibleFootprint } from '../../src/core/layout';
import {
  CARD_BADGE_SIZE,
  CARD_EDGE_MARGIN,
  CARD_GAP,
  CARD_H,
  CARD_W,
  LEAD_OUT,
} from '../../src/core/constants';
import { badgeCenter } from '../../src/render/cardRenderer';
import type { Annotation, Pt, Rect, Size } from '../../src/types/annotation';

const BOUNDS = { w: 1600, h: 1200 };
const M = CARD_EDGE_MARGIN;
const LEFT_X = M;
const RIGHT_X = BOUNDS.w - M - CARD_W;

/** 6 卡标准场景：锚点群位于双列之间的中央通道区（左 3 右 3，打点有疏密） */
function sixCardItems(): LayoutItem[] {
  const anchors: Pt[] = [
    { x: 450, y: 200 },
    { x: 520, y: 620 },
    { x: 430, y: 950 },
    { x: 1150, y: 280 },
    { x: 1200, y: 600 },
    { x: 1100, y: 980 },
  ];
  return anchors.map((anchor, i) => ({ id: `a${i + 1}`, index: i + 1, anchor }));
}

function rectOf(pos: Pt): Rect {
  return { x: pos.x, y: pos.y, w: CARD_W, h: CARD_H };
}

/** LayoutItem + 卡位 → Annotation（供圆徽 / 引线同心断言用） */
function annOf(it: LayoutItem, cardPos: Pt): Annotation {
  return {
    id: it.id,
    index: it.index,
    anchor: it.anchor,
    color: { hex: '#6E7F93', r: 110, g: 127, b: 147 },
    material: '',
    process: '',
    note: '',
    cardPos,
    collapsed: false,
  };
}

/** 有向面积（叉积）：一般位置线段求交的基础 */
function cross(o: Pt, a: Pt, b: Pt): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/** 一般位置线段（含斜线）真交叉判定：交点同时严格位于两段内部（ZWORK-27 斜线两两求交） */
function segProperCross(p1: Pt, p2: Pt, q1: Pt, q2: Pt): boolean {
  const d1 = cross(q1, q2, p1);
  const d2 = cross(q1, q2, p2);
  const d3 = cross(p1, p2, q1);
  const d4 = cross(p1, p2, q2);
  return (
    ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
    ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
  );
}

/** 一般位置线段相交判定（含端点接触 / 共线重叠）——异列零接触断言用 */
function segIntersect(p1: Pt, p2: Pt, q1: Pt, q2: Pt): boolean {
  const onSeg = (a: Pt, b: Pt, c: Pt) =>
    cross(a, b, c) === 0 &&
    Math.min(a.x, b.x) <= c.x &&
    c.x <= Math.max(a.x, b.x) &&
    Math.min(a.y, b.y) <= c.y &&
    c.y <= Math.max(a.y, b.y);
  if (segProperCross(p1, p2, q1, q2)) return true;
  return onSeg(p1, p2, q1) || onSeg(p1, p2, q2) || onSeg(q1, q2, p1) || onSeg(q1, q2, p2);
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** 轴对齐线段（水平/竖直）穿过矩形内部判定；端点贴边不算穿插 */
function segCrossesRect(p1: Pt, p2: Pt, r: Rect): boolean {
  const minX = Math.min(p1.x, p2.x);
  const maxX = Math.max(p1.x, p2.x);
  const minY = Math.min(p1.y, p2.y);
  const maxY = Math.max(p1.y, p2.y);
  return maxX > r.x && minX < r.x + r.w && maxY > r.y && minY < r.y + r.h;
}

describe('autoLayout · 6 卡场景一键排版（验收）', () => {
  const items = sixCardItems();
  const pos = autoLayout(items, BOUNDS, 'dual');

  it('每张卡都有卡位，无重叠', () => {
    expect(pos.size).toBe(6);
    const rects = [...pos.values()].map(rectOf);
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        expect(overlaps(rects[i], rects[j])).toBe(false);
      }
    }
  });

  it('同列间距 ≥ 16px 且同列 x 对齐', () => {
    for (const colX of [LEFT_X, RIGHT_X]) {
      const col = [...pos.values()]
        .filter((p) => p.x === colX)
        .sort((a, b) => a.y - b.y);
      expect(col.length).toBe(3);
      for (let i = 1; i < col.length; i++) {
        expect(col[i].y - (col[i - 1].y + CARD_H)).toBeGreaterThanOrEqual(CARD_GAP);
      }
    }
  });

  it('引线斜角口径：同列转折 x 与引入点 x 一致，每条 = 1 段水平＋1 段斜线', () => {
    for (const colX of [LEFT_X, RIGHT_X]) {
      const group = items.filter((it) => pos.get(it.id)!.x === colX);
      const leaders = group.map((it) => buildAlignedLeader(it.anchor, rectOf(pos.get(it.id)!)));
      // 同列共享同一转折 x（P1）与同一引入点 x（P2）
      expect(new Set(leaders.map((l) => l[1].x)).size).toBe(1);
      expect(new Set(leaders.map((l) => l[2].x)).size).toBe(1);
      for (const l of leaders) {
        expect(l).toHaveLength(3);
        // 段①（P1→P2）：卡片侧短水平段，0° 且非退化
        expect(l[1].y).toBe(l[2].y);
        expect(l[1].x).not.toBe(l[2].x);
        // 段②（P0→P1）：斜线段直达锚点，角度自由但绝不 90° 竖直
        expect(l[0].x).not.toBe(l[1].x);
      }
    }
  });

  it('引线不穿插卡片（除自身引入点贴边）', () => {
    for (const it of items) {
      const own = rectOf(pos.get(it.id)!);
      const leader = buildAlignedLeader(it.anchor, own);
      for (let s = 1; s < leader.length; s++) {
        for (const other of items) {
          if (other.id === it.id) continue;
          expect(segCrossesRect(leader[s - 1], leader[s], rectOf(pos.get(other.id)!))).toBe(false);
        }
      }
    }
  });

  it('幂等：重复执行结果一致', () => {
    const again = autoLayout(items, BOUNDS, 'dual');
    expect([...again.entries()]).toEqual([...pos.entries()]);
  });

  it('组内按锚点 y 排序（引线不交叉的稳定序）', () => {
    for (const colX of [LEFT_X, RIGHT_X]) {
      const group = items
        .filter((it) => pos.get(it.id)!.x === colX)
        .sort((a, b) => a.anchor.y - b.anchor.y);
      const ys = group.map((it) => pos.get(it.id)!.y);
      expect(ys).toEqual([...ys].sort((a, b) => a - b));
    }
  });
});

describe('autoLayout · 分组与退化', () => {
  it('按锚点方位分组：左半 → 左列，右半 → 右列（含中线归右）', () => {
    const items: LayoutItem[] = [
      { id: 'l', index: 1, anchor: { x: 10, y: 10 } },
      { id: 'r', index: 2, anchor: { x: BOUNDS.w / 2, y: 20 } },
    ];
    const pos = autoLayout(items, BOUNDS, 'dual');
    expect(pos.get('l')!.x).toBe(LEFT_X);
    expect(pos.get('r')!.x).toBe(RIGHT_X);
  });

  it('场景过窄（< 双列最小宽）退化单列：仍无重叠、间距 ≥ 16px', () => {
    const bounds = { w: TIDY_MIN_DUAL_W - 1, h: 2000 };
    const pos = autoLayout(sixCardItems(), bounds, 'dual');
    const ys = [...pos.values()].map((p) => p.y).sort((a, b) => a - b);
    for (const p of pos.values()) expect(p.x).toBe(LEFT_X);
    for (let i = 1; i < ys.length; i++) {
      expect(ys[i] - (ys[i - 1] + CARD_H)).toBeGreaterThanOrEqual(CARD_GAP);
    }
  });

  it('left / right 单列模式：全部卡片堆入指定列', () => {
    for (const [mode, colX] of [
      ['left', LEFT_X],
      ['right', RIGHT_X],
    ] as const) {
      const pos = autoLayout(sixCardItems(), BOUNDS, mode);
      for (const p of pos.values()) expect(p.x).toBe(colX);
      expect(pos.size).toBe(6);
    }
  });

  it('surround 暂按 dual 处理（留位）', () => {
    const dual = autoLayout(sixCardItems(), BOUNDS, 'dual');
    const surround = autoLayout(sixCardItems(), BOUNDS, 'surround');
    expect([...surround.entries()]).toEqual([...dual.entries()]);
  });

  it('空输入返回空结果', () => {
    expect(autoLayout([], BOUNDS, 'dual').size).toBe(0);
  });

  it('错位避让后仍不越边距（放得下时）', () => {
    const bounds = { w: 1600, h: 2000 };
    const items: LayoutItem[] = [
      { id: 'l1', index: 1, anchor: { x: 400, y: 900 } },
      { id: 'l2', index: 2, anchor: { x: 420, y: 1000 } },
    ];
    const pos = autoLayout(items, bounds, 'dual');
    const ys = [...pos.values()].map((p) => p.y).sort((a, b) => a - b);
    expect(ys[0]).toBeGreaterThanOrEqual(M);
    expect(ys[1] + CARD_H).toBeLessThanOrEqual(bounds.h - M);
  });
});

describe('buildAlignedLeader · 斜角引线几何（ZWORK-27）', () => {
  it('卡片在锚点右侧：引入左边缘中点，卡片侧短水平段向卡外 LEAD_OUT，斜线直达锚点', () => {
    const anchor = { x: 500, y: 500 };
    const card = { x: 856, y: 300, w: CARD_W, h: CARD_H };
    const l = buildAlignedLeader(anchor, card);
    expect(l).toEqual([
      anchor,
      { x: 856 - LEAD_OUT, y: 300 + CARD_H / 2 },
      { x: 856, y: 300 + CARD_H / 2 },
    ]);
  });

  it('卡片在锚点左侧：引入右边缘中点，短水平段向右引出 LEAD_OUT', () => {
    const anchor = { x: 500, y: 500 };
    const card = { x: 24, y: 300, w: CARD_W, h: CARD_H };
    const l = buildAlignedLeader(anchor, card);
    expect(l[2]).toEqual({ x: 24 + CARD_W, y: 300 + CARD_H / 2 });
    expect(l[1].x).toBe(24 + CARD_W + LEAD_OUT);
    expect(l[1].y).toBe(300 + CARD_H / 2);
  });
});

describe('autoLayout · 多组标牌错位避让（ZWORK-26 对齐 ref-16）', () => {
  it('无碰撞时卡片垂直中心对齐各自锚点（引线保持水平）', () => {
    const pos = autoLayout(sixCardItems(), BOUNDS, 'dual');
    for (const it of sixCardItems()) {
      expect(pos.get(it.id)!.y).toBe(it.anchor.y - CARD_H / 2);
    }
  });

  it('锚点簇相邻重叠时对向均摊让位（间距 ≥ CARD_GAP、保持锚点序、位移对称）', () => {
    const bounds = { w: BOUNDS.w, h: 2000 };
    const items: LayoutItem[] = [
      { id: 'c1', index: 1, anchor: { x: 400, y: 900 } },
      { id: 'c2', index: 2, anchor: { x: 420, y: 1000 } },
    ];
    const pos = autoLayout(items, bounds, 'dual');
    const y1 = pos.get('c1')!.y;
    const y2 = pos.get('c2')!.y;
    // 间距恰好让到 CARD_GAP；两卡对向各让一半（让位量 d = (卡高+间距−锚点距)/2，随 CARD_H 口径推导）
    const d = (CARD_H + CARD_GAP - (items[1].anchor.y - items[0].anchor.y)) / 2;
    expect(y2 - (y1 + CARD_H)).toBeGreaterThanOrEqual(CARD_GAP);
    expect(y1).toBeCloseTo(items[0].anchor.y - CARD_H / 2 - d, 6);
    expect(y2).toBeCloseTo(items[1].anchor.y - CARD_H / 2 + d, 6);
    // 位移对称：两卡中心各偏离锚点 d px（对向均摊）
    expect(y1 + CARD_H / 2 - items[0].anchor.y).toBeCloseTo(-d, 6);
    expect(y2 + CARD_H / 2 - items[1].anchor.y).toBeCloseTo(d, 6);
  });

  it('密集锚点簇：错位后无重叠、间距 ≥ 16px、保持锚点序（引线不交叉的稳定序）', () => {
    const items: LayoutItem[] = [
      { id: 'd1', index: 1, anchor: { x: 400, y: 900 } },
      { id: 'd2', index: 2, anchor: { x: 410, y: 912 } },
      { id: 'd3', index: 3, anchor: { x: 420, y: 930 } },
      { id: 'd4', index: 4, anchor: { x: 430, y: 1200 } },
    ];
    const pos = autoLayout(items, BOUNDS, 'dual');
    const ys = items.map((it) => pos.get(it.id)!.y);
    for (let i = 1; i < ys.length; i++) {
      expect(ys[i] - (ys[i - 1] + CARD_H)).toBeGreaterThanOrEqual(CARD_GAP);
    }
    // 锚点序保持（组内 y 单调）
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
  });

  it('锚点拉开超过场景高：压缩富余间距回收，两贴边距不越界（回归 selftest-tidy 场景）', () => {
    // 场景高取「放得下」下限：3 卡 × CARD_H ＋ 2 间距 ＋ 两贴边距（ZWORK-34 卡高 288 → 944）
    const bounds = { w: BOUNDS.w, h: 3 * CARD_H + 2 * CARD_GAP + 2 * CARD_EDGE_MARGIN };
    const items: LayoutItem[] = [
      { id: 'f1', index: 1, anchor: { x: 457, y: 105.5 } },
      { id: 'f2', index: 2, anchor: { x: 457, y: 422 } },
      { id: 'f3', index: 3, anchor: { x: 457, y: 738.5 } },
    ];
    const pos = autoLayout(items, bounds, 'dual');
    const ys = items.map((it) => pos.get(it.id)!.y);
    expect(ys[0]).toBeGreaterThanOrEqual(CARD_EDGE_MARGIN);
    expect(ys[2] + CARD_H).toBeLessThanOrEqual(bounds.h - CARD_EDGE_MARGIN);
    for (let i = 1; i < ys.length; i++) {
      expect(ys[i] - (ys[i - 1] + CARD_H)).toBeGreaterThanOrEqual(CARD_GAP);
    }
  });

  it('下边界越界：压缩富余间距回收到边距内（放得下时两贴边距）', () => {
    const bounds = { w: BOUNDS.w, h: 3 * CARD_H + 2 * CARD_GAP + 2 * CARD_EDGE_MARGIN };
    const items: LayoutItem[] = [
      { id: 'e1', index: 1, anchor: { x: 400, y: 300 } },
      { id: 'e2', index: 2, anchor: { x: 420, y: 330 } },
      { id: 'e3', index: 3, anchor: { x: 440, y: 360 } },
    ];
    const pos = autoLayout(items, bounds, 'dual');
    const ys = items.map((it) => pos.get(it.id)!.y);
    expect(ys[0]).toBeGreaterThanOrEqual(CARD_EDGE_MARGIN);
    expect(ys[2] + CARD_H).toBeLessThanOrEqual(bounds.h - CARD_EDGE_MARGIN);
    for (let i = 1; i < ys.length; i++) {
      expect(ys[i] - (ys[i - 1] + CARD_H)).toBeGreaterThanOrEqual(CARD_GAP);
    }
  });

  it('幂等：错位输出同样只取决于输入', () => {
    const items = sixCardItems();
    expect([...autoLayout(items, BOUNDS, 'dual').entries()]).toEqual([
      ...autoLayout(items, BOUNDS, 'dual').entries(),
    ]);
  });
});

describe('ZWORK-26 · 六卡场景排版后（验收：编号居中 / 水平段同轴 / 不交叉）', () => {
  const items = sixCardItems();
  const pos = autoLayout(items, BOUNDS, 'dual');
  const anns = items.map((it) => annOf(it, pos.get(it.id)!));

  it('编号圆点居中：圆徽与引线端点同心（排版后保持）', () => {
    for (const a of anns) {
      const aligned = buildAlignedLeader(a.anchor, rectOf(a.cardPos));
      expect(aligned[2]).toEqual(badgeCenter(a));
      expect(buildLeader(a.anchor, rectOf(a.cardPos)).points[2]).toEqual(badgeCenter(a));
    }
  });

  it('同列引线水平段与圆徽同轴（y = 圆徽圆心 y）、0° 平行、互不交叉', () => {
    for (const colX of [LEFT_X, RIGHT_X]) {
      const col = anns.filter((a) => a.cardPos.x === colX);
      const segsY = col.map((a) => {
        const l = buildAlignedLeader(a.anchor, rectOf(a.cardPos));
        const badge = badgeCenter(a);
        // 卡片侧水平段 = [转折点 → 圆徽圆心]：与圆徽同轴、0°
        expect(l[2]).toEqual(badge);
        expect(l[1].y).toBe(badge.y);
        expect(l[1].x).not.toBe(l[2].x);
        // 斜线段非 90° 竖直
        expect(l[0].x).not.toBe(l[1].x);
        return badge.y;
      });
      // 同列水平段 y 互不相同 → 彼此 0° 平行且互不交叉
      expect(new Set(segsY).size).toBe(segsY.length);
    }
  });

  it('无碰撞排版：斜线段退化 0°、引线整体保持水平（锚点—转折—圆徽同轴）', () => {
    for (const a of anns) {
      const l = buildAlignedLeader(a.anchor, rectOf(a.cardPos));
      expect(l.map((p) => p.y)).toEqual([a.anchor.y, a.anchor.y, a.anchor.y]);
    }
  });

  it('引线两两不交叉（斜线两两求交）：异列零接触，同列无真交叉', () => {
    const leaders = anns.map((a) => buildAlignedLeader(a.anchor, rectOf(a.cardPos)));
    for (let i = 0; i < leaders.length; i++) {
      for (let j = i + 1; j < leaders.length; j++) {
        const sameCol = anns[i].cardPos.x === anns[j].cardPos.x;
        for (let s = 1; s < leaders[i].length; s++) {
          for (let t = 1; t < leaders[j].length; t++) {
            const a1 = leaders[i][s - 1];
            const a2 = leaders[i][s];
            const b1 = leaders[j][t - 1];
            const b2 = leaders[j][t];
            if (sameCol) {
              // 同列不许真交叉（斜线求交）
              expect(segProperCross(a1, a2, b1, b2)).toBe(false);
            } else {
              // 异列：零接触（不相交、不交叉）
              expect(segIntersect(a1, a2, b1, b2)).toBe(false);
            }
          }
        }
      }
    }
  });
});

describe('ZWORK-26 · 拖卡后几何保持（圆徽与引线端点同心、水平段与圆徽同轴）', () => {
  const anchor = { x: 500, y: 500 };
  const drags: Pt[] = [
    { x: 856, y: 300 }, // 卡片在锚点右侧
    { x: 24, y: 700 }, // 卡片在锚点左侧（右边缘引入）
    { x: 560, y: 420 }, // 压在锚点右半
    { x: 420, y: 620 }, // 压在锚点左半（旧口径圆徽/引线断同心的区间，回归）
    { x: 498, y: 501 }, // 几乎压住锚点
    { x: 502, y: 498 }, // 跨过锚点翻边
  ];

  it('任意拖卡落位：圆徽与排版/自由引线端点同心，水平段与圆徽同轴', () => {
    for (const cardPos of drags) {
      const a = annOf({ id: 'd', index: 1, anchor }, cardPos);
      const aligned = buildAlignedLeader(a.anchor, rectOf(cardPos));
      expect(aligned[2]).toEqual(badgeCenter(a));
      expect(aligned[1].y).toBe(badgeCenter(a).y);
      expect(buildLeader(a.anchor, rectOf(cardPos)).points[2]).toEqual(badgeCenter(a));
    }
  });

  it('拖卡后引线仍为斜角折线（1 段水平＋1 段斜线，无 90° 竖直段）', () => {
    for (const cardPos of drags) {
      const l = buildAlignedLeader(anchor, rectOf(cardPos));
      expect(l).toHaveLength(3);
      // 段① 卡片侧短水平段：0° 且与圆徽同轴
      expect(l[1].y).toBe(l[2].y);
      expect(l[1].x).not.toBe(l[2].x);
      // 段② 斜线段：非 90° 竖直（角度自由）
      expect(l[0].x).not.toBe(l[1].x);
    }
  });

  it('锚点与圆徽不同高时斜线段真倾斜（dx≠0 且 dy≠0，单转折斜角）', () => {
    for (const cardPos of drags) {
      const a = annOf({ id: 'd', index: 1, anchor }, cardPos);
      const badge = badgeCenter(a);
      if (a.anchor.y === badge.y) continue; // 同高退化 0°，引线保持水平
      const l = buildAlignedLeader(a.anchor, rectOf(cardPos));
      expect(l[0].x - l[1].x).not.toBe(0);
      expect(l[0].y - l[1].y).not.toBe(0);
    }
  });
});

describe('visibleFootprint · P3 顺延避让按当前可见卡体/徽标态占位', () => {
  const a = {
    anchor: { x: 600, y: 400 },
    cardPos: { x: 624, y: 376 },
    collapsed: false,
  };

  it('展开态按卡体占位，收起态按锚点 ⌀28 徽标占位', () => {
    expect(visibleFootprint(a)).toEqual({ x: 624, y: 376, w: CARD_W, h: CARD_H });
    expect(visibleFootprint({ ...a, collapsed: true })).toEqual({
      x: 600 - CARD_BADGE_SIZE / 2,
      y: 400 - CARD_BADGE_SIZE / 2,
      w: CARD_BADGE_SIZE,
      h: CARD_BADGE_SIZE,
    });
  });

  it('创建②时①为编辑中（即将收起）→ 按徽标占位，不按展开卡体顺延（TC-07）', () => {
    const editingId = 'a1';
    const occupied = [visibleFootprint({ ...a, collapsed: a.collapsed || ('a1' === editingId) })];
    const r = placeCard({ x: 620, y: 420 }, { w: CARD_W, h: CARD_H }, BOUNDS, occupied);
    // 徽标仅 28px：②落在期望位置（锚点 + (24, −24)），不向下顺延
    expect(r).toEqual({ x: 644, y: 396, w: CARD_W, h: CARD_H });

    // 对照：若按①的展开卡体占位（旧口径），②会被顺延到卡体下方
    const legacy = placeCard({ x: 620, y: 420 }, { w: CARD_W, h: CARD_H }, BOUNDS, [
      visibleFootprint(a),
    ]);
    expect(legacy.y).toBe(376 + CARD_H + CARD_GAP);
  });
});

// ===== ZWORK-34 ③ 排版避让产品图（planLayout：列排产品图两侧） =====

/** applyExpand 场景模拟（store.applyExpand 同口径）：left 整体平移，right/bottom 外扩 */
function expandSim(
  items: LayoutItem[],
  imageRect: Rect,
  bounds: Size,
  plan: CanvasPlan,
): { items: LayoutItem[]; imageRect: Rect; bounds: Size } {
  const dx = plan.expand.left;
  return {
    items: items.map((it) => ({ ...it, anchor: { x: it.anchor.x + dx, y: it.anchor.y } })),
    imageRect: { ...imageRect, x: imageRect.x + dx },
    bounds: {
      w: bounds.w + plan.expand.left + plan.expand.right,
      h: bounds.h + plan.expand.bottom,
    },
  };
}

describe('ZWORK-34 ③ planLayout · 卡体×产品图零重叠（宽/窄/高图三场景）', () => {
  const SCENARIOS: Array<{ name: string; bounds: Size; imageRect: Rect }> = [
    // 宽图：产品图几乎满幅（列带落在图外 → 按需扩画布）
    { name: '宽图', bounds: { w: 1600, h: 900 }, imageRect: { x: 0, y: 0, w: 1600, h: 900 } },
    // 窄图：居中小图（两侧列自然落在界内）
    { name: '窄图', bounds: { w: 1600, h: 900 }, imageRect: { x: 500, y: 150, w: 600, h: 600 } },
    // 高图：竖长图（列贴图左右缘，纵向堆叠溢出 → expand.bottom）
    { name: '高图', bounds: { w: 1200, h: 800 }, imageRect: { x: 380, y: 0, w: 440, h: 800 } },
  ];

  for (const s of SCENARIOS) {
    it(`${s.name}：卡体×产品图求交为零、列分居图两侧、扩展后全卡在界内、幂等`, () => {
      // 锚点撒在产品图左半 / 右半（含贴边），卡片自动分列
      const items: LayoutItem[] = [0, 1, 2, 3, 4, 5].map((i) => ({
        id: `a${i + 1}`,
        index: i + 1,
        anchor: {
          x: s.imageRect.x + (i % 2 === 0 ? 0.2 : 0.8) * s.imageRect.w,
          y: s.imageRect.y + ((i * 0.17 + 0.05) % 1) * s.imageRect.h,
        },
      }));
      const plan = planLayout(items, s.imageRect, s.bounds, 'dual');
      expect(plan.positions.size).toBe(6);

      const img = s.imageRect;
      for (const it of items) {
        const p = plan.positions.get(it.id)!;
        const card: Rect = { x: p.x, y: p.y, w: CARD_W, h: CARD_H };
        // 卡体×产品图求交为零（列带构造保证 + 锚点按图中线分组）
        expect(overlaps(card, img)).toBe(false);
        // 列位严格分居图两侧
        expect(p.x + CARD_W <= img.x || p.x >= img.x + img.w).toBe(true);
      }

      // 扩展后（applyExpand 同口径）全部卡落在界内含边距
      const dx = plan.expand.left;
      const bounds2 = {
        w: s.bounds.w + plan.expand.left + plan.expand.right,
        h: s.bounds.h + plan.expand.bottom,
      };
      for (const p of plan.positions.values()) {
        expect(p.x + dx).toBeGreaterThanOrEqual(CARD_EDGE_MARGIN);
        expect(p.x + dx + CARD_W).toBeLessThanOrEqual(bounds2.w - CARD_EDGE_MARGIN);
        expect(p.y + CARD_H).toBeLessThanOrEqual(bounds2.h - CARD_EDGE_MARGIN);
      }

      // 幂等：applyExpand 后复算 expand 全 0、结果不变（整体平移 dx）
      const after = expandSim(items, s.imageRect, s.bounds, plan);
      const again = planLayout(after.items, after.imageRect, after.bounds, 'dual');
      expect(again.expand).toEqual(NO_EXPAND);
      for (const it of items) {
        expect(again.positions.get(it.id)).toEqual({
          x: plan.positions.get(it.id)!.x + dx,
          y: plan.positions.get(it.id)!.y,
        });
      }
    });
  }
});

describe('ZWORK-34 ③ planLayout / columnRects · 列几何与扩展量口径', () => {
  it('columnRects：左列右缘贴图左缘以左、右列左缘贴图右缘以右（间距 COLUMN_GAP）', () => {
    const img = { x: 360, y: 40, w: 800, h: 600 };
    const { leftX, rightX } = columnRects(img, 'dual');
    expect(leftX).toBe(img.x - COLUMN_GAP - CARD_W);
    expect(rightX).toBe(img.x + img.w + COLUMN_GAP);
    expect(leftX + CARD_W).toBeLessThanOrEqual(img.x);
    expect(rightX).toBeGreaterThanOrEqual(img.x + img.w);
  });

  it('产品图满幅（导入即此值）：左右各扩 CARD_EDGE_MARGIN + CARD_W + COLUMN_GAP', () => {
    const imageRect = { x: 0, y: 0, w: 1600, h: 1200 };
    const plan = planLayout(sixCardItems(), imageRect, { w: 1600, h: 1200 }, 'dual');
    expect(plan.expand.left).toBe(CARD_EDGE_MARGIN + CARD_W + COLUMN_GAP);
    expect(plan.expand.right).toBe(CARD_EDGE_MARGIN + CARD_W + COLUMN_GAP);
    expect(plan.expand.bottom).toBe(0);
  });

  it('单列模式（left / right）：全部卡片堆入指定列；surround 暂按 dual 处理', () => {
    const img = { x: 360, y: 0, w: 880, h: 1200 };
    const bounds = { w: 1600, h: 1200 };
    for (const [mode, colX] of [
      ['left', img.x - COLUMN_GAP - CARD_W],
      ['right', img.x + img.w + COLUMN_GAP],
    ] as const) {
      const plan = planLayout(sixCardItems(), img, bounds, mode);
      expect(plan.positions.size).toBe(6);
      for (const p of plan.positions.values()) expect(p.x).toBe(colX);
    }
    const dual = planLayout(sixCardItems(), img, bounds, 'dual');
    const surround = planLayout(sixCardItems(), img, bounds, 'surround');
    expect([...surround.positions.entries()]).toEqual([...dual.positions.entries()]);
  });

  it('单列放不下（高图窄列溢出底部）：expand.bottom 报扩展量，扩展后复算归零', () => {
    const img = { x: 380, y: 0, w: 440, h: 800 };
    const bounds = { w: 1200, h: 800 };
    const items: LayoutItem[] = [0, 1, 2, 3, 4, 5].map((i) => ({
      id: `a${i + 1}`,
      index: i + 1,
      anchor: { x: img.x + 100, y: 100 + i * 60 },
    }));
    const plan = planLayout(items, img, bounds, 'left');
    expect(plan.expand.bottom).toBeGreaterThan(0);
    const after = expandSim(items, img, bounds, plan);
    const again = planLayout(after.items, after.imageRect, after.bounds, 'left');
    expect(again.expand).toEqual(NO_EXPAND);
  });

  it('空输入返回空计划（expand 全 0）', () => {
    const plan = planLayout([], { x: 0, y: 0, w: 1600, h: 1200 }, { w: 1600, h: 1200 }, 'dual');
    expect(plan.positions.size).toBe(0);
    expect(plan.expand).toEqual(NO_EXPAND);
  });
});

describe('ZWORK-34 ④ placeCardInColumn · 打点即入列', () => {
  const img = { x: 400, y: 0, w: 800, h: 800 };
  const LEFT_X = img.x - COLUMN_GAP - CARD_W;
  const RIGHT_X = img.x + img.w + COLUMN_GAP;

  it('锚点图左半 → 左列、右半 → 右列；y 自 anchor.y − CARD_H/2 起（引线水平）', () => {
    const bounds = { w: 1600, h: 1200 };
    const l = placeCardInColumn({ x: 500, y: 400 }, img, bounds, [], 'dual');
    expect(l.rect).toEqual({ x: LEFT_X, y: 400 - CARD_H / 2, w: CARD_W, h: CARD_H });
    const r = placeCardInColumn({ x: 1100, y: 400 }, img, bounds, [], 'dual');
    expect(r.rect).toEqual({ x: RIGHT_X, y: 400 - CARD_H / 2, w: CARD_W, h: CARD_H });
    expect(l.expand).toEqual(NO_EXPAND);
    expect(r.expand).toEqual(NO_EXPAND);
  });

  it('落位卡体×产品图求交为零（列带构造保证）', () => {
    const bounds = { w: 1600, h: 1200 };
    for (const anchor of [
      { x: img.x, y: 20 },
      { x: img.x + img.w, y: 780 },
      { x: img.x + img.w / 2, y: 400 },
    ]) {
      const { rect } = placeCardInColumn(anchor, img, bounds, [], 'dual');
      expect(overlaps(rect, img)).toBe(false);
    }
  });

  it('TC-07 顺延：同列占位纵向过近时向下顺延至间距 ≥ CARD_GAP（只增不重排）', () => {
    const bounds = { w: 1600, h: 1200 };
    const occupied = [
      { x: LEFT_X, y: 300, w: CARD_W, h: CARD_H },
      { x: RIGHT_X, y: 100, w: CARD_W, h: CARD_H },
    ];
    const { rect } = placeCardInColumn({ x: 500, y: 400 }, img, bounds, occupied, 'dual');
    // 左列占位 300..588 → 新卡顺延到 588 + CARD_GAP
    expect(rect.x).toBe(LEFT_X);
    expect(rect.y).toBe(300 + CARD_H + CARD_GAP);
  });

  it('同列顺延超出底部 → 溢到对列空位（不扩画布）', () => {
    // 左列被占到中下部：顺延后越底；右列空位放得下 → 溢到右列
    const bounds = { w: 1600, h: 900 };
    const occupied = [{ x: LEFT_X, y: 400, w: CARD_W, h: CARD_H }];
    const anchor = { x: 500, y: 630 };
    const yStart = Math.max(CARD_EDGE_MARGIN, anchor.y - CARD_H / 2);
    const { rect, expand } = placeCardInColumn(anchor, img, bounds, occupied, 'dual');
    expect(rect.x).toBe(RIGHT_X);
    expect(rect.y).toBe(yStart);
    expect(expand).toEqual(NO_EXPAND);
  });

  it('两列皆满则 expand.bottom 向下扩展（不弹提示，不移动既有卡片）', () => {
    const bounds = { w: 1600, h: 800 };
    const yStart = Math.max(CARD_EDGE_MARGIN, 700 - CARD_H / 2);
    const occupied = [
      { x: LEFT_X, y: yStart, w: CARD_W, h: CARD_H },
      { x: RIGHT_X, y: yStart, w: CARD_W, h: CARD_H },
    ];
    const { rect, expand } = placeCardInColumn({ x: 500, y: 700 }, img, bounds, occupied, 'dual');
    // 首选左列：顺延到占位下方，底部放不下、对列同满 → expand.bottom = 超出量（含下边距）
    expect(rect.x).toBe(LEFT_X);
    expect(rect.y).toBe(yStart + CARD_H + CARD_GAP);
    expect(expand.bottom).toBe(rect.y + CARD_H + CARD_EDGE_MARGIN - bounds.h);
    expect(expand.bottom).toBeGreaterThan(0);
    // 占位不动（只增不重排）
    expect(occupied[0].y).toBe(yStart);
  });

  it('列带落在界外（产品图满幅）：expand.left/right 报扩展量，卡体仍不压图', () => {
    const full = { x: 0, y: 0, w: 1600, h: 800 };
    const { rect, expand } = placeCardInColumn({ x: 400, y: 400 }, full, { w: 1600, h: 800 }, [], 'dual');
    expect(rect.x).toBe(-COLUMN_GAP - CARD_W);
    expect(expand.left).toBe(CARD_EDGE_MARGIN + CARD_W + COLUMN_GAP);
    expect(expand.right).toBe(CARD_EDGE_MARGIN + CARD_W + COLUMN_GAP);
    expect(overlaps(rect, full)).toBe(false);
  });

  it('left / right 单列模式：整卡入指定列', () => {
    const bounds = { w: 1600, h: 1200 };
    for (const [mode, colX] of [
      ['left', LEFT_X],
      ['right', RIGHT_X],
    ] as const) {
      const { rect } = placeCardInColumn({ x: 1200, y: 400 }, img, bounds, [], mode);
      expect(rect.x).toBe(colX);
    }
  });
});
