import type { RefObject } from 'react';
import SuggestInput, { type SuggestGroup, type SuggestItem } from './SuggestInput';
import type { TermKind } from '../core/termLibrary';

interface Props {
  kind: TermKind;
  value: string;
  onChange: (v: string) => void;
  /** 建议数据：该色名历史组合置顶 ＋ 基础库（材质 65 项 / 工艺 76 项） */
  groups: SuggestGroup[];
  /** 选词填入：术语＝填值；历史组合＝整组带入（返回 true 保持展开） */
  onPick: (item: SuggestItem) => boolean | void;
  /** Enter / blur 提交文本（M/F 修改后联动查组合库，需求 6） */
  onCommit?: (v: string) => void;
  inputRef?: RefObject<HTMLInputElement>;
}

/**
 * M / F 行输入框＋术语下拉（ZWORK-46 · 与 ZWORK-38 TermInput 口径对齐）：
 * 选词填入、自由文本不受限（术语是建议不是枚举）；历史组合置顶可整组带入。
 */
export default function TermInput({ kind, value, onChange, groups, onPick, onCommit, inputRef }: Props) {
  return (
    <SuggestInput
      className="field plain"
      placeholder={kind === 'material' ? '点击输入材料成型' : '点击输入表面处理'}
      value={value}
      onChange={onChange}
      groups={groups}
      onPick={onPick}
      onCommit={onCommit}
      inputRef={inputRef}
    />
  );
}
