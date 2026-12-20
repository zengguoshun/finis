import { describe, expect, it } from 'vitest';
import {
  buildSummaryRows,
  findRowIndex,
  paginateSummary,
  rowPageOf,
  summaryRowsPerPage,
  DEFAULT_VIEW,
  SUMMARY_PAGE_BODY_H,
  SUMMARY_ROW_H,
} from '../../src/core/summaryTable';
import { centerViewOn, sceneToScreen, type Viewport } from '../../src/core/viewport';
import { colorLabelText } from '../../src/render/cardRenderer';
import type { Annotation, Size } from '../../src/types/annotation';

/** 标注造数：index 顺序打乱，用于校验汇总表按编号升序 */
const ann = (over: Partial<Annotation> = {}): Annotation => ({
  id: over.id ?? 'a1',
  index: over.index ?? 1,
  anchor: { x: 100, y: 100 },
  color: { hex: '#6E7F93', r: 110, g: 127, b: 147 },
  material: '铝合金 ADC12',
  process: '喷砂阳极',
  note: '色差 ΔE≤1.0',
  cardPos: { x: 140, y: 60 },
  ...over,
});

/** 8 条标注（验收口径），字段各不相同便于逐列比对 */
const ann8 = (): Annotation[] =>
  Array.from({ length: 8 }, (_, i) =>
    ann({
      id: `a${i + 1}`,
      index: i + 1,
      partName: `部件 ${i + 1}`,
      color: { hex: `#10203${i}`, r: 16, g: 32, b: 48 + i },
      material: `材料 ${i + 1}`,
      process: `工艺 ${i + 1}`,
      note: `备注 ${i + 1}`,
    }),
  );

describe('buildSummaryRows（标注 → 汇总表行，字段与标注卡 C/M/F/N 映射一致）', () => {
  it('8 条标注生成 8 行，逐列取自卡片字段', () => {
    const rows = buildSummaryRows(ann8());
    expect(rows).toHaveLength(8);
    for (const r of rows) {
      const a = ann8().find((x) => x.id === r.id)!;
      expect(r.index).toBe(a.index);
      expect(r.partName).toBe(a.partName);
      // C：颜色列 = HEX ＋「色名 · 色号」段（与卡片 C 行 colorLabelText 同口径，ZWORK-46）
      expect(r.colorHex).toBe(a.color.hex);
      expect(r.colorLabel).toBe(colorLabelText(a));
      // M / F / N
      expect(r.material).toBe(a.material);
      expect(r.process).toBe(a.process);
      expect(r.note).toBe(a.note);
    }
  });

  it('按编号升序输出（与卡片角标 # 同值，乱序输入不乱表）', () => {
    const rows = buildSummaryRows([
      ann({ id: 'c', index: 3 }),
      ann({ id: 'a', index: 1 }),
      ann({ id: 'b', index: 2 }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(rows.map((r) => r.index)).toEqual([1, 2, 3]);
  });

  it('颜色列色名段：「色名 · 色号」并列（ZWORK-46 色名前置口径），未命名占位「未命名色」', () => {
    const named = buildSummaryRows([
      ann({ id: 'x', colorCode: 'cool-gray-20', colorName: '冷灰色 20' }),
    ]);
    expect(named[0].colorLabel).toBe('冷灰色 20 · cool-gray-20');
    const bare = buildSummaryRows([ann({ id: 'y' })]);
    expect(bare[0].colorLabel).toBe('未命名色');
  });

  it('部件名称缺省空串、视图缺省 P1（多视图页贯通前），显式值保留', () => {
    const rows = buildSummaryRows([
      ann({ id: 'a', index: 1 }),
      ann({ id: 'b', index: 2, partName: '前壳扬声器网', view: 'P2' }),
    ]);
    expect(rows[0].partName).toBe('');
    expect(rows[0].view).toBe(DEFAULT_VIEW);
    expect(rows[1].partName).toBe('前壳扬声器网');
    expect(rows[1].view).toBe('P2');
  });

  it('不修改输入（纯函数，幂等）', () => {
    const input = ann8();
    const frozen = JSON.stringify(input);
    const r1 = buildSummaryRows(input);
    const r2 = buildSummaryRows(input);
    expect(JSON.stringify(input)).toBe(frozen);
    expect(r1).toEqual(r2);
  });
});

describe('paginateSummary（超出页高自动分页）', () => {
  it('每页行数 = 页体高 ÷ 行高（默认 10 行）', () => {
    expect(summaryRowsPerPage()).toBe(Math.floor(SUMMARY_PAGE_BODY_H / SUMMARY_ROW_H));
    expect(summaryRowsPerPage()).toBe(10);
    // 不足 1 行的页体也至少 1 行
    expect(summaryRowsPerPage(1)).toBe(1);
  });

  it('无行 → 一页空页（纸面恒在，页脚第 1 / 1 页）', () => {
    const pages = paginateSummary([], 10);
    expect(pages).toHaveLength(1);
    expect(pages[0]).toEqual({ pageNo: 1, rows: [] });
  });

  it('未超出页高 → 单页整页', () => {
    const rows = buildSummaryRows(ann8());
    const pages = paginateSummary(rows, 10);
    expect(pages).toHaveLength(1);
    expect(pages[0].rows).toHaveLength(8);
    expect(pages[0].pageNo).toBe(1);
  });

  it('恰好一页满 → 仍单页；超出 1 行 → 2 页且顺序不乱', () => {
    const rows = buildSummaryRows(ann8());
    expect(paginateSummary(rows, 8)).toHaveLength(1);
    const pages = paginateSummary(rows, 5);
    expect(pages.map((p) => p.rows.length)).toEqual([5, 3]);
    expect(pages.map((p) => p.pageNo)).toEqual([1, 2]);
    expect(pages.flatMap((p) => p.rows).map((r) => r.id)).toEqual(rows.map((r) => r.id));
  });

  it('多页分块正确、行不丢不重（25 行 ÷ 10 → 10/10/5）', () => {
    const rows = buildSummaryRows(
      Array.from({ length: 25 }, (_, i) => ann({ id: `a${i}`, index: i + 1 })),
    );
    const pages = paginateSummary(rows, 10);
    expect(pages.map((p) => p.rows.length)).toEqual([10, 10, 5]);
    const joined = pages.flatMap((p) => p.rows.map((r) => r.id));
    expect(joined).toEqual(rows.map((r) => r.id));
    expect(new Set(joined).size).toBe(25);
  });

  it('行数少于每页行数时以实数切块（非整页行数也正确）', () => {
    const rows = buildSummaryRows(
      Array.from({ length: 7 }, (_, i) => ann({ id: `a${i}`, index: i + 1 })),
    );
    const pages = paginateSummary(rows, 3);
    expect(pages.map((p) => p.rows.length)).toEqual([3, 3, 1]);
  });
});

describe('ID 关联同步（点行定位标注 / 点标注高亮行）', () => {
  const rows = buildSummaryRows(ann8());

  it('id → 行序；未命中 -1', () => {
    expect(findRowIndex(rows, 'a1')).toBe(0);
    expect(findRowIndex(rows, 'a8')).toBe(7);
    expect(findRowIndex(rows, 'nope')).toBe(-1);
  });

  it('id → 所在页码；跨页标注定位到正确页；未命中 -1', () => {
    // 8 行单页
    expect(rowPageOf(rows, 'a1', 10)).toBe(1);
    expect(rowPageOf(rows, 'a8', 10)).toBe(1);
    // 分页后 a6 落第 2 页（5 行/页）
    expect(rowPageOf(rows, 'a5', 5)).toBe(1);
    expect(rowPageOf(rows, 'a6', 5)).toBe(2);
    expect(rowPageOf(rows, 'a8', 5)).toBe(2);
    expect(rowPageOf(rows, 'nope', 5)).toBe(-1);
  });

  it('点行定位标注：centerViewOn 后锚点落在舞台中心（只平移不改缩放）', () => {
    const stage: Size = { w: 900, h: 700 };
    const anchor = { x: 240.5, y: 318.25 };
    for (const zoom of [0.25, 1, 2.5]) {
      const view: Viewport = { zoom, pan: { x: -37, y: 91 } };
      const next = centerViewOn(view, anchor, stage);
      expect(next.zoom).toBe(zoom);
      const screen = sceneToScreen(anchor, next);
      expect(screen.x).toBeCloseTo(stage.w / 2, 10);
      expect(screen.y).toBeCloseTo(stage.h / 2, 10);
    }
  });
});

describe('ZWORK-34 ② 颜色名可编辑（改色名不动 HEX / 荐色色号，导出与汇总表同口径）', () => {
  it('改色名 → colorLabel = 新色名 · 色号（ZWORK-46 色名前置）；HEX 与 colorCode 不动（溯源保留）', () => {
    const a = ann({ id: 'x', index: 1, colorCode: 'cool-gray-20', colorName: '冷灰色 20' });
    const [r0] = buildSummaryRows([a]);
    expect(r0.colorLabel).toBe('冷灰色 20 · cool-gray-20');

    // 仅改色名（与 AnnotationCard onChange 同口径）
    const renamed = { ...a, colorName: '深海蓝' };
    const [r1] = buildSummaryRows([renamed]);
    expect(r1.colorLabel).toBe('深海蓝 · cool-gray-20');
    expect(r1.colorHex).toBe(a.color.hex);
    expect(colorLabelText(renamed)).toBe('深海蓝 · cool-gray-20');

    // 清空色名（空串 → undefined）：只余色号
    expect(colorLabelText({ ...a, colorName: undefined })).toBe('cool-gray-20');
  });

  it('部件名称列直映 partName（与颜色列不混义）', () => {
    const a = ann({ id: 'x', index: 1, partName: '中框' });
    const [r] = buildSummaryRows([a]);
    expect(r.partName).toBe('中框');
    expect(r.colorLabel).toBe(colorLabelText(a));
  });
});
