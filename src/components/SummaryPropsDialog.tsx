import { useEffect, useState } from 'react';
import { useAppDispatch } from '../state/store';
import { hexToRgb, parseHexInput } from '../core/color';
import { CNAME_PLACEHOLDER } from '../render/cardRenderer';
import type { Annotation } from '../types/annotation';
import SuggestInput from './SuggestInput';
import TermInput from './TermInput';
import { useComboEdit } from './useComboEdit';

interface Props {
  annotation: Annotation;
  onClose: () => void;
}

/**
 * 属性编辑弹窗（Phase 4 A · ZWORK-22「双击行直接打开属性编辑」，基准 ref-13 右侧 PROPS 面板）。
 *
 * - 字段与标注卡 C/M/F/N 映射一致，另含汇总表列字段：部件名称 / 视图；
 * - ZWORK-46 C 行口径：「色名（前置）＋ 色号」两格＋联动下拉（与卡片编辑器同源 useComboEdit），
 *   HEX 降为**详情参考位**（此处可手改，口径与卡片悬停参考一致）；
 * - 编辑即时写回标注（UPDATE_ANNOTATION），表格行与画布卡同步刷新（ID 关联）；
 * - HEX 手改与标注卡同口径（拍板 D4-A）：合法即时归一化提交，非法 blur 回滚＋提示。
 */
export default function SummaryPropsDialog({ annotation, onClose }: Props) {
  const dispatch = useAppDispatch();
  /** HEX 手改草稿：null = 显示仓库值；输入中间态只留本地 */
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const combo = useComboEdit(annotation);

  const update = (patch: Partial<Annotation>) =>
    dispatch({ type: 'UPDATE_ANNOTATION', id: annotation.id, patch });

  // Esc 关闭（capture 抢在 App 级 Esc 之前，不让位给工具切换/收卡）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const commitHexDraft = (raw: string | null) => {
    setHexDraft(null);
    if (raw === null) return;
    const { valid, normalized } = parseHexInput(raw);
    if (valid && normalized) {
      update({
        color: { hex: normalized, ...hexToRgb(normalized)! },
        // 手改色值后荐色回填失效（与标注卡同口径）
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
    <div className="modal-mask" onPointerDown={onClose}>
      <div
        className="modal sm-props"
        onPointerDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={`属性 · #${annotation.index}`}
      >
        <div className="mh">
          属性 · #{annotation.index}
          <span className="sm-id-badge" title="与画布标注 ID 关联，双向联动">
            ID 关联
          </span>
          <button className="sm-close" aria-label="关闭" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="mb">
          <div className="row">
            <div className="lb">部件名称</div>
            <input
              className="field"
              placeholder="点击输入部件名称"
              value={annotation.partName ?? ''}
              onChange={(e) => update({ partName: e.target.value })}
            />
          </div>
          {/* C 行（ZWORK-46）：色名（前置）＋ 色号 两格＋联动下拉；HEX 降为详情参考位 */}
          <div className="row crow">
            <div className="lb">颜色 C</div>
            <span
              className="sm-swatch"
              style={{ background: annotation.color.hex }}
              aria-hidden="true"
            />
            <SuggestInput
              className="field"
              placeholder={CNAME_PLACEHOLDER}
              value={annotation.colorName ?? ''}
              onChange={(v) => update({ colorName: v || undefined })}
              groups={combo.nameGroups(annotation.colorName ?? '')}
              onPick={combo.onPickName}
              onDismiss={combo.clearPicking}
            />
            <SuggestInput
              className="field ccode"
              placeholder="色号"
              spellCheck={false}
              value={annotation.colorCode ?? ''}
              onChange={(v) => update({ colorCode: v || undefined })}
              groups={combo.codeGroups(annotation.colorCode ?? '')}
              onPick={combo.onPickCode}
              onDismiss={combo.clearPicking}
            />
          </div>
          <div className="row">
            <div className="lb">参考 HEX</div>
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
            <div className="hint ellipsis">色号为准，HEX 仅屏幕渲染参考（悬停卡面同值）</div>
          </div>
          <div className="row">
            <div className="lb">材料 M</div>
            <TermInput
              kind="material"
              value={annotation.material}
              onChange={(v) => update({ material: v })}
              groups={combo.termGroups('material', annotation.material)}
              onPick={(item) => combo.onPickTerm('material', item)}
              onCommit={combo.onTermCommit}
            />
          </div>
          <div className="row">
            <div className="lb">工艺 F</div>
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
            <div className="lb">备注 N</div>
            <input
              className="field"
              placeholder="如 控制色差 ΔE≤1.0"
              value={annotation.note}
              onChange={(e) => update({ note: e.target.value })}
            />
          </div>
          <div className="row">
            <div className="lb">视图</div>
            <input
              className="field"
              placeholder="P1"
              value={annotation.view ?? ''}
              onChange={(e) => update({ view: e.target.value })}
            />
            <div className="hint ellipsis">建标自动打所属视图标（跨视图编号顺延）</div>
          </div>
        </div>
        <div className="mf">
          {/* 新组合候选（需求 6）：自定义值默认不回流，显式回写组合库 */}
          {combo.candidate && (
            <button className="btn ghost combo-save" onClick={combo.saveCandidate}>
              存为常用组合
            </button>
          )}
          <button
            className="btn ghost"
            onClick={() => {
              dispatch({ type: 'DELETE_ANNOTATION', id: annotation.id });
              onClose();
            }}
          >
            删除
          </button>
          <button className="btn primary" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
