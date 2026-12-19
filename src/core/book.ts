import type { Size, ViewDoc } from '../types/annotation';
import { PAGE_PT } from './layoutCanvas';
import {
  buildSummaryRowsFromViews,
  flattenAnnotations,
} from './multiView';
import {
  paginateSummary,
  type SummaryPage,
  type SummaryRow,
} from './summaryTable';

/**
 * 多页画布贯通交付（Phase 4 C · ZWORK-24，基准 docs/design-reference/ref-15 INFINITE CANVAS）：
 * 封面 → 多视图标注页 → CMF 汇总表页 → 签核尾页，页面框 A4 横版 297×210，整套规格书一次交付。
 *
 * 页面生成规则（纯函数，输出只取决于输入，幂等）：
 * - 封面 / 尾页：模板化（BookMeta 填模板）；
 * - 汇总表页：由 G1（ZWORK-22）表格渲染——buildSummaryRowsFromViews 行映射 ＋ paginateSummary 分页；
 * - 标注页：即现有画布内容（G2 · ZWORK-23 多视图），一视图一页、顺序即视图顺序；
 * - 页码 1..N 连续，标注页 ↔ 源视图按 viewId/label 一一对应（页面间内容与各自源视图一致）。
 */

/** 页面物理尺寸（pt）：A4 横版 297×210mm = 841.89×595.28pt（ref-15 多页贯通口径；
    ZWORK-42 修订①：与画布纸面 / 独立导出同一张纸 PAGE_PT） */
export const BOOK_PAGE_PT: Size = PAGE_PT;

// ===== 纸面版式（pt，与 render/bookRenderer.ts 一一对应） =====
/** 页边距 */
export const BOOK_MARGIN = 40;
/** 页眉带高（荧光绿方块＋品牌行） */
export const BOOK_HEADER_H = 32;
/** 页标题块高（标注页 / 汇总表页大标题） */
export const BOOK_TITLE_H = 64;
/** 汇总表表头行高 */
export const BOOK_TABLE_HEAD_H = 28;
/** 汇总表数据行高 */
export const BOOK_ROW_H = 26;
/** 页脚带高（三段式） */
export const BOOK_FOOTER_H = 28;

/** 缺省签核栏角色（签核尾页三栏） */
export const SIGN_ROLES: readonly string[] = ['编制', '审核', '批准'];

export interface BookMeta {
  /** 项目 / 产品名（缺省 = 导入图片名） */
  title: string;
  /** 副标（缺省「Finis · CMF 标注规格书」） */
  subtitle: string;
  /** 编制单位 */
  company: string;
  /** 编制人 */
  author: string;
  /** 版本号 */
  version: string;
  /** 日期 YYYY-MM-DD */
  date: string;
  /** 签核栏角色（缺省 编制 / 审核 / 批准） */
  signers: string[];
}

export interface BookStats {
  /** 标注页数 = 视图数 */
  viewCount: number;
  /** 跨视图标注总数 */
  annotationCount: number;
  /** 汇总表行数（= 标注总数，行 ↔ 标注 id 一一对应） */
  rowCount: number;
}

export type BookPageKind = 'cover' | 'annotation' | 'summary' | 'signoff';

interface BookPageBase {
  /** 1 起、全书连续 */
  pageNo: number;
}

/** 封面（模板化） */
export interface BookCoverPage extends BookPageBase {
  kind: 'cover';
  meta: BookMeta;
  stats: BookStats;
}

/** 多视图标注页（即现有画布内容，一视图一页） */
export interface BookAnnotationPage extends BookPageBase {
  kind: 'annotation';
  viewId: string;
  /** 视图标记（P1 / P2 …）：页面间内容与各自源视图一致的校验口径 */
  label: string;
  annotationCount: number;
}

/** CMF 汇总表页（G1 表格渲染，超出自动分页） */
export interface BookSummaryPage extends BookPageBase {
  kind: 'summary';
  /** 该页表体（G1 paginateSummary 输出） */
  summary: SummaryPage;
  /** 全书汇总表总页数 */
  total: number;
  rowsPerPage: number;
}

/** 签核尾页（模板化） */
export interface BookSignoffPage extends BookPageBase {
  kind: 'signoff';
  meta: BookMeta;
  stats: BookStats;
}

export type BookPage =
  | BookCoverPage
  | BookAnnotationPage
  | BookSummaryPage
  | BookSignoffPage;

export interface Book {
  meta: BookMeta;
  pages: BookPage[];
  /** 页面物理尺寸（pt）：A4 横版 297×210 */
  pagePt: Size;
  stats: BookStats;
}

/** 汇总表列（纸面口径，与 render/bookRenderer.ts 表格绘制一一对应） */
export interface SummaryColumn {
  key: 'index' | 'partName' | 'color' | 'material' | 'process' | 'view';
  label: string;
  /** 列宽（pt） */
  w: number;
}

/** 六列宽度占比（末列吃余数，总和 = contentW 精确闭合） */
const COLUMN_RATIO: Array<{ key: SummaryColumn['key']; label: string; ratio: number }> = [
  { key: 'index', label: '#', ratio: 0.07 },
  { key: 'partName', label: '部件名称', ratio: 0.17 },
  { key: 'color', label: '颜色', ratio: 0.28 },
  { key: 'material', label: '材料', ratio: 0.16 },
  { key: 'process', label: '表面工艺', ratio: 0.24 },
  { key: 'view', label: '视图', ratio: 0.08 },
];

/** 汇总表列宽（pt）：占比分配，末列吃余数（列宽总和 = contentW） */
export function summaryColumns(contentW: number): SummaryColumn[] {
  const cols: SummaryColumn[] = [];
  let used = 0;
  COLUMN_RATIO.forEach((c, i) => {
    const w =
      i === COLUMN_RATIO.length - 1 ? contentW - used : Math.round(contentW * c.ratio);
    used += w;
    cols.push({ key: c.key, label: c.label, w });
  });
  return cols;
}

/** 页内容宽（不含页边距） */
export function bookContentW(pagePt: Size = BOOK_PAGE_PT): number {
  return pagePt.w - BOOK_MARGIN * 2;
}

/** 汇总表页体高：页高 − 上下边距 − 页眉 − 页标题 − 表头 − 页脚 */
export function bookSummaryBodyH(pagePt: Size = BOOK_PAGE_PT): number {
  return (
    pagePt.h -
    BOOK_MARGIN * 2 -
    BOOK_HEADER_H -
    BOOK_TITLE_H -
    BOOK_TABLE_HEAD_H -
    BOOK_FOOTER_H
  );
}

/** 汇总表每页行数 = 页体高 ÷ 行高（不足 1 行按 1 行；G1 分页口径同源） */
export function bookSummaryRowsPerPage(pagePt: Size = BOOK_PAGE_PT): number {
  return Math.max(1, Math.floor(bookSummaryBodyH(pagePt) / BOOK_ROW_H));
}

/** YYYY-MM-DD（本地时区） */
export function formatBookDate(d: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 封面 / 尾页模板缺省值（title 缺省 = 导入图片名） */
export function defaultBookMeta(basename: string, date: Date = new Date()): BookMeta {
  return {
    title: basename || '产品图',
    subtitle: 'Finis · CMF 标注规格书',
    company: 'FINIS DESIGN',
    author: '',
    version: 'V1.0',
    date: formatBookDate(date),
    signers: [...SIGN_ROLES],
  };
}

/** 合并用户填写的元信息（缺省项走模板缺省值） */
export function resolveBookMeta(
  basename: string,
  patch: Partial<BookMeta> = {},
  date: Date = new Date(),
): BookMeta {
  const base = defaultBookMeta(basename, date);
  return {
    ...base,
    ...patch,
    signers: patch.signers && patch.signers.length > 0 ? [...patch.signers] : base.signers,
  };
}

/** 全书统计：视图数 / 标注总数 / 汇总表行数 */
export function bookStats(views: readonly ViewDoc[]): BookStats {
  const rows = buildSummaryRowsFromViews(views);
  return {
    viewCount: views.length,
    annotationCount: flattenAnnotations(views).length,
    rowCount: rows.length,
  };
}

export interface BuildBookOptions {
  /** 项目名缺省来源（导入图片名） */
  basename?: string;
  /** 元信息补丁（封面 / 尾页模板字段） */
  meta?: Partial<BookMeta>;
  /** 汇总表每页行数（缺省按 A4 横版页体高推导） */
  rowsPerPage?: number;
  /** 日期（缺省今天，测试可注入） */
  date?: Date;
}

/**
 * 一键生成多页贯通版面：封面 → 标注页（一视图一页）→ 汇总表页（G1 分页）→ 签核尾页。
 * 页码 1..N 连续；汇总表行 = 跨视图标注（buildSummaryRowsFromViews，id 一一对应）。
 */
export function buildBook(
  views: readonly ViewDoc[],
  opts: BuildBookOptions = {},
): Book {
  const meta = resolveBookMeta(opts.basename ?? '', opts.meta, opts.date);
  const stats = bookStats(views);
  const rowsPerPage = Math.max(1, Math.floor(opts.rowsPerPage ?? bookSummaryRowsPerPage()));
  const summaryPages = paginateSummary(buildSummaryRowsFromViews(views), rowsPerPage);

  const pages: BookPage[] = [];
  pages.push({ kind: 'cover', pageNo: 0, meta, stats });
  for (const v of views) {
    pages.push({
      kind: 'annotation',
      pageNo: 0,
      viewId: v.id,
      label: v.label,
      annotationCount: v.scene.annotations.length,
    });
  }
  for (const sp of summaryPages) {
    pages.push({
      kind: 'summary',
      pageNo: 0,
      summary: sp,
      total: summaryPages.length,
      rowsPerPage,
    });
  }
  pages.push({ kind: 'signoff', pageNo: 0, meta, stats });

  pages.forEach((p, i) => {
    p.pageNo = i + 1;
  });

  return { meta, pages, pagePt: BOOK_PAGE_PT, stats };
}

/** 全书汇总表行（与 buildSummaryRowsFromViews 同源；页面间内容一致性校验口径） */
export function bookSummaryRows(views: readonly ViewDoc[]): SummaryRow[] {
  return buildSummaryRowsFromViews(views);
}

/** 页面链条标签（预览页签 / 弹窗链条用）：封面 → P1 标注页 → CMF 汇总表 → 签核尾页 */
export function bookChainLabels(book: Book): string[] {
  return book.pages.map((p) => {
    switch (p.kind) {
      case 'cover':
        return '封面';
      case 'annotation':
        return `${p.label} 标注页`;
      case 'summary':
        return p.total > 1 ? `CMF 汇总表 ${p.summary.pageNo}/${p.total}` : 'CMF 汇总表';
      case 'signoff':
        return '签核尾页';
    }
  });
}
