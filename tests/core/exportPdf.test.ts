import { describe, expect, it } from 'vitest';
import {
  buildPdfImageDoc,
  buildPdfMultiDoc,
  deflate,
  rgbaToRgb,
  type PdfImage,
} from '../../src/core/exportPdf';

function latin1(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => String.fromCharCode(b)).join('');
}

const sample: PdfImage = {
  width: 2250,
  height: 1688,
  filter: 'FlateDecode',
  data: new Uint8Array([1, 2, 3, 4, 5]),
};

describe('buildPdfImageDoc（PDF 单页排版）', () => {
  const pdf = buildPdfImageDoc(sample);
  const text = latin1(pdf);

  it('合法 PDF 头尾', () => {
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
  });

  it('单页（/Count 1），页面尺寸 = 导出像素尺寸 1:1pt', () => {
    expect(text).toContain('/Count 1');
    expect(text).toContain('/MediaBox [0 0 2250 1688]');
    expect(text).not.toContain('/Count 2');
  });

  it('图像以 FlateDecode XObject 内嵌', () => {
    expect(text).toContain('/Subtype /Image');
    expect(text).toContain('/Filter /FlateDecode');
    expect(text).toContain('/Width 2250');
    expect(text).toContain('/Height 1688');
    expect(text).toContain('/ColorSpace /DeviceRGB');
    expect(text).toContain('/BitsPerComponent 8');
  });

  it('xref 偏移正确（startxref 指向 xref 表）', () => {
    const m = /startxref\n(\d+)\n%%EOF/.exec(text);
    expect(m).not.toBeNull();
    const xrefAt = Number(m![1]);
    expect(text.slice(xrefAt, xrefAt + 4)).toBe('xref');
  });

  it('每个对象都有完整 obj/endobj', () => {
    expect(text.match(/\d+ 0 obj/g)?.length).toBe(5);
    expect(text.match(/endobj/g)?.length).toBe(5);
  });

  it('DCTDecode 同样可组装', () => {
    const t = latin1(
      buildPdfImageDoc({ ...sample, filter: 'DCTDecode', data: new Uint8Array([9]) }),
    );
    expect(t).toContain('/Filter /DCTDecode');
  });

  it('固定版式（Phase 4 D）：页面 = 版式物理尺寸（A4 595.28×841.89pt），栅格铺满', () => {
    // 2480×3508px 栅格（A4 纵向 300 DPI）落进 A4 物理页，打印即 210×297mm
    const t = latin1(
      buildPdfImageDoc({
        width: 2480,
        height: 3508,
        filter: 'FlateDecode',
        data: new Uint8Array([1]),
        pagePt: { w: (210 * 72) / 25.4, h: (297 * 72) / 25.4 },
      }),
    );
    expect(t).toContain('/MediaBox [0 0 595.28 841.89]');
    expect(t).toContain('q 595.28 0 0 841.89 0 0 cm /Im0 Do Q');
  });
});

describe('rgbaToRgb', () => {
  it('丢弃 alpha，3 字节/像素', () => {
    const rgba = new Uint8ClampedArray([255, 0, 10, 255, 1, 2, 3, 0]);
    expect(Array.from(rgbaToRgb(rgba))).toEqual([255, 0, 10, 1, 2, 3]);
  });
});

describe.skipIf(typeof globalThis.CompressionStream === 'undefined')(
  'deflate（FlateDecode 无损链路）',
  () => {
    it('压缩后可原样解回（zlib 口径）', async () => {
      const raw = new Uint8Array([7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
      const z = await deflate(raw);
      expect(z.length).toBeGreaterThan(0);
      expect(z[0]).toBe(0x78); // zlib 头
      const stream = new Blob([z])
        .stream()
        .pipeThrough(new DecompressionStream('deflate'));
      const back = new Uint8Array(await new Response(stream).arrayBuffer());
      expect(Array.from(back)).toEqual(Array.from(raw));
    });

    it('FlateDecode 图像流经 PDF 组装后字节原样保留', async () => {
      const data = await deflate(new Uint8Array([5, 4, 3, 2, 1, 0]));
      const doc = buildPdfImageDoc({ width: 3, height: 2, filter: 'FlateDecode', data });
      const s = latin1(doc);
      const at = s.indexOf('/Subtype /Image');
      const st = s.indexOf('stream\n', at) + 'stream\n'.length;
      const en = s.indexOf('\nendstream', st);
      expect(Array.from(doc.slice(st, en))).toEqual(Array.from(data));
    });
  },
);

describe('buildPdfMultiDoc（多页贯通 PDF · Phase 4 C · ZWORK-24）', () => {
  /** A4 横版 297×210mm = 841.89×595.28pt（规格书页面框） */
  const pagePt = { w: (297 * 72) / 25.4, h: (210 * 72) / 25.4 };
  const page = (i: number): PdfImage => ({
    width: 100 + i,
    height: 80 + i,
    filter: 'FlateDecode',
    data: new Uint8Array([i, i + 1, i + 2]),
    pagePt,
  });

  it('4 页规格书（封面/标注页/汇总表页/签核尾页）一个 PDF 全页导出', () => {
    const pdf = buildPdfMultiDoc([page(0), page(1), page(2), page(3)]);
    const text = latin1(pdf);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('/Count 4');
    expect(text).toContain('/Kids [3 0 R 6 0 R 9 0 R 12 0 R]');
    expect(text.match(/\/Type \/Page[^s]/g)?.length).toBe(4);
    // 每页 = Page + 内容流 + 图像 XObject（3 对象/页），共 2 + 3×4 = 14 对象
    expect(text.match(/\d+ 0 obj/g)?.length).toBe(14);
  });

  it('逐页 MediaBox = A4 横版物理尺寸（841.89×595.28pt），图像尺寸逐页保留', () => {
    const text = latin1(buildPdfMultiDoc([page(0), page(1)]));
    expect(text.match(/\/MediaBox \[0 0 841\.89 595\.28\]/g)?.length).toBe(2);
    expect(text).toContain('/Width 100');
    expect(text).toContain('/Height 80');
    expect(text).toContain('/Width 101');
    expect(text).toContain('/Height 81');
  });

  it('单页 = 旧口径 buildPdfImageDoc（对象编号 1-5 不变）', () => {
    expect(Array.from(buildPdfMultiDoc([sample]))).toEqual(
      Array.from(buildPdfImageDoc(sample)),
    );
  });

  it('图像流字节逐页原样保留（FlateDecode 无损链路）', () => {
    const imgs = [page(0), page(1)];
    const s = latin1(buildPdfMultiDoc(imgs));
    let from = 0;
    for (const img of imgs) {
      const at = s.indexOf('/Subtype /Image', from);
      const st = s.indexOf('stream\n', at) + 'stream\n'.length;
      const en = s.indexOf('\nendstream', st);
      expect(Array.from(buildPdfMultiDoc(imgs).slice(st, en))).toEqual(
        Array.from(img.data),
      );
      from = en;
    }
  });

  it('xref 偏移正确（startxref 指向 xref 表），空页数拒绝组装', () => {
    const text = latin1(buildPdfMultiDoc([page(0), page(1)]));
    const m = /startxref\n(\d+)\n%%EOF/.exec(text);
    expect(m).not.toBeNull();
    const xrefAt = Number(m![1]);
    expect(text.slice(xrefAt, xrefAt + 4)).toBe('xref');
    expect(() => buildPdfMultiDoc([])).toThrow();
  });
});
