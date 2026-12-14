import { useState } from 'react';
import { useAppDispatch, useAppState } from '../state/store';
import {
  DPI_MAX,
  DPI_MIN,
  exportPixelSize,
  LAYOUT_LABEL,
  LAYOUT_PRESETS,
  ORIENTATION_LABEL,
} from '../core/layoutCanvas';
import type { LayoutOrientation } from '../types/annotation';
import '../styles/layoutPanel.css';

/**
 * 版式面板（Phase 4 D · ZWORK-25，基准 ref-12 MULTI RATIO）：右侧面板「版式」页签。
 *
 * - 画布版式比例：自适应 / A0 / A3 / A4 / 16:9 / 1:1（自适应跟图片纵横比 = 旧倍率口径）；
 * - 方向：横向 / 纵向（自适应与 1:1 与方向无关，置灰）；
 * - 导出 DPI：72–600 可调（默认 300，仅固定版式生效）；
 * - 导出尺寸预览：固定版式 = 版式尺寸×DPI/72；自适应 = 画布显示尺寸×倍率。
 *
 * 视觉按毛桃基准 2.0（荧光黄绿 #C6F24E 唯一强调色、白卡片细线框、MiSans＋mono），
 * 样式自包含于 styles/layoutPanel.css。
 */
export default function LayoutPanel() {
  const { scene, layout, exportOpts } = useAppState();
  const dispatch = useAppDispatch();
  /** DPI 手输草稿（失焦/回车才提交，避免输入中途被钳制打断） */
  const [dpiText, setDpiText] = useState<string | null>(null);

  const fixed = layout.preset !== 'adaptive';
  /** 自适应跟图片纵横比、1:1 与方向无关：方向置灰 */
  const orientDisabled = !fixed || layout.preset === '1:1';
  const size = scene
    ? exportPixelSize(
        { width: scene.width, height: scene.height },
        { scale: exportOpts.scale, layout },
      )
    : null;
  /** 超大画布提醒（如 A0 @600DPI ≈ 557MP） */
  const huge = size != null && size.width * size.height > 100_000_000;

  const commitDpi = () => {
    if (dpiText === null) return;
    dispatch({ type: 'SET_LAYOUT', patch: { dpi: Number(dpiText) } });
    setDpiText(null);
  };

  return (
    <div className="lp">
      <section className="lp-section">
        <div className="lp-sub">画布版式比例</div>
        <div className="lp-grid">
          {LAYOUT_PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              className={`lp-pill ${layout.preset === p ? 'on' : ''}`}
              onClick={() => dispatch({ type: 'SET_LAYOUT', patch: { preset: p } })}
            >
              {LAYOUT_LABEL[p]}
            </button>
          ))}
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-sub">方向 &amp; 导出分辨率</div>
        <div className={`lp-seg ${orientDisabled ? 'off' : ''}`}>
          {(['landscape', 'portrait'] as LayoutOrientation[]).map((o) => (
            <button
              key={o}
              type="button"
              disabled={orientDisabled}
              className={`lp-seg-btn ${layout.orientation === o ? 'on' : ''}`}
              onClick={() => dispatch({ type: 'SET_LAYOUT', patch: { orientation: o } })}
            >
              {ORIENTATION_LABEL[o]}
            </button>
          ))}
        </div>
        {orientDisabled && (
          <div className="lp-hint">
            {layout.preset === 'adaptive' ? '自适应跟图片纵横比，方向不可调' : '1:1 与方向无关'}
          </div>
        )}

        <div className={`lp-dpi ${fixed ? '' : 'off'}`}>
          <div className="lp-dpi-row">
            <span className="lp-dpi-label">导出 DPI</span>
            <span className="lp-dpi-value">{layout.dpi} DPI</span>
          </div>
          <input
            className="lp-range"
            type="range"
            min={DPI_MIN}
            max={DPI_MAX}
            step={1}
            value={layout.dpi}
            disabled={!fixed}
            onChange={(e) => dispatch({ type: 'SET_LAYOUT', patch: { dpi: Number(e.target.value) } })}
          />
          <div className="lp-dpi-inputs">
            <input
              className="lp-num"
              type="number"
              min={DPI_MIN}
              max={DPI_MAX}
              value={dpiText ?? String(layout.dpi)}
              disabled={!fixed}
              onChange={(e) => setDpiText(e.target.value)}
              onBlur={commitDpi}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
            />
            <span className="lp-dpi-unit">DPI · {DPI_MIN}–{DPI_MAX} 可调</span>
          </div>
        </div>
        {!fixed && (
          <div className="lp-hint">
            自适应走倍率口径（1x/2x/4x，在导出弹窗选择），不适用 DPI
          </div>
        )}
      </section>

      <section className="lp-section">
        <div className="lp-sub">导出尺寸预览</div>
        <div className="lp-size">{size ? `${size.width} × ${size.height} px` : '导入产品图后显示'}</div>
        <div className="lp-hint">
          {fixed
            ? `${LAYOUT_LABEL[layout.preset]} · ${ORIENTATION_LABEL[layout.orientation]} ＝ 版式尺寸 × ${layout.dpi} DPI / 72`
            : `自适应 ＝ 画布显示尺寸 × ${exportOpts.scale}x（旧倍率口径）`}
        </div>
        {huge && (
          <div className="lp-warn">画布超大（&gt;100MP），低配设备导出可能失败，建议降低 DPI</div>
        )}
      </section>
    </div>
  );
}
