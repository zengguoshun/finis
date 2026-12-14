import { describe, expect, it } from 'vitest';
import {
  BUILTIN_LIBRARY,
  parseLibraryText,
  searchSwatches,
  suggestColors,
  swatchLabel,
  type ColorSwatch,
} from '../../src/core/colorLibrary';
import { deltaE2000, hexToLab, labToHex } from '../../src/core/colorScience';

function makeSwatch(hex: string, name = '测试色', code = 'x-01'): ColorSwatch {
  return { code, name, hex, source: 'user' };
}

describe('BUILTIN_LIBRARY 内置自由色名库', () => {
  it('规模 254 色（10 彩色系 × 7 明度 × 3 彩度 + 暖灰/冷灰 各 16 + 中性灰 12）', () => {
    expect(BUILTIN_LIBRARY.length).toBe(254);
  });

  it('色值全部为大写 #RRGGBB 且互不重复', () => {
    const hexes = new Set<string>();
    for (const s of BUILTIN_LIBRARY) {
      expect(s.hex).toMatch(/^#[0-9A-F]{6}$/);
      hexes.add(s.hex);
    }
    expect(hexes.size).toBe(BUILTIN_LIBRARY.length);
  });

  it('自由色号/色名体系：code 形如 cool-gray-20，name 形如 冷灰色 20，全局唯一', () => {
    const codes = new Set<string>();
    const names = new Set<string>();
    for (const s of BUILTIN_LIBRARY) {
      expect(s.code).toMatch(/^[a-z]+(-[a-z]+)*-\d{2}$/);
      expect(s.name).toMatch(/^[^\d]+\s\d{2}$/);
      codes.add(s.code);
      names.add(s.name);
    }
    expect(codes.size).toBe(BUILTIN_LIBRARY.length);
    expect(names.size).toBe(BUILTIN_LIBRARY.length);
  });

  it('无商用色库痕迹：库内只有自由色名体系（无 Pantone 式色号）', () => {
    for (const s of BUILTIN_LIBRARY) {
      expect(s.code.toLowerCase()).not.toContain('pantone');
      expect(s.code.toLowerCase()).not.toMatch(/^pms/);
    }
  });

  it('色域守护：全部色值 hex → lab → hex 往返一致（无钳制畸变）', () => {
    for (const s of BUILTIN_LIBRARY) {
      const lab = hexToLab(s.hex)!;
      expect(labToHex(lab)).toBe(s.hex);
    }
  });
});

describe('suggestColors 荐色（CIELAB 色差比对）', () => {
  it('取样色恰为某色卡 → 该色卡第一、ΔE00=0', () => {
    const target = BUILTIN_LIBRARY[100];
    const matches = suggestColors(target.hex, BUILTIN_LIBRARY, 3);
    expect(matches[0].swatch.hex).toBe(target.hex);
    expect(matches[0].deltaE00).toBeLessThan(1e-6);
  });

  it('结果按 ΔE00 升序，且同时给出 ΔE76 对照', () => {
    const matches = suggestColors('#DDE1E6', BUILTIN_LIBRARY, 5);
    expect(matches).toHaveLength(5);
    for (let i = 1; i < matches.length; i++) {
      expect(matches[i].deltaE00).toBeGreaterThanOrEqual(matches[i - 1].deltaE00);
    }
    for (const m of matches) {
      expect(m.deltaE76).toBeGreaterThanOrEqual(0);
    }
  });

  it('建议色与取样色的 ΔE00 与 deltaE2000 纯函数一致', () => {
    const matches = suggestColors('#DDE1E6', BUILTIN_LIBRARY, 1);
    const target = hexToLab('#DDE1E6')!;
    const got = hexToLab(matches[0].swatch.hex)!;
    expect(matches[0].deltaE00).toBeCloseTo(deltaE2000(target, got), 12);
  });

  it('topN 生效；topN=0 返回空', () => {
    expect(suggestColors('#DDE1E6', BUILTIN_LIBRARY, 2)).toHaveLength(2);
    expect(suggestColors('#DDE1E6', BUILTIN_LIBRARY, 0)).toHaveLength(0);
    expect(suggestColors('#DDE1E6', BUILTIN_LIBRARY, 999)).toHaveLength(BUILTIN_LIBRARY.length);
  });

  it('支持 RgbColor 输入，与等价 HEX 结果一致', () => {
    const byHex = suggestColors('#6E7F93', BUILTIN_LIBRARY, 3);
    const byRgb = suggestColors({ r: 110, g: 127, b: 147 }, BUILTIN_LIBRARY, 3);
    expect(byRgb.map((m) => m.swatch.code)).toEqual(byHex.map((m) => m.swatch.code));
  });

  it('非法色值/空库返回空', () => {
    expect(suggestColors('red', BUILTIN_LIBRARY)).toHaveLength(0);
    expect(suggestColors('#DDE1E6', [])).toHaveLength(0);
  });

  it('最近色排序正确（手工三方对照）', () => {
    // 目标取 A 自身：A 必须第一，且 B 先于 C（B 与 A 的 ΔE00 更小）
    const lib = [makeSwatch('#556677', 'B', 'b'), makeSwatch('#AABBCC', 'A', 'a'), makeSwatch('#FFEE00', 'C', 'c')];
    const matches = suggestColors('#AABBCC', lib, 3);
    expect(matches.map((m) => m.swatch.code)).toEqual(['a', 'b', 'c']);
  });

  it('性能：内置库（254 色）单次荐色 < 100ms，5000 色库 < 500ms（验收「1 秒内」留足余量）', () => {
    const t0 = performance.now();
    suggestColors('#DDE1E6', BUILTIN_LIBRARY, 3);
    const builtinMs = performance.now() - t0;
    expect(builtinMs).toBeLessThan(100);

    const big: ColorSwatch[] = [];
    for (let i = 0; i < 5000; i++) {
      big.push(makeSwatch(`#${((i * 9973) & 0xffffff).toString(16).padStart(6, '0').toUpperCase()}`, `色${i}`, `u-${i}`));
    }
    const t1 = performance.now();
    suggestColors('#DDE1E6', big, 3);
    const bigMs = performance.now() - t1;
    expect(bigMs).toBeLessThan(500);
  });
});

describe('searchSwatches 色卡检索', () => {
  it('按色号检索（大小写不敏感）', () => {
    const r1 = searchSwatches(BUILTIN_LIBRARY, 'cool-gray');
    const r2 = searchSwatches(BUILTIN_LIBRARY, 'COOL-GRAY');
    expect(r1.length).toBeGreaterThan(0);
    expect(r1).toEqual(r2);
    for (const s of r1) expect(s.code).toContain('cool-gray');
  });

  it('按中文色名检索', () => {
    const r = searchSwatches(BUILTIN_LIBRARY, '冷灰');
    expect(r.length).toBeGreaterThan(0);
    for (const s of r) expect(s.name).toContain('冷灰');
  });

  it('按 HEX 检索（带不带 # 均可）', () => {
    const target = BUILTIN_LIBRARY[42];
    const r = searchSwatches(BUILTIN_LIBRARY, target.hex);
    expect(r.some((s) => s.hex === target.hex)).toBe(true);
    expect(searchSwatches(BUILTIN_LIBRARY, target.hex.replace('#', ''))).toEqual(r);
  });

  it('空查询返回全库；无命中返回空', () => {
    expect(searchSwatches(BUILTIN_LIBRARY, '  ')).toHaveLength(BUILTIN_LIBRARY.length);
    expect(searchSwatches(BUILTIN_LIBRARY, 'zzz-not-a-color')).toHaveLength(0);
  });
});

describe('parseLibraryText 用户色卡导入', () => {
  it('CSV：表头 code,name,hex', () => {
    const r = parseLibraryText('code,name,hex\np-01,珍珠白,#F2F2F2\np-02,深海蓝,#123456');
    expect(r.errors).toHaveLength(0);
    expect(r.swatches).toHaveLength(2);
    expect(r.swatches[0]).toMatchObject({ code: 'p-01', name: '珍珠白', hex: '#F2F2F2', source: 'user' });
  });

  it('CSV：中文表头 色号,色名,色值', () => {
    const r = parseLibraryText('色号,色名,色值\nA1,朱砂红,#C04040');
    expect(r.errors).toHaveLength(0);
    expect(r.swatches[0]).toMatchObject({ code: 'A1', name: '朱砂红', hex: '#C04040' });
  });

  it('CSV：无表头 2 列 name,hex 与 3 列 code,name,hex', () => {
    const r2 = parseLibraryText('珍珠白,#F2F2F2');
    expect(r2.swatches[0]).toMatchObject({ code: '', name: '珍珠白', hex: '#F2F2F2' });
    const r3 = parseLibraryText('p-01,珍珠白,F2F2F2');
    expect(r3.swatches[0]).toMatchObject({ code: 'p-01', name: '珍珠白', hex: '#F2F2F2' });
  });

  it('CSV：引号内逗号、#RGB 短码归一化', () => {
    const r = parseLibraryText('code,name,hex\np-01,"暖灰, 柔",#abc');
    expect(r.errors).toHaveLength(0);
    expect(r.swatches[0]).toMatchObject({ name: '暖灰, 柔', hex: '#AABBCC' });
  });

  it('CSV：非法行跳过并逐行报错，合法行保留', () => {
    const r = parseLibraryText('code,name,hex\np-01,好色,#123456\np-02,坏色,#12G456\np-03,无色值,');
    expect(r.swatches).toHaveLength(1);
    expect(r.errors).toHaveLength(2);
    expect(r.errors[0]).toContain('第 3 行');
    expect(r.errors[0]).toContain('色值无效');
    expect(r.errors[1]).toContain('第 4 行');
  });

  it('JSON：数组导入，键名兼容 色号/色名/色值', () => {
    const r = parseLibraryText(
      JSON.stringify([
        { code: 'j-01', name: '雾银', hex: '#BFC4CC' },
        { 色号: 'j-02', 色名: '苔绿', 色值: '#5A6B3A' },
      ]),
    );
    expect(r.errors).toHaveLength(0);
    expect(r.swatches).toHaveLength(2);
    expect(r.swatches[1]).toMatchObject({ code: 'j-02', name: '苔绿', hex: '#5A6B3A' });
  });

  it('JSON：非法条目报「第 N 条」，解析失败整体报错', () => {
    const r = parseLibraryText(JSON.stringify([{ name: '好色', hex: '#123456' }, { name: '坏色', hex: 'oops' }]));
    expect(r.swatches).toHaveLength(1);
    expect(r.errors[0]).toContain('第 2 条');

    const bad = parseLibraryText('[{"name": ');
    expect(bad.swatches).toHaveLength(0);
    expect(bad.errors[0]).toContain('JSON 解析失败');
  });

  it('空文件报错', () => {
    expect(parseLibraryText('   ').errors[0]).toContain('文件为空');
  });

  it('导入色卡可参与荐色与检索（与内置库合并）', () => {
    const imported = parseLibraryText('code,name,hex\nmy-01,我的专属色,#4A5D23').swatches;
    const merged = [...BUILTIN_LIBRARY, ...imported];
    const matches = suggestColors('#4A5D23', merged, 1);
    expect(matches[0].swatch.code).toBe('my-01');
    expect(searchSwatches(merged, '专属色')).toHaveLength(1);
  });
});

describe('swatchLabel', () => {
  it('有色号显示 code · name，无色号只显示 name', () => {
    expect(swatchLabel(BUILTIN_LIBRARY[0])).toMatch(/^[a-z-]+-\d{2} · /);
    expect(swatchLabel(makeSwatch('#FFFFFF', '珍珠白', ''))).toBe('珍珠白');
  });
});
