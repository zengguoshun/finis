import { describe, expect, it } from 'vitest';
import {
  builtinTerms,
  parseTermLibraryText,
  searchTerms,
} from '../../src/core/termLibrary';
import { MATERIAL_TERMS, PROCESS_TERMS } from '../../src/core/termLibraryData';

describe('内置基础库（毛桃基准：材质 65 项 / 工艺 76 项）', () => {
  it('计数与分组：材质 65 / 工艺 76，无空术语、分组非空', () => {
    expect(MATERIAL_TERMS).toHaveLength(65);
    expect(PROCESS_TERMS).toHaveLength(76);
    for (const t of [...MATERIAL_TERMS, ...PROCESS_TERMS]) {
      expect(t.label.trim().length).toBeGreaterThan(0);
      expect(t.group.trim().length).toBeGreaterThan(0);
    }
  });

  it('builtinTerms：141 条、id 唯一、kind 分流', () => {
    const all = builtinTerms();
    expect(all).toHaveLength(141);
    expect(new Set(all.map((t) => t.id)).size).toBe(141);
    expect(all.filter((t) => t.kind === 'material')).toHaveLength(65);
    expect(all.filter((t) => t.kind === 'process')).toHaveLength(76);
    expect(all.every((t) => t.source === 'builtin')).toBe(true);
  });
});

describe('searchTerms（子串＋字符覆盖模糊，分组排序）', () => {
  const all = builtinTerms();

  it('空查询返回该 kind 全库（不混 kind）', () => {
    expect(searchTerms(all, '', 'material')).toHaveLength(65);
    expect(searchTerms(all, '  ', 'process')).toHaveLength(76);
  });

  it('子串命中：「阳极」命中阳极氧化族', () => {
    const hits = searchTerms(all, '阳极', 'process').map((t) => t.label);
    expect(hits).toContain('阳极氧化');
    expect(hits).toContain('硬质阳极氧化');
  });

  it('字符覆盖模糊：「阳氧」命中「阳极氧化」（需求：可模糊检索）', () => {
    const hits = searchTerms(all, '阳氧', 'process').map((t) => t.label);
    expect(hits).toContain('阳极氧化');
  });

  it('精确/前缀排在子串前（相关度排序）', () => {
    const hits = searchTerms(all, '喷砂', 'process').map((t) => t.label);
    expect(hits[0]).toBe('喷砂');
  });

  it('kind 分流：材质查询不返回工艺', () => {
    expect(searchTerms(all, '铝', 'process')).toHaveLength(0);
    expect(searchTerms(all, '铝', 'material').length).toBeGreaterThan(0);
  });
});

describe('parseTermLibraryText（CSV/JSON 导入，键名兼容中英；沿用 ZWORK-38 本地导入格式）', () => {
  it('JSON：kind/group/label 英文键', () => {
    const { terms, errors } = parseTermLibraryText(
      '[{"kind":"material","group":"金属","label":"钛合金 TC4"}]',
    );
    expect(errors).toEqual([]);
    expect(terms).toEqual([
      { id: 'user-1', kind: 'material', group: '金属', label: '钛合金 TC4', source: 'user' },
    ]);
  });

  it('JSON：中文键（类别/分组/术语）兼容', () => {
    const { terms, errors } = parseTermLibraryText('{"类别":"工艺","分组":"涂装","术语":"UV 喷涂"}');
    expect(errors).toEqual([]);
    expect(terms[0]).toMatchObject({ kind: 'process', group: '涂装', label: 'UV 喷涂' });
  });

  it('CSV：表头 kind,group,label + 数据行', () => {
    const { terms, errors } = parseTermLibraryText(
      'kind,group,label\nmaterial,塑料/高分子,TPU\nprocess,涂装,烤漆\n',
    );
    expect(errors).toEqual([]);
    expect(terms.map((t) => [t.kind, t.label])).toEqual([
      ['material', 'TPU'],
      ['process', '烤漆'],
    ]);
  });

  it('CSV：无表头按列序 kind,group,label', () => {
    const { terms } = parseTermLibraryText('材料,金属,不锈钢 304');
    expect(terms[0]).toMatchObject({ kind: 'material', group: '金属', label: '不锈钢 304' });
  });

  it('非法行跳过并逐条记错误（缺 label / kind 不可识别 / 非对象）', () => {
    const { terms, errors } = parseTermLibraryText(
      '[{"kind":"material","label":"ABS"}, {"kind":"材料","label":""}, {"kind":"xxx","label":"???"}, 5]',
    );
    expect(terms).toHaveLength(1);
    expect(terms[0].label).toBe('ABS');
    expect(errors).toHaveLength(3);
  });

  it('JSON 解析失败 / 空文件：报错不抛异常', () => {
    expect(parseTermLibraryText('[ broken').errors[0]).toContain('JSON 解析失败');
    expect(parseTermLibraryText('   ').errors[0]).toContain('文件为空');
  });
});
