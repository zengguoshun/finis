import { describe, expect, it } from 'vitest';
import { initialState, reducer, type AppState } from '../../src/state/store';
import type { ComboDraft } from '../../src/core/comboLibrary';

const draft: ComboDraft = {
  colorName: '苔藇绿',
  colorCode: 'RAL 6011',
  material: '铝合金 ADC12',
  process: '阳极氧化',
  hex: '#8A9A5B',
};

describe('组合记录层入 store（ZWORK-46：SAVE_COMBO / USE_COMBO）', () => {
  it('SAVE_COMBO：存为常用回写组合库（未命中新增 usage 1）', () => {
    const s = reducer(initialState, { type: 'SAVE_COMBO', draft });
    expect(s.combos).toHaveLength(1);
    expect(s.combos[0]).toMatchObject({
      colorName: '苔藇绿',
      colorCode: 'RAL 6011',
      material: '铝合金 ADC12',
      process: '阳极氧化',
      usage: 1,
    });
  });

  it('SAVE_COMBO 命中同四元组 → 使用频次 +1（不重复建记录）', () => {
    let s: AppState = reducer(initialState, { type: 'SAVE_COMBO', draft });
    s = reducer(s, { type: 'SAVE_COMBO', draft });
    expect(s.combos).toHaveLength(1);
    expect(s.combos[0].usage).toBe(2);
  });

  it('同色名不同 M/F 并存独立组合（验收 4）', () => {
    let s: AppState = reducer(initialState, { type: 'SAVE_COMBO', draft });
    s = reducer(s, {
      type: 'SAVE_COMBO',
      draft: { ...draft, material: '不锈钢 304', process: '喷砂' },
    });
    expect(s.combos).toHaveLength(2);
  });

  it('USE_COMBO：应用整组带入 usage +1；未命中 id 不动', () => {
    let s: AppState = reducer(initialState, { type: 'SAVE_COMBO', draft });
    s = reducer(s, { type: 'USE_COMBO', id: s.combos[0].id });
    expect(s.combos[0].usage).toBe(2);
    s = reducer(s, { type: 'USE_COMBO', id: 'nope' });
    expect(s.combos[0].usage).toBe(2);
  });
});
