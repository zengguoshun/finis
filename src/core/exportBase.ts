import type { ExportFormat, ExportOptions, Scene } from '../types/annotation';

export interface ExportResult {
  blob: Blob;
  filename: string;
}

/** Phase 2 导出引擎按此接口扩展格式（F：PNG/SVG/PDF；后续 JPG/WebP/CSV） */
export interface Exporter {
  readonly format: ExportFormat;
  export(scene: Scene, opts: ExportOptions): Promise<ExportResult>;
}

export interface SceneSize {
  width: number;
  height: number;
}

/**
 * 导出分辨率 = 画布显示尺寸（场景尺寸）× 倍率（拍板②：不扩展画布、裁剪超出部分）。
 * PNG 栅格导出与 PDF 单页栅格化共用；SVG 为矢量，不走倍率。
 */
export function exportSize(scene: SceneSize, scale: number): SceneSize {
  return {
    width: Math.round(scene.width * scale),
    height: Math.round(scene.height * scale),
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** 统一文件名规则：`${basename}-Finis-${YYYYMMDD}.${format}` */
export function buildExportFilename(
  basename: string,
  format: ExportFormat = 'png',
  date: Date = new Date(),
): string {
  const ymd = `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`;
  return `${basename}-Finis-${ymd}.${format}`;
}

/** 手输文件名统一补/换扩展名（已知导出扩展名被替换，其余原样保留后追加） */
export function withExportExt(name: string, format: ExportFormat): string {
  const trimmed = name.trim();
  const known = /\.(png|svg|pdf)$/i;
  return known.test(trimmed) ? trimmed.replace(known, `.${format}`) : `${trimmed}.${format}`;
}

/** 触发浏览器下载 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
