import { useAppDispatch } from '../state/store';
import { anchorPercent } from '../core/multiView';
import type { Annotation, Scene } from '../types/annotation';

interface Props {
  annotation: Annotation;
  /** 所属视图标记（P1 / P2 …） */
  viewLabel: string;
  scene: Scene;
  /** stage 内 CSS px（芯片左上角） */
  x: number;
  y: number;
  /** live = 拖锚点跟手只读展示（ref-14 放大镜下方口径），不做跳转 */
  live?: boolean;
  /** 附带实时取色（ref-14：⊙ #131418） */
  hex?: string;
}

/**
 * 跨视图定位浮层（Phase 4 B · ZWORK-23，基准 ref-14「跨视图编号顺延 · #7 / X 56.0% · Y 37.2%」）。
 *
 * - 内容 = 视图标记 ＋ #N ＋ 锚点在产品图上的 X% / Y% 坐标；
 * - 点击跳转对应视图与锚点（LOCATE：标注不在当前视图先切视图，再把锚点平移居中）。
 */
export default function LocateChip({ annotation, viewLabel, scene, x, y, live, hex }: Props) {
  const dispatch = useAppDispatch();
  const { xPct, yPct } = anchorPercent(annotation, scene);

  const body = (
    <>
      <span className="lc-view">{viewLabel}</span>
      <span className="lc-num">#{annotation.index}</span>
      <span className="lc-xy">
        X {xPct.toFixed(1)}% · Y {yPct.toFixed(1)}%
      </span>
      {hex && <span className="lc-hex">⊙ {hex}</span>}
    </>
  );

  if (live) {
    return (
      <div className="locate-chip live" style={{ left: x, top: y }} aria-hidden="true">
        {body}
      </div>
    );
  }
  return (
    <button
      type="button"
      className="locate-chip"
      style={{ left: x, top: y }}
      title={`${viewLabel} 视图 · #${annotation.index} · 点击跳转对应视图与锚点`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => dispatch({ type: 'LOCATE', id: annotation.id })}
    >
      {body}
    </button>
  );
}
