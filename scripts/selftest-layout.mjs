/**
 * 开发自测（Phase 4 D 版式画布与 DPI 导出 · ZWORK-25）：npm run dev 走浏览器——
 * 导入产品图 → 右侧面板「版式」页签 → A4 纵向 300DPI 导出 = 2480×3508px（验收）→
 * 横向对调 = 3508×2480px → 16:9 / 1:1 各一例尺寸正确 → DPI 150 调节生效 →
 * 版式页上打点取色不漂移（内容适配框换算）→ 自适应回旧倍率口径（画布显示尺寸×倍率）。
 *
 * 运行：npm run selftest:layout
 * 产物：out/selftest-layout-*.png、out/selftest-layout-*.pdf
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { makeTestImage } from './make-test-image.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
mkdirSync(outDir, { recursive: true });

const TOOLBAR_H = 56;
const NAT_W = 1600;
const NAT_H = 1200;
const PORT = 5174;
const URL = `http://localhost:${PORT}`;

function assert(cond, msg) {
  if (!cond) throw new Error(`自测失败：${msg}`);
  console.log(`  ✓ ${msg}`);
}

function latin1(buf) {
  return Buffer.from(buf).toString('latin1');
}

function pngSize(path) {
  const buf = readFileSync(path);
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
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

async function downloadAs(page, trigger, path) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 60000 }),
    trigger(),
  ]);
  await download.saveAs(path);
  return download.suggestedFilename();
}

/** 打开导出弹窗并导出 PNG 成品到 path（格式显式切 PNG，与前序用例解耦） */
async function exportPng(page, path) {
  await page.click('.toolbar >> text=导出');
  await page.waitForSelector('.modal');
  await page.click('.modal .seg >> text=PNG');
  await downloadAs(page, () => page.click('.modal .mf .btn.primary'), path);
  await page.waitForSelector('.toast');
  await page.waitForSelector('.modal', { state: 'detached', timeout: 5000 });
}

/** mm → pt（与 core/layoutCanvas 同口径） */
const MM_PT = 72 / 25.4;

async function main() {
  // 1. 测试图片 fixture
  const imgPath = join(outDir, 'product-sample.png');
  makeTestImage(imgPath);
  console.log(`[1/7] 测试产品图生成：${imgPath}`);

  // 2. 启动 dev server
  const dev = spawn(
    process.execPath,
    [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'],
    { cwd: root, stdio: 'ignore' },
  );
  let browser;
  try {
    await waitForServer(URL);
    console.log(`[2/7] dev server 就绪：${URL}`);

    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto(URL);
    await page.setInputFiles('input[type=file]', imgPath);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });

    // 导入「适应窗口」场景尺寸（与 App.tsx 同口径：window.innerWidth × innerHeight-56）
    const fitScale = Math.min(1440 / NAT_W, (900 - TOOLBAR_H) / NAT_H, 1);
    const sceneW = NAT_W * fitScale;
    const sceneH = NAT_H * fitScale;

    // 3. 右侧面板「版式」页签
    await page.click('.rdock-tab:has-text("版式")');
    await page.waitForSelector('.lp');
    assert(await page.isVisible('.lp-grid'), '右侧面板「版式」页签打开（画布版式比例九宫格）');
    const dpiValue = await page.inputValue('.lp-num');
    assert(dpiValue === '300', `导出 DPI 默认 300（实际 ${dpiValue}）`);
    await page.screenshot({ path: join(outDir, 'selftest-layout-panel.png') });
    console.log('[3/7] 版式面板 OK');

    // 4. A4 纵向 300DPI（验收口径）
    await page.click('.lp-pill:text-is("A4")');
    await page.waitForTimeout(150);
    await page.click('.lp-seg-btn:has-text("纵向")');
    let preview = (await page.textContent('.lp-size')).trim();
    assert(preview === '2480 × 3508 px', `A4 纵向 300DPI 预览 = 2480×3508px（实际 ${preview}）`);
    await page.screenshot({ path: join(outDir, 'selftest-layout-a4.png') });

    // 版式页上打点取色不漂移：内容适配框（contain 居中）＋适应窗口视图换算
    const stageBox = await page.locator('.stage').boundingBox();
    const pageW = 210 * MM_PT;
    const pageH = 297 * MM_PT;
    const k = Math.min(pageW / sceneW, pageH / sceneH);
    const ox = (pageW - sceneW * k) / 2;
    const oy = (pageH - sceneH * k) / 2;
    const zoom = Math.min(stageBox.width / pageW, stageBox.height / pageH, 1);
    const panX = (stageBox.width - pageW * zoom) / 2;
    const panY = (stageBox.height - pageH * zoom) / 2;
    const clickX = (800 * fitScale * k + ox) * zoom + panX + stageBox.x;
    const clickY = (600 * fitScale * k + oy) * zoom + panY + stageBox.y;
    await page.mouse.click(clickX, clickY);
    await page.waitForSelector('.anno-card', { timeout: 5000 });
    const hex = await page.inputValue('.anno-card .hex');
    assert(hex === '#6E7F93', `版式页打点取色 HEX 正确（${hex}，坐标经版式适配框换算）`);

    await exportPng(page, join(outDir, 'selftest-layout-a4-portrait.png'));
    let size = pngSize(join(outDir, 'selftest-layout-a4-portrait.png'));
    assert(size.w === 2480 && size.h === 3508, `A4 纵向 300DPI 导出 = 2480×3508px（实际 ${size.w}×${size.h}）`);

    // 固定版式弹窗走 DPI 口径（无倍率），PDF 页面 = 物理 A4（210×297mm）
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    assert(await page.isVisible('.modal .lb:has-text("导出尺寸")'), '固定版式弹窗显示「导出尺寸」（版式尺寸×DPI/72）');
    await page.click('.modal .seg >> text=PDF');
    const pdfPath = join(outDir, 'selftest-layout-a4.pdf');
    await downloadAs(page, () => page.click('.modal .mf .btn.primary'), pdfPath);
    await page.waitForSelector('.toast');
    await page.waitForSelector('.modal', { state: 'detached', timeout: 5000 });
    const pdfText = latin1(readFileSync(pdfPath));
    assert(
      pdfText.includes('/MediaBox [0 0 595.28 841.89]'),
      'A4 版式 PDF 页面 = 物理 A4（595.28×841.89pt = 210×297mm）',
    );
    console.log('[4/7] A4 纵向 OK');

    // 5. A4 横向（对调）
    await page.click('.lp-seg-btn:has-text("横向")');
    await page.waitForTimeout(150);
    preview = (await page.textContent('.lp-size')).trim();
    assert(preview === '3508 × 2480 px', `A4 横向 300DPI 预览 = 3508×2480px（实际 ${preview}）`);
    await exportPng(page, join(outDir, 'selftest-layout-a4-landscape.png'));
    size = pngSize(join(outDir, 'selftest-layout-a4-landscape.png'));
    assert(size.w === 3508 && size.h === 2480, `A4 横向 300DPI 导出 = 3508×2480px（实际 ${size.w}×${size.h}）`);
    console.log('[5/7] A4 横向（对调）OK');

    // 6. 16:9 / 1:1 各一例 + DPI 150 调节
    await page.click('.lp-pill:text-is("16:9")');
    await page.waitForTimeout(150);
    preview = (await page.textContent('.lp-size')).trim();
    assert(preview === '4000 × 2250 px', `16:9 横向 300DPI 预览 = 4000×2250px（实际 ${preview}）`);
    await exportPng(page, join(outDir, 'selftest-layout-169.png'));
    size = pngSize(join(outDir, 'selftest-layout-169.png'));
    assert(size.w === 4000 && size.h === 2250, `16:9 横向 300DPI 导出 = 4000×2250px（实际 ${size.w}×${size.h}）`);

    await page.click('.lp-pill:text-is("1:1")');
    await page.waitForTimeout(150);
    preview = (await page.textContent('.lp-size')).trim();
    assert(preview === '3000 × 3000 px', `1:1 300DPI 预览 = 3000×3000px（实际 ${preview}）`);
    await page.fill('.lp-num', '150');
    await page.locator('.lp-num').blur();
    await page.waitForTimeout(150);
    preview = (await page.textContent('.lp-size')).trim();
    assert(preview === '1500 × 1500 px', `1:1 150DPI 预览 = 1500×1500px（DPI 可调生效，实际 ${preview}）`);
    await page.fill('.lp-num', '300');
    await page.locator('.lp-num').blur();
    console.log('[6/7] 16:9 / 1:1 / DPI 调节 OK');

    // 7. 自适应 = 旧倍率口径（画布显示尺寸×倍率）
    await page.click('.lp-pill:text-is("自适应")');
    await page.waitForTimeout(150);
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    assert(await page.isVisible('.modal .seg:has-text("1x")'), '自适应弹窗回旧倍率口径（1x/2x/4x）');
    await page.click('.modal .seg >> text=PNG');
    await page.click('.modal .seg >> text=1x');
    await downloadAs(page, () => page.click('.modal .mf .btn.primary'), join(outDir, 'selftest-layout-adaptive.png'));
    await page.waitForSelector('.toast');
    await page.waitForSelector('.modal', { state: 'detached', timeout: 5000 });
    size = pngSize(join(outDir, 'selftest-layout-adaptive.png'));
    const expW = Math.round(sceneW);
    const expH = Math.round(sceneH);
    assert(
      size.w === expW && size.h === expH,
      `自适应 1x 导出 = 画布显示尺寸×1（旧口径一致，${size.w}×${size.h} = ${expW}×${expH}）`,
    );
    console.log('[7/7] 自适应旧口径 OK');

    console.log('自测全部通过 ✅');
  } finally {
    await browser?.close();
    dev.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
