import {
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';

/**
 * 共用建议浮层（ZWORK-46 · 与 ZWORK-38 SuggestPopup 口径对齐）：
 * 输入框＋分组下拉（组标题、键盘 ↑↓/Enter/Esc、手输兼容）。
 *
 * - 打字即过滤、**打字＝自定义值**：未按 ↑↓ 导航时 Enter 提交文本，不吞手输；
 * - ↑↓ 移动高亮，Enter 选中项＝选词填入（onPick 返回 true 可接力保持展开，如多组合候选列表）；
 * - Esc 只关浮层、保留手输文本（再按 Esc 才交还上层，如退出卡片编辑）；
 * - 点击选项 preventDefault 保焦点，blur 关浮层并回传文本（onCommit）。
 */

export interface SuggestItem {
  id: string;
  /** 主文案 */
  label: string;
  /** 副文案（组合上下文 / 色号 · 色名 / 分组） */
  sub?: string;
  /** 右侧徽标（使用频次 / HEX 参考） */
  badge?: string;
  /** 条目类别（供 onPick 分流：combo 整组带入 / swatch 色卡 / term 术语） */
  kind: 'combo' | 'swatch' | 'term' | 'name';
  /** 条目数据（ComboRecord / ColorSwatch / { name }，onPick 按 kind 收窄） */
  payload?: unknown;
}

export interface SuggestGroup {
  /** 组标题（如「该色名历史组合」「材质库」） */
  title?: string;
  items: SuggestItem[];
}

interface Props {
  value: string;
  onChange: (v: string) => void;
  /** 建议数据（随输入实时过滤）；空数组不弹浮层 */
  groups: SuggestGroup[];
  /** 选词填入；返回 true = 保持浮层展开（父层接力弹下一组，如多组合候选） */
  onPick: (item: SuggestItem) => boolean | void;
  /** Enter / blur 提交文本（M/F 联动查询组合库等） */
  onCommit?: (v: string) => void;
  /** Esc / blur 关浮层时回调（清「组合候选」接力态） */
  onDismiss?: () => void;
  placeholder?: string;
  className?: string;
  inputRef?: RefObject<HTMLInputElement>;
  title?: string;
  spellCheck?: boolean;
  /** 每组最多显示条数 */
  maxPerGroup?: number;
}

/** 拍平分组 → 条目列表（键盘 ↑↓ 导航遍历序） */
function flatten(groups: SuggestGroup[], maxPerGroup: number): SuggestItem[] {
  return groups.flatMap((g) => g.items.slice(0, maxPerGroup));
}

export default function SuggestInput({
  value,
  onChange,
  groups,
  onPick,
  onCommit,
  onDismiss,
  placeholder,
  className,
  inputRef,
  title,
  spellCheck,
  maxPerGroup = 8,
}: Props) {
  const [open, setOpen] = useState(false);
  /** 键盘高亮序；仅在 ↑↓ 导航后生效（保「打字＝自定义值」的 Enter 语义） */
  const [idx, setIdx] = useState(0);
  /** 是否已用 ↑↓ 导航（决定 Enter 选词还是提交手输文本） */
  const navRef = useRef(false);

  const items = useMemo(() => flatten(groups, maxPerGroup), [groups, maxPerGroup]);
  const visible = open && items.length > 0;
  const activeIdx = Math.min(idx, Math.max(0, items.length - 1));

  const pick = (item: SuggestItem) => {
    const keep = onPick(item);
    navRef.current = false;
    if (keep === true) {
      setIdx(0);
      setOpen(true);
    } else {
      setOpen(false);
    }
  };

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    onChange(e.target.value);
    navRef.current = false;
    setIdx(0);
    // 展开意图随输入常开：实际显隐由 visible（有条目才渲染）决定
    setOpen(true);
  };

  // 下拉＝点开 / 打开即过滤（打点自动聚焦的 M 行不弹层，保 Esc 逐级退出语义）
  const handleClick = () => {
    if (items.length > 0) setOpen(true);
  };

  const handleBlur = (e: FocusEvent<HTMLInputElement>) => {
    setOpen(false);
    navRef.current = false;
    onCommit?.(e.target.value);
    onDismiss?.();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && items.length > 0) {
      e.preventDefault();
      setOpen(true);
      navRef.current = true;
      setIdx((i) => (i + 1) % items.length);
    } else if (e.key === 'ArrowUp' && items.length > 0) {
      e.preventDefault();
      setOpen(true);
      navRef.current = true;
      setIdx((i) => (i - 1 + items.length) % items.length);
    } else if (e.key === 'Enter') {
      if (visible && navRef.current) {
        e.preventDefault();
        pick(items[activeIdx]);
      } else {
        // 手输语义：Enter 提交文本并收起（不吞自定义值）
        setOpen(false);
        onCommit?.(e.currentTarget.value);
        e.currentTarget.blur();
      }
    } else if (e.key === 'Escape') {
      if (visible) {
        // 只关「可见」浮层、保留手输文本；不再冒泡给 App（不退出卡片编辑）。
        // 用 visible 而非 open：过滤后无匹配时浮层并不存在，Esc 必须交还上层（防吞键）
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        navRef.current = false;
        onDismiss?.();
      }
      // 未展开时交还上层（App Esc = 退出编辑）
    }
  };

  return (
    <div className="sg-wrap">
      <input
        ref={inputRef}
        className={className}
        value={value}
        placeholder={placeholder}
        title={title}
        spellCheck={spellCheck}
        autoComplete="off"
        onChange={handleChange}
        onClick={handleClick}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
      />
      {visible && (
        <div className="sg-pop" role="listbox">
          {groups.map((g, gi) => {
            const shown = g.items.slice(0, maxPerGroup);
            if (shown.length === 0) return null;
            const offset = groups
              .slice(0, gi)
              .reduce((n, pg) => n + Math.min(pg.items.length, maxPerGroup), 0);
            return (
              <div className="sg-group" key={g.title ?? gi}>
                {g.title && <div className="sg-title">{g.title}</div>}
                {shown.map((item, ii) => {
                  const flat = offset + ii;
                  return (
                    <div
                      key={item.id}
                      className={`sg-item ${flat === activeIdx ? 'active' : ''}`}
                      role="option"
                      aria-selected={flat === activeIdx}
                      onMouseDown={(e) => {
                        // 保焦点：不让输入框 blur 抢先关浮层
                        e.preventDefault();
                        pick(item);
                      }}
                      onMouseEnter={() => setIdx(flat)}
                    >
                      <span className="sg-label">{item.label}</span>
                      {item.sub && <span className="sg-sub">{item.sub}</span>}
                      {item.badge && <span className="sg-badge">{item.badge}</span>}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
