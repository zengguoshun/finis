import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { CARD_HEAD_H, CARD_W } from '../core/constants';
import { screenDeltaToScene } from '../core/viewport';
import { CARD_TITLE_SIZE, CNAME_PLACEHOLDER, DOT_D, cardTitleLabel } from '../render/cardRenderer';
import type { Annotation } from '../types/annotation';
import { useAppDispatch } from '../state/store';
import SuggestInput from './SuggestInput';
import TermInput from './TermInput';
import { useComboEdit } from './useComboEdit';

interface Props {
  annotation: Annotation;
  /** 卡片左上角的屏幕位置（stage 内 CSS px） */
  x: number;
  y: number;
  scale: number;
}

/**
 * 标注卡编辑覆盖层（HTML 输入；只读展示由 canvas 承担）——ZWORK-46 C 行改造：
 * C 行编辑态＝「色名（前置）＋ 色号」两格（色名为主键入口，联动下拉整组带入）；
 * M / F 为「可输入＋可下拉」（基础库 ＋ 该色名历史组合置顶）；
 * HEX 降为悬停参考（详情参考见属性编辑弹窗）；右上角色点不变；不动打点/引线/布局。
 */
export default function AnnotationCard({ annotation, x, y, scale }: Props) {
  const dispatch = useAppDispatch();
  const materialRef = useRef<HTMLInputElement>(null);
  const combo = useComboEdit(annotation);

  // 打点后自动聚焦「材料」（rAF 兜底：点击画布的默认聚焦行为之后再夺回焦点）。
  // preventScroll：聚焦不触发浏览器滚动（overflow:hidden 舞台会被滚出 scrollLeft，
  // 画布与覆盖层整体横移、拖卡不跟手——Phase 3 集成修复）
  useEffect(() => {
    const t = requestAnimationFrame(() => materialRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(t);
  }, [annotation.id]);

  const update = (patch: Partial<Annotation>) =>
    dispatch({ type: 'UPDATE_ANNOTATION', id: annotation.id, patch });

  /**
   * 标题行拖卡（window 级监听，不依赖命中元素）：
   * - 非输入区按下 = 立即拖卡（preventDefault 保旧口径）；
   * - 标题输入按下 = 先让点焦改部件名（ZWORK-36「点击标题即可改部件名」），
   *   位移过 3px 阈值才进入拖卡，松手未拖动则聚焦输入。
   */
  const onHeaderPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const onInput = target.tagName === 'INPUT';
    if (!onInput) e.preventDefault();
    const start = { x: e.clientX, y: e.clientY };
    const cardX = annotation.cardPos.x;
    const cardY = annotation.cardPos.y;
    let pending = onInput;
    const move = (ev: PointerEvent) => {
      if (pending) {
        if (Math.abs(ev.clientX - start.x) < 3 && Math.abs(ev.clientY - start.y) < 3) return;
        pending = false;
      }
      // 屏幕位移 ÷ 视图缩放 = 场景位移：任意缩放下拖卡不跳
      const delta = screenDeltaToScene(
        { x: ev.clientX - start.x, y: ev.clientY - start.y },
        scale,
      );
      dispatch({
        type: 'MOVE_CARD',
        id: annotation.id,
        pos: { x: cardX + delta.x, y: cardY + delta.y },
      });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (pending && onInput) (target as HTMLInputElement).focus({ preventScroll: true });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  return (
    <div
      className="anno-card"
      style={{ left: x, top: y, width: CARD_W, transform: `scale(${scale})`, transformOrigin: '0 0' }}
      onPointerDown={() => dispatch({ type: 'SELECT', id: annotation.id })}
    >
      {/* 标题行（拖拽条）：加粗「P07 · 部件名称」，点击标题即可改部件名（ZWORK-36） */}
      <div
        className="anno-card-head"
        style={{ height: CARD_HEAD_H }}
        onPointerDown={onHeaderPointerDown}
      >
        <div className="title">
          <span className="num" style={{ fontSize: CARD_TITLE_SIZE }}>
            {cardTitleLabel(annotation)} ·
          </span>
          <input
            className="field title-name"
            style={{ fontSize: CARD_TITLE_SIZE }}
            placeholder="点击输入部件名称"
            value={annotation.partName ?? ''}
            onChange={(e) => update({ partName: e.target.value })}
          />
        </div>
        <div className="head-right">
          <div
            className="dot"
            style={{ background: annotation.color.hex, width: DOT_D, height: DOT_D }}
          />
        </div>
      </div>

      <div className="anno-card-body">
        {/* C 行：色名（前置）＋ 色号 两格（色名为主键入口；联动下拉见 useComboEdit）；
            HEX 降为悬停参考（title），右上角色点取当前色（不变） */}
        <div className="row">
          <div className="pfx">C</div>
          <div className="cseg">
            <SuggestInput
              className="field cname"
              placeholder={CNAME_PLACEHOLDER}
              title={`参考 HEX ${annotation.color.hex}（色号为准）`}
              value={annotation.colorName ?? ''}
              onChange={(v) => update({ colorName: v || undefined })}
              groups={combo.nameGroups(annotation.colorName ?? '')}
              onPick={combo.onPickName}
              onDismiss={combo.clearPicking}
            />
            <SuggestInput
              className="field ccode"
              placeholder="色号"
              title={`参考 HEX ${annotation.color.hex}（色号为准）`}
              spellCheck={false}
              value={annotation.colorCode ?? ''}
              onChange={(v) => update({ colorCode: v || undefined })}
              groups={combo.codeGroups(annotation.colorCode ?? '')}
              onPick={combo.onPickCode}
              onDismiss={combo.clearPicking}
            />
          </div>
        </div>

        <div className="row">
          <div className="pfx">M</div>
          <TermInput
            kind="material"
            inputRef={materialRef}
            value={annotation.material}
            onChange={(v) => update({ material: v })}
            groups={combo.termGroups('material', annotation.material)}
            onPick={(item) => combo.onPickTerm('material', item)}
            onCommit={combo.onTermCommit}
          />
        </div>

        <div className="row">
          <div className="pfx">F</div>
          <TermInput
            kind="process"
            value={annotation.process}
            onChange={(v) => update({ process: v })}
            groups={combo.termGroups('process', annotation.process)}
            onPick={(item) => combo.onPickTerm('process', item)}
            onCommit={combo.onTermCommit}
          />
        </div>

        <div className="row">
          <div className="pfx">N</div>
          <input
            className="field plain"
            placeholder="※控制色差 ΔE≤3.0"
            value={annotation.note}
            onChange={(e) => update({ note: e.target.value })}
          />
        </div>
      </div>

      <div className="anno-card-foot">
        {/* 新组合候选（需求 6）：自定义值默认不回流，显式「存为常用组合」才回写组合库 */}
        {combo.candidate && (
          <button className="btn ghost combo-save" onClick={combo.saveCandidate}>
            存为常用组合
          </button>
        )}
        <button
          className="btn ghost"
          onClick={() => dispatch({ type: 'DELETE_ANNOTATION', id: annotation.id })}
        >
          删除
        </button>
        {/* 完成 = 退出编辑态（ZWORK-36：卡体保持展开，不再收起） */}
        <button className="btn primary" onClick={() => dispatch({ type: 'FINISH_EDIT' })}>
          完成
        </button>
      </div>
    </div>
  );
}
