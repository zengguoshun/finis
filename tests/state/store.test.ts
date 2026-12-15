import { describe, expect, it } from 'vitest';
import {
  applyExpand,
  initialState,
  reducer,
  type Action,
  type AppState,
} from '../../src/state/store';
import type { Annotation, Scene } from '../../src/types/annotation';
import { imageRectOf } from '../../src/core/geometry';
import { CARD_EDGE_MARGIN, CARD_W } from '../../src/core/constants';
import { columnRects } from '../../src/core/autoLayout';
import { placeCardInColumn, visibleFootprint } from '../../src/core/layout';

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

describe('ZWORK-34 · applyExpand 画布按需扩展＋整体平移（纯函数、幂等）', () => {
  const withAnns: Scene = {
    ...scene({ imageRect: { x: 360, y: 0, w: 1000, h: 800 } }),
    annotations: [
      ann({ id: 'a1', index: 1, anchor: { x: 400, y: 100 }, cardPos: { x: 24, y: 200 } }),
      ann({ id: 'a2', index: 2, anchor: { x: 800, y: 300 }, cardPos: { x: 1400, y: 200 } }),
    ],
  };

  it('left 整体平移（anchor / cardPos / imageRect.x 同步），width/height 扩展', () => {
    const next = applyExpand(withAnns, { left: 360, right: 120, bottom: 80 });
    expect(next.width).toBe(1000 + 360 + 120);
    expect(next.height).toBe(800 + 80);
    expect(next.imageRect).toEqual({ x: 720, y: 0, w: 1000, h: 800 });
    expect(next.annotations.map((a) => a.anchor.x)).toEqual([760, 1160]);
    expect(next.annotations.map((a) => a.cardPos.x)).toEqual([384, 1760]);
    // y 不动（相对布局不变）
    expect(next.annotations.map((a) => a.anchor.y)).toEqual([100, 300]);
  });

  it('expand 全 0 原引用返回；二次执行结果不变（幂等基准）', () => {
    expect(applyExpand(withAnns, { left: 0, right: 0, bottom: 0 })).toBe(withAnns);
    const once = applyExpand(withAnns, { left: 360, right: 120, bottom: 80 });
    expect(applyExpand(once, { left: 0, right: 0, bottom: 0 })).toBe(once);
  });
});

describe('ZWORK-34 ③④ · AUTO_LAYOUT 避让产品图 / 打点即入列（reducer 接 planLayout ＋ applyExpand）', () => {
  /** 满幅产品图场景（导入即此值）：列排图两侧 → 首次整理 / 打点即扩画布 */
  const full = (): Scene => scene({ imageRect: { x: 0, y: 0, w: 1000, h: 800 } });
  const EXPAND_EACH = CARD_EDGE_MARGIN + CARD_W + 16;

  it('AUTO_LAYOUT：卡片列排产品图两侧（卡体×产品图零重叠），画布按需扩展、整体平移', () => {
    let s = run(initialState, { type: 'IMPORT_SUCCESS', scene: full(), basename: '产品图', viewId: 'v1' });
    s = run(s, {
      type: 'CREATE_ANNOTATION',
      annotation: ann({ id: 'a1', index: 1, anchor: { x: 200, y: 300 }, cardPos: { x: 220, y: 280 } }),
    });
    s = run(s, {
      type: 'CREATE_ANNOTATION',
      annotation: ann({ id: 'a2', index: 2, anchor: { x: 800, y: 300 }, cardPos: { x: 820, y: 280 } }),
    });
    const before = s.scene!;
    s = run(s, { type: 'AUTO_LAYOUT' });
    const sc = s.scene!;
    const img = imageRectOf(sc);
    expect(sc.width).toBe(before.width + 2 * EXPAND_EACH);
    expect(img.x).toBe(EXPAND_EACH);
    const { leftX, rightX } = columnRects(img, 'dual');
    for (const a of sc.annotations) {
      expect(a.cardPos.x === leftX || a.cardPos.x === rightX).toBe(true);
      expect(a.cardPos.x + CARD_W <= img.x || a.cardPos.x >= img.x + img.w).toBe(true);
    }
    // 幂等：再跑一次场景尺寸与卡位不变
    const again = run(s, { type: 'AUTO_LAYOUT' });
    expect(again.scene?.width).toBe(sc.width);
    expect(again.scene?.height).toBe(sc.height);
    expect(again.scene?.annotations.map((a) => a.cardPos)).toEqual(sc.annotations.map((a) => a.cardPos));
  });

  it('CREATE_ANNOTATION 带 expand：打点即入列，扩展后锚点 / 卡位整体平移到位', () => {
    let s = run(initialState, { type: 'IMPORT_SUCCESS', scene: full(), basename: '产品图', viewId: 'v1' });
    const anchor = { x: 200, y: 300 };
    // 与 CanvasStage.createAt 同口径：placeCardInColumn 扩展前坐标 + expand
    const { rect, expand } = placeCardInColumn(
      anchor,
      imageRectOf(s.scene!),
      { w: s.scene!.width, h: s.scene!.height },
      [],
      'dual',
    );
    s = run(s, {
      type: 'CREATE_ANNOTATION',
      annotation: ann({ id: 'a1', index: 1, anchor, cardPos: { x: rect.x, y: rect.y } }),
      expand,
    });
    const sc = s.scene!;
    const img = imageRectOf(sc);
    expect(sc.width).toBe(1000 + 2 * EXPAND_EACH);
    expect(sc.annotations[0].anchor.x).toBe(anchor.x + expand.left);
    expect(sc.annotations[0].cardPos.x).toBe(rect.x + expand.left);
    expect(sc.annotations[0].cardPos.x + CARD_W <= img.x || sc.annotations[0].cardPos.x >= img.x + img.w).toBe(true);
  });

  it('打点只增不重排：手动拖过的卡保持手动位（手动优先）', () => {
    let s = run(initialState, { type: 'IMPORT_SUCCESS', scene: full(), basename: '产品图', viewId: 'v1' });
    const a1anchor = { x: 200, y: 300 };
    const r1 = placeCardInColumn(a1anchor, imageRectOf(s.scene!), { w: s.scene!.width, h: s.scene!.height }, [], 'dual');
    s = run(s, {
      type: 'CREATE_ANNOTATION',
      annotation: ann({ id: 'a1', index: 1, anchor: a1anchor, cardPos: { x: r1.rect.x, y: r1.rect.y } }),
      expand: r1.expand,
    });
    // 手动拖卡到任意位置
    const manual = { x: 500, y: 120 };
    s = run(s, { type: 'MOVE_CARD', id: 'a1', pos: manual });

    // 打第二点：只增不重排（a1 手动位不动，a2 照常落列）
    const sc = s.scene!;
    const a2anchor = { x: 300, y: 500 };
    const r2 = placeCardInColumn(
      a2anchor,
      imageRectOf(sc),
      { w: sc.width, h: sc.height },
      sc.annotations.map((a) => visibleFootprint(a)),
      'dual',
    );
    s = run(s, {
      type: 'CREATE_ANNOTATION',
      annotation: ann({ id: 'a2', index: s.nextIndex, anchor: a2anchor, cardPos: { x: r2.rect.x, y: r2.rect.y } }),
      expand: r2.expand,
    });
    expect(s.scene?.annotations[0].cardPos).toEqual(manual);
    expect(s.scene?.annotations[1].cardPos).toEqual({ x: r2.rect.x + r2.expand.left, y: r2.rect.y });
  });
});
