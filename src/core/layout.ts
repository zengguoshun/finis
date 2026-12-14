import type { Pt, Rect, Size } from '../types/annotation';
import { CARD_BADGE_SIZE, CARD_EDGE_MARGIN, CARD_GAP, CARD_H, CARD_OFFSET, CARD_W } from './constants';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function xRangesOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w;
}

/**
 * 卡片落位（拍板①）：
 * 期望位置 = 锚点 + (24, −24)（左上角）
 * → 超出场景边界（含 24px 边距）先水平翻转、再垂直翻转
 * → 仍放不下则夹紧回边界内
 * → 与已有卡片 x 区间重叠时向下顺延至间距 ≥ 16px。
 * 避让只在创建时跑一次；用户拖卡后位置归用户，引线跟随。
 */
export function placeCard(anchor: Pt, size: Size, bounds: Size, occupied: Rect[]): Rect {
  const m = CARD_EDGE_MARGIN;
  const maxX = Math.max(m, bounds.w - size.w - m);
  const maxY = Math.max(m, bounds.h - size.h - m);

  let rect: Rect = {
    x: anchor.x + CARD_OFFSET.x,
    y: anchor.y + CARD_OFFSET.y,
    w: size.w,
    h: size.h,
  };

  // 水平翻转：卡片放到锚点左侧（右边缘距锚点 24px）
  if (rect.x < m || rect.x + size.w > bounds.w - m) {
    rect.x = anchor.x - CARD_OFFSET.x - size.w;
  }
  // 垂直翻转：卡片放到锚点下方（顶边缘距锚点 24px）
  if (rect.y < m || rect.y + size.h > bounds.h - m) {
    rect.y = anchor.y - CARD_OFFSET.y;
  }
  // 夹紧回边界内
  rect.x = clamp(rect.x, m, maxX);
  rect.y = clamp(rect.y, m, maxY);

  // 垂直顺延：与已有卡片 x 区间重叠时向下顺延至间距 ≥ CARD_GAP
  // （顺延在夹紧之后执行，保证间距优先；超出部分导出时裁剪）
  let moved = true;
  let guard = 0;
  while (moved && guard++ < occupied.length + 2) {
    moved = false;
    for (const occ of occupied) {
      const tooCloseY =
        rect.y < occ.y + occ.h + CARD_GAP && occ.y < rect.y + rect.h + CARD_GAP;
      if (xRangesOverlap(rect, occ) && tooCloseY) {
        rect.y = occ.y + occ.h + CARD_GAP;
        moved = true;
      }
    }
  }
  return rect;
}

/**
 * 当前可见占位（P3 · TC-07）：展开态 = 卡体矩形；收起态 = 锚点处 ⌀28 编号徽标。
 * 顺延避让按可见态取占位：新建打点会自动收起编辑中的卡片，
 * 调用方对「即将收起」的卡片按徽标占位，不按展开卡体占位。
 */
export function visibleFootprint(a: {
  anchor: Pt;
  cardPos: Pt;
  collapsed: boolean;
}): Rect {
  return a.collapsed
    ? {
        x: a.anchor.x - CARD_BADGE_SIZE / 2,
        y: a.anchor.y - CARD_BADGE_SIZE / 2,
        w: CARD_BADGE_SIZE,
        h: CARD_BADGE_SIZE,
      }
    : { x: a.cardPos.x, y: a.cardPos.y, w: CARD_W, h: CARD_H };
}
