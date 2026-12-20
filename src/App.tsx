import { useCallback, useEffect } from 'react';
import Toolbar from './components/Toolbar';
import CanvasStage from './components/CanvasStage';
import ExportDialog from './components/ExportDialog';
import BookDialog from './components/BookDialog';
import Toast from './components/Toast';
import FloatingPanel from './components/FloatingPanel';
import ColorLibraryPanel from './components/ColorLibraryPanel';
import SummaryTablePanel from './components/SummaryTablePanel';
import { useAppDispatch, useAppState } from './state/store';
import { persistCombos } from './core/comboLibrary';
import { loadImageFile, validateFile } from './utils/file';
import { buildClownAnnotations, segmentClown } from './core/clown';
import { autoLayout } from './core/autoLayout';
import { imageRectOf } from './core/geometry';
import { isTypingTarget, isUndoHotkey } from './core/hotkeys';
import { nextViewLabel } from './core/multiView';
import { TOOLBAR_H } from './core/constants';
import type { Scene } from './types/annotation';

export default function App() {
  const state = useAppState();
  const dispatch = useAppDispatch();

  const handleFile = useCallback(
    async (file: File) => {
      const v = validateFile(file);
      if (!v.ok) {
        dispatch({ type: 'IMPORT_ERROR', message: v.message });
        return;
      }
      dispatch({ type: 'IMPORT_START' });
      try {
        const img = await loadImageFile(file, (percent) =>
          dispatch({ type: 'IMPORT_PROGRESS', percent }),
        );
        // 导入时「适应窗口」：场景尺寸一次性固定（不放大超过 100%）
        const availW = window.innerWidth;
        const availH = window.innerHeight - TOOLBAR_H;
        const fitScale = Math.min(availW / img.natural.w, availH / img.natural.h, 1);
        const scene: Scene = {
          width: img.natural.w * fitScale,
          height: img.natural.h * fitScale,
          bitmap: img.bitmap,
          natural: img.natural,
          fitScale,
          sampleData: img.sampleData,
          annotations: [],
          selectedId: null,
        };
        dispatch({
          type: 'IMPORT_SUCCESS',
          scene,
          basename: img.basename,
          viewId: crypto.randomUUID(),
        });
      } catch (e) {
        dispatch({
          type: 'IMPORT_ERROR',
          message: e instanceof Error ? e.message : '导入失败，请重试',
        });
      }
    },
    [dispatch],
  );

  /**
   * 添加视图（Phase 4 B · ZWORK-23）：每视图一张产品图（P2 / P3 …），
   * 新建标注编号跨视图顺延（P1 到 #4，P2 首标 #5）；已有视图的标注不受影响。
   */
  const handleAddViewFile = useCallback(
    async (file: File) => {
      const v = validateFile(file);
      if (!v.ok) {
        dispatch({ type: 'IMPORT_ERROR', message: v.message });
        return;
      }
      dispatch({ type: 'IMPORT_START' });
      try {
        const img = await loadImageFile(file, (percent) =>
          dispatch({ type: 'IMPORT_PROGRESS', percent }),
        );
        const availW = window.innerWidth;
        const availH = window.innerHeight - TOOLBAR_H;
        const fitScale = Math.min(availW / img.natural.w, availH / img.natural.h, 1);
        const scene: Scene = {
          width: img.natural.w * fitScale,
          height: img.natural.h * fitScale,
          bitmap: img.bitmap,
          natural: img.natural,
          fitScale,
          sampleData: img.sampleData,
          annotations: [],
          selectedId: null,
        };
        const label = nextViewLabel(state.views.map((x) => x.label));
        dispatch({ type: 'ADD_VIEW', viewId: crypto.randomUUID(), scene });
        dispatch({
          type: 'SHOW_TOAST',
          kind: 'ok',
          text: `已添加视图 ${label} · 新标注编号顺延 #${state.nextIndex}`,
        });
      } catch (e) {
        dispatch({
          type: 'IMPORT_ERROR',
          message: e instanceof Error ? e.message : '添加视图失败，请重试',
        });
      }
    },
    [dispatch, state.views, state.nextIndex],
  );

  /**
   * CLOWN 自动建标（Phase 2 D）：导入 KeyShot/Blender CLOWN 通道图，按色块自动生成标注。
   * - 无产品图：CLOWN 图直接作为画布图导入，自动建标后按左右双列排版；
   * - 已有产品图：CLOWN 图需与其同尺寸，锚点按同位映射落位，卡片级联避让；
   * 每色块一锚点＋标注卡，锚点取色块中心色值并默认锁定（选中后点锁标可解锁微调）。
   */
  const handleClownFile = useCallback(
    async (file: File) => {
      const v = validateFile(file);
      if (!v.ok) {
        dispatch({ type: 'IMPORT_ERROR', message: v.message });
        return;
      }
      dispatch({ type: 'IMPORT_START' });
      try {
        const img = await loadImageFile(file, (percent) =>
          dispatch({ type: 'IMPORT_PROGRESS', percent }),
        );
        const scene = state.scene;
        if (
          scene &&
          (img.natural.w !== scene.natural.w || img.natural.h !== scene.natural.h)
        ) {
          dispatch({
            type: 'IMPORT_ERROR',
            message: `CLOWN 图尺寸 ${img.natural.w}×${img.natural.h} 与产品图 ${scene.natural.w}×${scene.natural.h} 不一致，无法对应建标`,
          });
          return;
        }
        const regions = segmentClown(img.sampleData);
        if (regions.length === 0) {
          dispatch({
            type: 'IMPORT_ERROR',
            message: '未识别到有效色块，请检查 CLOWN 通道图',
          });
          return;
        }
        if (scene) {
          const annotations = buildClownAnnotations(img.sampleData, regions, {
            fitScale: scene.fitScale,
            // 产品图原点（ZWORK-34）：扩画布后锚点仍映射到产品图同位点
            origin: { x: imageRectOf(scene).x, y: imageRectOf(scene).y },
            bounds: { w: scene.width, h: scene.height },
            nextIndex: state.nextIndex,
          });
          dispatch({ type: 'BULK_CREATE_ANNOTATIONS', annotations });
        } else {
          const availW = window.innerWidth;
          const availH = window.innerHeight - TOOLBAR_H;
          const fitScale = Math.min(availW / img.natural.w, availH / img.natural.h, 1);
          const bounds = { w: img.natural.w * fitScale, h: img.natural.h * fitScale };
          const annotations = buildClownAnnotations(img.sampleData, regions, {
            fitScale,
            bounds,
            place: (items, b) => autoLayout(items, b, 'dual'),
          });
          const clownScene: Scene = {
            width: bounds.w,
            height: bounds.h,
            bitmap: img.bitmap,
            natural: img.natural,
            fitScale,
            sampleData: img.sampleData,
            annotations: [],
            selectedId: null,
          };
          dispatch({
            type: 'IMPORT_SUCCESS',
            scene: clownScene,
            basename: img.basename,
            viewId: crypto.randomUUID(),
          });
          dispatch({ type: 'BULK_CREATE_ANNOTATIONS', annotations, layoutMode: 'dual' });
        }
        dispatch({
          type: 'SHOW_TOAST',
          kind: 'ok',
          text: `已自动生成 ${regions.length} 个标注 · 锚点已锁定（选中锚点点锁标可解锁微调）`,
        });
      } catch (e) {
        dispatch({
          type: 'IMPORT_ERROR',
          message: e instanceof Error ? e.message : 'CLOWN 导入失败，请重试',
        });
      }
    },
    [dispatch, state.scene, state.nextIndex],
  );

  // 组合库回写 localStorage（ZWORK-46）：组合随编辑即时落盘，刷新/重开不丢「存为常用」
  useEffect(() => {
    persistCombos(state.combos);
  }, [state.combos]);

  // e2e 自测只读钩子（不参与业务逻辑）：npm run selftest:clown 读取建标结果
  useEffect(() => {
    (window as unknown as { __CMF_TEST__?: unknown }).__CMF_TEST__ = {
      snapshot: () => ({
        count: state.scene?.annotations.length ?? 0,
        fitScale: state.scene?.fitScale ?? 0,
        // 工作画布与产品图矩形（ZWORK-34 自测断言：卡体×产品图零交 / 列位 / 扩展量）
        scene: state.scene
          ? {
              width: state.scene.width,
              height: state.scene.height,
              imageRect: imageRectOf(state.scene),
            }
          : null,
        selectedId: state.scene?.selectedId ?? null,
        editingId: state.editingId,
        view: { zoom: state.view.zoom, pan: { ...state.view.pan } },
        // 多视图（Phase 4 B）：当前视图标记 / 全局下一编号 / 各视图编号分布
        viewLabel: state.views.find((v) => v.id === state.activeViewId)?.label ?? null,
        nextIndex: state.nextIndex,
        views: state.views.map((v) => ({
          id: v.id,
          label: v.label,
          count: v.scene.annotations.length,
          indexes: v.scene.annotations.map((a) => a.index),
        })),
        annotations: (state.scene?.annotations ?? []).map((a) => ({
          id: a.id,
          index: a.index,
          anchor: { x: a.anchor.x, y: a.anchor.y },
          cardPos: { x: a.cardPos.x, y: a.cardPos.y },
          hex: a.color.hex,
          partName: a.partName ?? '',
          colorName: a.colorName ?? null,
          colorCode: a.colorCode ?? null,
          material: a.material,
          process: a.process,
          view: a.view ?? null,
          anchorLocked: a.anchorLocked === true,
        })),
      }),
    };
  });

  // 快捷键：Esc / Delete / Ctrl+Z / Enter
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      // P3「输入焦点内 Ctrl+Z 让位」：焦点在 input/textarea/contenteditable 时
      // App 级快捷键一律让位（Ctrl/Cmd+Z、Ctrl+Shift+Z 走输入框原生撤销栈）
      const inInput = isTypingTarget(target);

      if (state.exportOpen || state.bookOpen) {
        if (e.key === 'Escape') {
          if (state.exportOpen) dispatch({ type: 'CLOSE_EXPORT' });
          else dispatch({ type: 'CLOSE_BOOK' });
        }
        return;
      }
      if (e.key === 'Escape') {
        if (state.editingId) dispatch({ type: 'FINISH_EDIT' });
        else if (state.tool !== 'select') dispatch({ type: 'SET_TOOL', tool: 'select' });
        return;
      }
      if (inInput) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const id = state.editingId ?? state.scene?.selectedId;
        if (id) dispatch({ type: 'DELETE_ANNOTATION', id });
        return;
      }
      if (isUndoHotkey(e)) {
        // Ctrl+Shift+Z（重做组合键）不触发撤销（P3 解耦，重做键位留给重做）
        e.preventDefault();
        dispatch({ type: 'UNDO' });
        return;
      }
      if (e.key === 'Enter' && state.editingId) {
        dispatch({ type: 'FINISH_EDIT' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, dispatch]);

  return (
    <div className="app">
      <Toolbar
        onImportFile={handleFile}
        onClownFile={handleClownFile}
        onExportClick={() => {
          if (state.scene) dispatch({ type: 'OPEN_EXPORT' });
          else dispatch({ type: 'SHOW_TOAST', kind: 'err', text: '请先导入产品图' });
        }}
      />
      {/* 工作区：画布舞台 ＋ CMF 规格汇总表（Phase 4 A，可开合；拍板④保留右停靠）。
          右停靠面板组已下线（ZWORK-42）：颜色库浮层化（工具栏开关，缺省贴右上、可拖动、
          单浮层互斥），画布全宽；浮层挂 .app 根（fixed 定位不受 .stage overflow 裁剪） */}
      <div className="work">
        <CanvasStage
          onImportFile={handleFile}
          onAddViewFile={handleAddViewFile}
        />
        {state.scene && state.summaryOpen && <SummaryTablePanel />}
      </div>
      {state.scene && state.floatPanel === 'colorLib' && (
        <FloatingPanel
          title="颜色库"
          onClose={() => dispatch({ type: 'CLOSE_FLOAT_PANEL' })}
        >
          <ColorLibraryPanel embedded />
        </FloatingPanel>
      )}
      {state.exportOpen && <ExportDialog />}
      {state.bookOpen && <BookDialog />}
      <Toast />
    </div>
  );
}
