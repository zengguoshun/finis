import type { ExportFormat } from '../types/annotation';
import type { Exporter } from './exportBase';
import { pngExporter } from './exportPng';
import { svgExporter } from './exportSvg';
import { pdfExporter } from './exportPdf';

/** 导出格式注册表（F：PNG/SVG/PDF；后续 JPG/WebP/CSV 在此登记） */
const exporters: Record<ExportFormat, Exporter> = {
  png: pngExporter,
  svg: svgExporter,
  pdf: pdfExporter,
};

export const EXPORT_FORMATS: ExportFormat[] = ['png', 'svg', 'pdf'];

export function getExporter(format: ExportFormat): Exporter {
  return exporters[format];
}
