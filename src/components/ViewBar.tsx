import { useRef } from 'react';
import { useAppDispatch, useAppState } from '../state/store';

interface Props {
  onAddViewFile: (file: File) => void;
}

/**
 * 视图切换条（Phase 4 B · ZWORK-23，基准 ref-14「P2 视图 · 编号顺延 #7」胶囊）。
 *
 * - P1 / P2 … 标签页切换视图（标注与缩放平移各视图各自保留）；
 * - 「＋ 视图」追加一张产品图（Pn），新建标注编号跨视图顺延；
 * - 右侧胶囊实时提示当前视图与下一编号。
 */
export default function ViewBar({ onAddViewFile }: Props) {
  const state = useAppState();
  const dispatch = useAppDispatch();
  const fileRef = useRef<HTMLInputElement>(null);
  const active = state.views.find((v) => v.id === state.activeViewId) ?? null;

  return (
    <div className="view-bar">
      {state.views.map((v) => (
        <button
          key={v.id}
          type="button"
          className={`view-tab ${v.id === state.activeViewId ? 'active' : ''}`}
          title={`切换到视图 ${v.label}（标注各视图各自保留）`}
          onClick={() => dispatch({ type: 'SWITCH_VIEW', viewId: v.id })}
        >
          {v.label}
        </button>
      ))}
      <button
        type="button"
        className="view-tab add"
        title="添加视图：每视图一张产品图，新建标注编号跨视图顺延"
        onClick={() => fileRef.current?.click()}
      >
        ＋ 视图
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onAddViewFile(f);
          e.target.value = '';
        }}
      />
      <div className="view-next-chip" title="跨视图编号顺延：新建标签编号全局连续（删除不重排）">
        {active ? `${active.label} 视图` : '多视图'} · 编号顺延 #{state.nextIndex}
      </div>
    </div>
  );
}
