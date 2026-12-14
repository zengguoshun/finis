import { describe, expect, it } from 'vitest';
import { initialState, reducer, type Action, type AppState } from '../../src/state/store';
import type { Annotation, Scene } from '../../src/types/annotation';

/** 场景造数：一视图一张产品图（1000×800） */
const scene = (over: Partial<Scene> = {}): Scene => ({
  width: 1000,
  height: 800,
  bitmap: {} as ImageBitmap,
  natural: { w: 1000, h: 800 },
  fitScale: 1,
  annotations: [],
  selectedId: null,
  ...over,
});

const ann = (over: Partial<Annotation> = {}): Annotation => ({
  id: over.id ?? 'a1',
  index: over.index ?? 1,
  anchor: { x: 100, y: 100 },
  color: { hex: '#131418', r: 19, g: 20, b: 24 },
  material: '',
  process: '',
  note: '',
  cardPos: { x: 200, y: 80 },
  collapsed: true,
  ...over,
});

/** 顺序执行（编号顺延规则的验收口径造数） */
const run = (state: AppState, ...actions: Action[]): AppState =>
  actions.reduce((s, a) => reducer(s, a), state);

/** 新建工程（P1）＋ n 个打点（编号 1..n，模拟画布 createAt 用 nextIndex 建标） */
const withP1 = (count: number): AppState => {
  let s = run(initialState, {
    type: 'IMPORT_SUCCESS',
    scene: scene(),
    basename: '产品图',
    viewId: 'v1',
  });
  for (let i = 1; i <= count; i++) {
    s = run(s, { type: 'CREATE_ANNOTATION', annotation: ann({ id: `a${i}`, index: s.nextIndex }) });
  }
  return s;
};

describe('跨视图编号顺延（Phase 4 B 验收：P1 #1-#4、P2 首标 #5）', () => {
  it('P1 打到 #4，添加视图 P2 后首标 #5（编号全局连续）', () => {
    let s = withP1(4);
    expect(s.scene?.annotations.map((a) => a.index)).toEqual([1, 2, 3, 4]);
    expect(s.nextIndex).toBe(5);

    s = run(s, { type: 'ADD_VIEW', viewId: 'v2', scene: scene() });
    expect(s.views.map((v) => v.label)).toEqual(['P1', 'P2']);
    // 添加视图不重置编号（顺延核心规则）
    expect(s.nextIndex).toBe(5);

    s = run(s, { type: 'CREATE_ANNOTATION', annotation: ann({ id: 'b5', index: s.nextIndex }) });
    expect(s.nextIndex).toBe(6);
    expect(s.views[1].scene.annotations.map((a) => a.index)).toEqual([5]);
  });

  it('P2 打点后回到 P1 继续打点：编号仍全局顺延（P1 → #6）', () => {
    let s = withP1(4);
    s = run(s, { type: 'ADD_VIEW', viewId: 'v2', scene: scene() });
    s = run(s, { type: 'CREATE_ANNOTATION', annotation: ann({ id: 'b5', index: s.nextIndex }) });
    s = run(s, { type: 'SWITCH_VIEW', viewId: 'v1' });
    s = run(s, { type: 'CREATE_ANNOTATION', annotation: ann({ id: 'a6', index: s.nextIndex }) });
    expect(s.views[0].scene.annotations.map((a) => a.index)).toEqual([1, 2, 3, 4, 6]);
    expect(s.nextIndex).toBe(7);
  });

  it('删除不重排：删 #3 后新建仍是 #6（占号不回收）', () => {
    let s = withP1(4);
    s = run(s, { type: 'ADD_VIEW', viewId: 'v2', scene: scene() });
    s = run(s, { type: 'CREATE_ANNOTATION', annotation: ann({ id: 'b5', index: s.nextIndex }) });
    s = run(s, { type: 'DELETE_ANNOTATION', id: 'a3' });
    expect(s.views[0].scene.annotations.map((a) => a.index)).toEqual([1, 2, 4]);
    s = run(s, { type: 'CREATE_ANNOTATION', annotation: ann({ id: 'b6', index: s.nextIndex }) });
    expect(s.views[1].scene.annotations.map((a) => a.index)).toEqual([5, 6]);
  });

  it('批量建标同样顺延（CLOWN 自动建标跨视图连续）', () => {
    let s = withP1(4);
    s = run(s, { type: 'ADD_VIEW', viewId: 'v2', scene: scene() });
    s = run(s, {
      type: 'BULK_CREATE_ANNOTATIONS',
      annotations: [ann({ id: 'b5', index: 5 }), ann({ id: 'b6', index: 6 })],
    });
    expect(s.nextIndex).toBe(7);
    expect(s.views[1].scene.annotations.map((a) => a.index)).toEqual([5, 6]);
  });

  it('新建标注自动打所属视图标记（P2 首标 view = P2，显式标记保留）', () => {
    let s = withP1(1);
    s = run(s, { type: 'ADD_VIEW', viewId: 'v2', scene: scene() });
    s = run(s, { type: 'CREATE_ANNOTATION', annotation: ann({ id: 'b5', index: 5 }) });
    s = run(s, {
      type: 'CREATE_ANNOTATION',
      annotation: ann({ id: 'b6', index: 6, view: '侧视' }),
    });
    expect(s.views[1].scene.annotations.map((a) => a.view)).toEqual(['P2', '侧视']);
  });

  it('导入产品图 = 新建工程：回到 P1 单视图、编号从 #1 重开', () => {
    let s = withP1(4);
    s = run(s, { type: 'ADD_VIEW', viewId: 'v2', scene: scene() });
    s = run(s, {
      type: 'IMPORT_SUCCESS',
      scene: scene(),
      basename: '新图',
      viewId: 'v3',
    });
    expect(s.views).toHaveLength(1);
    expect(s.views[0].label).toBe('P1');
    expect(s.nextIndex).toBe(1);
  });
});

describe('视图切换不丢标注（Phase 4 B 验收）', () => {
  it('切换视图来回：各视图标注与缩放平移各自保留', () => {
    let s = withP1(2);
    s = run(s, { type: 'ADD_VIEW', viewId: 'v2', scene: scene() });
    s = run(s, { type: 'CREATE_ANNOTATION', annotation: ann({ id: 'b5', index: 5 }) });
    // P2 上放大到 200%
    s = run(s, { type: 'SET_VIEW', view: { zoom: 2, pan: { x: -10, y: -20 } } });

    s = run(s, { type: 'SWITCH_VIEW', viewId: 'v1' });
    expect(s.scene).toBe(s.views[0].scene);
    expect(s.scene?.annotations.map((a) => a.index)).toEqual([1, 2]);
    expect(s.view.zoom).toBe(1); // P1 自己的视图变换

    s = run(s, { type: 'SWITCH_VIEW', viewId: 'v2' });
    expect(s.scene?.annotations.map((a) => a.index)).toEqual([5]);
    expect(s.view).toEqual({ zoom: 2, pan: { x: -10, y: -20 } }); // P2 缩放平移恢复
  });

  it('切换视图清空编辑 / 预览态（不跨视图悬挂）', () => {
    let s = withP1(1);
    expect(s.editingId).toBe('a1');
    s = run(s, { type: 'ADD_VIEW', viewId: 'v2', scene: scene() });
    expect(s.editingId).toBeNull();
    expect(s.previewId).toBeNull();
  });

  it('删除标注跨视图生效（汇总表删除非当前视图的行）', () => {
    let s = withP1(2);
    s = run(s, { type: 'ADD_VIEW', viewId: 'v2', scene: scene() });
    s = run(s, { type: 'CREATE_ANNOTATION', annotation: ann({ id: 'b5', index: 5 }) });
    s = run(s, { type: 'SWITCH_VIEW', viewId: 'v1' });
    s = run(s, { type: 'DELETE_ANNOTATION', id: 'b5' });
    expect(s.views[1].scene.annotations).toHaveLength(0);
    expect(s.views[0].scene.annotations).toHaveLength(2);
  });

  it('属性编辑跨视图生效（属性弹窗编辑非当前视图的行）', () => {
    let s = withP1(1);
    s = run(s, { type: 'ADD_VIEW', viewId: 'v2', scene: scene() });
    s = run(s, { type: 'CREATE_ANNOTATION', annotation: ann({ id: 'b5', index: 5 }) });
    s = run(s, { type: 'SWITCH_VIEW', viewId: 'v1' });
    s = run(s, { type: 'UPDATE_ANNOTATION', id: 'b5', patch: { material: 'ABS 一体成型' } });
    expect(s.views[1].scene.annotations[0].material).toBe('ABS 一体成型');
  });
});

describe('跨视图定位（Phase 4 B 验收：定位浮层跳转正确）', () => {
  it('定位非当前视图的标注：先切到其视图，再选中并请求锚点居中', () => {
    let s = withP1(2);
    s = run(s, { type: 'ADD_VIEW', viewId: 'v2', scene: scene() });
    s = run(s, { type: 'CREATE_ANNOTATION', annotation: ann({ id: 'b5', index: 5 }) });
    s = run(s, { type: 'SWITCH_VIEW', viewId: 'v1' });

    s = run(s, { type: 'LOCATE', id: 'b5' });
    expect(s.activeViewId).toBe('v2');
    expect(s.scene).toBe(s.views[1].scene);
    expect(s.scene?.selectedId).toBe('b5');
    expect(s.locate).toEqual({ id: 'b5', seq: 1 });
  });

  it('定位当前视图的标注：不切视图，同 id 重复定位 seq 递增仍生效', () => {
    let s = withP1(1);
    s = run(s, { type: 'LOCATE', id: 'a1' });
    expect(s.activeViewId).toBe('v1');
    expect(s.locate?.seq).toBe(1);
    s = run(s, { type: 'LOCATE', id: 'a1' });
    expect(s.locate?.seq).toBe(2);
  });

  it('定位不存在的标注：状态不变', () => {
    const s = withP1(1);
    const next = run(s, { type: 'LOCATE', id: 'nope' });
    expect(next).toBe(s);
  });
});

describe('版式画布设置（Phase 4 D）', () => {
  it('SET_LAYOUT 改比例/方向/DPI，DPI 钳制 72–600', () => {
    let s = initialState;
    expect(s.layout).toEqual({ preset: 'adaptive', orientation: 'portrait', dpi: 300 });
    s = run(s, { type: 'SET_LAYOUT', patch: { preset: 'a4', orientation: 'landscape' } });
    expect(s.layout).toEqual({ preset: 'a4', orientation: 'landscape', dpi: 300 });
    s = run(s, { type: 'SET_LAYOUT', patch: { dpi: 9999 } });
    expect(s.layout.dpi).toBe(600);
    s = run(s, { type: 'SET_LAYOUT', patch: { dpi: 71 } });
    expect(s.layout.dpi).toBe(72);
  });
});

describe('一键全展开/全收起（ZWORK-29 · EXPAND_ALL / COLLAPSE_ALL）', () => {
  /** 模拟画布 createAt（CanvasStage.tsx）：新卡 collapsed: false 进编辑，CREATE_ANNOTATION 收起上一张编辑卡 */
  const withCards = (count: number): AppState => {
    let s = run(initialState, {
      type: 'IMPORT_SUCCESS',
      scene: scene(),
      basename: '产品图',
      viewId: 'v1',
    });
    for (let i = 1; i <= count; i++) {
      s = run(s, {
        type: 'CREATE_ANNOTATION',
        annotation: ann({ id: `a${i}`, index: s.nextIndex, collapsed: false }),
      });
    }
    return s;
  };

  it('EXPAND_ALL：全部展开，editingId 不变（编辑中的卡保持编辑态）', () => {
    let s = withCards(3);
    // 天然态：新打点收起上一张 → [收起, 收起, 编辑中]
    expect(s.scene?.annotations.map((a) => a.collapsed)).toEqual([true, true, false]);
    expect(s.editingId).toBe('a3');

    s = run(s, { type: 'EXPAND_ALL' });
    expect(s.scene?.annotations.map((a) => a.collapsed)).toEqual([false, false, false]);
    expect(s.editingId).toBe('a3');
  });

  it('EXPAND_ALL 幂等：无收起卡时原 state 引用返回', () => {
    let s = withCards(3);
    s = run(s, { type: 'EXPAND_ALL' });
    const again = run(s, { type: 'EXPAND_ALL' });
    expect(again).toBe(s);
  });

  it('COLLAPSE_ALL：全部收起，清 editingId / selectedId', () => {
    let s = withCards(3);
    s = run(s, { type: 'EXPAND_ALL' }, { type: 'SELECT', id: 'a2' });
    expect(s.scene?.selectedId).toBe('a2');

    s = run(s, { type: 'COLLAPSE_ALL' });
    expect(s.scene?.annotations.map((a) => a.collapsed)).toEqual([true, true, true]);
    expect(s.editingId).toBeNull();
    expect(s.scene?.selectedId).toBeNull();
  });

  it('全展开后新打点：仅原编辑中卡被收起，其余保持展开（既有交互不动）', () => {
    let s = withCards(3);
    s = run(s, { type: 'EXPAND_ALL' });
    s = run(s, {
      type: 'CREATE_ANNOTATION',
      annotation: ann({ id: 'a4', index: s.nextIndex, collapsed: false }),
    });
    expect(s.scene?.annotations.map((a) => a.collapsed)).toEqual([false, false, true, false]);
    expect(s.editingId).toBe('a4');
  });

  it('全展开后 START_EDIT→FINISH_EDIT：只收起编辑卡，其余保持展开', () => {
    let s = withCards(3);
    s = run(s, { type: 'EXPAND_ALL' });
    s = run(s, { type: 'START_EDIT', id: 'a1' });
    expect(s.editingId).toBe('a1');

    s = run(s, { type: 'FINISH_EDIT' });
    expect(s.scene?.annotations.map((a) => a.collapsed)).toEqual([true, false, false]);
    expect(s.editingId).toBeNull();
  });

  it('全收起后 START_EDIT：目标卡展开进编辑', () => {
    let s = withCards(3);
    s = run(s, { type: 'COLLAPSE_ALL' });
    s = run(s, { type: 'START_EDIT', id: 'a2' });
    expect(s.scene?.annotations.map((a) => a.collapsed)).toEqual([true, false, true]);
    expect(s.editingId).toBe('a2');
  });

  it('展开态是视图状态：EXPAND_ALL/COLLAPSE_ALL 不入 undo 栈、不改 nextIndex', () => {
    let s = withCards(3);
    const { history, nextIndex } = s;

    s = run(s, { type: 'EXPAND_ALL' });
    expect(s.history).toBe(history);
    expect(s.nextIndex).toBe(nextIndex);

    s = run(s, { type: 'COLLAPSE_ALL' });
    expect(s.history).toBe(history);
    expect(s.nextIndex).toBe(nextIndex);
  });
});
