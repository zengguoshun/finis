/**
 * 开发自测（Phase 4 B · ZWORK-23 多视图与跨视图编号顺延）：
 * 导入产品图 P1 打 4 点（#1-#4）→「＋ 视图」加 P2（编号顺延 #5）→ P2 打点得 #5 →
 * 视图切换不丢标注（P1 4 条 / P2 1 条）→ 跨视图定位浮层跳转（汇总表点行切回 P1 并锚点居中）。
 *
 * 运行：npm run selftest:multiview
 * 产物：out/selftest-multiview-*.png（应用截图）
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { makeTestImage } from './make-test-image.mjs';
import { makeClownImage } from './make-clown-image.mjs';
import { frameOf, makeMapper } from './lib/live-screen.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
mkdirSync(outDir, { recursive: true });

const PORT = 5173;
const URL = `http://localhost:${PORT}`;

function assert(cond, msg) {
  if (!cond) throw new Error(`自测失败：${msg}`);
  console.log(`  ✓ ${msg}`);
}

async function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() < start + timeoutMs) {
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

/** 点按钮 → 文件选择（与 selftest 同口径） */
async function pickFile(page, buttonText, filePath) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 10000 }),
    page.getByRole('button', { name: buttonText }).click(),
  ]);
  await chooser.setFiles(filePath);
}

async function main() {
  const img1 = join(outDir, 'mv-view1.png');
  const img2 = join(outDir, 'mv-view2.png');
  makeTestImage(img1);
  makeClownImage(img2);
  console.log('[1/7] fixtures 生成（P1 / P2 两张产品图）');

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
    // 实时屏幕映射（ZWORK-34）：打点即入列会按需扩展画布＋自动「适应窗口」，静态视图值失效，
    // 每次点击前现算（toScreen = 产品图自然像素 → page 坐标；sceneToScreen = 场景坐标 → page 坐标）
    const { snap, toScreen, sceneToScreen } = makeMapper(page);
    await page.goto(URL);
    console.log('[2/7] dev server 就绪');

    // 1. 导入 P1，打 4 点（#1-#4）；打点坐标为产品图自然像素，逐点现算映射
    await pickFile(page, '导入图片', img1);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });
    await page.waitForSelector('.view-bar', { timeout: 5000 });
    for (const [ix, iy] of [
      [300, 300],
      [600, 300],
      [300, 600],
      [600, 600],
    ]) {
      const pt = await toScreen(ix, iy);
      await page.mouse.click(pt.x, pt.y);
      await page.keyboard.press('Escape'); // 退出编辑态（卡体常驻，继续打点不被覆盖层拦）
      await page.waitForTimeout(150); // 扩展＋「适应窗口」落定后再算下一点
    }
    let s = await snap();
    assert(s.viewLabel === 'P1', `首图 = P1 视图（${s.viewLabel}）`);
    assert(
      JSON.stringify(s.views[0].indexes) === '[1,2,3,4]',
      `P1 打点编号连续 #1-#4（${s.views[0].indexes.join(',')}）`,
    );
    assert(s.nextIndex === 5, `下一编号 #5（编号顺延提示 ${s.nextIndex}）`);
    const chipText = await page.textContent('.view-next-chip');
    assert(chipText.includes('P1 视图') && chipText.includes('#5'), `视图条提示「${chipText.trim()}」`);
    console.log('[3/7] P1 打点 #1-#4 OK');

    // 2. 「＋ 视图」加 P2：编号顺延（首标 #5）
    await pickFile(page, '＋ 视图', img2);
    await page.waitForFunction(
      () => window.__CMF_TEST__.snapshot().views.length === 2,
      undefined,
      { timeout: 15000 },
    );
    await page.waitForTimeout(300); // P2 首显「适应窗口」落定（各视图各自 imageRect / view）
    s = await snap();
    assert(
      s.views.map((v) => v.label).join(',') === 'P1,P2',
      `视图标记顺延 P1,P2（${s.views.map((v) => v.label).join(',')}）`,
    );
    assert(s.viewLabel === 'P2', '添加后自动切到 P2');
    assert(s.nextIndex === 5, `添加视图不重置编号（仍 #${s.nextIndex}）`);

    const p2 = await toScreen(400, 400);
    await page.mouse.click(p2.x, p2.y);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    s = await snap();
    assert(
      s.views[1].indexes.join(',') === '5',
      `P2 首标 #5（跨视图编号顺延：P2 ${s.views[1].indexes.join(',')}）`,
    );
    await page.screenshot({ path: join(outDir, 'selftest-multiview-p2.png') });
    console.log('[4/7] ＋ 视图 P2 · 首标 #5 OK');

    // 3. 视图切换不丢标注
    await page.getByRole('button', { name: 'P1', exact: true }).click();
    s = await snap();
    assert(s.viewLabel === 'P1' && s.count === 4, `切回 P1：标注保留（${s.count} 条）`);
    await page.getByRole('button', { name: 'P2', exact: true }).click();
    s = await snap();
    assert(s.viewLabel === 'P2' && s.count === 1, `切到 P2：标注保留（${s.count} 条）`);
    console.log('[5/7] 视图切换不丢标注 OK');

    // 4. 跨视图定位浮层：选中锚点出浮层（#N · X%/Y%）
    const a = s.annotations[0];
    const as = await sceneToScreen(a.anchor.x, a.anchor.y);
    await page.mouse.click(as.x, as.y);
    await page.waitForSelector('.locate-chip', { timeout: 5000 });
    const lc = await page.textContent('.locate-chip');
    assert(
      lc.includes(`#${a.index}`) && lc.includes('X ') && lc.includes('Y '),
      `定位浮层内容 = #N · X% · Y%（${lc.replace(/\s+/g, ' ').trim()}）`,
    );
    await page.screenshot({ path: join(outDir, 'selftest-multiview-locate.png') });
    console.log('[6/7] 跨视图定位浮层内容 OK');

    // 5. 点击跳转对应视图与锚点：汇总表点 P1 的行 → 切回 P1 并锚点居中
    await page.getByRole('button', { name: '汇总表' }).click();
    await page.waitForSelector('.sm-panel', { timeout: 5000 });
    await page.locator('.sm-row').first().click(); // 行按编号升序：首行 = #1（P1）
    await page.waitForTimeout(300);
    s = await snap();
    assert(s.viewLabel === 'P1', `点行跳转对应视图（当前 ${s.viewLabel}）`);
    const t1 = s.annotations.find((x) => x.index === 1);
    const ft = frameOf(s);
    const c1 = {
      x: s.view.zoom * (t1.anchor.x * ft.k + ft.ox) + s.view.pan.x,
      y: s.view.zoom * (t1.anchor.y * ft.k + ft.oy) + s.view.pan.y,
    };
    const stage = await page.locator('.stage').boundingBox();
    assert(
      Math.abs(c1.x - stage.width / 2) < 2 && Math.abs(c1.y - stage.height / 2) < 2,
      `锚点平移居中（偏移 ${c1.x - stage.width / 2},${c1.y - stage.height / 2} ≤ 2px）`,
    );
    await page.screenshot({ path: join(outDir, 'selftest-multiview-summary.png') });
    console.log('[7/7] 跨视图定位跳转 OK · 截图：out/selftest-multiview-*.png');

    console.log('多视图自测全部通过 ✓');
  } finally {
    await browser?.close();
    dev.kill();
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
