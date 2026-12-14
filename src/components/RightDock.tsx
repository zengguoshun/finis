import { useState } from 'react';
import ColorLibraryPanel from './ColorLibraryPanel';
import LayoutPanel from './LayoutPanel';
import '../styles/rightDock.css';

/**
 * 右侧面板组（Phase 4 D · ref-12 页签框架）：数据库 / 属性 / 版式 / 样式。
 *
 * - 数据库 = 颜色库 · 荐色（Phase 2 E，就地复用）；
 * - 版式 = 版式画布与 DPI 导出（Phase 4 D · ZWORK-25）；
 * - 属性 / 样式 页签为后续迭代（ref-13 PROPS 面板等）预留，先置灰不放占位内容。
 */
type DockTab = 'db' | 'props' | 'layout' | 'style';

const TABS: Array<{ key: DockTab; label: string; disabled?: boolean; title?: string }> = [
  { key: 'db', label: '数据库' },
  { key: 'props', label: '属性', disabled: true, title: '暂未开放 · 后续迭代' },
  { key: 'layout', label: '版式' },
  { key: 'style', label: '样式', disabled: true, title: '暂未开放 · 后续迭代' },
];

export default function RightDock() {
  const [tab, setTab] = useState<DockTab>('db');

  return (
    <aside className="rdock" aria-label="右侧面板">
      <div className="rdock-tabs" role="tablist">
        {TABS.map(({ key, label, disabled, title }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            aria-disabled={disabled}
            title={title}
            className={`rdock-tab ${tab === key ? 'on' : ''} ${disabled ? 'off' : ''}`}
            onClick={() => {
              if (!disabled) setTab(key);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="rdock-body">
        {tab === 'db' && <ColorLibraryPanel embedded />}
        {tab === 'layout' && <LayoutPanel />}
      </div>
    </aside>
  );
}
