/**
 * CMF 规格汇总表自测（Phase 4 A · ZWORK-22）：分页 · 双击编辑 · ID 关联。
 *
 * 运行：npm run selftest:summary
 * 覆盖：8 条标注生成表格与卡片一致（C/M/F/N 映射、颜色列色点＋色名＋HEX）
 *      → 双向联动（点行定位标注＝锚点居中；点标注高亮行）
 *      → 双击行打开属性编辑（改部件名称/视图即时回表）
 *      → 右键菜单（删除 / 收回数据库 / 快速定位标签）
 *      → 超出页高自动分页（11 行 → 10+1 两页、页脚页码、跨页高亮）。
 * 产物：out/selftest-summary-table.png、out/selftest-summary-props.png、out/selftest-summary-pages.png
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { makeTestImage } from './make-test-image.mjs';
import { frameOf } from './lib/live-screen.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
mkdirSync(outDir, { recursive: true });

const TOOLBAR_H = 56;
const NAT_W = 1600;
const NAT_H = 1200;
const PORT = 5196;
const URL = `http://localhost:${PORT}`;

function assert(cond, msg) {
  if (!cond) throw new Error(`自测失败：${msg}`);
  console.log(`  ok ${msg}`);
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
  // 1. 测试图片 fixture
  const imgPath = join(outDir, 'product-sample.png');
  makeTestImage(imgPath);
  console.log(`[1/9] 测试产品图生成：${imgPath}`);

  // 2. 启动 dev server（独立端口 5196，避免与其它模块自测冲突）
  const dev = spawn(
    process.execPath,
    [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'],
    { cwd: root, stdio: 'ignore' },
  );
  let browser;
  try {
    await waitForServer(URL);
    console.log(`[2/9] dev server 就绪：${URL}`);

    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    const page = await context.newPage();
    await page.goto(URL);
    await page.setInputFiles('input[type=file]', imgPath);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });

    // 视图口径：屏幕 = 场景 × zoom + pan（自测钩子 __CMF_TEST__ 读实时值，不硬编码）
    const snap = () => page.evaluate(() => window.__CMF_TEST__.snapshot());
    const stageBox = async () => {
      const b = await page.locator('.stage').boundingBox();
      if (!b) throw new Error('舞台不可见');
      return b;
    };
    /** 自然像素 → 屏幕（实时：ZWORK-34 打点落列会扩画布＋自适应，静态视图值失效；
     *  产品图矩形原点 + fitScale → 场景坐标，纸面适配框 → 纸面坐标，再 × zoom + pan） */
    const toScreenNow = async ([ix, iy]) => {
      const s = await snap();
      const b = await stageBox();
      const img = s.scene?.imageRect ?? { x: 0, y: 0 };
      const f = frameOf(s);
      return {
        x: b.x + ((img.x + ix * s.fitScale) * f.k + f.ox) * s.view.zoom + s.view.pan.x,
        y: b.y + ((img.y + iy * s.fitScale) * f.k + f.oy) * s.view.zoom + s.view.pan.y,
      };
    };

    /** 打点＋填 P/C/M/F/N 后收卡：返回卡片实值（表格一致性比对基准） */
    const addAnnotation = async (nat, tag) => {
      const p = await toScreenNow(nat);
      await page.mouse.click(p.x, p.y);
      await page.waitForTimeout(250);
      const hex = await page.inputValue('.anno-card:not(.preview) .field.hex');
      await page.keyboard.type(`材料 ${tag}`);
      await page.keyboard.press('Tab');
      await page.keyboard.type(`工艺 ${tag}`);
      await page.keyboard.press('Tab');
      await page.keyboard.type(`备注 ${tag}`);
      // ZWORK-34 ①②：部件名称行 / 颜色名可编辑（卡片输入 → 汇总表双向同步；HEX 不动）
      const partName = `部件 ${tag}`;
      const colorName = tag === '1' ? '深海蓝' : `色名 ${tag}`;
      await page.fill('.anno-card:not(.preview) input[placeholder="点击输入部件名称"]', partName);
      await page.fill('.anno-card:not(.preview) input[placeholder="未命名色"]', colorName);
      const hexAfter = await page.inputValue('.anno-card:not(.preview) .field.hex');
      assert(hexAfter === hex, `#${tag} 改色名「${colorName}」不动 HEX（${hex}）`);
      await page.keyboard.press('Escape'); // 退出编辑态（不留覆盖层遮挡下一次打点）
      await page.waitForTimeout(150);
      await page.mouse.move(6, 6);
      return {
        hex,
        partName,
        colorName,
        material: `材料 ${tag}`,
        process: `工艺 ${tag}`,
        note: `备注 ${tag}`,
      };
    };

    // 3. 打 8 个点并填卡片字段（每行先右后左）
    const cols = [1100, 800, 500, 200];
    const expected = [];
    for (const y of [150, 450]) {
      for (const x of cols) {
        expected.push(await addAnnotation([x, y], String(expected.length + 1)));
      }
    }
    const ids = (await snap()).annotations.map((a) => a.id); // 创建顺序 = 编号 1..8
    assert(ids.length === 8, `打点 x8 完成（每点已填 C/M/F/N，第 8 点已退出编辑态）`);
    console.log('[3/9] 8 条标注就绪');

    // 4. 打开 CMF 规格汇总表：8 行与卡片一致
    await page.click('button:has-text("汇总表")');
    await page.waitForSelector('.sm-panel', { timeout: 5000 });
    assert((await page.locator('.sm-page').count()) === 1, '8 行未超出页高 → 单页');
    const rows = page.locator('.sm-row');
    assert((await rows.count()) === 8, '汇总表生成 8 行（与 8 条标注一一对应）');
    for (let i = 0; i < 8; i++) {
      const row = rows.nth(i);
      const idx = (await row.locator('.sm-idx').textContent())?.trim();
      const part = (await row.locator('.sm-part').textContent())?.trim();
      const cname = (await row.locator('.sm-cname').textContent())?.trim();
      const chex = (await row.locator('.sm-chex').textContent())?.trim();
      const mat = (await row.locator('.sm-text').nth(0).textContent())?.trim();
      const pro = (await row.locator('.sm-text').nth(1).textContent())?.trim();
      const vw = (await row.locator('.sm-view').textContent())?.trim();
      assert(
        idx === String(i + 1) &&
          part === expected[i].partName &&
          cname === expected[i].colorName &&
          chex === expected[i].hex &&
          mat === expected[i].material &&
          pro === expected[i].process &&
          vw === 'P1',
        `行 ${i + 1} 与卡片一致（#${idx} ${part} / ${cname} ${chex} · ${mat} · ${pro} · ${vw}）`,
      );
    }
    await page.screenshot({ path: join(outDir, 'selftest-summary-table.png') });
    console.log('[4/9] 表格↔卡片一致性通过');

    // 5. 双击行 → 打开属性编辑（ID 关联）：改部件名称/视图即时回表
    await rows.nth(2).dblclick();
    await page.waitForSelector('.sm-props', { timeout: 5000 });
    const dlgTitle = (await page.textContent('.sm-props .mh')) ?? '';
    assert(dlgTitle.includes('属性 · #3') && dlgTitle.includes('ID 关联'), `双击行打开属性编辑（${dlgTitle.trim().replace(/\s+/g, ' ')}）`);
    await page.fill('.sm-props input[placeholder="点击输入部件名称"]', '前壳扬声器网');
    await page.fill('.sm-props input[placeholder="P1"]', 'P2');
    await page.waitForTimeout(200);
    const part3 = (await rows.nth(2).locator('.sm-part').textContent())?.trim();
    const view3 = (await rows.nth(2).locator('.sm-view').textContent())?.trim();
    assert(part3 === '前壳扬声器网' && view3 === 'P2', `属性编辑即时回表（部件名称=${part3}、视图=${view3}）`);
    await page.screenshot({ path: join(outDir, 'selftest-summary-props.png') });
    await page.click('.sm-props .mf button:has-text("完成")');
    await page.waitForSelector('.sm-props', { state: 'detached', timeout: 5000 });
    console.log('[5/9] 双击属性编辑通过');

    // 6. 双向联动 · 点行定位标注：选中并把锚点平移居中（定位准确 = 锚点在舞台中心）
    const rowId5 = await rows.nth(5).getAttribute('data-row-id');
    await rows.nth(5).click();
    await page.waitForTimeout(250);
    const s5 = await snap();
    const b5 = await stageBox();
    const a5 = s5.annotations.find((a) => a.id === rowId5);
    const f5 = frameOf(s5);
    assert(s5.selectedId === rowId5, `点行选中对应标注（ID 关联：${rowId5?.slice(0, 8)}…）`);
    assert(
      !!a5 &&
        Math.abs(s5.view.pan.x - (b5.width / 2 - (a5.anchor.x * f5.k + f5.ox) * s5.view.zoom)) <= 1.5 &&
        Math.abs(s5.view.pan.y - (b5.height / 2 - (a5.anchor.y * f5.k + f5.oy) * s5.view.zoom)) <= 1.5,
      `点行定位标注：锚点平移居中（pan ${s5.view.pan.x.toFixed(1)},${s5.view.pan.y.toFixed(1)}）`,
    );
    console.log('[6/9] 点行定位标注通过');

    // 7. 双向联动 · 点标注高亮行：点画布锚点 → 汇总表对应行高亮
    // （定位视口内的可见锚点为目标，避开当前选中项，避免点到画布外）
    const s7 = await snap();
    const b7 = await stageBox();
    const f7 = frameOf(s7);
    const target = s7.annotations.find((a) => {
      const sx = b7.x + (a.anchor.x * f7.k + f7.ox) * s7.view.zoom + s7.view.pan.x;
      const sy = b7.y + (a.anchor.y * f7.k + f7.oy) * s7.view.zoom + s7.view.pan.y;
      return (
        a.id !== s7.selectedId &&
        sx > b7.x + 24 &&
        sx < b7.x + b7.width - 24 &&
        sy > b7.y + 24 &&
        sy < b7.y + b7.height - 24
      );
    });
    if (!target) throw new Error('自测失败：视口内无可见锚点可点选');
    const p7 = {
      x: b7.x + (target.anchor.x * f7.k + f7.ox) * s7.view.zoom + s7.view.pan.x,
      y: b7.y + (target.anchor.y * f7.k + f7.oy) * s7.view.zoom + s7.view.pan.y,
    };
    await page.mouse.click(p7.x, p7.y);
    await page.waitForTimeout(250);
    const activeId = await page.locator('.sm-row.active').getAttribute('data-row-id');
    assert(activeId === target.id, `点标注高亮行（.sm-row.active = ${activeId?.slice(0, 8)}…）`);
    console.log('[7/9] 点标注高亮行通过');

    // 8. 右键菜单：删除 / 收回数据库 / 快速定位标签
    await rows.nth(0).click({ button: 'right' });
    await page.waitForSelector('.sm-menu', { timeout: 5000 });
    const menuText = (await page.textContent('.sm-menu')) ?? '';
    assert(
      menuText.includes('删除') && menuText.includes('收回数据库') && menuText.includes('快速定位标签'),
      `右键菜单三项齐全（${menuText.replace(/\s+/g, ' ').trim()}）`,
    );
    await page.click('.sm-menu-item:has-text("删除")');
    await page.waitForTimeout(200);
    assert((await page.locator('.sm-row').count()) === 7, '删除：汇总表剩 7 行');
    assert((await snap()).count === 7, '删除：标注同步删除（ID 关联）');

    await page.locator('.sm-row').nth(0).click({ button: 'right' });
    await page.waitForSelector('.sm-menu', { timeout: 5000 });
    await page.click('.sm-menu-item:has-text("收回数据库")');
    await page.waitForSelector('.toast', { timeout: 5000 });
    const toast = (await page.textContent('.toast')) ?? '';
    assert(toast.includes('已收回数据库') && toast.includes('保留'), `收回数据库提示（${toast.trim()}）`);
    // ZWORK-42：颜色库浮层化（右停靠下线）——读色卡库计数前先开浮层，读完收起不挡画布
    await page.click('.toolbar .btn:has-text("颜色库")');
    await page.waitForSelector('.fpanel .cl-panel', { timeout: 5000 });
    const clCount = (await page.textContent('.cl-count')) ?? '';
    assert(clCount.includes('用户 1 色'), `收回数据库入库色卡库（${clCount.trim()}）`);
    await page.click('.toolbar .btn:has-text("颜色库")');
    await page.waitForSelector('.fpanel', { state: 'detached', timeout: 5000 });
    assert((await page.locator('.sm-row').count()) === 7, '收回数据库：入库不删行');
    await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 });

    const rowId0 = await page.locator('.sm-row').nth(0).getAttribute('data-row-id');
    await page.locator('.sm-row').nth(0).click({ button: 'right' });
    await page.waitForSelector('.sm-menu', { timeout: 5000 });
    await page.click('.sm-menu-item:has-text("快速定位标签")');
    await page.waitForTimeout(250);
    const s8 = await snap();
    const b8 = await stageBox();
    const a8 = s8.annotations.find((a) => a.id === rowId0);
    const f8 = frameOf(s8);
    assert(
      !!a8 &&
        Math.abs(s8.view.pan.x - (b8.width / 2 - (a8.anchor.x * f8.k + f8.ox) * s8.view.zoom)) <= 1.5 &&
        Math.abs(s8.view.pan.y - (b8.height / 2 - (a8.anchor.y * f8.k + f8.oy) * s8.view.zoom)) <= 1.5,
      '快速定位标签：锚点平移居中',
    );
    console.log('[8/9] 右键菜单三项通过');

    // 9. 超出页高自动分页：7 + 4 = 11 行 → 10 + 1 两页
    await page.click('.zc-btn.fit'); // 「适应」归一视图，保证后续打点落点在舞台内
    await page.waitForTimeout(250);
    for (const x of cols) {
      await addAnnotation([x, 750], 'P');
    }
    await page.waitForTimeout(250);
    assert((await page.locator('.sm-page').count()) === 2, '11 行超出页高 → 自动分页 2 页');
    assert((await page.locator('.sm-page[data-page="1"] .sm-row').count()) === 10, '第 1 页 10 行');
    assert((await page.locator('.sm-page[data-page="2"] .sm-row').count()) === 1, '第 2 页 1 行');
    const foot1 = (await page.textContent('.sm-page[data-page="1"] .sm-page-foot')) ?? '';
    const foot2 = (await page.textContent('.sm-page[data-page="2"] .sm-page-foot')) ?? '';
    assert(foot1.includes('第 1 / 2 页') && foot2.includes('第 2 / 2 页'), `页脚页码正确（${foot1.trim()} / ${foot2.trim()}）`);
    // 跨页高亮：点第 2 页行 → 该行高亮（点标注高亮行跨页同理）
    await page.locator('.sm-page[data-page="2"] .sm-row').click();
    await page.waitForTimeout(250);
    assert(
      (await page.locator('.sm-page[data-page="2"] .sm-row.active').count()) === 1,
      '第 2 页行点击高亮（跨页定位）',
    );
    await page.screenshot({ path: join(outDir, 'selftest-summary-pages.png') });
    console.log('[9/9] 分页通过 · 截图：out/selftest-summary-table.png / -props.png / -pages.png');
    console.log('自测全部通过');
  } finally {
    if (browser) await browser.close().catch(() => {});
    dev.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
