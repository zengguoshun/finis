import type { Annotation } from '../types/annotation';
import { colorLabelText } from '../render/cardRenderer';

/**
 * CMF 规格汇总表（Phase 4 A · ZWORK-22）：标注 → 汇总表行映射、超出页高自动分页、ID 关联同步。
 *
 * - 字段与标注卡 C/M/F/N 映射一致：颜色列 = 色点＋「色名 · 色号」＋HEX 参考位
 *   （色名段与卡片 C 行同口径 colorLabelText，ZWORK-46 口径）；
 * - 分页纯函数：每页行数由「页体高 ÷ 行高」推导，输出只取决于输入行（幂等、不改数据）；
 * - ID 关联同步：行 ↔ 标注按 id 双向定位（点行定位标注 / 点标注高亮行 / 快速定位标签）。
 */

/** 缺省视图标记（Phase 4 B 多视图贯通：无显式标记的标注兜底 P1） */
export const DEFAULT_VIEW = 'P1';

// ===== 版式（纸面口径，与 styles/summaryTable.css 一一对应） =====
/** 页内容宽（不含页内边距） */
export const SUMMARY_PAGE_W = 520;
/** 页标题（「CMF 规格汇总表」）高 */
export const SUMMARY_TITLE_H = 56;
/** 表头行高 */
export const SUMMARY_HEAD_H = 36;
/** 数据行高 */
export const SUMMARY_ROW_H = 40;
/** 页脚（第 n / m 页）高 */
export const SUMMARY_FOOT_H = 28;
/** 页体（纯数据行区）高：10 行 × 40px —— 超出自动分页 */
export const SUMMARY_PAGE_BODY_H = SUMMARY_ROW_H * 10;

export interface SummaryRow {
  /** 标注 id（ID 关联双向联动） */
  id: string;
  /** 编号（与标注卡角标同值，删除不重排） */
  index: number;
  partName: string;
  /** 颜色列 HEX（色点底色同值） */
  colorHex: string;
  /** 颜色列色名段：`色名 · 色号` / 未命名色（与卡片 C 行同口径，ZWORK-46 色名前置） */
  colorLabel: string;
  /** M 行：材料 */
  material: string;
  /** F 行：表面工艺 */
  process: string;
  /** N 行：备注（不落表列，属性编辑可见） */
  note: string;
  /** 视图标记（P1 / P2 …） */
  view: string;
  /** 锚点在产品图上的百分比坐标（跨视图定位浮层提示，buildSummaryRowsFromViews 附带） */
  xPct?: number;
  yPct?: number;
}

export interface SummaryPage {
  /** 1 起页码 */
  pageNo: number;
  rows: SummaryRow[];
}

/** 标注 → 汇总表行（按编号升序；字段与标注卡 C/M/F/N 映射一致） */
export function buildSummaryRows(annotations: readonly Annotation[]): SummaryRow[] {
  return [...annotations]
    .sort((a, b) => a.index - b.index)
    .map((a) => ({
      id: a.id,
      index: a.index,
      partName: a.partName ?? '',
      colorHex: a.color.hex,
      colorLabel: colorLabelText(a),
      material: a.material,
      process: a.process,
      note: a.note,
      view: a.view ?? DEFAULT_VIEW,
    }));
}

/** 每页行数 = 页体高 ÷ 行高（不足 1 行按 1 行） */
export function summaryRowsPerPage(pageBodyH: number = SUMMARY_PAGE_BODY_H): number {
  return Math.max(1, Math.floor(pageBodyH / SUMMARY_ROW_H));
}

/**
 * 超出页高自动分页：顺序切块，不重排、不丢行。
 * 无行时仍返回一页空页（纸面恒在，页脚「第 1 / 1 页」）。
 */
export function paginateSummary(
  rows: readonly SummaryRow[],
  rowsPerPage: number = summaryRowsPerPage(),
): SummaryPage[] {
  const per = Math.max(1, Math.floor(rowsPerPage));
  if (rows.length === 0) return [{ pageNo: 1, rows: [] }];
  const pages: SummaryPage[] = [];
  for (let i = 0; i < rows.length; i += per) {
    pages.push({ pageNo: pages.length + 1, rows: rows.slice(i, i + per) });
  }
  return pages;
}

/** id → 行序（0 起）；未命中 -1（点标注高亮行） */
export function findRowIndex(rows: readonly SummaryRow[], id: string): number {
  return rows.findIndex((r) => r.id === id);
}

/** id → 所在页码（1 起）；未命中 -1（点标注高亮行跨页定位） */
export function rowPageOf(
  rows: readonly SummaryRow[],
  id: string,
  rowsPerPage: number = summaryRowsPerPage(),
): number {
  const i = findRowIndex(rows, id);
  return i < 0 ? -1 : Math.floor(i / Math.max(1, Math.floor(rowsPerPage))) + 1;
}
