import { useState } from 'react';
import { useAppDispatch, useAppState } from '../state/store';
import { buildExportFilename, downloadBlob, withExportExt } from '../core/exportBase';
import {
  clampDpi,
  DPI_MAX,
  DPI_MIN,
  exportPixelSize,
} from '../core/layoutCanvas';
import { getExporter } from '../core/exporters';
import type { ExportFormat, ExportInclude } from '../types/annotation';

const FORMATS: Array<{ key: ExportFormat; label: string }> = [
  { key: 'png', label: 'PNG' },
  { key: 'svg', label: 'SVG' },
  { key: 'pdf', label: 'PDF' },
];

/**
 * 导出弹窗（ZWORK-42 修订①）：全局固定 A4 横版纸面，导出 = 纸面 × DPI / 72
 * （300 DPI = 3508×2480px）。DPI 控件（72–600，缺省 300）移入本弹窗、占原「倍率」区
 * （slider＋数值输入，样式复用 lp-dpi 口径迁移）；倍率 seg（1x/2x/4x）随之退役。
 */
export default function ExportDialog() {
  const { scene, exporting, exportOpts, basename, layout } = useAppState();
  const dispatch = useAppDispatch();
  const [filename, setFilename] = useState(() =>
    buildExportFilename(basename, exportOpts.format),
  );
  /** DPI 手输草稿（失焦/回车才提交，避免输入中途被钳制打断） */
  const [dpiText, setDpiText] = useState<string | null>(null);

  if (!scene) return null;

  const close = () => dispatch({ type: 'CLOSE_EXPORT' });

  /** 一口径（ZWORK-42 修订①）：A4 横版纸面 × DPI / 72 */
  const dpi = clampDpi(layout.dpi);
  const size = exportPixelSize(dpi);

  const commitDpi = () => {
    if (dpiText === null) return;
    dispatch({ type: 'SET_LAYOUT', patch: { dpi: Number(dpiText) } });
    setDpiText(null);
  };

  const setFormat = (format: ExportFormat) => {
    setFilename((prev) => withExportExt(prev || buildExportFilename(basename, format), format));
    dispatch({ type: 'SET_EXPORT_FORMAT', format });
  };

  const onExport = async () => {
    dispatch({ type: 'SET_EXPORTING', value: true });
    try {
      const exporter = getExporter(exportOpts.format);
      const result = await exporter.export(scene, {
        dpi,
        include: exportOpts.include,
        basename,
      });
      const name = withExportExt(filename.trim() || result.filename, exportOpts.format);
      downloadBlob(result.blob, name);
      dispatch({ type: 'SHOW_TOAST', kind: 'ok', text: `导出成功：${name}` });
      dispatch({ type: 'CLOSE_EXPORT' });
    } catch {
      dispatch({ type: 'SHOW_TOAST', kind: 'err', text: '导出失败，请重试' });
      dispatch({ type: 'SET_EXPORTING', value: false });
    }
  };

  const checks: Array<[keyof ExportInclude, string]> = [
    ['image', '产品图'],
    ['cards', '标注卡'],
    ['leaders', '引线'],
  ];

  return (
    <div className="modal-mask" onPointerDown={close}>
      <div className="modal" onPointerDown={(e) => e.stopPropagation()}>
        <div className="mh">导出</div>
        <div className="mb">
          <div className="row">
            <div className="lb">格式</div>
            <div className="seg">
              {FORMATS.map(({ key, label }) => (
                <div
                  key={key}
                  className={`s ${exportOpts.format === key ? 'on' : ''}`}
                  onClick={() => setFormat(key)}
                >
                  {label}
                </div>
              ))}
            </div>
          </div>
          <div className="row">
            <div className="lb">版式</div>
            <div className="hint">
              A4 横版纸面 297×210 · {dpi} DPI（导出弹窗调整 DPI）
            </div>
          </div>
          <div className="row">
            <div className="lb">导出 DPI</div>
            <div className="exp-dpi">
              <div className="exp-dpi-row">
                <span className="exp-dpi-value">{dpi} DPI</span>
              </div>
              <input
                className="exp-range"
                type="range"
                min={DPI_MIN}
                max={DPI_MAX}
                step={1}
                value={dpi}
                onChange={(e) => dispatch({ type: 'SET_LAYOUT', patch: { dpi: Number(e.target.value) } })}
              />
              <div className="exp-dpi-inputs">
                <input
                  className="exp-num"
                  type="number"
                  min={DPI_MIN}
                  max={DPI_MAX}
                  value={dpiText ?? String(dpi)}
                  onChange={(e) => setDpiText(e.target.value)}
                  onBlur={commitDpi}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  }}
                />
                <span className="exp-dpi-unit">DPI · {DPI_MIN}–{DPI_MAX} 可调</span>
              </div>
            </div>
          </div>
          <div className="row">
            <div className="lb">导出尺寸</div>
            <div className="hint">
              {exportOpts.format === 'svg'
                ? `矢量按 A4 横版纸面输出（${size.width} × ${size.height} px 画框）`
                : `${size.width} × ${size.height} px（A4 横版纸面 × ${dpi} DPI / 72）`}
            </div>
          </div>
          <div className="row">
            <div className="lb">内容</div>
            <div className="checks">
              {checks.map(([key, label]) => (
                <label
                  key={key}
                  className="chk"
                  onClick={() => dispatch({ type: 'TOGGLE_EXPORT_INCLUDE', key })}
                >
                  <span className={`box ${exportOpts.include[key] ? 'on' : ''}`}>
                    {exportOpts.include[key] ? '✓' : ''}
                  </span>
                  {label}
                </label>
              ))}
            </div>
          </div>
          <div className="row">
            <div className="lb">文件名</div>
            <input
              className="field"
              value={filename}
              spellCheck={false}
              onChange={(e) => setFilename(e.target.value)}
            />
          </div>
        </div>
        <div className="mf">
          <button className="btn" onClick={close} disabled={exporting}>
            取消
          </button>
          <button className="btn primary" onClick={onExport} disabled={exporting}>
            {exporting ? '导出中…' : '导出'}
          </button>
        </div>
      </div>
    </div>
  );
}
