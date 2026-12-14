import { describe, expect, it } from 'vitest';
import {
  BOOK_MARGIN,
  BOOK_PAGE_PT,
  BOOK_ROW_H,
  bookChainLabels,
  bookContentW,
  bookStats,
  bookSummaryBodyH,
  bookSummaryRows,
  bookSummaryRowsPerPage,
  buildBook,
  defaultBookMeta,
  formatBookDate,
  resolveBookMeta,
  summaryColumns,
  SIGN_ROLES,
  type BookSummaryPage,
} from '../../src/core/book';
import { layoutSizePt } from '../../src/core/layoutCanvas';
import type { Annotation, Scene, ViewDoc } from '../../src/types/annotation';

/** 标注造数（与 multiView.test.ts 同口径） */
const ann = (over: Partial<Annotation> = {}): Annotation => ({
  id: over.id ?? 'a1',
  index: over.index ?? 1,
  anchor: { x: 560, y: 297.6 },
  color: { hex: '#131418', r: 19, g: 20, b: 24 },
  material: 'PC + ABS',
  process: '细砂咬花 VDI 18',
  note: '色差 ΔE≤1.0',
  cardPos: { x: 600, y: 200 },
  collapsed: true,
  ...over,
});

/** 视图造数：一视图一张产品图（1000×800 场景） */
const viewDoc = (id: string, label: string, annotations: Annotation[]): ViewDoc => ({
  id,
  label,
  scene: {
    width: 1000,
    height: 800,
    bitmap: {} as ImageBitmap,
    natural: { w: 1000, h: 800 },
    fitScale: 1,
    annotations,
    selectedId: null,
  } as Scene,
  viewport: { zoom: 1, pan: { x: 0, y: 0 } },
});

const oneView = (): ViewDoc[] => [
  viewDoc('v1', 'P1', [
    ann({ id: 'a1', index: 1 }),
    ann({ id: 'a2', index: 2 }),
    ann({ id: 'a3', index: 3 }),
    ann({ id: 'a4', index: 4 }),
  ]),
];

describe('BOOK_PAGE_PT（页面框 A4 横版 297×210）', () => {
  it('A4 横版 = 841.89×595.28pt（297×210mm），与版式画布口径同源', () => {
    expect(BOOK_PAGE_PT.w).toBeCloseTo(841.89, 1);
    expect(BOOK_PAGE_PT.h).toBeCloseTo(595.28, 1);
    expect(BOOK_PAGE_PT).toEqual(layoutSizePt('a4', 'landscape'));
    // 横版：宽 > 高
    expect(BOOK_PAGE_PT.w).toBeGreaterThan(BOOK_PAGE_PT.h);
  });
});

describe('buildBook（一键生成 4 页贯通版面）', () => {
  it('1 视图 / 4 标注 → 封面 → P1 标注页 → CMF 汇总表 → 签核尾页，页码 1..4 连续', () => {
    const book = buildBook(oneView(), { basename: '产品图' });
    expect(book.pages.map((p) => p.kind)).toEqual([
      'cover',
      'annotation',
      'summary',
      'signoff',
    ]);
    expect(book.pages.map((p) => p.pageNo)).toEqual([1, 2, 3, 4]);
    expect(bookChainLabels(book)).toEqual([
      '封面',
      'P1 标注页',
      'CMF 汇总表',
      '签核尾页',
    ]);
  });

  it('页面间内容与各自源视图一致（标注页 ↔ 视图 id/标记/条数一一对应）', () => {
    const views = [
      viewDoc('v1', 'P1', [ann({ id: 'a1', index: 1 }), ann({ id: 'a2', index: 2 })]),
      viewDoc('v2', 'P2', [ann({ id: 'b5', index: 5 })]),
    ];
    const book = buildBook(views);
    const annPages = book.pages.filter((p) => p.kind === 'annotation');
    expect(annPages.map((p) => (p.kind === 'annotation' ? p.viewId : ''))).toEqual([
      'v1',
      'v2',
    ]);
    expect(annPages.map((p) => (p.kind === 'annotation' ? p.label : ''))).toEqual([
      'P1',
      'P2',
    ]);
    expect(
      annPages.map((p) => (p.kind === 'annotation' ? p.annotationCount : -1)),
    ).toEqual([2, 1]);
    // 顺序即视图顺序（多视图标注页按 P1 / P2 排）
    expect(book.pages.map((p) => p.kind)).toEqual([
      'cover',
      'annotation',
      'annotation',
      'summary',
      'signoff',
    ]);
  });

  it('汇总表页 = G1 表格渲染：行 ↔ 跨视图标注 id 一一对应、字段同源', () => {
    const views = [
      viewDoc('v1', 'P1', [
        ann({ id: 'a2', index: 2, partName: '后盖', material: 'PC' }),
        ann({ id: 'a1', index: 1, partName: '中框', material: '铝合金 ADC12' }),
      ]),
      viewDoc('v2', 'P2', [ann({ id: 'b5', index: 5, partName: '镜头圈', process: '阳极' })]),
    ];
    const book = buildBook(views);
    const summaryPages = book.pages.filter((p) => p.kind === 'summary');
    expect(summaryPages).toHaveLength(1);
    const page = summaryPages[0];
    if (page.kind !== 'summary') throw new Error('kind');
    const rows = page.summary.rows;
    // 行映射与 G1 buildSummaryRowsFromViews 完全一致（编号升序、跨视图汇总）
    expect(rows).toEqual(bookSummaryRows(views));
    expect(rows.map((r) => r.id)).toEqual(['a1', 'a2', 'b5']);
    expect(rows.map((r) => r.index)).toEqual([1, 2, 5]);
    expect(rows.map((r) => r.view)).toEqual(['P1', 'P1', 'P2']);
    expect(rows[0].material).toBe('铝合金 ADC12');
    expect(rows[2].process).toBe('阳极');
  });

  it('汇总表超出页高自动分页：30 行 → 3 页（13+13+4），不重排、不丢行', () => {
    const anns = Array.from({ length: 30 }, (_, i) =>
      ann({ id: `a${i + 1}`, index: i + 1 }),
    );
    const book = buildBook([viewDoc('v1', 'P1', anns)]);
    const summaryPages = book.pages.filter(
      (p): p is BookSummaryPage => p.kind === 'summary',
    );
    const per = bookSummaryRowsPerPage();
    expect(per).toBe(13);
    expect(summaryPages.map((p) => p.summary.rows.length)).toEqual([13, 13, 4]);
    expect(summaryPages.map((p) => p.summary.pageNo)).toEqual([1, 2, 3]);
    expect(summaryPages.every((p) => p.total === 3)).toBe(true);
    expect(summaryPages.every((p) => p.rowsPerPage === per)).toBe(true);
    // 行顺序连续（1..30 编号顺延）
    const indexes = summaryPages.flatMap((p) => p.summary.rows.map((r) => r.index));
    expect(indexes).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    // 全书页码仍连续：封面 + 1 标注页 + 3 汇总表页 + 签核尾页 = 6 页
    expect(book.pages.map((p) => p.pageNo)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('无标注视图：标注页仍在（0 条）、汇总表出一页空页（G1「纸面恒在」口径）', () => {
    const book = buildBook([viewDoc('v1', 'P1', [])]);
    expect(book.pages.map((p) => p.kind)).toEqual([
      'cover',
      'annotation',
      'summary',
      'signoff',
    ]);
    const ap = book.pages[1];
    if (ap.kind !== 'annotation') throw new Error('kind');
    expect(ap.annotationCount).toBe(0);
    const sp = book.pages[2];
    if (sp.kind !== 'summary') throw new Error('kind');
    expect(sp.summary.rows).toEqual([]);
  });

  it('封面 / 尾页模板化：元信息与全书统计随页携带', () => {
    const book = buildBook(oneView(), {
      basename: '产品图',
      meta: { title: 'X1 耳机', company: 'MAOTAO DESIGN', author: '张三', version: 'V2.0' },
      date: new Date(2026, 11, 12),
    });
    const cover = book.pages[0];
    const signoff = book.pages[book.pages.length - 1];
    if (cover.kind !== 'cover' || signoff.kind !== 'signoff') throw new Error('kind');
    expect(cover.meta).toEqual(signoff.meta);
    expect(cover.meta.title).toBe('X1 耳机');
    expect(cover.meta.author).toBe('张三');
    expect(cover.meta.version).toBe('V2.0');
    expect(cover.meta.date).toBe('2026-12-12');
    expect(cover.stats).toEqual({ viewCount: 1, annotationCount: 4, rowCount: 4 });
    expect(signoff.meta.signers).toEqual(['编制', '审核', '批准']);
  });
});

describe('bookStats / 元信息缺省', () => {
  it('统计 = 视图数 / 跨视图标注数 / 汇总表行数', () => {
    const views = [
      viewDoc('v1', 'P1', [ann({ id: 'a1', index: 1 }), ann({ id: 'a2', index: 2 })]),
      viewDoc('v2', 'P2', [ann({ id: 'b5', index: 5 })]),
    ];
    expect(bookStats(views)).toEqual({ viewCount: 2, annotationCount: 3, rowCount: 3 });
  });

  it('defaultBookMeta：项目名缺省 = 导入图片名，签核栏缺省 编制/审核/批准', () => {
    const meta = defaultBookMeta('产品图', new Date(2026, 11, 12));
    expect(meta.title).toBe('产品图');
    expect(meta.subtitle).toBe('Finis · CMF 标注规格书');
    expect(meta.version).toBe('V1.0');
    expect(meta.date).toBe('2026-12-12');
    expect(meta.signers).toEqual([...SIGN_ROLES]);
    expect(formatBookDate(new Date(2026, 0, 5))).toBe('2026-01-05');
  });

  it('resolveBookMeta：补丁覆盖缺省，空签核栏回缺省三栏', () => {
    const meta = resolveBookMeta('产品图', { title: 'Y2', signers: [] }, new Date(2026, 11, 12));
    expect(meta.title).toBe('Y2');
    expect(meta.signers).toEqual([...SIGN_ROLES]);
    const custom = resolveBookMeta('产品图', { signers: ['设计', '工程'] });
    expect(custom.signers).toEqual(['设计', '工程']);
  });
});

describe('纸面版式（汇总表列宽 / 页体推导）', () => {
  it('六列宽总和 = 页内容宽（精确闭合，末列吃余数）', () => {
    const contentW = bookContentW();
    expect(contentW).toBeCloseTo(BOOK_PAGE_PT.w - BOOK_MARGIN * 2, 6);
    const cols = summaryColumns(contentW);
    expect(cols.map((c) => c.label)).toEqual([
      '#',
      '部件名称',
      '颜色',
      '材料',
      '表面工艺',
      '视图',
    ]);
    expect(cols.reduce((n, c) => n + c.w, 0)).toBe(contentW);
    expect(cols.every((c) => c.w > 0)).toBe(true);
  });

  it('每页行数 = 页体高 ÷ 行高（A4 横版页体 363pt → 13 行）', () => {
    const bodyH = bookSummaryBodyH();
    expect(bodyH).toBeCloseTo(
      BOOK_PAGE_PT.h - BOOK_MARGIN * 2 - 32 - 64 - 28 - 28,
      6,
    );
    expect(bookSummaryRowsPerPage()).toBe(Math.floor(bodyH / BOOK_ROW_H));
    expect(bookSummaryRowsPerPage()).toBe(13);
    // 页体不足一行时保底 1 行
    expect(bookSummaryRowsPerPage({ w: 841.89, h: 120 })).toBe(1);
  });
});
