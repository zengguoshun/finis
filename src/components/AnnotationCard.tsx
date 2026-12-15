import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { CARD_FOOT_H, CARD_HEAD_H, CARD_W } from '../core/constants';
import { hexToRgb, parseHexInput } from '../core/color';
import { screenDeltaToScene } from '../core/viewport';
import { CNAME_PLACEHOLDER, DOT_D } from '../render/cardRenderer';
import type { Annotation, Pt } from '../types/annotation';
import { useAppDispatch } from '../state/store';

interface Props {
  annotation: Annotation;
  /** 卡片左上角的屏幕位置（stage 内 CSS px） */
  x: number;
  y: number;
  scale: number;
  mode: 'edit' | 'preview';
}

/** 标注卡 HTML 覆盖层（编辑输入；只读展示由 canvas 承担）——视觉规范 2.0 · ZWORK-16 */
export default function AnnotationCard({ annotation, x, y, scale, mode }: Props) {
  const dispatch = useAppDispatch();
  const materialRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{ startX: number; startY: number; cardX: number; cardY: number } | null>(null);
  /** HEX 手改草稿：null = 显示仓库值；输入中间态只留本地（不污染数据/导出） */
  const [hexDraft, setHexDraft] = useState<string | null>(null);

  // 打点后自动聚焦「材料」（rAF 兜底：点击画布的默认聚焦行为之后再夺回焦点）；
  // preventScroll：聚焦不触发浏览器滚动（overflow:hidden 舞台会被滚出 scrollLeft，
  // 画布与覆盖层整体横移、拖卡不跟手——Phase 3 集成修复）
  useEffect(() => {
    if (mode !== 'edit') return;
    const t = requestAnimationFrame(() => materialRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(t);
  }, [mode, annotation.id]);

  const update = (patch: Partial<Annotation>) =>
    dispatch({ type: 'UPDATE_ANNOTATION', id: annotation.id, patch });

  const onHeaderPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (mode !== 'edit') return;
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      cardX: annotation.cardPos.x,
      cardY: annotation.cardPos.y,
    };
  };

  const onHeaderPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    // 屏幕位移 ÷ 视图缩放 = 场景位移：任意缩放下拖卡不跳动
    const delta = screenDeltaToScene(
      { x: e.clientX - d.startX, y: e.clientY - d.startY },
      scale,
    );
    const pos: Pt = {
      x: d.cardX + delta.x,
      y: d.cardY + delta.y,
    };
    dispatch({ type: 'MOVE_CARD', id: annotation.id, pos });
  };

  const onHeaderPointerUp = () => {
    dragRef.current = null;
  };

  // HEX 手改校验（拍板 D4-A）：合法即时归一化提交；blur 时非法回滚上一合法值＋提示
  const commitHexDraft = (raw: string | null) => {
    setHexDraft(null);
    if (raw === null) return;
    const { valid, normalized } = parseHexInput(raw);
    if (valid && normalized) {
      update({
        color: { hex: normalized, ...hexToRgb(normalized)! },
        // 手改色值后荐色回填失效（Phase 2 E 重新荐色）
        colorCode: undefined,
        colorName: undefined,
      });
    } else if (raw !== annotation.color.hex) {
      dispatch({ type: 'SHOW_TOAST', kind: 'err', text: '色值无效，已还原' });
    }
  };

  const displayHex = hexDraft ?? annotation.color.hex;
  const draftInvalid = hexDraft !== null && !parseHexInput(hexDraft).valid;

  return (
    <div
      className={`anno-card ${mode === 'preview' ? 'preview' : ''}`}
      style={{ left: x, top: y, width: CARD_W, transform: `scale(${scale})`, transformOrigin: '0 0' }}
      onPointerDown={() => {
        if (mode === 'edit') dispatch({ type: 'SELECT', id: annotation.id });
      }}
    >
      <div
        className="anno-card-head"
        style={{ height: CARD_HEAD_H }}
        onPointerDown={onHeaderPointerDown}
        onPointerMove={onHeaderPointerMove}
        onPointerUp={onHeaderPointerUp}
      >
        <div className="num">#{annotation.index}</div>
        {/* 视图属性（Phase 4 B）：所属视图标记（P1 / P2 …），与汇总表「视图」列同值 */}
        <div className="view-tag" title="所属视图（跨视图编号顺延）">
          {annotation.view ?? 'P1'}
        </div>
        <div className="head-right">
          {mode === 'edit' && (
            <button className="x" onClick={() => dispatch({ type: 'FINISH_EDIT' })} aria-label="关闭">
              ×
            </button>
          )}
          <div
            className="dot"
            style={{ background: annotation.color.hex, width: DOT_D, height: DOT_D }}
          />
        </div>
      </div>

      <div className="anno-card-body">
        {/* 部件名称行（ZWORK-34 ①）：卡片首输入行，与汇总表「部件名称」列 / 导出双向同步 */}
        <div className="row">
          <div className="pfx">P:</div>
          <input
            className="field plain"
            placeholder="点击输入部件名称"
            value={annotation.partName ?? ''}
            onChange={(e) => update({ partName: e.target.value })}
            readOnly={mode === 'preview'}
          />
        </div>

        <div className="row">
          <div className="pfx">C:</div>
          <div className="cseg">
            {/* 荐色色号（保留溯源，拍板 C4 推荐值）：色名可改，色号 / HEX 不动 */}
            {annotation.colorCode && <span className="csep">{annotation.colorCode} ·</span>}
            {/* 颜色名可编辑（ZWORK-34 ②）：无边框输入、聚焦显框；展示段与导出走 colorLabelText */}
            <input
              className="field plain"
              placeholder={CNAME_PLACEHOLDER}
              value={annotation.colorName ?? ''}
              onChange={(e) => update({ colorName: e.target.value || undefined })}
              readOnly={mode === 'preview'}
            />
            <span className="csep">· sRGB HEX</span>
            <input
              className={`field hex ${draftInvalid ? 'bad' : ''}`}
              value={displayHex}
              spellCheck={false}
              onChange={(e) => {
                const raw = e.target.value;
                setHexDraft(raw);
                const { valid, normalized } = parseHexInput(raw);
                if (valid && normalized) {
                  update({
                    color: { hex: normalized, ...hexToRgb(normalized)! },
                    colorCode: undefined,
                    colorName: undefined,
                  });
                }
              }}
              onBlur={() => commitHexDraft(hexDraft)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
              readOnly={mode === 'preview'}
            />
          </div>
        </div>

        <div className="row">
          <div className="pfx">M:</div>
          <input
            ref={materialRef}
            className="field plain"
            placeholder="点击输入材料成型"
            value={annotation.material}
            onChange={(e) => update({ material: e.target.value })}
            readOnly={mode === 'preview'}
          />
        </div>

        <div className="row">
          <div className="pfx">F:</div>
          <input
            className="field plain"
            placeholder="点击输入表面处理"
            value={annotation.process}
            onChange={(e) => update({ process: e.target.value })}
            readOnly={mode === 'preview'}
          />
        </div>

        <div className="row">
          <div className="pfx">N:</div>
          <input
            className="field plain"
            placeholder="如 控制色差 ΔE≤1.0"
            value={annotation.note}
            onChange={(e) => update({ note: e.target.value })}
            readOnly={mode === 'preview'}
          />
        </div>
      </div>

      {mode === 'edit' && (
        <div className="anno-card-foot" style={{ height: CARD_FOOT_H }}>
          <button
            className="btn ghost"
            onClick={() => dispatch({ type: 'DELETE_ANNOTATION', id: annotation.id })}
          >
            删除
          </button>
          <button className="btn primary" onClick={() => dispatch({ type: 'FINISH_EDIT' })}>
            完成
          </button>
        </div>
      )}
    </div>
  );
}
