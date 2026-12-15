import type { Annotation, Scene, ViewDoc } from '../types/annotation';
import { buildSummaryRows, DEFAULT_VIEW, type SummaryRow } from './summaryTable';
import { imageRectOf } from './geometry';

/**
 * 多视图与跨视图编号顺延（Phase 4 B · ZWORK-23，基准 docs/design-reference/ref-14）。
 *
 * - 一视图一张产品图（P1 / P2 …），标注归属各视图的场景；
 * - 编号跨视图自动顺延：P1 打到 #4，P2 首标 #5（nextIndex 全局单调递增，删除不重排）；
 * - 跨视图定位浮层（#N · X% / Y% 坐标，点击跳转对应视图与锚点）：
 *   坐标 = 锚点在产品图上的百分比位置（1 位小数）。
 */

/** 下一个视图标记：按现有 P 序号取最大 +1（空 → P1；P1、P2 → P3） */
export function nextViewLabel(labels: readonly string[]): string {
  let max = 0;
  for (const l of labels) {
    const m = /^P(\d+)$/.exec(l.trim());
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `P${max + 1}`;
}

/**
 * 跨视图全部标注（按编号升序）：汇总表 / 全局检索共用。
 * 缺省视图标记按所属视图补齐（显式标记保留）。
 */
export function flattenAnnotations(views: readonly ViewDoc[]): Annotation[] {
  return views
    .flatMap((v) => v.scene.annotations.map((a) => (a.view ? a : { ...a, view: v.label })))
    .sort((a, b) => a.index - b.index);
}

/** id → 所属视图与标注（跨视图定位：点行 / 定位浮层跳转对应视图与锚点） */
export function findInView(
  views: readonly ViewDoc[],
  id: string,
): { view: ViewDoc; annotation: Annotation } | null {
  for (const view of views) {
    const annotation = view.scene.annotations.find((a) => a.id === id);
    if (annotation) return { view, annotation };
  }
  return null;
}

/** 锚点在产品图上的百分比坐标（X% / Y%，1 位小数；跨视图定位浮层口径） */
export function anchorPercent(
  a: Annotation,
  scene: Scene,
): { xPct: number; yPct: number } {
  // 产品图矩形口径（ZWORK-34）：扩画布后百分比仍相对产品图（缺省全幅，旧口径恒等）
  const img = imageRectOf(scene);
  const pct = (v: number, base: number, total: number) =>
    total > 0 ? Math.round(((v - base) / total) * 1000) / 10 : 0;
  return { xPct: pct(a.anchor.x, img.x, img.w), yPct: pct(a.anchor.y, img.y, img.h) };
}

/** 跨视图定位浮层文本：`#N · X 56.0% · Y 37.2%`（ref-14 口径） */
export function formatLocateText(a: Annotation, scene: Scene): string {
  const { xPct, yPct } = anchorPercent(a, scene);
  return `#${a.index} · X ${xPct.toFixed(1)}% · Y ${yPct.toFixed(1)}%`;
}

/**
 * 跨视图汇总行（Phase 4 B）：在 buildSummaryRows 之上按所属视图补坐标，
 * 供「视图」列定位浮层提示与跳转。
 */
export function buildSummaryRowsFromViews(views: readonly ViewDoc[]): SummaryRow[] {
  const rows = buildSummaryRows(flattenAnnotations(views));
  const owner = new Map<string, { annotation: Annotation; scene: Scene }>();
  for (const v of views) {
    for (const a of v.scene.annotations) owner.set(a.id, { annotation: a, scene: v.scene });
  }
  return rows.map((r) => {
    const hit = owner.get(r.id);
    if (!hit) return r;
    const { xPct, yPct } = anchorPercent(hit.annotation, hit.scene);
    return { ...r, view: r.view ?? DEFAULT_VIEW, xPct, yPct };
  });
}
