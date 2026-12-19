import { useEffect, useMemo, useState } from 'react';
import { useAppDispatch, useAppState } from '../state/store';
import {
  bookChainLabels,
  buildBook,
  formatBookDate,
  resolveBookMeta,
  type BookMeta,
} from '../core/book';
import { renderBookPages } from '../render/bookRenderer';
import { exportBookPdf } from '../core/exportBook';
import { downloadBlob } from '../core/exportBase';
import { clampDpi } from '../core/layoutCanvas';
import '../styles/book.css';

/**
 * 规格书（多页贯通，Phase 4 C · ZWORK-24）：一键生成封面 → 多视图标注页 → CMF 汇总表页 →
 * 签核尾页（A4 横版 297×210），同画布纵向滚动浏览，导出 PDF 含全部页面。
 */
export default function BookDialog() {
  const { views, basename, layout, exportOpts } = useAppState();
  const dispatch = useAppDispatch();
  const [meta, setMeta] = useState<BookMeta>(() => resolveBookMeta(basename));
  const [previews, setPreviews] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);

  // 一键生成贯通版面（纯函数 buildBook：封面 / 标注页 / 汇总表页 / 签核尾页，页码连续）
  const book = useMemo(
    () => buildBook(views, { basename, meta }),
    [views, basename, meta],
  );

  // 预览 = 与 PDF 导出同源的逐页渲染（72 DPI 浏览口径，纵向滚动）
  useEffect(() => {
    const canvases = renderBookPages(book, views, {
      dpi: 72,
      include: exportOpts.include,
    });
    setPreviews(canvases.map((c) => c.toDataURL('image/png')));
  }, [book, views, exportOpts.include]);

  const chain = bookChainLabels(book);

  const onExport = async () => {
    setExporting(true);
    try {
      const result = await exportBookPdf(book, views, {
        dpi: clampDpi(layout.dpi),
        include: exportOpts.include,
      });
      downloadBlob(result.blob, result.filename);
      dispatch({
        type: 'SHOW_TOAST',
        kind: 'ok',
        text: `规格书导出成功：${result.filename}（${book.pages.length} 页）`,
      });
      dispatch({ type: 'CLOSE_BOOK' });
    } catch {
      dispatch({ type: 'SHOW_TOAST', kind: 'err', text: '规格书导出失败，请重试' });
      setExporting(false);
    }
  };

  const set = (patch: Partial<BookMeta>) => setMeta((m) => ({ ...m, ...patch }));

  return (
    <div className="modal-mask" onPointerDown={() => dispatch({ type: 'CLOSE_BOOK' })}>
      <div
        className="modal book-modal"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="mh">规格书 · 多页贯通（A4 横版 297×210）</div>
        {/* 近全屏两栏（拍板①）：预览区占主体（左），设置区收窄成右侧栏；不做最大化按钮 */}
        <div className="mb book-body">
          <div className="book-main">
            <div className="book-chain">
              {chain.map((label, i) => (
                <span key={`${label}-${i}`} className="book-chain-item">
                  {i > 0 && <em>→</em>}
                  {label}
                </span>
              ))}
            </div>
            <div className="book-preview">
              {previews.map((src, i) => (
                <figure key={i} className="book-page">
                  <img src={src} alt={chain[i]} />
                  <figcaption>
                    {String(i + 1).padStart(2, '0')} · {chain[i]}
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
          <aside className="book-side">
            <div className="book-meta">
              <label>
                <span>项目名</span>
                <input
                  className="field"
                  value={meta.title}
                  onChange={(e) => set({ title: e.target.value })}
                />
              </label>
              <label>
                <span>编制单位</span>
                <input
                  className="field"
                  value={meta.company}
                  onChange={(e) => set({ company: e.target.value })}
                />
              </label>
              <label>
                <span>编制人</span>
                <input
                  className="field"
                  value={meta.author}
                  onChange={(e) => set({ author: e.target.value })}
                />
              </label>
              <label>
                <span>版本</span>
                <input
                  className="field"
                  value={meta.version}
                  onChange={(e) => set({ version: e.target.value })}
                />
              </label>
              <label>
                <span>日期</span>
                <input
                  className="field"
                  value={meta.date}
                  onChange={(e) => set({ date: e.target.value })}
                />
              </label>
            </div>
            <div className="hint">
              共 {book.pages.length} 页 · {book.stats.viewCount} 个视图 ·{' '}
              {book.stats.annotationCount} 条标注（汇总表 {book.stats.rowCount} 行）·
              导出 DPI {clampDpi(layout.dpi)}（导出弹窗调整 DPI）· 日期缺省今天：
              {formatBookDate()}
            </div>
          </aside>
        </div>
        <div className="mf">
          <button
            className="btn"
            disabled={exporting}
            onClick={() => dispatch({ type: 'CLOSE_BOOK' })}
          >
            关闭
          </button>
          <button className="btn primary" disabled={exporting} onClick={onExport}>
            {exporting ? '导出中…' : `导出 PDF（${book.pages.length} 页）`}
          </button>
        </div>
      </div>
    </div>
  );
}
