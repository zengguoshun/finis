import type { ExportOptions, Scene } from '../types/annotation';
import { renderScene } from '../render/sceneRenderer';
import {
  buildExportFilename,
  type Exporter,
  type ExportResult,
} from './exportBase';
import { clampDpi, contentFrame, exportPixelSize } from './layoutCanvas';

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('导出失败，请重试'));
    }, 'image/png');
  });
}

/**
 * 场景渲染到离屏画布（PNG 导出与 PDF 栅格化共用）。
 * 尺寸口径（ZWORK-42 修订① 一口径）：A4 横版纸面 × DPI / 72，内容经纸面适配框
 * contain 铺进纸面（纸白底）。
 */
export function renderSceneToCanvas(
  scene: Scene,
  opts: ExportOptions,
): HTMLCanvasElement {
  const sceneSize = { width: scene.width, height: scene.height };
  const size = exportPixelSize(opts.dpi);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建画布上下文');
  renderScene(ctx, scene, {
    scale: clampDpi(opts.dpi) / 72,
    frame: contentFrame(sceneSize),
    include: opts.include,
    activeId: null,
    mode: 'export',
  });
  return canvas;
}

export const pngExporter: Exporter = {
  format: 'png',
  async export(scene: Scene, opts: ExportOptions): Promise<ExportResult> {
    const canvas = renderSceneToCanvas(scene, opts);
    const blob = await canvasToBlob(canvas);
    return { blob, filename: buildExportFilename(opts.basename, 'png') };
  },
};

export function exportPng(scene: Scene, opts: ExportOptions): Promise<ExportResult> {
  return pngExporter.export(scene, opts);
}
