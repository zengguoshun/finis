import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { CARD_HEAD_H, CARD_W } from '../core/constants';
import { hexToRgb, parseHexInput } from '../core/color';
import { screenDeltaToScene } from '../core/viewport';
import { CARD_TITLE_SIZE, CNAME_PLACEHOLDER, DOT_D, cardTitleLabel } from '../render/cardRenderer';
import type { Annotation } from '../types/annotation';
import { useAppDispatch } from '../state/store';

interface Props {
  annotation: Annotation;
  /** 卡片左上角的屏幕位置（stage 内 CSS px） */
  x: number;
  y: number;
  scale: number;
}

/**
 * 标注卡编辑覆盖层（HTML 输入；只读展示由 canvas 承担）——ZWORK-36 参考图版式：
 * 标题行加粗「P07 · 部件名称」（点击标题改部件名）＋右上角色点；C 行色名＋#HEX 同排；
 * M/F/N 纯文本口径（编辑态才显输入框，无描边「毛边」样式）。
 */
export default function AnnotationCard({ annotation, x, y, scale }: Props) {
  const dispatch = useAppDispatch();
  const materialRef = useRef<HTMLInputElement>(null);
  /** HEX 手改草稿：null = 显示仓库值；输入中间态只留本地（不污染数据/导出） */
  const [hexDraft, setHexDraft] = useState<string | null>(null);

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
        {/* C 行：色名 ＋ #HEX 同排（色名可编辑口径保持）；右上角色点取 C 行当前色 */}
        <div className="row">
          <div className="pfx">C</div>
          <div className="cseg">
            {/* 荐色色号（保留溯源，拍板 C4 推荐值）：色名可改，色号 / HEX 不动 */}
            {annotation.colorCode && <span className="csep">{annotation.colorCode} ·</span>}
            <input
              className="field plain"
              placeholder={CNAME_PLACEHOLDER}
              value={annotation.colorName ?? ''}
              onChange={(e) => update({ colorName: e.target.value || undefined })}
            />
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
            />
          </div>
        </div>

        <div className="row">
          <div className="pfx">M</div>
          <input
            ref={materialRef}
            className="field plain"
            placeholder="点击输入材料成型"
            value={annotation.material}
            onChange={(e) => update({ material: e.target.value })}
          />
        </div>

        <div className="row">
          <div className="pfx">F</div>
          <input
            className="field plain"
            placeholder="点击输入表面处理"
            value={annotation.process}
            onChange={(e) => update({ process: e.target.value })}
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
