import type { LayoutMode, Pt, Rect, Size } from '../types/annotation';
import { CARD_BADGE_SIZE, CARD_EDGE_MARGIN, CARD_GAP, CARD_H, CARD_OFFSET, CARD_W } from './constants';
import { columnRects, NO_EXPAND, type Expand } from './autoLayout';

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

/** TC-07 垂直顺延：与占位 x 区间重叠且纵向过近时向下顺延至间距 ≥ CARD_GAP（不回移） */
function cascadeDown(colX: number, y: number, occupied: Rect[]): number {
  const rect = (): Rect => ({ x: colX, y, w: CARD_W, h: CARD_H });
  let moved = true;
  let guard = 0;
  while (moved && guard++ < occupied.length + 2) {
    moved = false;
    for (const occ of occupied) {
      const tooCloseY = y < occ.y + occ.h + CARD_GAP && occ.y < y + CARD_H + CARD_GAP;
      if (xRangesOverlap(rect(), occ) && tooCloseY) {
        y = occ.y + occ.h + CARD_GAP;
        moved = true;
      }
    }
  }
  return y;
}

/**
 * 打点落列（ZWORK-34 ④ 打点即入列）：
 * - 锚点在产品图左半 → 左列、右半 → 右列（left/right 单列模式整卡入该列），列几何走 columnRects
 *   （卡体×产品图零重叠由构造保证）；
 * - y 自 anchor.y − CARD_H/2 起（上缘顶贴边距）按 TC-07 顺延找该列空位（对 visibleFootprint
 *   占位避让）；同列顺延超出底部先溢到对列空位，两列皆满则 expand.bottom 向下扩展，不弹提示；
 * - 只增不重排：不移动任何既有卡片（「手动优先」：被拖过的卡保持手动位）；
 * - rect / expand 均为扩展前坐标，reducer 用 applyExpand 统一平移（幂等：列在界内时 expand 全 0）。
 */
export function placeCardInColumn(
  anchor: Pt,
  imageRect: Rect,
  bounds: Size,
  occupied: Rect[],
  mode: LayoutMode = 'dual',
): { rect: Rect; expand: Expand } {
  const m = CARD_EDGE_MARGIN;
  const { leftX, rightX } = columnRects(imageRect, mode);
  const mid = imageRect.x + imageRect.w / 2;
  const columns =
    mode === 'left'
      ? [leftX]
      : mode === 'right'
        ? [rightX]
        : anchor.x < mid
          ? [leftX, rightX]
          : [rightX, leftX];

  const yStart = Math.max(m, anchor.y - CARD_H / 2);
  // 水平扩展按整套列带预留（本模式全部列一次预留，与 planLayout 同口径）
  const expandX = {
    left: Math.max(0, ...columns.map((x) => m - x)),
    right: Math.max(0, ...columns.map((x) => x + CARD_W + m - bounds.w)),
  };
  let chosen: { rect: Rect; expand: Expand } | null = null;
  for (const colX of columns) {
    const y = cascadeDown(colX, yStart, occupied);
    const expand: Expand = {
      ...expandX,
      bottom: Math.max(0, y + CARD_H + m - bounds.h),
    };
    const candidate = { rect: { x: colX, y, w: CARD_W, h: CARD_H }, expand };
    if (!chosen) chosen = candidate;
    // 底部放得下的列优先（同列满 → 溢到对列空位）；两列皆满取首选列＋expand.bottom
    if (expand.bottom === 0) return candidate;
  }
  return chosen ?? { rect: { x: columns[0], y: yStart, w: CARD_W, h: CARD_H }, expand: NO_EXPAND };
}
