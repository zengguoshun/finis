import {
  createContext,
  createElement,
  useContext,
  useReducer,
  type Dispatch,
  type ReactNode,
} from 'react';
import type {
  Annotation,
  ExportFormat,
  ExportInclude,
  LayoutMode,
  LayoutSettings,
  Pt,
  Scene,
  Tool,
  ViewDoc,
} from '../types/annotation';
import { planLayout, type Expand } from '../core/autoLayout';
import { imageRectOf } from '../core/geometry';
import { clampDpi, DPI_DEFAULT } from '../core/layoutCanvas';
import type { ColorSwatch } from '../core/colorLibrary';
import { emptyHistory, forget, popUndo, pushCreate, type History } from '../core/history';
import { findInView, nextViewLabel } from '../core/multiView';
import { DEFAULT_VIEW } from '../core/summaryTable';
import { IDENTITY_VIEW, type Viewport } from '../core/viewport';

export interface ToastState {
  kind: 'ok' | 'err';
  text: string;
}

export interface AppState {
  /** 多视图（Phase 4 B · ZWORK-23）：一视图一张产品图；标注归属各视图，编号跨视图顺延 */
  views: ViewDoc[];
  /** 当前视图 id；scene / view 为其镜像（mapActiveView 统一维护，单写入点） */
  activeViewId: string | null;
  /** 当前视图场景（= activeView.scene 镜像，供画布 / 导出等高频读取） */
  scene: Scene | null;
  /** 视图变换（缩放/平移）：只影响显示，不进数据、不进导出；随视图切换各自恢复 */
  view: Viewport;
  tool: Tool;
  /** 正在编辑的标注卡（HTML 覆盖层） */
  editingId: string | null;
  /** 收起态 hover 预览 */
  previewId: string | null;
  exportOpen: boolean;
  exporting: boolean;
  /** 规格书多页贯通预览 / 导出（Phase 4 C · ZWORK-24） */
  bookOpen: boolean;
  exportOpts: { format: ExportFormat; scale: 1 | 2 | 4; include: ExportInclude };
  /** 版式画布（Phase 4 D · ref-12）：自适应跟图片纵横比（=旧倍率口径）或固定 A0/A3/A4/16:9/1:1，横竖切换 */
  layout: LayoutSettings;
  toast: ToastState | null;
  importProgress: number | null;
  /** 导入图片名（去扩展名），导出文件名基名 */
  basename: string;
  history: History;
  /** 编号徽标单调递增，删除不重排 */
  nextIndex: number;
  /** CMF 规格汇总表视图开合（Phase 4 A · ZWORK-22） */
  summaryOpen: boolean;
  /** 点行定位标注 / 快速定位标签：画布消费后按 seq 平移居中锚点 */
  locate: { id: string; seq: number } | null;
  /** 用户色卡（导入 ＋ 收回数据库入库）：与内置库合并参与荐色与检索 */
  userSwatches: ColorSwatch[];
}

export const initialState: AppState = {
  views: [],
  activeViewId: null,
  scene: null,
  tool: 'point',
  view: IDENTITY_VIEW,
  editingId: null,
  previewId: null,
  exportOpen: false,
  exporting: false,
  bookOpen: false,
  exportOpts: {
    format: 'png',
    scale: 2,
    include: { image: true, cards: true, leaders: true },
  },
  // 版式缺省自适应（= 旧倍率口径，主链路不变）；DPI 默认 300
  layout: { preset: 'adaptive', orientation: 'portrait', dpi: DPI_DEFAULT },
  toast: null,
  importProgress: null,
  basename: '产品图',
  history: emptyHistory,
  nextIndex: 1,
  summaryOpen: false,
  locate: null,
  userSwatches: [],
};

export type Action =
  | { type: 'IMPORT_START' }
  | { type: 'IMPORT_PROGRESS'; percent: number }
  /** 导入产品图 = 新建工程（P1 单视图，编号从 #1 重新开始）；追加视图走 ADD_VIEW */
  | { type: 'IMPORT_SUCCESS'; scene: Scene; basename: string; viewId: string }
  | { type: 'IMPORT_ERROR'; message: string }
  /** 添加视图（Phase 4 B）：每视图一张产品图，标注编号跨视图顺延（nextIndex 不重置） */
  | { type: 'ADD_VIEW'; viewId: string; scene: Scene }
  /** 切换视图：各视图缩放 / 平移各自恢复，标注各视图各自保留 */
  | { type: 'SWITCH_VIEW'; viewId: string }
  | { type: 'SET_TOOL'; tool: Tool }
  | { type: 'SET_VIEW'; view: Viewport }
  | { type: 'CREATE_ANNOTATION'; annotation: Annotation; expand?: Expand }
  | {
      /** CLOWN 自动建标（Phase 2 D）：批量建标一次落位，不进入编辑态 */
      type: 'BULK_CREATE_ANNOTATIONS';
      annotations: Annotation[];
      /** 建标同时设定排版模式（如 CLOWN 直接导入时双列排版） */
      layoutMode?: LayoutMode;
    }
  | { type: 'UPDATE_ANNOTATION'; id: string; patch: Partial<Annotation> }
  | { type: 'MOVE_CARD'; id: string; pos: Pt }
  | { type: 'MOVE_ANCHOR'; id: string; pos: Pt }
  | { type: 'AUTO_LAYOUT'; mode?: LayoutMode }
  /** 一键全展开（ZWORK-29）：全部展开；editingId 不变（编辑中的卡保持编辑态） */
  | { type: 'EXPAND_ALL' }
  /** 一键全收起（ZWORK-29）：全部收起并清 editingId/selectedId（编辑内容实时绑定无丢失） */
  | { type: 'COLLAPSE_ALL' }
  | { type: 'DELETE_ANNOTATION'; id: string }
  | { type: 'UNDO' }
  | { type: 'SELECT'; id: string | null }
  | { type: 'START_EDIT'; id: string }
  | { type: 'FINISH_EDIT' }
  | { type: 'SET_PREVIEW'; id: string | null }
  | { type: 'OPEN_EXPORT' }
  | { type: 'CLOSE_EXPORT' }
  /** 规格书多页贯通（Phase 4 C · ZWORK-24）：预览 / 导出弹窗 */
  | { type: 'OPEN_BOOK' }
  | { type: 'CLOSE_BOOK' }
  | { type: 'SET_EXPORT_FORMAT'; format: ExportFormat }
  | { type: 'SET_EXPORT_SCALE'; scale: 1 | 2 | 4 }
  | { type: 'TOGGLE_EXPORT_INCLUDE'; key: keyof ExportInclude }
  | { type: 'SET_EXPORTING'; value: boolean }
  /** 版式画布（Phase 4 D）：比例 / 方向 / 导出 DPI 任改（DPI 钳制 72–600） */
  | { type: 'SET_LAYOUT'; patch: Partial<LayoutSettings> }
  | { type: 'SHOW_TOAST'; kind: 'ok' | 'err'; text: string }
  | { type: 'HIDE_TOAST' }
  | { type: 'SET_SUMMARY_OPEN'; open: boolean }
  /** 点行定位标注 / 快速定位标签 / 跨视图定位浮层：切到标注所属视图并让画布把锚点平移居中 */
  | { type: 'LOCATE'; id: string }
  | { type: 'ADD_SWATCHES'; swatches: ColorSwatch[] };

/** 映射当前视图（scene / view 镜像随动；单写入点保证镜像与 views 一致） */
function mapActiveView(state: AppState, fn: (v: ViewDoc) => ViewDoc): AppState {
  const id = state.activeViewId;
  if (!id) return state;
  const current = state.views.find((v) => v.id === id);
  if (!current) return state;
  const next = fn(current);
  return {
    ...state,
    views: state.views.map((v) => (v.id === id ? next : v)),
    scene: next.scene,
    view: next.viewport,
  };
}

function mapScene(state: AppState, fn: (s: Scene) => Scene): AppState {
  return mapActiveView(state, (v) => ({ ...v, scene: fn(v.scene) }));
}

/**
 * 跨视图映射标注（id 命中任一视图；fn 返回 null 删除）：
 * 汇总表跨视图编辑 / 删除不丢目标（Phase 4 B）。
 */
function mapAnnotations(state: AppState, fn: (a: Annotation) => Annotation | null): AppState {
  let dirty = false;
  const views = state.views.map((v) => {
    let vDirty = false;
    const next: Annotation[] = [];
    for (const a of v.scene.annotations) {
      const n = fn(a);
      if (n === a) {
        next.push(a);
        continue;
      }
      vDirty = true;
      if (n) next.push(n);
    }
    if (!vDirty) return v;
    dirty = true;
    return { ...v, scene: { ...v.scene, annotations: next } };
  });
  if (!dirty) return state;
  const active = views.find((v) => v.id === state.activeViewId) ?? null;
  return { ...state, views, scene: active ? active.scene : state.scene };
}

/** 当前视图标记（建标打标缺省值） */
function activeLabel(state: AppState): string {
  return state.views.find((v) => v.id === state.activeViewId)?.label ?? DEFAULT_VIEW;
}

/**
 * 画布按需扩展＋整体平移（ZWORK-34 全案基准，纯函数、幂等）：
 * width += left+right、height += bottom；全体 anchor.x / cardPos.x / imageRect.x += left
 * （整体平移，相对布局不变），列位再由调用方写入（planLayout / placeCardInColumn 输出即扩展前坐标）。
 * expand 全 0 时原引用返回（幂等：二次执行结果不变）。
 */
export function applyExpand(scene: Scene, expand: Expand): Scene {
  const { left, right, bottom } = expand;
  if (!left && !right && !bottom) return scene;
  const img = imageRectOf(scene);
  return {
    ...scene,
    width: scene.width + left + right,
    height: scene.height + bottom,
    imageRect: { x: img.x + left, y: img.y, w: img.w, h: img.h },
    annotations: scene.annotations.map((a) => ({
      ...a,
      anchor: { x: a.anchor.x + left, y: a.anchor.y },
      cardPos: { x: a.cardPos.x + left, y: a.cardPos.y },
    })),
  };
}

function removeAnnotation(state: AppState, id: string): AppState {
  // 删除跨视图生效（撤销 / 汇总表删除可能命中非当前视图的标注）
  const views = state.views.map((v) => {
    if (!v.scene.annotations.some((a) => a.id === id)) return v;
    return {
      ...v,
      scene: {
        ...v.scene,
        annotations: v.scene.annotations.filter((a) => a.id !== id),
        selectedId: v.scene.selectedId === id ? null : v.scene.selectedId,
      },
    };
  });
  const active = views.find((v) => v.id === state.activeViewId) ?? null;
  return {
    ...state,
    views,
    scene: active ? active.scene : state.scene,
    editingId: state.editingId === id ? null : state.editingId,
    previewId: state.previewId === id ? null : state.previewId,
    history: forget(state.history, id),
  };
}

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'IMPORT_START':
      return { ...state, importProgress: 0 };
    case 'IMPORT_PROGRESS':
      return { ...state, importProgress: action.percent };
    case 'IMPORT_SUCCESS': {
      // 新建工程：P1 单视图，编号从 #1 重新开始（追加视图走 ADD_VIEW 顺延）
      const view: ViewDoc = {
        id: action.viewId,
        label: 'P1',
        scene: action.scene,
        viewport: IDENTITY_VIEW,
      };
      return {
        ...state,
        views: [view],
        activeViewId: view.id,
        scene: view.scene,
        view: view.viewport,
        basename: action.basename,
        importProgress: null,
        editingId: null,
        previewId: null,
        history: emptyHistory,
        nextIndex: 1,
      };
    }
    case 'ADD_VIEW': {
      // 添加视图（Phase 4 B）：视图标记顺延 P2 / P3…，标注编号跨视图继续（不重置）
      const view: ViewDoc = {
        id: action.viewId,
        label: nextViewLabel(state.views.map((v) => v.label)),
        scene: action.scene,
        viewport: IDENTITY_VIEW,
      };
      return {
        ...state,
        views: [...state.views, view],
        activeViewId: view.id,
        scene: view.scene,
        view: view.viewport,
        importProgress: null,
        editingId: null,
        previewId: null,
      };
    }
    case 'SWITCH_VIEW': {
      const target = state.views.find((v) => v.id === action.viewId);
      if (!target || target.id === state.activeViewId) return state;
      // 视图切换不丢标注：各视图标注与缩放平移各自保留，仅切镜像
      return {
        ...state,
        activeViewId: target.id,
        scene: target.scene,
        view: target.viewport,
        editingId: null,
        previewId: null,
      };
    }
    case 'IMPORT_ERROR':
      return {
        ...state,
        importProgress: null,
        toast: { kind: 'err', text: action.message },
      };
    case 'SET_TOOL':
      return { ...state, tool: action.tool };
    case 'SET_VIEW': {
      // 缩放平移随视图记账：切换视图各自恢复（Phase 4 B）
      const views = state.activeViewId
        ? state.views.map((v) =>
            v.id === state.activeViewId ? { ...v, viewport: action.view } : v,
          )
        : state.views;
      return { ...state, view: action.view, views };
    }
    case 'CREATE_ANNOTATION': {
      // 视图打标（Phase 4 B）：缺省按所属视图标记（P1 / P2 …），显式标记保留
      const annotation: Annotation = action.annotation.view
        ? action.annotation
        : { ...action.annotation, view: activeLabel(state) };
      const next = mapScene(state, (s) => {
        // 打点即入列（ZWORK-34 ④）：落位坐标为扩展前坐标，applyExpand 统一平移到位
        let scene: Scene = {
          ...s,
          annotations: [...s.annotations, annotation],
          selectedId: annotation.id,
        };
        // 新打点自动收起正在编辑的卡片
        if (state.editingId) {
          scene = {
            ...scene,
            annotations: scene.annotations.map((a) =>
              a.id === state.editingId ? { ...a, collapsed: true } : a,
            ),
          };
        }
        return action.expand ? applyExpand(scene, action.expand) : scene;
      });
      return {
        ...next,
        editingId: annotation.id,
        previewId: null,
        history: pushCreate(state.history, annotation.id),
        // 编号跨视图顺延（Phase 4 B）：nextIndex 全局单调递增，删除不重排
        nextIndex: Math.max(state.nextIndex, annotation.index + 1),
      };
    }
    case 'BULK_CREATE_ANNOTATIONS': {
      if (action.annotations.length === 0) return state;
      const label = activeLabel(state);
      const stamped = action.annotations.map((a) => (a.view ? a : { ...a, view: label }));
      let history = state.history;
      for (const a of stamped) history = pushCreate(history, a.id);
      const editingId = state.editingId;
      const next = mapScene(state, (s) => ({
        ...s,
        ...(action.layoutMode ? { layoutMode: action.layoutMode } : {}),
        // 与新建打点一致：批量建标自动收起编辑中的卡片
        annotations: [
          ...s.annotations.map((a) =>
            a.id === editingId ? { ...a, collapsed: true } : a,
          ),
          ...stamped,
        ],
        selectedId: null,
      }));
      return {
        ...next,
        editingId: null,
        previewId: null,
        history,
        nextIndex: Math.max(
          state.nextIndex,
          ...stamped.map((a) => a.index + 1),
        ),
      };
    }
    case 'UPDATE_ANNOTATION':
      // 跨视图更新（汇总表 / 属性弹窗可编辑非当前视图的行）
      return mapAnnotations(state, (a) =>
        a.id === action.id ? { ...a, ...action.patch } : a,
      );
    case 'MOVE_CARD':
      return mapAnnotations(state, (a) =>
        a.id === action.id ? { ...a, cardPos: action.pos } : a,
      );
    case 'MOVE_ANCHOR':
      return mapAnnotations(state, (a) =>
        // 锚点锁定（Phase 2 D）：锁定锚点拒绝位移，解锁后可微调
        a.id === action.id && !a.anchorLocked ? { ...a, anchor: action.pos } : a,
      );
    case 'AUTO_LAYOUT': {
      // 一键整理（ZWORK-34 ③ 排版避让产品图）：planLayout 列排产品图两侧（纯函数、幂等），
      // 落位写回后 applyExpand 按需扩展画布（整体平移，产品图区域绝不落卡）
      const mode = action.mode ?? 'dual';
      return mapScene(state, (s) => {
        const plan = planLayout(
          s.annotations.map((a) => ({ id: a.id, index: a.index, anchor: a.anchor })),
          imageRectOf(s),
          { w: s.width, h: s.height },
          mode,
        );
        const placed: Scene = {
          ...s,
          layoutMode: mode,
          annotations: s.annotations.map((a) => {
            const p = plan.positions.get(a.id);
            return p ? { ...a, cardPos: p } : a;
          }),
        };
        return applyExpand(placed, plan.expand);
      });
    }
    case 'EXPAND_ALL': {
      // 一键全展开（ZWORK-29）：全部 collapsed: false，editingId 不变（编辑中的卡保持编辑态，
      // 其余为展开非编辑态）；展开态是视图状态——不入 undo 栈。卡体重叠由调用方（Toolbar）
      // 连发 AUTO_LAYOUT 避让（与手动「一键整理」同一纯函数，幂等）。
      if (!state.scene?.annotations.some((a) => a.collapsed)) return state; // 幂等：原引用返回
      return mapScene(state, (s) => ({
        ...s,
        annotations: s.annotations.map((a) => (a.collapsed ? { ...a, collapsed: false } : a)),
      }));
    }
    case 'COLLAPSE_ALL': {
      // 一键全收起（ZWORK-29）：全部 collapsed: true，清 editingId / selectedId（避免选中
      // 隐藏卡体）/ previewId（避免残留 hover 预览）；编辑内容实时绑定无丢失，不入 undo 栈
      return {
        ...mapScene(state, (s) => ({
          ...s,
          selectedId: null,
          annotations: s.annotations.map((a) => (a.collapsed ? a : { ...a, collapsed: true })),
        })),
        editingId: null,
        previewId: null,
      };
    }
    case 'DELETE_ANNOTATION':
      return removeAnnotation(state, action.id);
    case 'UNDO': {
      const popped = popUndo(state.history);
      if (!popped) return state;
      const next = removeAnnotation(state, popped.id);
      return { ...next, history: popped.history };
    }
    case 'SELECT':
      return mapScene(state, (s) => ({ ...s, selectedId: action.id }));
    case 'START_EDIT':
      return {
        ...mapScene(state, (s) => ({
          ...s,
          selectedId: action.id,
          annotations: s.annotations.map((a) =>
            a.id === action.id ? { ...a, collapsed: false } : a,
          ),
        })),
        editingId: action.id,
        previewId: null,
      };
    case 'FINISH_EDIT': {
      if (!state.editingId) return state;
      const editingId = state.editingId;
      return {
        ...mapScene(state, (s) => ({
          ...s,
          annotations: s.annotations.map((a) =>
            a.id === editingId ? { ...a, collapsed: true } : a,
          ),
        })),
        editingId: null,
      };
    }
    case 'SET_PREVIEW':
      return { ...state, previewId: action.id };
    case 'OPEN_EXPORT':
      return { ...state, exportOpen: true };
    case 'CLOSE_EXPORT':
      return { ...state, exportOpen: false, exporting: false };
    case 'OPEN_BOOK':
      return { ...state, bookOpen: true };
    case 'CLOSE_BOOK':
      return { ...state, bookOpen: false };
    case 'SET_EXPORT_FORMAT':
      return { ...state, exportOpts: { ...state.exportOpts, format: action.format } };
    case 'SET_EXPORT_SCALE':
      return { ...state, exportOpts: { ...state.exportOpts, scale: action.scale } };
    case 'TOGGLE_EXPORT_INCLUDE':
      return {
        ...state,
        exportOpts: {
          ...state.exportOpts,
          include: {
            ...state.exportOpts.include,
            [action.key]: !state.exportOpts.include[action.key],
          },
        },
      };
    case 'SET_EXPORTING':
      return { ...state, exporting: action.value };
    case 'SET_LAYOUT': {
      const layout: LayoutSettings = { ...state.layout, ...action.patch };
      return { ...state, layout: { ...layout, dpi: clampDpi(layout.dpi) } };
    }
    case 'SHOW_TOAST':
      return { ...state, toast: { kind: action.kind, text: action.text } };
    case 'HIDE_TOAST':
      return { ...state, toast: null };
    case 'SET_SUMMARY_OPEN':
      return { ...state, summaryOpen: action.open };
    case 'LOCATE': {
      // ID 关联 / 跨视图定位浮层（Phase 4 B）：标注不在当前视图 → 先切到其视图
      // （缩放平移随视图恢复），再由画布把锚点平移居中；seq 递增保证同 id 重复定位也生效
      const hit = findInView(state.views, action.id);
      if (!hit) return state;
      const switched =
        hit.view.id !== state.activeViewId
          ? {
              ...state,
              activeViewId: hit.view.id,
              scene: hit.view.scene,
              view: hit.view.viewport,
              editingId: null,
              previewId: null,
            }
          : state;
      return {
        ...mapScene(switched, (s) => ({ ...s, selectedId: action.id })),
        locate: { id: action.id, seq: (state.locate?.seq ?? 0) + 1 },
      };
    }
    case 'ADD_SWATCHES':
      return { ...state, userSwatches: [...state.userSwatches, ...action.swatches] };
    default:
      return state;
  }
}

const StateCtx = createContext<AppState | null>(null);
const DispatchCtx = createContext<Dispatch<Action> | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  // 用 createElement 保持本文件为 .ts（技术方案文件结构约定）
  return createElement(
    StateCtx.Provider,
    { value: state },
    createElement(DispatchCtx.Provider, { value: dispatch }, children),
  );
}

export function useAppState(): AppState {
  const v = useContext(StateCtx);
  if (!v) throw new Error('useAppState 必须在 StoreProvider 内使用');
  return v;
}

export function useAppDispatch(): Dispatch<Action> {
  const v = useContext(DispatchCtx);
  if (!v) throw new Error('useAppDispatch 必须在 StoreProvider 内使用');
  return v;
}
