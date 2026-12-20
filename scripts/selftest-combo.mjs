/**
 * ZWORK-46 C 行改造自测：色名驱动组合选择器（色名前置＋自动填充 M/F＋多组合）。
 *
 * 运行：npm run selftest:combo
 * 覆盖（对应验收 1–7）：
 *  1) 色名下拉可检索预导入色名（Pantone/RAL 格式 CSV 导入，对接 ZWORK-38 色卡库导入格式）＋可自定义输入
 *  2) 选色名自动填充色号＋M＋F（单组合一键填满）
 *  3) 色号/M/F 可下拉（基础库＋该色名历史组合置顶）可自定义输入
 *  4) 同色名不同材质工艺并存独立组合，多组合弹候选列表、整组带入
 *  5) 自定义值默认不回流，「存为常用」后出现在下拉
 *  6) 修改 M/F 命中已有组合贴默认色号 / 未命中形成新组合候选
 *  7) 导出规格书/汇总表 C 行「色名 · 色号」口径；卡面版式回归（HEX 降参考位、色点不变）
 * 产物：out/selftest-combo-card.png、-candidates.png、-detail.png、-summary.png、selftest-combo.svg
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { makeTestImage } from './make-test-image.mjs';
import { makeMapper } from './lib/live-screen.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
mkdirSync(outDir, { recursive: true });

const PORT = 5197;
const URL = `http://localhost:${PORT}`;

function assert(cond, msg) {
  if (!cond) throw new Error(`自测失败：${msg}`);
  console.log(`  ✓ ${msg}`);
}

async function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* 未就绪 */
    }
    await sleep(300);
  }
  throw new Error('dev server 启动超时');
}

async function main() {
  // 1. fixture：测试产品图 ＋ Pantone/RAL 格式色卡（code,name,hex 三列 = ZWORK-38 色卡库导入格式）
  const imgPath = join(outDir, 'product-sample.png');
  makeTestImage(imgPath);
  const csvPath = join(outDir, 'color-names-pantone-ral.csv');
  writeFileSync(
    csvPath,
    'code,name,hex\nRAL 6011,苔藇绿,#8A9A5B\nRAL 7016,安治拉灰,#383E42\nPANTONE 19-4052 TCX,深海蓝,#26547C\n',
    'utf8',
  );
  console.log(`[1/9] fixture 就绪（${imgPath} / ${csvPath}）`);

  const dev = spawn(
    process.execPath,
    [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'],
    { cwd: root, stdio: 'ignore' },
  );
  let browser;
  try {
    await waitForServer(URL);
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto(URL);
    await page.setInputFiles('input[type=file]', imgPath);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });

    const { toScreen } = makeMapper(page);
    const snap = () => page.evaluate(() => window.__CMF_TEST__.snapshot());
    const lastAnn = async () => (await snap()).annotations.at(-1);
    const combosLS = async () =>
      page.evaluate(() => JSON.parse(localStorage.getItem('finis.cmf-combos.v1') || '[]'));
    const toastText = async () => (await page.textContent('.toast'))?.trim() ?? '';

    // 2. 导入 Pantone/RAL 色卡（预导入色名库）→ 关闭浮层
    await page.click('.toolbar .btn:has-text("颜色库")');
    await page.waitForSelector('.fpanel .cl-panel', { timeout: 5000 });
    await page.setInputFiles('.cl-import-input', csvPath);
    await page.waitForSelector('.toast', { timeout: 5000 });
    assert((await toastText()).includes('已导入 3 条色卡'), 'Pantone/RAL 色卡导入（ZWORK-38 导入格式对接）');
    await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 });
    await page.click('.toolbar .btn:has-text("颜色库")');
    await page.waitForSelector('.fpanel', { state: 'detached', timeout: 5000 });
    console.log('[2/9] 产品图导入 + 预导入色名库（Pantone/RAL 样例 3 条）就绪');

    // ===== 卡 1：色名下拉检索 + 自动填色号 + M/F 下拉选词 + 存为常用（验收 1/3/5）=====
    const p1 = await toScreen(800, 600);
    await page.mouse.click(p1.x, p1.y);
    await page.waitForSelector('.anno-card', { timeout: 5000 });
    const nameInput = page.locator('.anno-card input[placeholder="未命名色"]');
    const codeInput = page.locator('.anno-card input[placeholder="色号"]');
    const mInput = page.locator('.anno-card input[placeholder="点击输入材料成型"]');
    const fInput = page.locator('.anno-card input[placeholder="点击输入表面处理"]');

    // 验收 1：色名下拉可检索预导入色名
    await nameInput.fill('苔');
    await page.waitForSelector('.sg-pop', { timeout: 3000 });
    assert(
      await page.locator('.sg-pop .sg-item:has-text("苔藇绿")').isVisible(),
      '色名下拉检索「苔」命中预导入色名 荒藇绿（RAL 6011）',
    );
    assert(
      (await nameInput.getAttribute('title'))?.includes('参考 HEX'),
      'HEX 降为悬停参考（C 行两格 title 悬停见参考 HEX）',
    );
    await page.screenshot({ path: join(outDir, 'selftest-combo-picker.png') });
    await page.click('.sg-pop .sg-item:has-text("苔藇绿")');
    await page.waitForTimeout(150);
    let a1 = await lastAnn();
    assert(a1.colorName === '苔藇绿' && a1.colorCode === 'RAL 6011', `选色名自动填色号（${a1.colorName} · ${a1.colorCode}）`);
    assert(a1.material === '' && a1.process === '', '无组合记录时不虚构 M/F（自动填充以组合库为准）');

    // 验收 3：M/F 下拉（基础库 65/76 项）选词填入
    await mInput.fill('铝');
    await page.waitForSelector('.sg-pop', { timeout: 3000 });
    assert(
      await page.locator('.sg-pop .sg-title:has-text("材质库 65 项")').isVisible(),
      'M 下拉显示材质库 65 项分组',
    );
    await page.click('.sg-pop .sg-item:has-text("铝合金 ADC12")');
    await fInput.fill('阳');
    await page.waitForSelector('.sg-pop', { timeout: 3000 });
    await page.click('.sg-pop .sg-item >> nth=0'); // 检索「阳」首选 = 阳极氧化
    await fInput.press('Enter'); // 手输语义：Enter 提交文本（联动查询）
    await page.waitForTimeout(150);
    a1 = await lastAnn();
    assert(
      a1.material === '铝合金 ADC12' && a1.process === '阳极氧化',
      `M/F 下拉选词填入（${a1.material} / ${a1.process}）`,
    );

    // 验收 5：自定义值默认不回流；显式「存为常用组合」回写组合库
    assert(await page.locator('.anno-card .combo-save').isVisible(), '四项齐备未命中 → 「存为常用组合」候选按钮');
    await page.click('.anno-card .combo-save');
    await page.waitForSelector('.toast', { timeout: 5000 });
    assert((await toastText()).includes('已存为常用组合'), '存为常用组合 toast');
    await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 });
    assert((await page.locator('.anno-card .combo-save').count()) === 0, '回写后候选按钮消失（已入库）');
    let combos = await combosLS();
    assert(combos.length === 1 && combos[0].usage === 1, `组合记录入库（四元组＋频次，${combos.length} 条）`);
    await page.screenshot({ path: join(outDir, 'selftest-combo-card.png') });

    // ===== 卡 2：单组合一键填满（验收 2）+ 新组合候选（验收 6 未命中）=====
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    const p2 = await toScreen(300, 300);
    await page.mouse.click(p2.x, p2.y);
    await page.waitForSelector('.anno-card', { timeout: 5000 });
    await nameInput.fill('苔');
    await page.waitForSelector('.sg-pop', { timeout: 3000 });
    assert(
      await page.locator('.sg-pop .sg-title:has-text("常用色名（组合库）")').isVisible(),
      '存为常用后色名出现在下拉「常用色名（组合库）」（验收 5）',
    );
    await page.click('.sg-pop .sg-group:has-text("常用色名") .sg-item:has-text("苔藇绿")');
    await page.waitForTimeout(150);
    let a2 = await lastAnn();
    assert(
      a2.colorCode === 'RAL 6011' && a2.material === '铝合金 ADC12' && a2.process === '阳极氧化',
      `选色名一键填满 色号＋M＋F（${a2.colorCode} / ${a2.material} / ${a2.process}）`,
    );
    combos = await combosLS();
    assert(combos[0].usage === 2, `整组带入计使用频次（usage ${combos[0].usage}）`);

    // 改 M/F → 未命中组合库 → 新组合候选（验收 6）
    await mInput.fill('不锈钢 304');
    await mInput.press('Enter');
    await fInput.fill('喷砂');
    await fInput.press('Enter');
    await page.waitForTimeout(150);
    assert(
      await page.locator('.anno-card .combo-save').isVisible(),
      '修改 M/F 未命中 → 形成新组合候选（「存为常用组合」可选回写）',
    );
    await page.click('.anno-card .combo-save');
    await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 });
    combos = await combosLS();
    assert(
      combos.length === 2,
      `同色名不同材质工艺并存独立组合（${combos.length} 条，验收 4）`,
    );

    // 自定义值默认不回流（验收 5）：不点存为常用 = 不入组合库
    await mInput.fill('自定义材料 X');
    await mInput.press('Enter');
    await page.waitForTimeout(150);
    assert(
      (await combosLS()).length === 2,
      '自定义值默认不回流组合库（防垃圾数据污染下拉）',
    );
    // 再显式回写 → 入库并在下拉出现
    await page.click('.anno-card .combo-save');
    await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 });
    await mInput.click();
    await page.waitForSelector('.sg-pop', { timeout: 3000 });
    assert(
      await page.locator('.sg-pop .sg-item:has-text("自定义材料 X")').isVisible(),
      '「存为常用」后自定义值出现在下拉（历史组合置顶）',
    );
    await page.keyboard.press('Escape');
    assert((await combosLS()).length === 3, '存为常用后组合库 3 条');
    console.log('[3/9] 卡 1/2：色名检索、自动填满、下拉选词、存为常用 / 不回流 OK');

    // ===== 卡 3：多组合候选列表整组带入（验收 4）+ 历史组合置顶（验收 3）+ 命中贴默认色号（验收 6）=====
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    const p3 = await toScreen(1000, 900);
    await page.mouse.click(p3.x, p3.y);
    await page.waitForSelector('.anno-card', { timeout: 5000 });
    await nameInput.fill('苔');
    await page.waitForSelector('.sg-pop', { timeout: 3000 });
    await page.click('.sg-pop .sg-group:has-text("常用色名") .sg-item:has-text("苔藇绿")');
    await page.waitForSelector('.sg-pop', { timeout: 3000 }); // 多组合 → 弹组合候选列表
    assert(
      (await page.locator('.sg-pop .sg-title:has-text("组合候选")').count()) === 1,
      '色名多组合 → 弹组合候选列表（同色名/色号配不同材质工艺＝不同方案）',
    );
    const candCount = await page.locator('.sg-pop .sg-item').count();
    assert(candCount === 3, `组合候选列表 ${candCount} 条（整组可选）`);
    await page.screenshot({ path: join(outDir, 'selftest-combo-candidates.png') });
    await page.click('.sg-pop .sg-item:has-text("不锈钢 304")');
    await page.waitForTimeout(150);
    const a3 = await lastAnn();
    assert(
      a3.colorCode === 'RAL 6011' && a3.material === '不锈钢 304' && a3.process === '喷砂',
      `选组合整组带入（${a3.colorCode} / ${a3.material} / ${a3.process}）`,
    );

    // 历史组合置顶（验收 3）：色号 / M 下拉均含「该色名历史组合」组
    await codeInput.click();
    await page.waitForSelector('.sg-pop', { timeout: 3000 });
    assert(
      await page.locator('.sg-pop .sg-title:has-text("该色名历史组合")').isVisible(),
      '色号下拉：该色名历史组合置顶',
    );
    await page.keyboard.press('Escape');
    await mInput.click();
    await page.waitForSelector('.sg-pop', { timeout: 3000 });
    assert(
      await page.locator('.sg-pop .sg-title:has-text("该色名历史组合")').isVisible(),
      'M 下拉：该色名历史组合置顶',
    );
    await page.keyboard.press('Escape');

    // 修改 M/F → 命中已有组合贴默认色号（验收 6）
    await mInput.fill('铝合金 ADC12');
    await mInput.press('Enter');
    await fInput.fill('阳极氧化');
    await fInput.press('Enter');
    await page.waitForSelector('.toast', { timeout: 5000 });
    assert(
      (await toastText()).includes('已贴默认色号'),
      `修改 M/F 命中组合库 → 贴默认色号（${await toastText()}）`,
    );
    await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 });
    assert((await lastAnn()).colorCode === 'RAL 6011', '命中组合默认色号写回 C 行色号格');
    console.log('[4/9] 卡 3：多组合候选整组带入 + 历史组合置顶 + 命中贴默认色号 OK');

    // ===== 属性编辑（HEX 详情参考位，D4-A 手改口径）截图 =====
    await page.click('button:has-text("汇总表")');
    await page.waitForSelector('.sm-panel', { timeout: 5000 });
    await page.locator('.sm-row').first().dblclick();
    await page.waitForSelector('.sm-props', { timeout: 5000 });
    assert(
      (await page.locator('.sm-props .field.hex').count()) === 1,
      'HEX 在属性弹窗详情参考位（可手改，D4-A 校验口径）',
    );
    await page.screenshot({ path: join(outDir, 'selftest-combo-detail.png') });
    await page.click('.sm-props .mf button:has-text("完成")');
    await page.waitForSelector('.sm-props', { state: 'detached', timeout: 5000 });

    // ===== 验收 6：汇总表 C 行「色名 · 色号」口径（HEX 转参考位）=====
    const cname1 = (await page.locator('.sm-row').first().locator('.sm-cname').textContent())?.trim();
    assert(cname1 === '苔藇绿 · RAL 6011', `汇总表 C 行「色名 · 色号」口径（${cname1}）`);
    const chex1 = (await page.locator('.sm-row').first().locator('.sm-chex').textContent())?.trim();
    assert(/^#[0-9A-F]{6}$/.test(chex1 ?? ''), `HEX 转参考位（汇总表小字参考 ${chex1}）`);
    await page.screenshot({ path: join(outDir, 'selftest-combo-summary.png') });
    console.log('[5/9] 属性详情参考位 + 汇总表「色名 · 色号」口径 OK');

    // ===== 验收 6/7：导出 SVG 同口径 + 卡面版式回归（不内嵌 HEX、色点不变）=====
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal', { timeout: 5000 });
    await page.click('.modal .seg .s >> text=SVG');
    const svgPath = join(outDir, 'selftest-combo.svg');
    const [dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      page.click('.modal .mf .btn.primary'),
    ]);
    await dl.saveAs(svgPath);
    await page.waitForSelector('.toast', { timeout: 5000 });
    const svg = readFileSync(svgPath, 'utf8');
    assert(svg.includes('苔藇绿 · RAL 6011'), '导出 SVG C 行「色名 · 色号」口径');
    assert(!/<text[^>]*>#8A9A5B/.test(svg), '导出卡面不内嵌 HEX（降为悬停/详情参考）');
    assert(svg.includes('fill="#8A9A5B"'), '右上角色点取当前色（展示态不变）');
    assert(svg.includes('<path'), '引线仍为矢量折线（不劣化）');
    assert(svg.includes('P01 ·'), '标题编号段保持（卡面版式不劣化）');
    console.log('[6/9] 导出 SVG 口径 + 卡面版式回归 OK');

    // ===== 回归：打点/引线/卡面版式（验收 7）=====
    const snapFinal = await snap();
    assert(snapFinal.count === 3, `打点建标不劣化（3 点 3 卡，${snapFinal.count}）`);
    assert(
      snapFinal.annotations.map((a) => a.index).join(',') === '1,2,3',
      '编号连续（#1/#2/#3，删除不重排口径保持）',
    );
    console.log('[7/9] 回归：打点/引线/卡面版式/导出其余行为 OK');
    await page.screenshot({ path: join(outDir, 'selftest-combo-final.png') });

    console.log('\nC 行改造自测全部通过 ✅（产物：out/selftest-combo-*.png / selftest-combo.svg）');
  } finally {
    if (browser) await browser.close();
    dev.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
