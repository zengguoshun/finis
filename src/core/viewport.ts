import type { Pt, Size } from '../types/annotation';

/**
 * 视图变换（Phase 2 A · 无限画布）：屏幕 CSS px = 场景坐标 × zoom + pan。
 *
 * - 场景坐标在导入「适应窗口」时一次性固定（见 types/annotation.ts），缩放/平移只改视图，不改数据。
 * - zoom = 1（100%）= 画布显示尺寸 1:1；导出分辨率 = 场景尺寸 × 倍率，与视图无关（裁剪不扩展）。
 * - 屏幕与标注层共用同一组换算，任意缩放下打点/取色/卡片落位/引线几何不漂移。
 */
export interface Viewport {
  /** 视图缩放（钳制在 ZOOM_MIN ~ ZOOM_MAX） */
  zoom: number;
  /** 视图平移（stage 内 CSS px） */
  pan: Pt;
}

/** 缩放下限 25% */
export const ZOOM_MIN = 0.25;
/** 缩放上限 400% */
export const ZOOM_MAX = 4;
/** 工具按钮步进倍率 */
export const ZOOM_STEP = 1.25;

/** 初始视图（导入后由 fitViewport 适配） */
export const IDENTITY_VIEW: Viewport = { zoom: 1, pan: { x: 0, y: 0 } };

/** 缩放钳制到 25% ~ 400% */
export function clampZoom(zoom: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom));
}

/** 屏幕（stage CSS px）→ 场景坐标 */
export function screenToScene(p: Pt, view: Viewport): Pt {
  return {
    x: (p.x - view.pan.x) / view.zoom,
    y: (p.y - view.pan.y) / view.zoom,
  };
}

/** 场景坐标 → 屏幕（stage CSS px） */
export function sceneToScreen(p: Pt, view: Viewport): Pt {
  return {
    x: p.x * view.zoom + view.pan.x,
    y: p.y * view.zoom + view.pan.y,
  };
}

/** 屏幕位移 → 场景位移（HTML 编辑层拖卡/拖锚点用） */
export function screenDeltaToScene(d: Pt, zoom: number): Pt {
  return { x: d.x / zoom, y: d.y / zoom };
}

/**
 * 以屏幕点为锚定缩放：锚点下的场景点缩放前后停留在同一屏幕位置（滚轮缩放不漂移）。
 * 目标倍率超出 25%~400% 自动钳制。
 */
export function zoomAt(view: Viewport, zoom: number, screenPt: Pt): Viewport {
  const nextZoom = clampZoom(zoom);
  const k = nextZoom / view.zoom;
  return {
    zoom: nextZoom,
    pan: {
      x: screenPt.x - (screenPt.x - view.pan.x) * k,
      y: screenPt.y - (screenPt.y - view.pan.y) * k,
    },
  };
}

/** 以屏幕点为锚按倍率缩放（滚轮/按钮） */
export function zoomBy(view: Viewport, factor: number, screenPt: Pt): Viewport {
  return zoomAt(view, view.zoom * factor, screenPt);
}

/**
 * 「适应窗口」：场景居中、完整可见且不超过 100%。
 * 与导入时「适应窗口」同口径，只改视图不改数据。
 */
export function fitViewport(sceneSize: Size, stageSize: Size): Viewport {
  if (sceneSize.w <= 0 || sceneSize.h <= 0 || stageSize.w <= 0 || stageSize.h <= 0) {
    return { zoom: 1, pan: { x: 0, y: 0 } };
  }
  const zoom = clampZoom(Math.min(stageSize.w / sceneSize.w, stageSize.h / sceneSize.h, 1));
  return {
    zoom,
    pan: {
      x: (stageSize.w - sceneSize.w * zoom) / 2,
      y: (stageSize.h - sceneSize.h * zoom) / 2,
    },
  };
}

/**
 * 平移使场景点落在舞台中心（汇总表「点行定位标注 / 快速定位标签」）：
 * 只平移不改缩放，定位后锚点恒在舞台中心（定位准确口径）。
 */
export function centerViewOn(view: Viewport, scenePt: Pt, stageSize: Size): Viewport {
  return {
    zoom: view.zoom,
    pan: {
      x: stageSize.w / 2 - scenePt.x * view.zoom,
      y: stageSize.h / 2 - scenePt.y * view.zoom,
    },
  };
}
