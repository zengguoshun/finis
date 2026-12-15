import type { Pt, Rect } from '../types/annotation';
import { LEAD_OUT } from './constants';

/** 图片自然像素坐标 → 场景坐标 */
export function imageToScene(p: Pt, fitScale: number): Pt {
  return { x: p.x * fitScale, y: p.y * fitScale };
}

/** 场景坐标 → 图片自然像素坐标 */
export function sceneToImage(p: Pt, fitScale: number): Pt {
  return { x: p.x / fitScale, y: p.y / fitScale };
}

/**
 * 产品图矩形（ZWORK-34）：缺省 = 全幅画布（导入即此值，旧数据兼容）。
 * 列几何 / 取色换算 / 百分比坐标唯一口径。
 */
export function imageRectOf(s: { width: number; height: number; imageRect?: Rect }): Rect {
  return s.imageRect ?? { x: 0, y: 0, w: s.width, h: s.height };
}

/** 场景坐标 → 产品图内坐标（减产品图原点；扩画布整体平移后取色 / 放大镜不漂） */
export function sceneToImageLocal(p: Pt, imageRect: Rect): Pt {
  return { x: p.x - imageRect.x, y: p.y - imageRect.y };
}

export interface Leader {
  /** ZWORK-27 斜角口径（单转折 3 点）：P0 锚点圆心 / P1 转折点 / P2 卡片侧端点（＝边缘编号圆徽圆心） */
  points: [Pt, Pt, Pt];
}

/**
 * 卡片朝锚点一侧的边缘（ZWORK-26 唯一口径）：'left' = 左边缘（卡片在锚点右侧，
 * 含卡片左缘压到锚点上），'right' = 右边缘（卡片在锚点左侧）。
 * 圆徽（badgeCenter）、自由落位引线（buildLeader）、排版对齐引线（buildAlignedLeader）、
 * 锁标/浮层让位共用本判据，保证「圆徽与引线端点同心」在排版后 / 拖卡后不漂移。
 * 翻边时机（拍板②沿用）：卡片左缘越过锚点即翻边（拖动跨过锚点时自动翻边）。
 */
export function cardEdgeFacing(anchor: Pt, card: Pick<Rect, 'x' | 'w'>): 'left' | 'right' {
  return card.x >= anchor.x ? 'left' : 'right';
}

/** 卡片侧引线端点 = 朝锚点一侧边缘中点（＝边缘编号圆徽圆心，圆徽与引线端点同心） */
export function leaderAttachPoint(anchor: Pt, card: Rect): Pt {
  const edge = cardEdgeFacing(anchor, card);
  return {
    x: edge === 'left' ? card.x : card.x + card.w,
    y: card.y + card.h / 2,
  };
}

/**
 * 斜角引线（ZWORK-27 统一口径）：1 段短水平段（LEAD_OUT）＋ 1 段斜线，单转折。
 * - stub='card'（排版模式 · SMART LAYOUT 参考样式）：卡片侧短水平段自圆徽引出（与圆徽同轴），
 *   斜线直达锚点圆心；
 * - stub='anchor'（自由落位 / 锚点侧水平引出的镜像形态，拍板②）：短水平段自锚点引出，
 *   斜线直达圆徽。
 * 斜线段角度自由（随卡片/锚点位置变化；与圆徽同高时退化 0°，即参考图「引线保持水平」），
 * 禁 90° 竖直段（转折点与斜线另端 x 重合时外扩 1px 防退化）。
 * 卡片侧端点恒为 leaderAttachPoint（圆徽与引线端点同心，E 卡几何修正保持）。
 */
export function buildObliqueLeader(anchor: Pt, card: Rect, stub: 'card' | 'anchor'): [Pt, Pt, Pt] {
  const attach = leaderAttachPoint(anchor, card);
  const dir = card.x >= anchor.x ? -1 : 1; // 卡外方向（自卡片指向锚点一侧）
  const from = stub === 'card' ? attach : anchor;
  const toward = stub === 'card' ? dir : -dir;
  const other = stub === 'card' ? anchor : attach;
  let tx = from.x + toward * LEAD_OUT;
  if (tx === other.x) tx += toward; // 斜线段不许退化为 90° 竖直段
  return [{ ...anchor }, { x: tx, y: from.y }, { ...attach }];
}

/**
 * 自由落位引线（拍板②）：锚点侧水平引出（短水平段）＋ 斜线直达圆徽
 * —— 「短水平段＋斜线」的镜像形态（ZWORK-27 斜角口径）。
 * P0 = 锚点 / P1 = 锚点水平引出 LEAD_OUT（指向卡片一侧）/ P2 = 卡片朝锚点一侧边缘的中点
 * （leaderAttachPoint，与边缘编号圆徽圆心同心）。
 */
export function buildLeader(anchor: Pt, card: Rect): Leader {
  return { points: buildObliqueLeader(anchor, card, 'anchor') };
}
