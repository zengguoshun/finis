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
 * 尺寸口径（Phase 4 D）：自适应 = 场景尺寸×倍率（旧口径）；固定版式 = 版式尺寸×DPI/72，
 * 内容经版式适配框 contain 铺进版式页（纸白底）。
 */
export function renderSceneToCanvas(
  scene: Scene,
  opts: ExportOptions,
): HTMLCanvasElement {
  const layout = opts.layout;
  const fixed = layout != null && layout.preset !== 'adaptive';
  const sceneSize = { width: scene.width, height: scene.height };
  const size = exportPixelSize(sceneSize, opts);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建画布上下文');
  renderScene(ctx, scene, {
    scale: fixed ? clampDpi(layout!.dpi) / 72 : opts.scale,
    frame: fixed ? contentFrame(sceneSize, layout) : null,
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
