import { describe, expect, it } from 'vitest';
import { buildSceneSvg } from '../../src/render/svgRenderer';
import type { Annotation, ExportInclude } from '../../src/types/annotation';

const ann = (over: Partial<Annotation> = {}): Annotation => ({
  id: 'a1',
  index: 1,
  anchor: { x: 100, y: 100 },
  color: { hex: '#6E7F93', r: 110, g: 127, b: 147 },
  material: '铝合金 ADC12',
  process: '喷砂阳极',
  note: '色差 ΔE≤3.0',
  cardPos: { x: 140, y: 60 },
  ...over,
});

const ALL: ExportInclude = { image: true, cards: true, leaders: true };
const NONE: ExportInclude = { image: false, cards: false, leaders: false };
const HREF = 'data:image/png;base64,AAAA';

const sceneOf = (annotations: Annotation[]) => ({
  width: 800,
  height: 600,
  annotations,
});

describe('buildSceneSvg 根元素（尺寸＝画布所见，矢量视口）', () => {
  const svg = buildSceneSvg(sceneOf([ann()]), ALL, HREF);

  it('width/height/viewBox 与场景尺寸一致', () => {
    expect(svg).toContain('width="800" height="600" viewBox="0 0 800 600"');
    expect(svg.startsWith('<?xml')).toBe(true);
    expect(svg.trimEnd().endsWith('</svg>')).toBe(true);
  });

  it('含 xmlns 声明', () => {
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
  });
});

describe('内容勾选（取消勾选项不出现在成品里）', () => {
  it('产品图：勾选内含 <image>，取消则不出现', () => {
    expect(buildSceneSvg(sceneOf([]), ALL, HREF)).toContain('<image href=');
    expect(buildSceneSvg(sceneOf([]), { ...ALL, image: false }, HREF)).not.toContain(
      '<image',
    );
    // 勾选但无图源（无产品图场景）也不画
    expect(buildSceneSvg(sceneOf([]), ALL, null)).not.toContain('<image');
  });

  it('引线：勾选画折线+端点圆点，取消则不出现（ZWORK-36 卡高 140）', () => {
    const on = buildSceneSvg(sceneOf([ann()]), ALL, HREF);
    // 自由落位：[锚点(100,100) → 水平引出(124,100) → 圆徽(140,130)]，130 = 卡顶 60 + CARD_H/2
    expect(on).toContain('<path d="M 100 100 L 124 100 L 140 130"');
    expect(on).toContain('stroke="#1B2A16" stroke-width="1"');
    expect(on).toContain('<circle cx="100" cy="100" r="3"');
    const off = buildSceneSvg(sceneOf([ann()]), { ...ALL, leaders: false }, HREF);
    expect(off).not.toContain('<path');
    expect(off).not.toContain('r="3"');
  });

  it('排版模式引线为斜角口径：SVG path 含斜线段（ZWORK-27 水平段＋斜线）', () => {
    // layoutMode 存在 → buildAlignedLeader：[锚点(100,100) → 转折(116,162) → 圆徽(140,130)]
    // 首段 dx=24、dy=56（斜线），次段 dy=0（水平段）
    const svg = buildSceneSvg({ ...sceneOf([ann()]), layoutMode: 'dual' }, ALL, HREF);
    expect(svg).toContain('<path d="M 100 100 L 116 130 L 140 130"');
  });

  it('标注卡：勾选画卡片与字段文本，取消则不出现（锚点仍随标注绘制，与画布一致）', () => {
    const on = buildSceneSvg(sceneOf([ann()]), ALL, HREF);
    expect(on).toContain('未命名色'); // C 行「色名 · 色号」段占位（ZWORK-46 口径）
    expect(on).toContain('fill="#6E7F93"'); // 右上角色点仍取当前色（不变）
    const off = buildSceneSvg(sceneOf([ann()]), { ...ALL, cards: false }, HREF);
    expect(off).not.toContain('未命名色'); // C 行色名段随卡片退役
    expect(off).not.toContain('铝合金 ADC12');
    expect(off).toContain('<circle cx="100" cy="100" r="6"'); // 锚点（双环圆点）
    // 编号圆徽随卡片绘制（视觉规范 2.0：编号在卡片边缘，锚点仅环＋实心点）
    expect(off).not.toContain('>1</text>');
  });

  it('C 行 ZWORK-46 口径：「色名 · 色号」并列一段文本，HEX 降为悬停/详情参考不内嵌', () => {
    const svg = buildSceneSvg(
      sceneOf([ann({ colorName: '苔藇绿', colorCode: 'RAL 6011' })]),
      ALL,
      HREF,
    );
    expect(svg).toContain('>苔藇绿 · RAL 6011</text>');
    expect(svg).not.toMatch(/<text[^>]*>#6E7F93/); // 卡面不再内嵌 HEX 数值段
  });
});

describe('SVG 文本可选中/可编辑（<text> 元素）', () => {
  const svg = buildSceneSvg(sceneOf([ann()]), ALL, HREF);

  it('标题、字段、数值均为 <text> 元素（ZWORK-36 参考图版式）', () => {
    for (const t of [
      'P01 ·',
      'C',
      'M',
      'F',
      'N',
      '未命名部件',
      '未命名色',
      '铝合金 ADC12',
      '喷砂阳极',
      '色差 ΔE≤3.0',
    ]) {
      expect(svg).toMatch(new RegExp(`<text[^>]*>${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</text>`));
    }
  });

  it('标题式部件名（ZWORK-36 ①）：加粗「编号 · 部件名称」，缺省落占位', () => {
    const named = buildSceneSvg(sceneOf([ann({ partName: '中框' })]), ALL, null);
    expect(named).toContain('>中框</text>');
    expect(named).toContain('>P01 ·</text>');
    const empty = buildSceneSvg(sceneOf([ann()]), ALL, null);
    expect(empty).toContain('>未命名部件</text>');
  });

  it('产品图矩形（ZWORK-34）：<image> 按 imageRect，缺省全幅（旧口径恒等）', () => {
    const shifted = buildSceneSvg(
      { ...sceneOf([ann()]), imageRect: { x: 360, y: 0, w: 800, h: 600 } },
      ALL,
      HREF,
    );
    expect(shifted).toContain('<image href="data:image/png;base64,AAAA" x="360" y="0" width="800" height="600"');
    expect(buildSceneSvg(sceneOf([ann()]), ALL, HREF)).toContain(
      '<image href="data:image/png;base64,AAAA" x="0" y="0" width="800" height="600"',
    );
  });

  it('卡片为矢量图形（rect/circle）而非整幅位图', () => {
    expect(svg).toContain('<rect');
    expect(svg).toContain('<circle');
  });

  it('特殊字符转义合法', () => {
    const s = buildSceneSvg(sceneOf([ann({ material: 'A&B<C>"D"' })]), ALL, null);
    expect(s).toContain('A&amp;B&lt;C&gt;&quot;D&quot;');
    expect(s).not.toMatch(/<text[^>]*>[^<]*>/); // 文本节点内不得出现 <（会被截断，一并排除）
  });
});

describe('导出恒为卡体（ZWORK-36 去收起化）', () => {
  it('卡体常驻：无收起态徽标分支（collapsed 字段已删、⌀28 徽标退役）', () => {
    const svg = buildSceneSvg(sceneOf([ann()]), ALL, HREF);
    expect(svg).toContain('fill="#6E7F93"'); // 卡体随卡导出（右上角色点同源色）
    expect(svg).not.toContain('r="14"'); // 收起态 ⌀28 徽标不复存在
  });

  it('多标注按 产品图→引线→卡片→锚点 顺序绘制', () => {
    const svg = buildSceneSvg(sceneOf([ann(), ann({ id: 'a2', index: 2 })]), ALL, HREF);
    const order = [
      svg.indexOf('<image'),
      svg.indexOf('<path'),
      svg.indexOf('<rect'),
      svg.indexOf('r="2"'),
    ];
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('空场景也产出合法 SVG', () => {
    const svg = buildSceneSvg(sceneOf([]), NONE, null);
    expect(svg).toContain('<svg');
    expect(svg.trimEnd().endsWith('</svg>')).toBe(true);
  });
});

describe('锚点双环圆点（ZWORK-36 ④）：外环按 C 行颜色描边', () => {
  it('外环描边 = 标注色值；未取色时中性灰环', () => {
    const colored = buildSceneSvg(sceneOf([ann()]), ALL, HREF);
    expect(colored).toContain('<circle cx="100" cy="100" r="6" fill="none" stroke="#6E7F93" stroke-width="1.5"');
    const bare = buildSceneSvg(
      sceneOf([ann({ color: { hex: '', r: 0, g: 0, b: 0 } })]),
      ALL,
      HREF,
    );
    expect(bare).toContain('<circle cx="100" cy="100" r="6" fill="none" stroke="#9AA1AC" stroke-width="1.5"');
  });
});

describe('锚点锁定态（Phase 2 D）：锁标随锚点导出，与画布同源', () => {
  it('锁定锚点画外圈细环 + 小锁标，解锁锚点不画', () => {
    const locked = buildSceneSvg(sceneOf([ann({ anchorLocked: true })]), ALL, HREF);
    expect(locked).toContain('<circle cx="100" cy="100" r="10"'); // 外圈细环（ANCHOR_R + 4）
    expect(locked).toContain('A 2.6 2.6 0 0 1'); // 锁梁
    const unlocked = buildSceneSvg(sceneOf([ann()]), ALL, HREF);
    expect(unlocked).not.toContain('r="10"');
    expect(unlocked).not.toContain('A 2.6 2.6 0 0 1');
  });
});
