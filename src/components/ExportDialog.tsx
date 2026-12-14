import { useState } from 'react';
import { useAppDispatch, useAppState } from '../state/store';
import { buildExportFilename, downloadBlob, withExportExt } from '../core/exportBase';
import {
  exportPixelSize,
  LAYOUT_LABEL,
  ORIENTATION_LABEL,
} from '../core/layoutCanvas';
import { getExporter } from '../core/exporters';
import type { ExportFormat, ExportInclude } from '../types/annotation';

const FORMATS: Array<{ key: ExportFormat; label: string }> = [
  { key: 'png', label: 'PNG' },
  { key: 'svg', label: 'SVG' },
  { key: 'pdf', label: 'PDF' },
];

export default function ExportDialog() {
  const { scene, exporting, exportOpts, basename, layout } = useAppState();
  const dispatch = useAppDispatch();
  const [filename, setFilename] = useState(() =>
    buildExportFilename(basename, exportOpts.format),
  );

  if (!scene) return null;

  const close = () => dispatch({ type: 'CLOSE_EXPORT' });

  /** 版式口径（Phase 4 D）：固定版式 = 版式尺寸×DPI/72；自适应 = 旧倍率口径 */
  const fixed = layout.preset !== 'adaptive';
  const size = exportPixelSize(
    { width: scene.width, height: scene.height },
    { scale: exportOpts.scale, layout },
  );

  const setFormat = (format: ExportFormat) => {
    setFilename((prev) => withExportExt(prev || buildExportFilename(basename, format), format));
    dispatch({ type: 'SET_EXPORT_FORMAT', format });
  };

  const onExport = async () => {
    dispatch({ type: 'SET_EXPORTING', value: true });
    try {
      const exporter = getExporter(exportOpts.format);
      const result = await exporter.export(scene, {
        scale: exportOpts.scale,
        include: exportOpts.include,
        basename,
        layout,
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
              {fixed
                ? `${LAYOUT_LABEL[layout.preset]} · ${ORIENTATION_LABEL[layout.orientation]} · ${layout.dpi} DPI（右侧「版式」页签调整）`
                : `自适应 · 画布显示尺寸×倍率（右侧「版式」页签可切固定版式 A0–A4 / 16:9 / 1:1）`}
            </div>
          </div>
          {exportOpts.format === 'svg' ? (
            <div className="row">
              <div className="lb">倍率</div>
              <div className="hint">
                {fixed
                  ? `矢量按版式页输出（${size.width} × ${size.height} px 画框）`
                  : '矢量导出，与倍率无关（文字/引线/卡片可编辑）'}
              </div>
            </div>
          ) : fixed ? (
            <div className="row">
              <div className="lb">导出尺寸</div>
              <div className="hint">
                {size.width} × {size.height} px（版式尺寸 × {layout.dpi} DPI / 72）
              </div>
            </div>
          ) : (
            <div className="row">
              <div className="lb">倍率</div>
              <div className="seg">
                {([1, 2, 4] as const).map((s) => (
                  <div
                    key={s}
                    className={`s ${exportOpts.scale === s ? 'on' : ''}`}
                    onClick={() => dispatch({ type: 'SET_EXPORT_SCALE', scale: s })}
                  >
                    {s}x
                  </div>
                ))}
              </div>
            </div>
          )}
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
