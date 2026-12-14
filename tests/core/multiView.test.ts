import { describe, expect, it } from 'vitest';
import {
  anchorPercent,
  buildSummaryRowsFromViews,
  findInView,
  flattenAnnotations,
  formatLocateText,
  nextViewLabel,
} from '../../src/core/multiView';
import type { Annotation, Scene, ViewDoc } from '../../src/types/annotation';

/** 标注造数（与 summaryTable.test.ts 同口径） */
const ann = (over: Partial<Annotation> = {}): Annotation => ({
  id: over.id ?? 'a1',
  index: over.index ?? 1,
  anchor: { x: 560, y: 297.6 },
  color: { hex: '#131418', r: 19, g: 20, b: 24 },
  material: 'PC + ABS',
  process: '细砂咬花 VDI 18',
  note: '色差 ΔE≤1.0',
  cardPos: { x: 600, y: 200 },
  collapsed: true,
  ...over,
});

/** 视图造数：一视图一张产品图（1000×800 场景） */
const viewDoc = (id: string, label: string, annotations: Annotation[]): ViewDoc => ({
  id,
  label,
  scene: {
    width: 1000,
    height: 800,
    bitmap: {} as ImageBitmap,
    natural: { w: 1000, h: 800 },
    fitScale: 1,
    annotations,
    selectedId: null,
  },
  viewport: { zoom: 1, pan: { x: 0, y: 0 } },
});

describe('nextViewLabel（视图标记顺延 P1 / P2 …）', () => {
  it('空工程从 P1 开始', () => {
    expect(nextViewLabel([])).toBe('P1');
  });

  it('已有 P1 → P2；已有 P1/P2 → P3（取最大序号 +1）', () => {
    expect(nextViewLabel(['P1'])).toBe('P2');
    expect(nextViewLabel(['P1', 'P2'])).toBe('P3');
    expect(nextViewLabel(['P2', 'P1'])).toBe('P3');
  });

  it('非 P 序号标记不参与计数（P9 → P10）', () => {
    expect(nextViewLabel(['A', 'P9'])).toBe('P10');
  });
});

describe('flattenAnnotations（跨视图全部标注，按编号升序）', () => {
  it('P1 #1-#4、P2 #5-#6 平铺后全局按编号升序', () => {
    const views = [
      viewDoc('v1', 'P1', [
        ann({ id: 'a2', index: 2 }),
        ann({ id: 'a1', index: 1 }),
        ann({ id: 'a4', index: 4 }),
        ann({ id: 'a3', index: 3 }),
      ]),
      viewDoc('v2', 'P2', [ann({ id: 'b6', index: 6 }), ann({ id: 'b5', index: 5 })]),
    ];
    const flat = flattenAnnotations(views);
    expect(flat.map((a) => a.index)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('缺省视图标记按所属视图补齐，显式标记保留', () => {
    const views = [
      viewDoc('v1', 'P1', [ann({ id: 'a1', index: 1 })]),
      viewDoc('v2', 'P2', [ann({ id: 'b5', index: 5, view: 'P2' }), ann({ id: 'b6', index: 6, view: '侧视' })]),
    ];
    const flat = flattenAnnotations(views);
    expect(flat.find((a) => a.id === 'a1')?.view).toBe('P1');
    expect(flat.find((a) => a.id === 'b5')?.view).toBe('P2');
    expect(flat.find((a) => a.id === 'b6')?.view).toBe('侧视');
  });

  it('不修改输入（纯函数）', () => {
    const views = [viewDoc('v1', 'P1', [ann({ id: 'a1', index: 1 })])];
    const frozen = JSON.stringify(views);
    flattenAnnotations(views);
    expect(JSON.stringify(views)).toBe(frozen);
  });
});

describe('findInView（跨视图定位：id → 所属视图与标注）', () => {
  const views = [
    viewDoc('v1', 'P1', [ann({ id: 'a1', index: 1 })]),
    viewDoc('v2', 'P2', [ann({ id: 'b5', index: 5 })]),
  ];

  it('命中非当前视图的标注：返回所属视图', () => {
    const hit = findInView(views, 'b5');
    expect(hit?.view.id).toBe('v2');
    expect(hit?.view.label).toBe('P2');
    expect(hit?.annotation.index).toBe(5);
  });

  it('未命中返回 null', () => {
    expect(findInView(views, 'nope')).toBeNull();
  });
});

describe('anchorPercent / formatLocateText（跨视图定位浮层坐标口径）', () => {
  const scene: Scene = {
    width: 1000,
    height: 800,
    bitmap: {} as ImageBitmap,
    natural: { w: 1000, h: 800 },
    fitScale: 1,
    annotations: [],
    selectedId: null,
  };

  it('锚点在产品图上的百分比坐标（1 位小数，ref-14 X 56.0% · Y 37.2%）', () => {
    expect(anchorPercent(ann(), scene)).toEqual({ xPct: 56, yPct: 37.2 });
  });

  it('定位浮层文本 = #N · X% · Y%', () => {
    expect(formatLocateText(ann({ index: 7 }), scene)).toBe('#7 · X 56.0% · Y 37.2%');
  });

  it('退化（零尺寸场景）不产生 NaN', () => {
    const zero = { ...scene, width: 0, height: 0 };
    expect(anchorPercent(ann(), zero)).toEqual({ xPct: 0, yPct: 0 });
    expect(formatLocateText(ann(), zero)).toBe('#1 · X 0.0% · Y 0.0%');
  });
});

describe('buildSummaryRowsFromViews（跨视图汇总行：视图列＋定位坐标）', () => {
  it('行附所属视图标记与 X%/Y% 坐标（定位浮层提示用）', () => {
    const rows = buildSummaryRowsFromViews([
      viewDoc('v1', 'P1', [ann({ id: 'a1', index: 1 })]),
      viewDoc('v2', 'P2', [ann({ id: 'b5', index: 5 })]),
    ]);
    expect(rows.map((r) => r.index)).toEqual([1, 5]);
    expect(rows[0].view).toBe('P1');
    expect(rows[1].view).toBe('P2');
    expect(rows[0].xPct).toBe(56);
    expect(rows[0].yPct).toBe(37.2);
    expect(rows[1].xPct).toBe(56);
    expect(rows[1].yPct).toBe(37.2);
  });
});
