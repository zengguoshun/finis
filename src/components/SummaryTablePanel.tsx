import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppDispatch, useAppState } from '../state/store';
import { paginateSummary, SUMMARY_PAGE_W } from '../core/summaryTable';
import { buildSummaryRowsFromViews, flattenAnnotations } from '../core/multiView';
import { swatchLabel, type ColorSwatch } from '../core/colorLibrary';
import type { Annotation } from '../types/annotation';
import SummaryPropsDialog from './SummaryPropsDialog';
import '../styles/summaryTable.css';

/** 右键菜单项宽（定位钳制用） */
const MENU_W = 168;

interface MenuState {
  x: number;
  y: number;
  rowId: string;
}

/**
 * CMF 规格汇总表（Phase 4 A · ZWORK-22，基准 docs/design-reference/ref-13）。
 *
 * - 表列 # / 部件名称 / 颜色 / 材料 / 表面工艺 / 视图，与标注卡 C/M/F/N 映射一致
 *   （颜色列 = 色点＋「色名 · 色号」＋HEX 参考位，ZWORK-46 口径）；
 * - 超出页高自动分页（core/summaryTable.paginateSummary）；
 * - ID 关联双向联动：点行定位标注（LOCATE 锚点居中）、点标注高亮行（选中行高亮＋滚动到行）；
 * - 双击行打开属性编辑（SummaryPropsDialog）；右键菜单：删除 / 收回数据库 / 快速定位标签。
 */
export default function SummaryTablePanel() {
  const state = useAppState();
  const dispatch = useAppDispatch();
  const [menu, setMenu] = useState<MenuState | null>(null);
  /** 双击行打开的属性编辑（ID 关联标注） */
  const [editId, setEditId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // 跨视图汇总（Phase 4 B）：汇总表聚合全部视图的标注（P1 / P2 …「视图」列区分），
  // 行附锚点 X%/Y% 坐标供「视图」列定位浮层提示
  const rows = useMemo(
    () => buildSummaryRowsFromViews(state.views),
    [state.views],
  );
  const pages = useMemo(() => paginateSummary(rows), [rows]);
  const activeId = state.editingId ?? state.scene?.selectedId ?? null;

  // 点标注高亮行：画布选中/编辑变化 → 汇总表高亮并滚动到对应行（跨页同理）
  useEffect(() => {
    if (!activeId) return;
    const el = listRef.current?.querySelector(`[data-row-id="${activeId}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  // 右键菜单：点击别处 / Esc / 窗口变化即收起
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenu(null);
      }
    };
    window.addEventListener('click', close);
    window.addEventListener('resize', close);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [menu]);

  const findAnn = (id: string): Annotation | null =>
    flattenAnnotations(state.views).find((a) => a.id === id) ?? null;

  /** 点行定位标注 / 快速定位标签：选中并让画布把锚点平移居中 */
  const locate = (id: string) => dispatch({ type: 'LOCATE', id });

  /**
   * 收回数据库（右键）：把该行 CMF 色值收进色卡库（用户色卡，参与荐色/检索），
   * 标注与行保留（入库不删行；删除由「删除」菜单项承担）。
   */
  const recallToDatabase = (id: string) => {
    const a = findAnn(id);
    if (!a) return;
    const swatch: ColorSwatch = {
      code: a.colorCode ?? '',
      // ZWORK-34 收口：色名链只取颜色侧（色名 → 色号 → 收回色 N），不再回退部件名称（两列不混义）
      name: a.colorName ?? (a.colorCode || `收回色 ${a.index}`),
      hex: a.color.hex,
      source: 'user',
    };
    dispatch({ type: 'ADD_SWATCHES', swatches: [swatch] });
    dispatch({
      type: 'SHOW_TOAST',
      kind: 'ok',
      text: `已收回数据库：${swatchLabel(swatch)}（标注 #${a.index} 保留在汇总表）`,
    });
  };

  const deleteRow = (id: string) => {
    if (editId === id) setEditId(null);
    dispatch({ type: 'DELETE_ANNOTATION', id });
  };

  const editAnn = editId ? findAnn(editId) : null;

  return (
    <aside className="sm-panel" aria-label="CMF 规格汇总表">
      <div className="sm-head">
        <div className="sm-title">
          <span className="sm-dot-head" />
          CMF 规格汇总表
          <span className="sm-count">{rows.length} 条</span>
        </div>
        <div className="sm-hint">双击行打开属性 · 右键定位 / 入库</div>
        <button
          className="sm-close"
          aria-label="关闭汇总表"
          onClick={() => dispatch({ type: 'SET_SUMMARY_OPEN', open: false })}
        >
          ×
        </button>
      </div>

      <div className="sm-pages" ref={listRef}>
        {rows.length === 0 && (
          <div className="sm-empty">打点建标后自动生成 CMF 规格汇总表（与标注卡 C/M/F/N 同步）</div>
        )}
        {pages.map((page) => (
          <section
            key={page.pageNo}
            className="sm-page"
            style={{ width: SUMMARY_PAGE_W }}
            data-page={page.pageNo}
          >
            <div className="sm-page-title">CMF 规格汇总表</div>
            <table className="sm-table">
              <colgroup>
                <col style={{ width: 38 }} />
                <col style={{ width: 118 }} />
                <col style={{ width: 146 }} />
                <col style={{ width: 86 }} />
                <col style={{ width: 86 }} />
                <col style={{ width: 44 }} />
              </colgroup>
              <thead>
                <tr>
                  <th>#</th>
                  <th>部件名称</th>
                  <th>颜色</th>
                  <th>材料</th>
                  <th>表面工艺</th>
                  <th>视图</th>
                </tr>
              </thead>
              <tbody>
                {page.rows.map((r) => (
                  <tr
                    key={r.id}
                    data-row-id={r.id}
                    className={`sm-row ${r.id === activeId ? 'active' : ''}`}
                    title={`#${r.index} ${r.partName || '未命名部件'}（ID 关联标注 #${r.index}）`}
                    onClick={() => locate(r.id)}
                    onDoubleClick={() => {
                      locate(r.id);
                      setEditId(r.id);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setMenu({
                        x: Math.min(e.clientX, window.innerWidth - MENU_W - 8),
                        y: Math.min(e.clientY, window.innerHeight - 132),
                        rowId: r.id,
                      });
                    }}
                  >
                    <td className="sm-idx">{r.index}</td>
                    <td className="sm-part">{r.partName || '—'}</td>
                    <td>
                      <div className="sm-color">
                        <span className="sm-swatch" style={{ background: r.colorHex }} />
                        <span className="sm-color-txt">
                          <span className="sm-cname">{r.colorLabel}</span>
                          {/* HEX 参考位（ZWORK-46：色号为主，HEX 悬停/小字参考） */}
                          <span className="sm-chex" title={`参考 HEX ${r.colorHex}`}>
                            {r.colorHex}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td className="sm-text" title={r.material}>
                      {r.material || '—'}
                    </td>
                    <td className="sm-text" title={r.process}>
                      {r.process || '—'}
                    </td>
                    {/* 「视图」列 = 跨视图定位浮层（Phase 4 B）：#N · X%/Y% 坐标，
                        点击跳转对应视图与锚点（LOCATE 先切视图再锚点居中） */}
                    <td className="sm-view">
                      <button
                        type="button"
                        className="sm-view-chip"
                        title={`#${r.index} · X ${r.xPct?.toFixed(1) ?? '0.0'}% · Y ${r.yPct?.toFixed(1) ?? '0.0'}% · 点击跳转对应视图与锚点`}
                        onClick={(e) => {
                          e.stopPropagation();
                          locate(r.id);
                        }}
                      >
                        {r.view}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="sm-page-foot">
              <span>2026 / FINIS</span>
              <span>
                第 {page.pageNo} / {pages.length} 页
              </span>
            </div>
          </section>
        ))}
      </div>

      {menu && (
        <div
          className="sm-menu"
          style={{ left: menu.x, top: menu.y }}
          role="menu"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            className="sm-menu-item danger"
            role="menuitem"
            onClick={() => {
              deleteRow(menu.rowId);
              setMenu(null);
            }}
          >
            删除
          </button>
          <button
            className="sm-menu-item"
            role="menuitem"
            onClick={() => {
              recallToDatabase(menu.rowId);
              setMenu(null);
            }}
          >
            收回数据库
          </button>
          <button
            className="sm-menu-item"
            role="menuitem"
            onClick={() => {
              locate(menu.rowId);
              setMenu(null);
            }}
          >
            快速定位标签
          </button>
        </div>
      )}

      {editAnn && (
        <SummaryPropsDialog annotation={editAnn} onClose={() => setEditId(null)} />
      )}
    </aside>
  );
}
