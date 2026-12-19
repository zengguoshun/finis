import type { ExportOptions, Scene } from '../types/annotation';
import { buildSceneSvg } from '../render/svgRenderer';
import {
  buildExportFilename,
  type Exporter,
  type ExportResult,
} from './exportBase';
import { contentFrame, exportPixelSize } from './layoutCanvas';

/** 产品图位图 → PNG data URL（SVG 内嵌栅格图，其余元素保持矢量可编辑） */
function bitmapToDataUrl(scene: Scene): string {
  const canvas = document.createElement('canvas');
  canvas.width = scene.bitmap.width;
  canvas.height = scene.bitmap.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建画布上下文');
  ctx.drawImage(scene.bitmap, 0, 0);
  return canvas.toDataURL('image/png');
}

export const svgExporter: Exporter = {
  format: 'svg',
  async export(scene: Scene, opts: ExportOptions): Promise<ExportResult> {
    const imageHref = opts.include.image ? bitmapToDataUrl(scene) : null;
    // 纸面口径（ZWORK-42 修订① 一口径）：SVG 输出 A4 横版纸面框（viewBox＝纸面 pt，
    // 纸白底＋内容适配），矢量可编辑、与 DPI 无关（DPI 只定画框像素尺寸）
    const sceneSize = { width: scene.width, height: scene.height };
    const svg = buildSceneSvg(scene, opts.include, imageHref, {
      frame: contentFrame(sceneSize),
      outSize: exportPixelSize(opts.dpi),
    });
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    return { blob, filename: buildExportFilename(opts.basename, 'svg') };
  },
};

export function exportSvg(scene: Scene, opts: ExportOptions): Promise<ExportResult> {
  return svgExporter.export(scene, opts);
}
