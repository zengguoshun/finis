import type { ExportInclude, Scene, ViewDoc } from '../types/annotation';
import {
  BOOK_FOOTER_H,
  BOOK_HEADER_H,
  BOOK_MARGIN,
  BOOK_ROW_H,
  BOOK_TABLE_HEAD_H,
  BOOK_TITLE_H,
  bookSummaryBodyH,
  bookContentW,
  summaryColumns,
  type Book,
  type BookPage,
  type BookSummaryPage,
} from '../core/book';
import { clampDpi } from '../core/layoutCanvas';
import { COLOR, FONT_MONO, FONT_STACK } from '../core/constants';
import { renderScene } from './sceneRenderer';

/**
 * 多页贯通版面渲染（Phase 4 C · ZWORK-24，基准 ref-15 INFINITE CANVAS）：
 * 每页一张 A4 横版（297×210mm）画布，封面 / 标注页 / 汇总表页 / 签核尾页四类模板，
 * 与 PDF 导出同源（renderBookPages → 栅格 → 多页 PDF）。
 *
 * 纸面版式沿用毛桃基准（docs/design-reference/README.md 一、版式框架）：
 * 页眉 = 荧光绿小方块 ＋「FINIS DESIGN / FINIS」＋「栏目名 · 页码」；
 * 大标题句号收尾；页脚三段式；表格斑马纹；荧光绿唯一强调色。
 */

export interface BookRenderOpts {
  /** 导出 DPI 72–600（预览可传 72） */
  dpi: number;
  /** 标注页内容（产品图 / 标注卡 / 引线） */
  include: ExportInclude;
}

const px = (size: number, mono = false, bold = false): string =>
  `${bold ? '700 ' : ''}${size}px ${mono ? FONT_MONO : FONT_STACK}`;

function line(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  w = 0.6,
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function text(
  ctx: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  opts: {
    size?: number;
    mono?: boolean;
    bold?: boolean;
    color?: string;
    align?: CanvasTextAlign;
  } = {},
): void {
  ctx.font = px(opts.size ?? 9, opts.mono, opts.bold);
  ctx.fillStyle = opts.color ?? COLOR.ink1;
  ctx.textAlign = opts.align ?? 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(s, x, y);
  ctx.textAlign = 'left';
}

/** 页眉（荧光绿小方块＋品牌行＋「栏目名 · 页码」）＋ 页脚三段式 */
function drawChrome(
  ctx: CanvasRenderingContext2D,
  book: Book,
  page: BookPage,
  section: string,
): void {
  const { w, h } = book.pagePt;
  const total = book.pages.length;
  const nn = String(page.pageNo).padStart(2, '0');

  // 页眉
  ctx.fillStyle = COLOR.accent;
  ctx.fillRect(BOOK_MARGIN, BOOK_MARGIN + 1, 9, 9);
  text(ctx, 'FINIS DESIGN / FINIS', BOOK_MARGIN + 16, BOOK_MARGIN + 10, {
    size: 8.5,
    mono: true,
    bold: true,
    color: COLOR.ink1,
  });
  text(ctx, `${section} · ${nn}`, w - BOOK_MARGIN, BOOK_MARGIN + 10, {
    size: 8.5,
    mono: true,
    color: COLOR.ink2,
    align: 'right',
  });
  line(ctx, BOOK_MARGIN, BOOK_MARGIN + BOOK_HEADER_H - 12, w - BOOK_MARGIN, BOOK_MARGIN + BOOK_HEADER_H - 12, COLOR.line);

  // 页脚三段式：左品牌 / 中央全大写小字幕 / 右页码
  const fy = h - BOOK_MARGIN - BOOK_FOOTER_H + 16;
  line(ctx, BOOK_MARGIN, fy - 12, w - BOOK_MARGIN, fy - 12, COLOR.line);
  text(ctx, 'FINIS DESIGN', BOOK_MARGIN, fy, { size: 7.5, mono: true, color: COLOR.ink3 });
  text(ctx, 'CMF SPEC BOOK', w / 2, fy, {
    size: 7.5,
    mono: true,
    color: COLOR.ink3,
    align: 'center',
  });
  text(ctx, `${nn} / ${String(total).padStart(2, '0')}`, w - BOOK_MARGIN, fy, {
    size: 7.5,
    mono: true,
    bold: true,
    color: COLOR.ink2,
    align: 'right',
  });
}

/** 页标题块（大标题句号收尾 ＋ mono 小标签） */
function drawTitle(
  ctx: CanvasRenderingContext2D,
  title: string,
  kicker: string,
): void {
  const y = BOOK_MARGIN + BOOK_HEADER_H + 30;
  text(ctx, `${title}.`, BOOK_MARGIN, y, { size: 21, bold: true });
  text(ctx, kicker, BOOK_MARGIN, y + 18, { size: 8, mono: true, color: COLOR.ink2 });
}

/** 封面（模板化）：项目名大标题 ＋ 元信息栅格 */
function drawCover(
  ctx: CanvasRenderingContext2D,
  book: Book,
): void {
  const { meta, stats, pagePt } = book;
  const y0 = BOOK_MARGIN + BOOK_HEADER_H + 52;

  ctx.fillStyle = COLOR.accent;
  ctx.fillRect(BOOK_MARGIN, y0 - 12, 48, 10);
  text(ctx, 'CMF SPECIFICATION BOOK', BOOK_MARGIN + 58, y0 - 3, {
    size: 8.5,
    mono: true,
    bold: true,
    color: COLOR.ink2,
  });
  text(ctx, meta.title, BOOK_MARGIN, y0 + 52, { size: 38, bold: true });
  text(ctx, `${meta.subtitle}.`, BOOK_MARGIN, y0 + 92, { size: 26, bold: true });
  line(ctx, BOOK_MARGIN, y0 + 112, pagePt.w - BOOK_MARGIN, y0 + 112, COLOR.ink1, 1);

  const items: Array<[string, string]> = [
    ['COMPANY 编制单位', meta.company || '—'],
    ['AUTHOR 编制人', meta.author || '—'],
    ['VERSION 版本', meta.version || '—'],
    ['DATE 日期', meta.date],
    ['VIEWS 视图', `${stats.viewCount} 个（P1…）`],
    ['ANNOTATIONS 标注', `${stats.annotationCount} 条`],
  ];
  const colW = (pagePt.w - BOOK_MARGIN * 2) / 3;
  items.forEach(([label, value], i) => {
    const cx = BOOK_MARGIN + (i % 3) * colW;
    const cy = y0 + 150 + Math.floor(i / 3) * 64;
    text(ctx, label, cx, cy, { size: 7.5, mono: true, color: COLOR.ink3 });
    text(ctx, value, cx, cy + 22, { size: 13, bold: true });
    line(ctx, cx, cy + 34, cx + colW - 24, cy + 34, COLOR.line);
  });
}

/** 标注页：即现有画布内容（一视图一页，contain 适配进版式页内容区） */
function drawAnnotationPage(
  ctx: CanvasRenderingContext2D,
  book: Book,
  page: Extract<BookPage, { kind: 'annotation' }>,
  scene: Scene | null,
  opts: BookRenderOpts,
): void {
  const { pagePt } = book;
  const contentX = BOOK_MARGIN;
  const contentY = BOOK_MARGIN + BOOK_HEADER_H + BOOK_TITLE_H;
  const contentW = bookContentW(pagePt);
  const contentH = pagePt.h - contentY - (BOOK_MARGIN + BOOK_FOOTER_H);

  if (scene) {
    // 场景 contain 适配进内容区（与 Phase 4 D 固定版式同口径：不裁剪、不重排）
    const k = Math.min(contentW / scene.width, contentH / scene.height);
    renderScene(ctx, scene, {
      scale: 1,
      include: opts.include,
      activeId: null,
      mode: 'export',
      frame: {
        page: pagePt,
        k,
        ox: contentX + (contentW - scene.width * k) / 2,
        oy: contentY + (contentH - scene.height * k) / 2,
      },
    });
    line(ctx, contentX, contentY, contentX + contentW, contentY, COLOR.line);
  }

  // 标题浮在内容区上方（renderScene 先画，页眉 / 标题后盖）
  drawTitle(ctx, `${page.label} 标注页`, `PRODUCT VIEW · ${page.label}`);
  text(ctx, `标注 ${page.annotationCount} 条`, pagePt.w - BOOK_MARGIN, BOOK_MARGIN + BOOK_HEADER_H + 30, {
    size: 10,
    mono: true,
    bold: true,
    color: COLOR.ink2,
    align: 'right',
  });
  text(ctx, `SOURCE VIEW ${page.label}`, BOOK_MARGIN, pagePt.h - BOOK_MARGIN - BOOK_FOOTER_H - 4, {
    size: 7.5,
    mono: true,
    color: COLOR.ink3,
  });
}

/** 汇总表页（G1 表格渲染：斑马纹 / 色点＋「色名 · 色号」＋HEX 参考位 / 第 n / m 页） */
function drawSummaryPage(
  ctx: CanvasRenderingContext2D,
  book: Book,
  page: BookSummaryPage,
): void {
  const { pagePt } = book;
  const x0 = BOOK_MARGIN;
  const contentW = bookContentW(pagePt);
  const headY = BOOK_MARGIN + BOOK_HEADER_H + BOOK_TITLE_H;
  const cols = summaryColumns(contentW);

  drawTitle(ctx, 'CMF 规格汇总表', 'CMF SUMMARY TABLE');
  text(
    ctx,
    `第 ${page.summary.pageNo} / ${page.total} 页 · 每页 ${page.rowsPerPage} 行`,
    pagePt.w - BOOK_MARGIN,
    BOOK_MARGIN + BOOK_HEADER_H + 30,
    { size: 8.5, mono: true, color: COLOR.ink2, align: 'right' },
  );

  // 表头
  ctx.fillStyle = COLOR.accentWeak;
  ctx.fillRect(x0, headY, contentW, BOOK_TABLE_HEAD_H);
  let cx = x0;
  for (const col of cols) {
    text(ctx, col.label, cx + 8, headY + 18, { size: 9, bold: true, color: COLOR.limeInk });
    cx += col.w;
    if (cx < x0 + contentW - 1) line(ctx, cx, headY, cx, headY + BOOK_TABLE_HEAD_H, COLOR.line);
  }
  line(ctx, x0, headY + BOOK_TABLE_HEAD_H, x0 + contentW, headY + BOOK_TABLE_HEAD_H, COLOR.ink1, 0.8);

  // 数据行（斑马纹）
  page.summary.rows.forEach((row, i) => {
    const y = headY + BOOK_TABLE_HEAD_H + i * BOOK_ROW_H;
    if (i % 2 === 1) {
      ctx.fillStyle = COLOR.bg;
      ctx.fillRect(x0, y, contentW, BOOK_ROW_H);
    }
    line(ctx, x0, y + BOOK_ROW_H, x0 + contentW, y + BOOK_ROW_H, COLOR.line);

    let x = x0;
    for (const col of cols) {
      switch (col.key) {
        case 'index':
          text(ctx, `#${row.index}`, x + 8, y + 17, { size: 9.5, mono: true, bold: true });
          break;
        case 'partName':
          text(ctx, row.partName || '—', x + 8, y + 17, {
            size: 9,
            color: row.partName ? COLOR.ink1 : COLOR.ink3,
          });
          break;
        case 'color': {
          ctx.fillStyle = row.colorHex;
          ctx.fillRect(x + 8, y + 8, 10, 10);
          ctx.strokeStyle = 'rgba(26,29,33,0.25)';
          ctx.lineWidth = 0.5;
          ctx.strokeRect(x + 8, y + 8, 10, 10);
          text(ctx, row.colorLabel, x + 24, y + 13, { size: 8 });
          // HEX 参考位（ZWORK-46：色号为主，HEX 降为小字参考）
          text(ctx, row.colorHex, x + 24, y + 23, { size: 7.5, mono: true, color: COLOR.ink2 });
          break;
        }
        case 'material':
          text(ctx, row.material || '—', x + 8, y + 17, {
            size: 8.5,
            color: row.material ? COLOR.ink1 : COLOR.ink3,
          });
          break;
        case 'process':
          text(ctx, row.process || '—', x + 8, y + 17, {
            size: 8.5,
            color: row.process ? COLOR.ink1 : COLOR.ink3,
          });
          break;
        case 'view':
          text(ctx, row.view, x + 8, y + 17, { size: 8.5, mono: true, bold: true, color: COLOR.ink2 });
          break;
      }
      x += col.w;
      if (x < x0 + contentW - 1) line(ctx, x, y, x, y + BOOK_ROW_H, COLOR.line);
    }
  });

  // 空表提示（纸面恒在，与 G1「无行仍出一页空页」口径一致）
  if (page.summary.rows.length === 0) {
    text(ctx, '暂无标注数据', x0 + 8, headY + BOOK_TABLE_HEAD_H + 24, {
      size: 9,
      color: COLOR.ink3,
    });
  }

  text(ctx, `ROWS ${page.summary.rows.length}`, x0, pagePt.h - BOOK_MARGIN - BOOK_FOOTER_H - 4, {
    size: 7.5,
    mono: true,
    color: COLOR.ink3,
  });
  text(
    ctx,
    `PAGE BODY ${Math.round(bookSummaryBodyH(pagePt))}pt / ${page.rowsPerPage} ROWS`,
    pagePt.w - BOOK_MARGIN,
    pagePt.h - BOOK_MARGIN - BOOK_FOOTER_H - 4,
    { size: 7.5, mono: true, color: COLOR.ink3, align: 'right' },
  );
}

/** 签核尾页（模板化）：签核栏三格 ＋ 全书统计 */
function drawSignoff(
  ctx: CanvasRenderingContext2D,
  book: Book,
): void {
  const { meta, stats, pagePt } = book;
  const y0 = BOOK_MARGIN + BOOK_HEADER_H + BOOK_TITLE_H + 20;
  const contentW = bookContentW(pagePt);

  drawTitle(ctx, '签核', 'SIGN-OFF');
  text(
    ctx,
    `本规格书共 ${book.pages.length} 页 · ${stats.viewCount} 个视图 · ${stats.annotationCount} 条标注（汇总表 ${stats.rowCount} 行），请签核确认。`,
    BOOK_MARGIN,
    y0,
    { size: 10, color: COLOR.ink2 },
  );

  const gap = 20;
  const boxW = (contentW - gap * 2) / 3;
  const boxH = 170;
  meta.signers.slice(0, 3).forEach((role, i) => {
    const x = BOOK_MARGIN + i * (boxW + gap);
    const y = y0 + 30;
    ctx.strokeStyle = COLOR.ink1;
    ctx.lineWidth = 0.8;
    ctx.strokeRect(x, y, boxW, boxH);
    ctx.fillStyle = COLOR.accent;
    ctx.fillRect(x, y, boxW, 6);
    text(ctx, role, x + 14, y + 30, { size: 13, bold: true });
    text(ctx, 'SIGNATURE 签名', x + 14, y + 62, { size: 7.5, mono: true, color: COLOR.ink3 });
    line(ctx, x + 14, y + 104, x + boxW - 14, y + 104, COLOR.line);
    text(ctx, 'DATE 日期', x + 14, y + 126, { size: 7.5, mono: true, color: COLOR.ink3 });
    line(ctx, x + 14, y + 156, x + boxW - 14, y + 156, COLOR.line);
  });

  text(ctx, `${meta.company || ''}`, BOOK_MARGIN, pagePt.h - BOOK_MARGIN - BOOK_FOOTER_H - 4, {
    size: 8,
    mono: true,
    color: COLOR.ink3,
  });
  text(
    ctx,
    `${meta.date} · ${meta.version}`,
    pagePt.w - BOOK_MARGIN,
    pagePt.h - BOOK_MARGIN - BOOK_FOOTER_H - 4,
    { size: 8, mono: true, color: COLOR.ink3, align: 'right' },
  );
}

/** 一页渲染（pt 坐标系，输出 = A4 横版 × DPI/72 栅格） */
export function renderBookPage(
  page: BookPage,
  book: Book,
  views: readonly ViewDoc[],
  opts: BookRenderOpts,
): HTMLCanvasElement {
  const d = clampDpi(opts.dpi) / 72;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(book.pagePt.w * d);
  canvas.height = Math.round(book.pagePt.h * d);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建画布上下文');
  ctx.scale(d, d);

  // 纸白底（画布所见 = 导出成品）
  ctx.fillStyle = COLOR.white;
  ctx.fillRect(0, 0, book.pagePt.w, book.pagePt.h);

  switch (page.kind) {
    case 'cover':
      drawChrome(ctx, book, page, 'COVER');
      drawCover(ctx, book);
      break;
    case 'annotation': {
      const scene =
        views.find((v) => v.id === page.viewId)?.scene ?? null;
      // 场景先画（renderScene 铺纸白底会覆盖整页），页眉 / 标题后盖
      drawAnnotationPage(ctx, book, page, scene, opts);
      drawChrome(ctx, book, page, `VIEW ${page.label}`);
      break;
    }
    case 'summary':
      drawChrome(ctx, book, page, 'CMF SUMMARY');
      drawSummaryPage(ctx, book, page);
      break;
    case 'signoff':
      drawChrome(ctx, book, page, 'SIGN-OFF');
      drawSignoff(ctx, book);
      break;
  }
  return canvas;
}

/** 全书逐页渲染（顺序即页码；预览与 PDF 导出同源） */
export function renderBookPages(
  book: Book,
  views: readonly ViewDoc[],
  opts: BookRenderOpts,
): HTMLCanvasElement[] {
  return book.pages.map((p) => renderBookPage(p, book, views, opts));
}
