import type { ExportOptions, Scene } from '../types/annotation';
import { renderSceneToCanvas } from './exportPng';
import {
  buildExportFilename,
  type Exporter,
  type ExportResult,
} from './exportBase';
import { layoutSizePt } from './layoutCanvas';

/**
 * PDF 排版导出引擎（单页旧口径 ＋ 多页贯通，Phase 4 C · ZWORK-24）：
 * 场景栅格化（与 PNG 同源 renderScene），整幅作为 PDF 页面内容。
 * 页面尺寸（Phase 4 D）：
 * - 自适应（旧口径）＝栅格像素 1:1pt，一页放下全部内容，不加分页；
 * - 固定版式＝版式物理尺寸（pt，A4 = 595.28×841.89pt = 210×297mm），栅格按 DPI 铺满，
 *   打印即为真实纸张尺寸。
 * 多页（buildPdfMultiDoc）：规格书每页一张栅格（A4 横版 841.89×595.28pt），一 PDF 全页导出。
 * 栅格数据优先无损 FlateDecode（CompressionStream）；无此 API 的环境退回 JPEG（DCTDecode）。
 */

export interface PdfImage {
  width: number;
  height: number;
  filter: 'FlateDecode' | 'DCTDecode';
  data: Uint8Array<ArrayBuffer>;
  /** 固定版式物理页尺寸（pt）；缺省 = 栅格像素 1:1pt（旧口径） */
  pagePt?: { w: number; h: number };
}

const encoder = new TextEncoder();

function concatBytes(chunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

/** RGBA → RGB（PDF /DeviceRGB 每像素 3 字节） */
export function rgbaToRgb(
  rgba: Uint8ClampedArray | Uint8Array,
): Uint8Array<ArrayBuffer> {
  const px = rgba.length / 4;
  const out = new Uint8Array(px * 3);
  for (let i = 0; i < px; i++) {
    out[i * 3] = rgba[i * 4];
    out[i * 3 + 1] = rgba[i * 4 + 1];
    out[i * 3 + 2] = rgba[i * 4 + 2];
  }
  return out;
}

interface CompressionCtor {
  new (format: 'deflate'): {
    readable: ReadableStream<Uint8Array>;
    writable: WritableStream<Uint8Array>;
  };
}

/** zlib 压缩（PDF FlateDecode 要求 zlib 格式，即 'deflate'） */
export async function deflate(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const Ctor = (globalThis as unknown as { CompressionStream?: CompressionCtor })
    .CompressionStream;
  if (!Ctor) throw new Error('当前环境不支持 CompressionStream');
  const src = new Blob([bytes as unknown as BlobPart]).stream();
  const stream = src.pipeThrough(new Ctor('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * 多页 PDF 组装（纯函数，可单测；单页 = buildPdfImageDoc 旧口径，对象编号不变）：
 * 1 Catalog / 2 Pages（/Kids N 页）/ 每页 3 个对象：Page + 内容流 + 图像 XObject + xref。
 * Phase 4 C · ZWORK-24：多页贯通交付（封面 / 多视图标注页 / 汇总表页 / 签核尾页）一个 PDF 全页导出。
 */
export function buildPdfMultiDoc(imgs: readonly PdfImage[]): Uint8Array<ArrayBuffer> {
  if (imgs.length === 0) throw new Error('多页 PDF 至少需要 1 页');
  const streamDict = (data: Uint8Array, extra: string): Uint8Array =>
    concatBytes([
      encoder.encode(`<< ${extra}/Length ${data.length} >>\nstream\n`),
      data,
      encoder.encode('\nendstream'),
    ]);

  const kids = imgs.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  const bodies: Uint8Array[] = [
    encoder.encode('<< /Type /Catalog /Pages 2 0 R >>'),
    encoder.encode(`<< /Type /Pages /Kids [${kids}] /Count ${imgs.length} >>`),
  ];
  imgs.forEach((img, i) => {
    // 物理页尺寸（pt）：固定版式 = 版式 pt（A4 横版 841.89×595.28）；旧口径 = 栅格像素 1:1pt
    const pw = img.pagePt ? img.pagePt.w.toFixed(2) : String(img.width);
    const ph = img.pagePt ? img.pagePt.h.toFixed(2) : String(img.height);
    const content = encoder.encode(
      `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q\n`,
    );
    bodies.push(
      encoder.encode(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] ` +
          `/Resources << /XObject << /Im0 ${5 + i * 3} 0 R >> >> /Contents ${4 + i * 3} 0 R >>`,
      ),
    );
    bodies.push(streamDict(content, ''));
    bodies.push(
      streamDict(
        img.data,
        `/Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} ` +
          '/ColorSpace /DeviceRGB /BitsPerComponent 8 ' +
          `/Filter /${img.filter} `,
      ),
    );
  });

  const chunks: Uint8Array[] = [];
  let pos = 0;
  const push = (b: Uint8Array): void => {
    chunks.push(b);
    pos += b.length;
  };

  // 头部（含二进制注释行，标记文件含二进制数据）
  push(encoder.encode('%PDF-1.4\n'));
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const offsets: number[] = [];
  bodies.forEach((body, i) => {
    offsets.push(pos);
    push(encoder.encode(`${i + 1} 0 obj\n`));
    push(body);
    push(encoder.encode('\nendobj\n'));
  });

  const xrefPos = pos;
  const xrefLines = [
    'xref',
    `0 ${bodies.length + 1}`,
    '0000000000 65535 f \n',
    ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`),
    'trailer',
    `<< /Size ${bodies.length + 1} /Root 1 0 R >>`,
    'startxref',
    String(xrefPos),
    '%%EOF',
    '',
  ];
  push(encoder.encode(xrefLines.join('\n')));

  return concatBytes(chunks);
}

/**
 * 单页 PDF 组装（旧口径，对象编号 1-5 不变）＝ 多页组装 N=1。
 */
export function buildPdfImageDoc(img: PdfImage): Uint8Array<ArrayBuffer> {
  return buildPdfMultiDoc([img]);
}

function dataUrlToBytes(dataUrl: string): Uint8Array<ArrayBuffer> {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function canvasToPdfImage(canvas: HTMLCanvasElement): Promise<PdfImage> {
  const { width, height } = canvas;
  const hasDeflate = Boolean(
    (globalThis as unknown as { CompressionStream?: unknown }).CompressionStream,
  );
  if (hasDeflate) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建画布上下文');
    const rgba = ctx.getImageData(0, 0, width, height).data;
    return {
      width,
      height,
      filter: 'FlateDecode',
      data: await deflate(rgbaToRgb(rgba)),
    };
  }
  return {
    width,
    height,
    filter: 'DCTDecode',
    data: dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.92)),
  };
}

export const pdfExporter: Exporter = {
  format: 'pdf',
  async export(scene: Scene, opts: ExportOptions): Promise<ExportResult> {
    const canvas = renderSceneToCanvas(scene, opts);
    const img = await canvasToPdfImage(canvas);
    // 版式画布（Phase 4 D）：固定版式 PDF 页面 = 版式物理尺寸（打印即真实纸张）；
    // 自适应 = 旧口径（像素 1:1pt）
    const pagePt =
      opts.layout && opts.layout.preset !== 'adaptive'
        ? layoutSizePt(opts.layout.preset, opts.layout.orientation)
        : undefined;
    const pdf = buildPdfImageDoc(pagePt ? { ...img, pagePt } : img);
    const blob = new Blob([pdf], { type: 'application/pdf' });
    return { blob, filename: buildExportFilename(opts.basename, 'pdf') };
  },
};

export function exportPdf(scene: Scene, opts: ExportOptions): Promise<ExportResult> {
  return pdfExporter.export(scene, opts);
}
