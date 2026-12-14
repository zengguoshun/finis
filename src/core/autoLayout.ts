import type { LayoutMode, Pt, Rect, Size } from '../types/annotation';
import { CARD_EDGE_MARGIN, CARD_GAP, CARD_H, CARD_W } from './constants';
import { buildObliqueLeader } from './geometry';

/**
 * 智能排版（Phase 2 C）：一键整理标注卡。
 *
 * 参考 CMF-FLOW 的 4 种排版模式（左右双列 / 左单列 / 右单列 / 周围环绕）：
 * MVP 实现「左右双列」dual（left/right 单列为同一列堆叠算法的退化，一并支持）；
 * 「周围环绕」surround 留位，暂按 dual 处理（后续排版模式扩展点）。
 *
 * 算法约定（纯函数，可单测）：
 * - 分组：按锚点方位（场景左半 → 左列，右半 → 右列）；
 * - 排序：组内按锚点 y → x → 编号（确定性全序）；
 * - 错位避让（ZWORK-26 · 对齐 3.2 ref-16「多组标牌自动错位排布」）：卡片垂直中心尽量
 *   对齐各自锚点 y（引线保持水平），相邻间距不足 CARD_GAP 时对向均摊让位（错位排布），
 *   同列 x 对齐；
 * - 所有卡片（含收起态）各占一个卡位：收起徽标的 hover 预览 / 再次展开都落在卡位上，
 *   「一键排版后无重叠」对全部卡片成立；
 * - 输出只取决于输入（锚点 / 场景尺寸 / 模式），不读当前 cardPos —— 天然幂等。
 *
 * 引线（ZWORK-27「引线改斜角折线」，替换 ZWORK-26 正交折线）：
 * buildAlignedLeader 输出「卡片侧短水平段（引出圆徽）＋一段斜线直达锚点圆心」的单转折
 * 斜角折线（对齐 CMF-FLOW 3.2 SMART LAYOUT 参考样式）。卡片侧端点与边缘编号圆徽圆心
 * 同心（唯一口径 leaderAttachPoint）；短水平段与圆徽同轴（y = 圆徽圆心 y）、0°；斜线段
 * 角度自由（与圆徽同高时退化 0°，引线整体保持水平），无 90° 竖直段。同列卡片共享同一
 * 引入 x 与同一转折 x（列外 LEAD_OUT 处）。
 * 边界口径：锚点落在卡列通道带内（打点极靠边）时不保证不穿插。
 */

// ===== 排版常量（本模块自包含；如需并入 constants.ts 可整体搬移） =====
/** 卡列外引线通道宽（ZWORK-27 起引线为斜角折线，不再有 lane 竖直段；本值仅用于双列最小宽预留） */
export const TIDY_LANE_GAP = 16;
/** 双列最小场景宽 = 2×（卡宽＋边距）＋2×通道；不足退化为单列堆叠 */
export const TIDY_MIN_DUAL_W = 2 * (CARD_W + CARD_EDGE_MARGIN) + 2 * TIDY_LANE_GAP;

/** 排版输入：只取算法需要的字段（与 Annotation 解耦，纯函数友好） */
export interface LayoutItem {
  id: string;
  index: number;
  anchor: Pt;
}

/** id → 卡片左上角（每个输入项必有条目） */
export type LayoutPositions = Map<string, Pt>;

function byAnchor(a: LayoutItem, b: LayoutItem): number {
  return a.anchor.y - b.anchor.y || a.anchor.x - b.anchor.x || a.index - b.index;
}

/**
 * 单列错位堆叠（ZWORK-26 · 对齐 3.2 ref-16「多组标牌自动错位排布」）：
 * 期望位 = 卡片垂直中心对齐各自锚点 y（引线保持水平、水平段与圆徽同轴）→
 * 相邻间距不足 CARD_GAP 时对向均摊让位（错位避让、保持锚点序）→
 * 上下越界时压缩富余间距回收到边距内（放得下时两贴边距；放不下时顶贴 m、
 * 下方按既有口径导出裁剪）。输出只取决于输入（确定性、幂等）。
 */
function stackColumn(items: LayoutItem[], colX: number, bounds: Size): Array<[string, Pt]> {
  const n = items.length;
  if (n === 0) return [];
  const m = CARD_EDGE_MARGIN;
  const pitch = CARD_H + CARD_GAP;
  // 期望 y：卡片垂直中心对齐锚点（错位排布基准位）
  const ys = items.map((it) => it.anchor.y - CARD_H / 2);
  // ① 错位消重叠：相邻间距不足时对向均摊（各让一半），多次松弛收敛
  for (let pass = 0; pass < 2 * n + 2; pass++) {
    let clean = true;
    for (let i = 1; i < n; i++) {
      const deficit = ys[i - 1] + pitch - ys[i];
      if (deficit > 0) {
        ys[i - 1] -= deficit / 2;
        ys[i] += deficit / 2;
        clean = false;
      }
    }
    if (clean) break;
  }
  // ② 自下而上贴下边距：压缩富余间距（仍 ≥ CARD_GAP）回收越界
  ys[n - 1] = Math.min(ys[n - 1], bounds.h - m - CARD_H);
  for (let i = n - 2; i >= 0; i--) {
    ys[i] = Math.min(ys[i], ys[i + 1] - pitch);
  }
  // ③ 自上而下贴上边距并恢复间距 ≥ CARD_GAP（放不下时顶贴 m、下方导出裁剪——既有口径）
  ys[0] = Math.max(ys[0], m);
  for (let i = 1; i < n; i++) {
    ys[i] = Math.max(ys[i], ys[i - 1] + pitch);
  }
  return items.map((it, i) => [it.id, { x: colX, y: ys[i] }] as [string, Pt]);
}

/**
 * 一键整理：按锚点方位分组、组内排序、列内堆叠，返回每张卡的左上角。
 * 重复执行结果一致（幂等）：输出不依赖当前卡片位置。
 */
export function autoLayout(
  items: LayoutItem[],
  bounds: Size,
  mode: LayoutMode = 'dual',
): LayoutPositions {
  const positions: LayoutPositions = new Map();
  if (items.length === 0) return positions;

  const leftX = CARD_EDGE_MARGIN;
  const rightX = Math.max(leftX, bounds.w - CARD_EDGE_MARGIN - CARD_W);

  // surround 暂未实现：按 dual 处理（Phase 2 扩展「周围环绕」时替换本分支）
  const useDual = mode !== 'left' && mode !== 'right' && bounds.w >= TIDY_MIN_DUAL_W;

  const groups: Array<{ x: number; items: LayoutItem[] }> = [];
  if (useDual) {
    const mid = bounds.w / 2;
    groups.push(
      { x: leftX, items: items.filter((it) => it.anchor.x < mid).sort(byAnchor) },
      { x: rightX, items: items.filter((it) => it.anchor.x >= mid).sort(byAnchor) },
    );
  } else {
    const x = mode === 'right' ? rightX : leftX;
    groups.push({ x, items: [...items].sort(byAnchor) });
  }

  for (const g of groups) {
    for (const [id, pos] of stackColumn(g.items, g.x, bounds)) {
      positions.set(id, pos);
    }
  }
  return positions;
}

/**
 * 智能排版引线（ZWORK-27「引线改斜角折线」，对齐 CMF-FLOW 3.2 SMART LAYOUT 参考样式）：
 * 卡片侧短水平段（引出圆徽）＋ 一段斜线直达锚点圆心（单转折斜角）。
 * 卡片侧端点与边缘编号圆徽圆心同心（唯一口径 leaderAttachPoint，排版后 / 拖卡后保持）；
 * 短水平段与圆徽同轴（y = 圆徽圆心 y）、0°；斜线段角度自由（随卡片/锚点位置变化，与圆徽
 * 同高时退化 0°，引线整体保持水平），无 90° 竖直段。
 * 同列卡片共享同一引入 x 与同一转折 x（列外 LEAD_OUT 处）；不交叉口径：卡片不重叠、
 * 引线互不交叉（斜线两两求交断言），组内锚点 y 稳定序保持。
 * 自由落位（未一键整理）走拍板② buildLeader（锚点侧水平引出的镜像形态），本函数只服务排版模式。
 */
export function buildAlignedLeader(anchor: Pt, card: Rect): Pt[] {
  return buildObliqueLeader(anchor, card, 'card');
}
