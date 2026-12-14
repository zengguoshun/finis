import type { ExportInclude, ViewDoc } from '../types/annotation';
import type { Book } from './book';
import type { ExportResult } from './exportBase';
import { buildPdfMultiDoc, canvasToPdfImage, type PdfImage } from './exportPdf';
import { renderBookPages } from '../render/bookRenderer';

/**
 * 规格书整册 PDF 导出（Phase 4 C · ZWORK-24）：
 * 多页贯通版面逐页栅格化（A4 横版 297×210 × DPI/72），组装为单一多页 PDF。
 * 页面链条：封面 → 多视图标注页 → CMF 汇总表页 → 签核尾页，页面间内容与各自源视图一致。
 */

export interface BookExportOpts {
  /** 导出 DPI 72–600（缺省 300） */
  dpi: number;
  /** 标注页内容（产品图 / 标注卡 / 引线） */
  include: ExportInclude;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** 规格书文件名：`${项目名}-CMF规格书-${YYYYMMDD}.pdf` */
export function buildBookExportFilename(
  basename: string,
  date: Date = new Date(),
): string {
  const ymd = `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`;
  return `${basename || '产品图'}-CMF规格书-${ymd}.pdf`;
}

/** 一键导出整册规格书 PDF（含全部页面） */
export async function exportBookPdf(
  book: Book,
  views: readonly ViewDoc[],
  opts: BookExportOpts,
): Promise<ExportResult> {
  const canvases = renderBookPages(book, views, opts);
  const imgs: PdfImage[] = [];
  for (const c of canvases) {
    imgs.push({ ...(await canvasToPdfImage(c)), pagePt: book.pagePt });
  }
  const pdf = buildPdfMultiDoc(imgs);
  return {
    blob: new Blob([pdf], { type: 'application/pdf' }),
    filename: buildBookExportFilename(book.meta.title),
  };
}
