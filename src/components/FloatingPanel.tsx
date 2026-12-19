import {
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { TOOLBAR_H } from '../core/constants';
import '../styles/floatPanel.css';

/**
 * 浮层壳（ZWORK-42）：右停靠面板下线后的工具栏浮层面板。
 *
 * - 缺省贴右上（工具栏下沿 + 12px），标题栏指针拖动（setPointerCapture），坐标钳制在视口内；
 * - 位置是壳内 local state——不进 store、不持久化（无业务读方）；
 * - 壳上 pointerdown stopPropagation：拖动 / 点击不落画布平移；
 * - 深色面板口径整体承自 rightDock.css（ZWORK-31），类前缀 .rdock → .fpanel；
 * - 收起只走按钮（工具栏再点 / ×），Esc 不参与（App 级 Esc 是「退编辑→退工具」链）。
 */
export interface FloatingPanelProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/** 面板宽（原 dock 300px ＋ 浮层余量） */
const PANEL_W = 320;
/** 视口边缘留白 */
const MARGIN = 12;

export default function FloatingPanel({ title, onClose, children }: FloatingPanelProps) {
  const shellRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const clamp = (x: number, y: number) => {
    const maxX = Math.max(MARGIN, window.innerWidth - PANEL_W - MARGIN);
    const maxY = Math.max(TOOLBAR_H, window.innerHeight - 56);
    return {
      x: Math.min(Math.max(x, MARGIN), maxX),
      y: Math.min(Math.max(y, TOOLBAR_H), maxY),
    };
  };

  const onHeadDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const shell = shellRef.current;
    if (!shell) return;
    const rect = shell.getBoundingClientRect();
    dragRef.current = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };

  const onHeadMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    setPos(clamp(e.clientX - d.dx, e.clientY - d.dy));
  };

  const onHeadUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    e.currentTarget.releasePointerCapture(e.pointerId);
    setDragging(false);
  };

  return (
    <div
      ref={shellRef}
      className="fpanel"
      style={
        pos
          ? { left: pos.x, top: pos.y, right: 'auto' }
          : { top: TOOLBAR_H + MARGIN, right: MARGIN }
      }
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className={`fpanel-head ${dragging ? 'grabbing' : ''}`}
        onPointerDown={onHeadDown}
        onPointerMove={onHeadMove}
        onPointerUp={onHeadUp}
        onPointerCancel={onHeadUp}
      >
        <span className="fpanel-title">{title}</span>
        <button type="button" className="fpanel-close" aria-label="收起" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="fpanel-body">{children}</div>
    </div>
  );
}
