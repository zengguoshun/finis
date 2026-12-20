import { describe, expect, it } from 'vitest';
import {
  comboColorNames,
  comboComplete,
  comboKey,
  combosForName,
  findCombo,
  findComboByMF,
  isComboCandidate,
  loadCombos,
  makeCombo,
  persistCombos,
  saveCombo,
  useCombo,
  type ComboRecord,
  type ComboStorage,
} from '../../src/core/comboLibrary';

const draft = (over: Partial<{ colorName: string; colorCode: string; material: string; process: string; hex: string }> = {}) => ({
  colorName: '苔藇绿',
  colorCode: 'RAL 6011',
  material: '铝合金 ADC12',
  process: '阳极氧化',
  hex: '#8A9A5B',
  ...over,
});

/** 内存 Storage（持久化往返测试注入） */
function memStorage(init?: string): ComboStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  if (init !== undefined) data.set('finis.cmf-combos.v1', init);
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
}

describe('组合四元组键（色名×色号×M×F；同键同组合，异键并存）', () => {
  it('归一化：空白合并、大小写不敏感（RAL 6011 / ral  6011 同键）', () => {
    expect(comboKey(draft())).toBe(comboKey(draft({ colorCode: 'ral  6011', colorName: ' 苔藇绿 ' })));
  });

  it('同色名不同材质工艺 = 不同键（不同 CMF 方案并存）', () => {
    expect(comboKey(draft())).not.toBe(comboKey(draft({ material: 'PC（聚碳酸酯）', process: '喷涂' })));
  });

  it('四项齐备判定（缺一不可入库）', () => {
    expect(comboComplete(draft())).toBe(true);
    expect(comboComplete(draft({ process: ' ' }))).toBe(false);
    expect(comboComplete(draft({ colorCode: '' }))).toBe(false);
  });
});

describe('saveCombo / useCombo（存为常用回写 ＋ 使用频次）', () => {
  it('未命中 → 新增一条（usage 1）；命中同四元组 → 使用频次 +1', () => {
    const l1 = saveCombo([], draft());
    expect(l1).toHaveLength(1);
    expect(l1[0].usage).toBe(1);
    const l2 = saveCombo(l1, draft({ material: 'PC（聚碳酸酯）' }));
    expect(l2).toHaveLength(2);
    const l3 = saveCombo(l2, draft());
    expect(l3).toHaveLength(2);
    expect(l3.find((c) => c.colorCode === 'RAL 6011' && c.material === '铝合金 ADC12')!.usage).toBe(2);
  });

  it('命中刷新参考 HEX（不新建记录）', () => {
    const l1 = saveCombo([], draft());
    const l2 = saveCombo(l1, draft({ hex: '#123456' }));
    expect(l2).toHaveLength(1);
    expect(l2[0].hex).toBe('#123456');
  });

  it('useCombo：应用整组带入 +1；未命中 id 不变（纯函数）', () => {
    const l1 = saveCombo([], draft());
    const l2 = useCombo(l1, l1[0].id);
    expect(l2[0].usage).toBe(2);
    expect(l1[0].usage).toBe(1);
    expect(useCombo(l1, 'nope')).toHaveLength(1);
  });

  it('同色名/色号配不同 M/F = 独立组合并存（验收 4）', () => {
    let list: ComboRecord[] = [];
    list = saveCombo(list, draft());
    list = saveCombo(list, draft({ material: '不锈钢 304', process: '喷砂' }));
    list = saveCombo(list, draft({ material: 'ABS', process: '喷涂' }));
    expect(list).toHaveLength(3);
    expect(combosForName(list, '苔藇绿')).toHaveLength(3);
  });
});

describe('组合查询（色名自动填充 / M/F 联动 / 候选判定）', () => {
  const list = [
    makeCombo(draft(), 3),
    makeCombo(draft({ material: '不锈钢 304', process: '喷砂' }), 7),
    makeCombo(draft({ colorName: '深海蓝', colorCode: 'PANTONE 19-4052 TCX' }), 1),
  ];

  it('combosForName：按色名过滤、使用频次降序（历史组合置顶依据）', () => {
    const hits = combosForName(list, ' 苔藇绿 ');
    expect(hits.map((c) => c.material)).toEqual(['不锈钢 304', '铝合金 ADC12']);
    expect(combosForName(list, '不存在的色')).toHaveLength(0);
    expect(combosForName(list, '')).toHaveLength(0);
  });

  it('findCombo：精确四元组命中', () => {
    expect(findCombo(list, draft())!.usage).toBe(3);
    expect(findCombo(list, draft({ process: '电镀' }))).toBeNull();
  });

  it('findComboByMF：色名×M×F 命中（贴其默认色号），未命中 null（验收 6）', () => {
    const hit = findComboByMF(list, {
      colorName: '苔藇绿',
      material: '不锈钢 304',
      process: '喷砂',
    });
    expect(hit!.colorCode).toBe('RAL 6011');
    // 色号不同也命中（「默认色号」以组合记录为准）
    expect(
      findComboByMF(list, { colorName: '苔藇绿', material: 'ABS', process: '喷涂' }),
    ).toBeNull();
  });

  it('isComboCandidate：四项齐备且未命中 = 新组合候选（「存为常用」按钮条件）', () => {
    expect(isComboCandidate(list, draft())).toBe(false);
    expect(isComboCandidate(list, draft({ process: '电镀' }))).toBe(true);
    expect(isComboCandidate(list, draft({ process: '' }))).toBe(false);
  });

  it('comboColorNames：自定义色名入库后聚合进色名下拉（验收 5）', () => {
    const names = comboColorNames(list);
    expect(names.map((n) => n.name)).toContain('苔藇绿');
    expect(names.map((n) => n.name)).toContain('深海蓝');
    expect(names[0].name).toBe('苔藇绿'); // 高频置顶
    expect(names[0].usage).toBe(7);
  });
});

describe('localStorage 持久化（零联网本地库；损坏数据安全降级）', () => {
  it('写读往返一致', () => {
    const st = memStorage();
    const list = saveCombo([], draft());
    persistCombos(list, st);
    expect(loadCombos(st)).toEqual(list);
  });

  it('损坏 JSON / 非数组 / 缺字段行 → 丢弃不抛错', () => {
    expect(loadCombos(memStorage('{ broken'))).toEqual([]);
    expect(loadCombos(memStorage('{"a":1}'))).toEqual([]);
    const st = memStorage(JSON.stringify([makeCombo(draft()), { id: 'x' }, null]));
    expect(loadCombos(st)).toHaveLength(1);
  });

  it('无 localStorage（node/隐私模式）→ 空库与静默写', () => {
    expect(loadCombos(null)).toEqual([]);
    expect(() => persistCombos([], null)).not.toThrow();
  });
});
