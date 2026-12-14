import { useMemo, useRef, useState } from 'react';
import { useAppDispatch, useAppState } from '../state/store';
import { hexToRgb, normalizeHex } from '../core/color';
import {
  BUILTIN_LIBRARY,
  parseLibraryText,
  searchSwatches,
  suggestColors,
  swatchLabel,
  type ColorSwatch,
} from '../core/colorLibrary';
import '../styles/colorLibrary.css';

/**
 * 颜色库 · 荐色面板（Phase 2 E）。
 *
 * - 荐色：打点取色/手改 HEX 后，当前标注的取样色自动比对色卡库（CIELAB ΔE00），
 *   展示最近建议色：色名 · sRGB HEX · 色差 ΔE（并附 ΔE76 对照）；
 * - 检索：按色号/色名/HEX 检索色卡，点选即应用；
 * - 导入：CSV/JSON 用户色卡导入，与内置自由色名库合并参与荐色与检索。
 *
 * 视觉按 docs/design-reference/README.md 就地执行 2.0 基准（荧光黄绿 #C6F24E 唯一强调色、
 * 白卡片细线框、MiSans＋mono），样式自包含于 styles/colorLibrary.css。
 */
export default function ColorLibraryPanel({ embedded = false }: { embedded?: boolean }) {
  const state = useAppState();
  const dispatch = useAppDispatch();
  /** 用户色卡在仓库（ADD_SWATCHES）：汇总表「收回数据库」入库与导入共用一份 */
  const userSwatches = state.userSwatches;
  const [query, setQuery] = useState('');
  const [openState, setOpen] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);
  /** 嵌入右侧面板组（Phase 4 D 页签框架）时外壳管开合：自身恒展开、不出收起钮 */
  const open = embedded || openState;

  const library = useMemo(() => [...BUILTIN_LIBRARY, ...userSwatches], [userSwatches]);

  const activeId = state.editingId ?? state.scene?.selectedId ?? null;
  const active = state.scene?.annotations.find((a) => a.id === activeId) ?? null;
  const targetHex = active ? normalizeHex(active.color.hex) : null;

  const matches = useMemo(
    () => (targetHex ? suggestColors(targetHex, library, 3) : []),
    [targetHex, library],
  );
  const results = useMemo(() => searchSwatches(library, query).slice(0, 60), [library, query]);

  const applySwatch = (s: ColorSwatch) => {
    if (!active) {
      dispatch({ type: 'SHOW_TOAST', kind: 'err', text: '请先创建或选中一个标注，再应用色卡' });
      return;
    }
    const rgb = hexToRgb(s.hex);
    if (!rgb) return;
    dispatch({
      type: 'UPDATE_ANNOTATION',
      id: active.id,
      patch: {
        color: { hex: s.hex, ...rgb },
        colorCode: s.code,
        colorName: s.name,
      },
    });
    dispatch({ type: 'SHOW_TOAST', kind: 'ok', text: `已应用 ${swatchLabel(s)}` });
  };

  const onImportFile = async (file: File) => {
    const text = await file.text();
    const { swatches, errors } = parseLibraryText(text);
    if (swatches.length === 0) {
      dispatch({ type: 'SHOW_TOAST', kind: 'err', text: errors[0] ?? '未识别到有效色卡行' });
      return;
    }
    dispatch({ type: 'ADD_SWATCHES', swatches });
    dispatch({
      type: 'SHOW_TOAST',
      kind: errors.length ? 'err' : 'ok',
      text: errors.length
        ? `已导入 ${swatches.length} 条色卡，跳过 ${errors.length} 条非法行（${errors[0]}）`
        : `已导入 ${swatches.length} 条色卡`,
    });
  };

  return (
    <aside
      className={`cl-panel ${embedded ? 'embedded' : ''} ${open ? '' : 'collapsed'}`}
      aria-label="颜色库 · 荐色"
    >
      <div className="cl-head">
        <div className="cl-title">
          <span className="cl-dot" />
          COLOR LIBRARY · 荐色
        </div>
        {!embedded && (
          <button className="cl-collapse" onClick={() => setOpen(!open)} aria-label="收起/展开">
            {open ? '›' : '‹'}
          </button>
        )}
      </div>

      {open && (
        <div className="cl-body">
          <section className="cl-section">
            <div className="cl-sub">CLOSEST MATCH · 最近建议色（ΔE00）</div>
            {!active && <div className="cl-hint">打点取色或选中标注后自动荐色</div>}
            {active && !targetHex && <div className="cl-hint">色值无效，请先修正 HEX</div>}
            {active && targetHex && (
              <>
                <div className="cl-target">
                  <span className="cl-swatch" style={{ background: targetHex }} />
                  <span className="cl-name">{active.colorName ?? '未命名色'}</span>
                  <span className="cl-hex">{targetHex} · 取样色</span>
                </div>
                <div className="cl-matches">
                  {matches.map((m) => (
                    <button
                      key={`${m.swatch.source}-${m.swatch.code}-${m.swatch.hex}`}
                      className="cl-row cl-match"
                      title={`应用 ${swatchLabel(m.swatch)}`}
                      onClick={() => applySwatch(m.swatch)}
                    >
                      <span className="cl-swatch" style={{ background: m.swatch.hex }} />
                      <span className="cl-row-main">
                        <span className="cl-name">{swatchLabel(m.swatch)}</span>
                        <span className="cl-hex">{m.swatch.hex}</span>
                      </span>
                      <span className="cl-de">
                        ΔE00 {m.deltaE00.toFixed(2)}
                        <span className="cl-de76">ΔE76 {m.deltaE76.toFixed(2)}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </section>

          <section className="cl-section">
            <div className="cl-sub">SEARCH · 色卡检索</div>
            <input
              className="cl-search"
              placeholder="色名 / 色号 / HEX 检索"
              value={query}
              spellCheck={false}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="cl-count">
              内置 {BUILTIN_LIBRARY.length} 色 · 用户 {userSwatches.length} 色
              {query ? ` · 命中 ${searchSwatches(library, query).length}` : ''}
            </div>
            <div className="cl-list">
              {results.map((s, i) => (
                <button
                  key={`${s.source}-${s.code}-${s.hex}-${i}`}
                  className="cl-row cl-lib-row"
                  title={`应用 ${swatchLabel(s)}`}
                  onClick={() => applySwatch(s)}
                >
                  <span className="cl-swatch" style={{ background: s.hex }} />
                  <span className="cl-row-main">
                    <span className="cl-name">{swatchLabel(s)}</span>
                    <span className="cl-hex">{s.hex}</span>
                  </span>
                  {s.source === 'user' && <span className="cl-badge">ID 关联</span>}
                </button>
              ))}
              {results.length === 0 && <div className="cl-hint">无命中色卡</div>}
            </div>
          </section>

          <section className="cl-section">
            <div className="cl-sub">IMPORT · 导入色卡</div>
            <button className="cl-import" onClick={() => fileRef.current?.click()}>
              导入 CSV / JSON 色卡
            </button>
            <input
              ref={fileRef}
              className="cl-import-input"
              type="file"
              accept=".csv,.json,.txt"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onImportFile(f);
                e.target.value = '';
              }}
            />
            <div className="cl-count">列序 code,name,hex 或 name,hex；JSON 兼容 色号/色名/色值 键</div>
          </section>
        </div>
      )}
    </aside>
  );
}
