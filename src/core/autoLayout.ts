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
/** 列与产品图缘间距（ZWORK-34 ③④ 列几何唯一口径，沿用 TIDY_LANE_GAP） */
export const COLUMN_GAP = TIDY_LANE_GAP;

/** 画布需扩展量（ZWORK-34 全案基准）：left 向左扩并整体右移，right/bottom 单侧外扩 */
export interface Expand {
  left: number;
  right: number;
  bottom: number;
}

export const NO_EXPAND: Expand = { left: 0, right: 0, bottom: 0 };

/** 排版输入：只取算法需要的字段（与 Annotation 解耦，纯函数友好） */
export interface LayoutItem {
  id: string;
  index: number;
  anchor: Pt;
}

/** id → 卡片左上角（每个输入项必有条目） */
export type LayoutPositions = Map<string, Pt>;

/**
 * 产品图两侧列几何（ZWORK-34 ③④ 共用唯一口径）：
 * leftX  = 图左缘 − COLUMN_GAP − CARD_W（右缘贴图左缘以左）
 * rightX = 图右缘 + COLUMN_GAP（左缘贴图右缘以右）
 * 列带永不与 imageRect 相交 → 「卡体×产品图零重叠」由构造保证。
 */
export function columnRects(imageRect: Rect, _mode?: LayoutMode): { leftX: number; rightX: number } {
  return {
    leftX: imageRect.x - COLUMN_GAP - CARD_W,
    rightX: imageRect.x + imageRect.w + COLUMN_GAP,
  };
}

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
 * 一键整理（ZWORK-34 ③ 新外壳 planLayout 之前的旧口径，列贴场景左右缘）：
 * 保留仅供 CLOWN 批量建标落位（ZWORK-34 取舍 3：CLOWN 本次不动，后续单议）。
 * 产品图避让走 planLayout（列排产品图两侧），勿再新增调用。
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

/** 一键整理计划（ZWORK-34 ③）：id → 卡片左上角（落位口径＝扩展前坐标）＋画布需扩展量 */
export interface CanvasPlan {
  positions: Map<string, Pt>;
  /** 场景需扩展量（上缘顶贴边距，既有口径；不足时 left/right/bottom 外扩，applyExpand 统一处理） */
  expand: Expand;
}

/**
 * 一键整理（ZWORK-34 ③ 排版避让产品图，替换旧 autoLayout 外壳；stackColumn 错位堆叠保留）：
 * - 列几何走 columnRects：左列贴图左缘以左、右列贴图右缘以右，产品图区域绝不落卡；
 * - 分组按锚点在 imageRect 中线的左右（左半→左列、右半→右列；left/right 单列模式整组入列）；
 * - 组内排序与 stackColumn 错位堆叠沿用（引线水平口径不变）；
 * - 空间不足（图过宽 / 卡太多）：expand 报扩展量，reducer 用 applyExpand 扩展＋整体平移后写列位
 *   （导出范围 = 扩展后画布，两侧列自然入图）；
 * - 幂等：输出只取决于输入（锚点 / 产品图矩形 / 场景尺寸 / 模式），不读当前 cardPos；
 *   applyExpand 后复算 expand 全 0、结果不变。
 */
export function planLayout(
  items: LayoutItem[],
  imageRect: Rect,
  bounds: Size,
  mode: LayoutMode = 'dual',
): CanvasPlan {
  const positions: Map<string, Pt> = new Map();
  if (items.length === 0) return { positions, expand: NO_EXPAND };

  const { leftX, rightX } = columnRects(imageRect, mode);
  const mid = imageRect.x + imageRect.w / 2;

  // surround 暂未实现：按 dual 处理（与旧外壳同口径，「周围环绕」扩展点）
  const groups: Array<{ x: number; items: LayoutItem[] }> = [];
  if (mode === 'left' || mode === 'right') {
    groups.push({ x: mode === 'left' ? leftX : rightX, items: [...items].sort(byAnchor) });
  } else {
    groups.push(
      { x: leftX, items: items.filter((it) => it.anchor.x < mid).sort(byAnchor) },
      { x: rightX, items: items.filter((it) => it.anchor.x >= mid).sort(byAnchor) },
    );
  }

  for (const g of groups) {
    for (const [id, pos] of stackColumn(g.items, g.x, bounds)) {
      positions.set(id, pos);
    }
  }

  // 画布扩展量（含边距口径：放得下时列带两贴 CARD_EDGE_MARGIN）：
  // 水平按整套列带预留（本模式全部列一次预留，避免打点 / 整理途中反复扩画布），纵向按落位溢出
  const m = CARD_EDGE_MARGIN;
  const colXs = groups.map((g) => g.x);
  const maxY = Math.max(...[...positions.values()].map((p) => p.y));
  const expand: Expand = {
    left: Math.max(0, ...colXs.map((x) => m - x)),
    right: Math.max(0, ...colXs.map((x) => x + CARD_W + m - bounds.w)),
    bottom: Math.max(0, maxY + CARD_H + m - bounds.h),
  };
  return { positions, expand };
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
