import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useAppDispatch, useAppState } from '../state/store';
import { renderScene } from '../render/sceneRenderer';
import { cardRect, collapsedBadgeRect } from '../render/cardRenderer';
import { cardEdgeFacing, imageRectOf, sceneToImageLocal } from '../core/geometry';
import { placeCardInColumn, visibleFootprint } from '../core/layout';
import { rgbToHex } from '../core/color';
import {
  centerViewOn,
  fitViewport,
  sceneToScreen,
  screenToScene,
  zoomBy,
  ZOOM_STEP,
  type Viewport,
} from '../core/viewport';
import { sampleAt, sampleHexAt } from '../utils/file';
import {
  contentFrame,
  frameToPage,
  frameToScene,
  type PageFrame,
} from '../core/layoutCanvas';
import {
  ANCHOR_R,
  CARD_HEAD_H,
  CARD_W,
  LOUPE_OFFSET,
  LOUPE_SIZE,
} from '../core/constants';
import { DEFAULT_VIEW } from '../core/summaryTable';
import { meanColor } from '../core/color';
import { sceneToImage } from '../core/geometry';
import type { Annotation, Pt, Rect, RgbColor, Scene, Size } from '../types/annotation';
import AnnotationCard from './AnnotationCard';
import Loupe from './Loupe';
import LocateChip from './LocateChip';
import ViewBar from './ViewBar';

interface Props {
  onImportFile: (file: File) => void;
  /** 添加视图（Phase 4 B）：追加一张产品图（Pn），编号跨视图顺延 */
  onAddViewFile: (file: File) => void;
}

type DragState =
  | { kind: 'card'; id: string; start: Pt; cardX: number; cardY: number }
  | { kind: 'anchor'; id: string }
  /** 平移（无限画布）：start 为屏幕坐标，startPan 为按下时的视图平移 */
  | { kind: 'pan'; start: Pt; startPan: Pt }
  /** 框选取色（ZWORK-16）：startScene/startScreen 为框选起点 */
  | { kind: 'box'; startScene: Pt; startScreen: Pt }
  | null;

/** 锚点命中半径（屏幕 CSS px，不随缩放变化） */
const ANCHOR_HIT_R = ANCHOR_R + 6;

/** 滚轮缩放灵敏度（deltaY 每 1px 对应的对数倍率） */
const WHEEL_ZOOM_K = 0.002;

/** 锁标胶囊最大宽度（12px 文本＋内边距）；用于钳制在舞台内不被裁剪的估算 */
const LOCK_CHIP_W = 200;

/** 跨视图定位浮层胶囊最大宽度（视图标＋#N＋X%/Y%）；钳制估算用 */
const LOCATE_CHIP_W = 220;

function pointInRect(p: Pt, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

function dist2(a: Pt, b: Pt): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/** 场景坐标 → 产品图内坐标（ZWORK-34：产品图矩形原点平移，缺省全幅恒等；取色 / 放大镜不随扩画布漂移） */
function imgLocal(p: Pt, scene: Scene): Pt {
  return sceneToImageLocal(p, imageRectOf(scene));
}

export default function CanvasStage({ onImportFile, onAddViewFile }: Props) {
  const state = useAppState();
  const dispatch = useAppDispatch();
  const { scene, tool, editingId, previewId, importProgress, nextIndex, view, layout } = state;

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<DragState>(null);
  const viewRef = useRef<Viewport>(view);
  const spaceRef = useRef(false);
  /** 已适应窗口的图片集合（Phase 4 B：切换视图恢复各自缩放平移，只对首次显示的图「适应窗口」） */
  const fittedRef = useRef<Set<ImageBitmap>>(new Set());

  const [stageSize, setStageSize] = useState<Size>({ w: 0, h: 0 });
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [loupe, setLoupe] = useState<{
    x: number;
    y: number;
    scenePt: Pt;
    hex: string;
  } | null>(null);
  /** 拖拽锚点中的标注（ref-14：拖锚点呼出 3.5× 高清放大镜＋跨视图定位浮层） */
  const [dragAnchorId, setDragAnchorId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  /** 框选取色选区（屏幕 CSS px） */
  const [pickBox, setPickBox] = useState<Rect | null>(null);

  viewRef.current = view;

  // ===== 版式画布（Phase 4 D · ref-12）：固定版式 = 内容 contain 适配进版式页；自适应 = null（旧口径恒等） =====
  const frame: PageFrame | null = useMemo(
    () =>
      scene && layout.preset !== 'adaptive'
        ? contentFrame({ width: scene.width, height: scene.height }, layout)
        : null,
    [layout.preset, layout.orientation, scene?.width, scene?.height],
  );
  const frameRef = useRef<PageFrame | null>(frame);
  frameRef.current = frame;

  /** 场景坐标 → 版式页坐标（自适应恒等）：视图缩放/平移、覆盖层定位共用 */
  const toPage = (p: Pt): Pt => (frame ? frameToPage(p, frame) : p);

  // ===== 绘制（屏幕；场景坐标 × zoom + pan，与导出共用 renderScene） =====
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w === 0 || h === 0) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!scene) return;
    ctx.translate(view.pan.x * dpr, view.pan.y * dpr);
    renderScene(ctx, scene, {
      scale: dpr * view.zoom,
      frame,
      include: { image: true, cards: true, leaders: true },
      activeId: scene.selectedId,
      hoverId,
      mode: 'screen',
    });
  }, [scene, stageSize, hoverId, view, frame]);

  // ===== 尺寸监听 =====
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const ro = new ResizeObserver(() => {
      setStageSize({ w: container.clientWidth, h: container.clientHeight });
    });
    ro.observe(container);
    setStageSize({ w: container.clientWidth, h: container.clientHeight });
    return () => ro.disconnect();
  }, []);

  // ===== 点行定位标注 / 快速定位标签（Phase 4 A · ID 关联）：锚点平移居中 =====
  // 依赖只挂 state.locate（seq 递增）：每次定位用当下视图/舞台尺寸算一次居中，
  // 用户此后的缩放平移不再被拉回（定位一次即准，不持续纠偏）。
  useEffect(() => {
    const target = state.locate;
    if (!target || !scene) return;
    const ann = scene.annotations.find((a) => a.id === target.id);
    if (ann) {
      // 版式页坐标下居中（自适应 = 场景坐标恒等）
      const pagePt = frameRef.current ? frameToPage(ann.anchor, frameRef.current) : ann.anchor;
      dispatch({ type: 'SET_VIEW', view: centerViewOn(viewRef.current, pagePt, stageSize) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.locate]);

  // ===== 舞台滚动钉死（Phase 3 集成）=====
  // 视图平移只走 view.pan；舞台自身（overflow:hidden 隐式滚动容器）不承担滚动。
  // 浏览器为「聚焦输入框自动滚动」会滚出 scrollLeft，画布与卡片整体横移、拖卡不跟手，
  // 这里一律钉回 (0,0)。
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const pin = () => {
      if (container.scrollLeft !== 0 || container.scrollTop !== 0) {
        container.scrollLeft = 0;
        container.scrollTop = 0;
      }
    };
    container.addEventListener('scroll', pin, { passive: true });
    pin();
    return () => container.removeEventListener('scroll', pin);
  }, []);

  // ===== 导入 / 新视图首次显示时「适应窗口」；此后缩放平移归用户（随视图各自恢复） =====
  useEffect(() => {
    const container = containerRef.current;
    if (!scene || !container) return;
    if (fittedRef.current.has(scene.bitmap)) return;
    // 直接量当前容器：Effect 时机在本次 commit（含右侧停靠面板出现）布局之后，
    // 比滞后一帧的 stageSize 状态准确（Phase 3 集成：面板停靠后画布仍精确居中）
    const size = { w: container.clientWidth, h: container.clientHeight };
    if (size.w === 0 || size.h === 0) return;
    fittedRef.current.add(scene.bitmap);
    dispatch({
      type: 'SET_VIEW',
      view: fitViewport(frame?.page ?? { w: scene.width, h: scene.height }, size),
    });
  }, [scene, stageSize, dispatch]);

  // ===== 版式切换（Phase 4 D）：比例/方向改变版式页尺寸，重新「适应窗口」（横竖平滑过渡） =====
  useEffect(() => {
    const container = containerRef.current;
    if (!scene || !container) return;
    const size = { w: container.clientWidth, h: container.clientHeight };
    if (size.w === 0 || size.h === 0) return;
    dispatch({
      type: 'SET_VIEW',
      view: fitViewport(frame?.page ?? { w: scene.width, h: scene.height }, size),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout.preset, layout.orientation]);

  // ===== 画布扩展（ZWORK-34 applyExpand）后重新「适应窗口」 =====
  // 打点落列 / 一键整理列外推会按需扩展画布（整体平移）；同一张图尺寸变化时自动适应，
  // 产品图不跳视、两侧列 / 新落卡保持可见（画布可继续平移缩放，口径同导入即适应）。
  const grownRef = useRef<{ bitmap: ImageBitmap; w: number; h: number } | null>(null);
  useEffect(() => {
    const container = containerRef.current;
    if (!scene || !container) return;
    const prev = grownRef.current;
    grownRef.current = { bitmap: scene.bitmap, w: scene.width, h: scene.height };
    if (!prev || prev.bitmap !== scene.bitmap) return; // 切视图 / 新导入不干预（各自恢复缩放平移）
    if (prev.w === scene.width && prev.h === scene.height) return;
    const size = { w: container.clientWidth, h: container.clientHeight };
    if (size.w === 0 || size.h === 0) return;
    dispatch({
      type: 'SET_VIEW',
      view: fitViewport(frame?.page ?? { w: scene.width, h: scene.height }, size),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene?.width, scene?.height]);

  // ===== 滚轮缩放（以光标为锚点，25%~400%） =====
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      // deltaMode 归一：行 ×16px、页 ×320px
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 320 : 1;
      const factor = Math.exp(-e.deltaY * unit * WHEEL_ZOOM_K);
      dispatch({ type: 'SET_VIEW', view: zoomBy(viewRef.current, factor, pt) });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [dispatch]);

  // ===== 空格平移修饰键 =====
  useEffect(() => {
    const isTyping = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      return (
        el?.tagName === 'INPUT' ||
        el?.tagName === 'TEXTAREA' ||
        el?.isContentEditable === true
      );
    };
    const down = (e: KeyboardEvent) => {
      // 输入框内空格照常打字；弹窗打开时不进入平移
      if (e.code !== 'Space' || e.repeat || isTyping(e.target)) return;
      if (document.querySelector('.modal-mask')) return;
      e.preventDefault(); // 空格不触发页面滚动
      spaceRef.current = true;
      setSpaceHeld(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      spaceRef.current = false;
      setSpaceHeld(false);
    };
    const reset = () => {
      spaceRef.current = false;
      setSpaceHeld(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', reset);
    };
  }, []);

  /** 屏幕（stage CSS px）→ 场景坐标：打点/取色/拖卡/引线共用同一换算（含版式页反变换） */
  const toScene = (e: { clientX: number; clientY: number }): Pt => {
    const rect = containerRef.current!.getBoundingClientRect();
    const pagePt = screenToScene(
      { x: e.clientX - rect.left, y: e.clientY - rect.top },
      viewRef.current,
    );
    return frameRef.current ? frameToScene(pagePt, frameRef.current) : pagePt;
  };

  const toStagePt = (e: { clientX: number; clientY: number }): Pt => {
    const rect = containerRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const startPan = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragRef.current = {
      kind: 'pan',
      start: toStagePt(e),
      startPan: { ...viewRef.current.pan },
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  /** 拖拽手势统一指针捕获（锚点 / 卡片 / 框选）：
   *  捕获后指针移出舞台边界不丢手势（onPointerLeave 不再中断拖拽，贴近边缘拖锚点可用） */
  const capturePointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const hitAnchor = (p: Pt) => {
    // 命中半径按视图缩放折算（含版式适配 k），屏幕手感不随缩放变化
    const r = ANCHOR_HIT_R / (viewRef.current.zoom * (frameRef.current?.k ?? 1));
    return (
      scene?.annotations.find((a) => dist2(p, a.anchor) <= r * r) ?? null
    );
  };

  const hitCard = (p: Pt) => {
    if (!scene) return null;
    // 自上而下命中（后创建的卡片在上层）
    for (let i = scene.annotations.length - 1; i >= 0; i--) {
      const a = scene.annotations[i];
      const r = a.collapsed ? collapsedBadgeRect(a) : cardRect(a);
      if (pointInRect(p, r)) return a;
    }
    return null;
  };

  /** 取色结果写入卡片 C 行（吸管/框选共用）；手改/取色后荐色回填失效 */
  const updateColorOf = (id: string, rgb: RgbColor) => {
    dispatch({
      type: 'UPDATE_ANNOTATION',
      id,
      patch: {
        color: { hex: rgbToHex(rgb), ...rgb },
        colorCode: undefined,
        colorName: undefined,
      },
    });
    dispatch({ type: 'SHOW_TOAST', kind: 'ok', text: `已取色 ${rgbToHex(rgb)} → C 行` });
  };

  /** 打点建标（点击 / 吸管 / 框选共用）——ZWORK-34 ④ 打点即入列 */
  const createAt = (p: Pt, rgb: RgbColor) => {
    if (!scene) return;
    // 落列（产品图左半→左列、右半→右列）：只增不重排（手动优先），列位 / 扩展量为扩展前坐标，
    // reducer CREATE_ANNOTATION 携 expand 用 applyExpand 统一平移（卡体×产品图零重叠由构造保证）
    const { rect, expand } = placeCardInColumn(
      p,
      imageRectOf(scene),
      { w: scene.width, h: scene.height },
      // P3（TC-07）：顺延避让按「当前可见卡体/徽标态」占位——新建打点会自动收起
      // 编辑中的卡片，编辑中卡片即将收起，按徽标态占位，不按展开卡体占位
      scene.annotations.map((a) =>
        visibleFootprint({ ...a, collapsed: a.collapsed || a.id === editingId }),
      ),
      scene.layoutMode ?? 'dual',
    );
    const annotation: Annotation = {
      id: crypto.randomUUID(),
      index: nextIndex,
      anchor: p,
      color: { hex: rgbToHex(rgb), ...rgb },
      material: '',
      process: '',
      note: '',
      cardPos: { x: rect.x, y: rect.y },
      collapsed: false,
    };
    dispatch({ type: 'CREATE_ANNOTATION', annotation, expand });
  };

  // ===== 指针事件 =====
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag && scene) {
      if (drag.kind === 'pan') {
        const sp = toStagePt(e);
        dispatch({
          type: 'SET_VIEW',
          view: {
            zoom: viewRef.current.zoom,
            pan: {
              x: drag.startPan.x + (sp.x - drag.start.x),
              y: drag.startPan.y + (sp.y - drag.start.y),
            },
          },
        });
        return;
      }
      const p = toScene(e);
      if (drag.kind === 'box') {
        const sp = toStagePt(e);
        setPickBox({
          x: Math.min(drag.startScreen.x, sp.x),
          y: Math.min(drag.startScreen.y, sp.y),
          w: Math.abs(sp.x - drag.startScreen.x),
          h: Math.abs(sp.y - drag.startScreen.y),
        });
        return;
      }
      if (drag.kind === 'card') {
        // start/cardX 均为场景坐标：位移差与缩放无关，引线 O(1) 跟随不跳动
        dispatch({
          type: 'MOVE_CARD',
          id: drag.id,
          pos: {
            x: drag.cardX + (p.x - drag.start.x),
            y: drag.cardY + (p.y - drag.start.y),
          },
        });
      } else {
        dispatch({ type: 'MOVE_ANCHOR', id: drag.id, pos: p });
        // 拖锚点呼出 3.5× 高清放大镜与 HEX 取色（Phase 4 B，ref-14）
        if (scene.sampleData) {
          const sp = toStagePt(e);
          setLoupe({
            x: sp.x + LOUPE_OFFSET.x,
            y: sp.y + LOUPE_OFFSET.y,
            scenePt: p,
            hex: sampleHexAt(scene.sampleData, imgLocal(p, scene), scene.fitScale),
          });
        }
      }
      return;
    }

    const p = toScene(e);
    if ((tool === 'point' || tool === 'eyedropper') && scene && scene.sampleData) {
      setLoupe({
        x: toStagePt(e).x + LOUPE_OFFSET.x,
        y: toStagePt(e).y + LOUPE_OFFSET.y,
        scenePt: p,
        hex: sampleHexAt(scene.sampleData, imgLocal(p, scene), scene.fitScale),
      });
      setHoverId(null);
    } else {
      setLoupe(null);
      const a = hitAnchor(p);
      setHoverId(a ? a.id : null);
    }

    // 收起卡 hover 展开预览
    const hoveredCard = hitCard(p);
    const nextPreview = hoveredCard && hoveredCard.collapsed ? hoveredCard.id : null;
    if (nextPreview !== previewId) {
      dispatch({ type: 'SET_PREVIEW', id: nextPreview });
    }
  };

  const onPointerLeave = () => {
    dragRef.current = null;
    setLoupe(null);
    setHoverId(null);
    setPickBox(null);
    setDragAnchorId(null);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    // 标注卡 / 缩放控件 / 锁标 / 视图条 / 定位浮层自行处理，画布不再重复命中
    if (
      (e.target as HTMLElement).closest?.(
        '.anno-card, .zoom-ctrl, .lock-chip, .view-bar, .locate-chip',
      )
    )
      return;
    // 点击画布本身不抢焦点（保留标注卡输入框焦点）
    if (e.target === canvasRef.current) e.preventDefault();

    // 平移：中键拖拽，或按住空格左键拖拽
    if (e.button === 1 || (e.button === 0 && spaceRef.current)) {
      startPan(e);
      return;
    }
    if (e.button !== 0) return;
    const p = toScene(e);

    if (!scene) {
      // 未导入图片时点击画布 → toast 提示
      if (tool === 'point') {
        dispatch({ type: 'SHOW_TOAST', kind: 'err', text: '请先导入产品图' });
      }
      return;
    }

    // 命中已有锚点/卡片：选择交互，不重复打点
    const anchor = hitAnchor(p);
    if (anchor) {
      dispatch({ type: 'SELECT', id: anchor.id });
      // 锚点锁定（Phase 2 D）：锁定锚点不可拖动，选中后点锁标解锁微调
      if (!anchor.anchorLocked) {
        dragRef.current = { kind: 'anchor', id: anchor.id };
        setDragAnchorId(anchor.id);
        capturePointer(e);
      }
      return;
    }
    const card = hitCard(p);
    if (card) {
      if (card.collapsed) {
        dispatch({ type: 'START_EDIT', id: card.id });
        return;
      }
      dispatch({ type: 'SELECT', id: card.id });
      const headRect: Rect = {
        x: card.cardPos.x,
        y: card.cardPos.y,
        w: CARD_W,
        h: CARD_HEAD_H,
      };
      if (tool === 'select' && pointInRect(p, headRect)) {
        dragRef.current = {
          kind: 'card',
          id: card.id,
          start: p,
          cardX: card.cardPos.x,
          cardY: card.cardPos.y,
        };
        capturePointer(e);
      }
      return;
    }

    if (tool === 'boxpick') {
      // 框选取色（ZWORK-16）：拖出选区，松手取区域均值
      const sp = toStagePt(e);
      dragRef.current = { kind: 'box', startScene: p, startScreen: sp };
      setPickBox({ x: sp.x, y: sp.y, w: 0, h: 0 });
      capturePointer(e);
      return;
    }
    if (tool === 'point' || tool === 'eyedropper') {
      if (!scene.sampleData) return;
      // 点击即打点（MVP 不做部件识别）：取色走场景坐标 → 图片自然像素，与缩放无关
      const rgb = sampleAt(scene.sampleData, imgLocal(p, scene), scene.fitScale);
      // 吸管（拍板 D3-A）：编辑中的卡片 → 写入 C 行；否则与打点一致建新标
      if (tool === 'eyedropper' && editingId) {
        updateColorOf(editingId, rgb);
        return;
      }
      createAt(p, rgb);
    } else {
      // 点击画布空白：取消选择并收起编辑中的卡片
      dispatch({ type: 'SELECT', id: null });
      if (editingId) dispatch({ type: 'FINISH_EDIT' });
      // 选择模式下空白处拖拽 = 平移画布（无限画布）
      startPan(e);
    }
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag?.kind === 'anchor') {
      // 拖锚点结束：收起放大镜与跟手定位浮层
      setDragAnchorId(null);
      setLoupe(null);
      return;
    }
    if (drag?.kind !== 'box') return;
    setPickBox(null);
    if (!scene || !scene.sampleData) return;
    const sp = toStagePt(e);
    const w = Math.abs(sp.x - drag.startScreen.x);
    const h = Math.abs(sp.y - drag.startScreen.y);
    if (w < 3 && h < 3) return; // 单击不算框选
    const p0 = drag.startScene;
    const p1 = toScene(e);
    // 场景矩形 → 自然像素矩形（区域均值取色，core/color.meanColor）
    const n0 = sceneToImage(imgLocal({ x: Math.min(p0.x, p1.x), y: Math.min(p0.y, p1.y) }, scene), scene.fitScale);
    const n1 = sceneToImage(imgLocal({ x: Math.max(p0.x, p1.x), y: Math.max(p0.y, p1.y) }, scene), scene.fitScale);
    const rgb = meanColor(scene.sampleData, {
      x: n0.x,
      y: n0.y,
      w: n1.x - n0.x,
      h: n1.y - n0.y,
    });
    // 拍板 D3-A：松手建新标（锚点落框中心）；按住 Alt = 更新选中/编辑中卡片的 C 行
    const targetId = editingId ?? scene.selectedId;
    if (e.altKey && targetId) {
      updateColorOf(targetId, rgb);
    } else {
      createAt({ x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 }, rgb);
    }
  };

  const onDoubleClick = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!scene) return;
    const card = hitCard(toScene(e));
    if (card && !card.collapsed) {
      dispatch({ type: 'START_EDIT', id: card.id });
    }
  };

  // ===== 缩放控件 =====
  const stageCenter = (): Pt => ({ x: stageSize.w / 2, y: stageSize.h / 2 });

  const zoomStep = (factor: number) => {
    dispatch({ type: 'SET_VIEW', view: zoomBy(view, factor, stageCenter()) });
  };

  const fitView = () => {
    if (!scene) return;
    dispatch({
      type: 'SET_VIEW',
      view: fitViewport(frame?.page ?? { w: scene.width, h: scene.height }, stageSize),
    });
  };

  // ===== 覆盖层（编辑卡 / 预览卡 / 放大镜）：与 canvas 同一换算，任意缩放不漂移 =====
  const editingAnn = scene?.annotations.find((a) => a.id === editingId) ?? null;
  const previewAnn =
    previewId && previewId !== editingId
      ? scene?.annotations.find((a) => a.id === previewId && a.collapsed) ?? null
      : null;
  const editingScreen = editingAnn ? sceneToScreen(toPage(editingAnn.cardPos), view) : null;
  const previewScreen = previewAnn ? sceneToScreen(toPage(previewAnn.cardPos), view) : null;
  // 锚点锁定状态胶囊（Phase 2 D）：选中锚点时展示，点击解锁/锁定
  const selectedAnn = scene?.annotations.find((a) => a.id === scene.selectedId) ?? null;
  const lockScreen = selectedAnn ? sceneToScreen(toPage(selectedAnn.anchor), view) : null;
  // 跨视图定位浮层（Phase 4 B）：当前视图标记 ＋ 拖锚点中的标注
  const activeLabel = state.views.find((v) => v.id === state.activeViewId)?.label ?? DEFAULT_VIEW;
  const dragAnn = dragAnchorId
    ? scene?.annotations.find((a) => a.id === dragAnchorId) ?? null
    : null;

  return (
    <div
      ref={containerRef}
      className="stage"
      style={{ cursor: spaceHeld ? 'grab' : tool === 'select' ? 'default' : 'crosshair' }}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onMouseDown={(e) => {
        if (e.button === 1) e.preventDefault(); // 抑制中键自动滚动
      }}
      onAuxClick={(e) => {
        if (e.button === 1) e.preventDefault();
      }}
      onDoubleClick={onDoubleClick}
      onDragOver={(e) => {
        if (!scene) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f) onImportFile(f);
      }}
    >
      <canvas ref={canvasRef} className="stage-canvas" />

      {/* 视图切换条（Phase 4 B）：P1 / P2 … 标签页 ＋ 添加视图 ＋ 「编号顺延 #N」胶囊 */}
      {scene && <ViewBar onAddViewFile={onAddViewFile} />}

      {!scene && (
        <div className={`drop ${dragOver ? 'over' : ''}`}>
          {importProgress !== null ? (
            <>
              <div className="t1">导入中 {importProgress}%</div>
              <div className="progress">
                <div className="bar" style={{ width: `${importProgress}%` }} />
              </div>
            </>
          ) : (
            <>
              <div className="ic">＋</div>
              <div className="t1">拖拽产品图到此处，或点击「导入图片」</div>
              <div className="t2">支持 JPG / PNG / WebP · 单文件 ≤20MB · 最长边 ≤4096px</div>
            </>
          )}
        </div>
      )}

      {scene && (
        <div className="zoom-ctrl">
          <button className="zc-btn" aria-label="缩小" onClick={() => zoomStep(1 / ZOOM_STEP)}>
            −
          </button>
          <button className="zc-btn" aria-label="放大" onClick={() => zoomStep(ZOOM_STEP)}>
            ＋
          </button>
          <button className="zc-btn fit" onClick={fitView}>
            适应
          </button>
        </div>
      )}

      {scene && editingAnn && editingScreen && (
        <AnnotationCard
          annotation={editingAnn}
          x={editingScreen.x}
          y={editingScreen.y}
          scale={view.zoom * (frame?.k ?? 1)}
          mode="edit"
        />
      )}

      {scene && previewAnn && previewScreen && (
        <AnnotationCard
          annotation={previewAnn}
          x={previewScreen.x}
          y={previewScreen.y}
          scale={view.zoom * (frame?.k ?? 1)}
          mode="preview"
        />
      )}

      {scene && selectedAnn && lockScreen && (
        <button
          type="button"
          className={`lock-chip ${
            cardEdgeFacing(selectedAnn.anchor, cardRect(selectedAnn)) === 'left' ? 'away-left' : ''
          }`}
          // 锁标停靠在远离卡片的一侧（卡片在锚点右侧时向左让位，避免盖住 C 行），
          // 并钳制在舞台内不被裁剪（Phase 3 集成：贴近右缘的锚点锁标同样可点）
          style={
            cardEdgeFacing(selectedAnn.anchor, cardRect(selectedAnn)) === 'left'
              ? {
                  right: Math.min(
                    stageSize.w - (lockScreen.x - 18),
                    Math.max(0, stageSize.w - LOCK_CHIP_W),
                  ),
                  top: lockScreen.y + 14,
                }
              : {
                  left: Math.min(lockScreen.x + 18, Math.max(0, stageSize.w - LOCK_CHIP_W)),
                  top: lockScreen.y + 14,
                }
          }
          onClick={() => {
            const locked = selectedAnn.anchorLocked === true;
            dispatch({
              type: 'UPDATE_ANNOTATION',
              id: selectedAnn.id,
              patch: { anchorLocked: !locked },
            });
            dispatch({
              type: 'SHOW_TOAST',
              kind: 'ok',
              text: locked ? '锚点已解锁，可拖动微调' : '锚点已锁定',
            });
          }}
        >
          {selectedAnn.anchorLocked ? '🔒 锚点已锁定 · 点击解锁' : '🔓 锚点已解锁 · 点击锁定'}
        </button>
      )}

      {/* 放大镜：打点 / 吸管 hover 跟手；拖锚点自动呼出 3.5× 高清放大镜（Phase 4 B · ref-14） */}
      {scene &&
        ((tool === 'point' || tool === 'eyedropper') || dragAnchorId) &&
        loupe && (
          <Loupe
            x={loupe.x}
            y={loupe.y}
            bitmap={scene.bitmap}
            scenePt={imgLocal(loupe.scenePt, scene)}
            fitScale={scene.fitScale}
            hex={loupe.hex}
            hideTag={!!dragAnchorId}
          />
        )}

      {/* 跨视图定位浮层（Phase 4 B · ref-14）：拖锚点跟手只读版（#N · X%/Y% · HEX） */}
      {scene && dragAnchorId && loupe && dragAnn && (
        <LocateChip
          annotation={dragAnn}
          viewLabel={dragAnn.view ?? activeLabel}
          scene={scene}
          x={loupe.x}
          y={loupe.y + LOUPE_SIZE + 8}
          live
          hex={loupe.hex}
        />
      )}

      {/* 跨视图定位浮层（选中锚点）：#N · X%/Y% 坐标，点击跳转对应视图与锚点 */}
      {scene && selectedAnn && lockScreen && (
        <LocateChip
          annotation={selectedAnn}
          viewLabel={selectedAnn.view ?? activeLabel}
          scene={scene}
          x={
            cardEdgeFacing(selectedAnn.anchor, cardRect(selectedAnn)) === 'left'
              ? Math.max(8, Math.min(lockScreen.x - LOCATE_CHIP_W - 18, stageSize.w - LOCATE_CHIP_W - 8))
              : Math.min(Math.max(8, lockScreen.x + 18), Math.max(8, stageSize.w - LOCATE_CHIP_W - 8))
          }
          y={lockScreen.y + 44}
        />
      )}

      {pickBox && (
        <div
          className="pick-box"
          style={{ left: pickBox.x, top: pickBox.y, width: pickBox.w, height: pickBox.h }}
        />
      )}
    </div>
  );
}
