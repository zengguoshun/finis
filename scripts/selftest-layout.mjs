/**
 * 开发自测（ZWORK-42 版式简化 · 修订①：全局固定 A4 横版纸面 + DPI 入导出弹窗）：
 * npm run dev 走浏览器——
 * 导入产品图 → 画布纸面固定 A4 横（无版式比例/方向切换）→ 导出弹窗 DPI 控件（缺省 300）
 * → 300DPI 导出 = 3508×2480px（验收口径）→ DPI 150 调节生效 = 1754×1240px →
 * 纸面上打点取色不漂移（内容适配框换算）→ PDF 页面 = 物理 A4 横版（841.89×595.28pt）→
 * 工具栏「颜色库」浮层行为（开 → 拖头位移 → 再点收起，Esc 不参与）。
 *
 * 运行：npm run selftest:layout
 * 产物：out/selftest-layout-a4.png、out/selftest-layout-a4-300dpi.png、out/selftest-layout-dpi150.png、
 *      out/selftest-layout-a4.pdf、out/selftest-layout-float.png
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
/** A4 横版纸面（pt）：297×210mm */
const PAGE_W = 297 * MM_PT;
const PAGE_H = 210 * MM_PT;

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

    // 3. 纸面固定 A4 横（修订①）：无版式比例/方向切换，画布所见 = 导出成品
    assert(
      (await page.locator('.toolbar .btn:has-text("版式")').count()) === 0,
      '工具栏无「版式」按钮（版式浮层随修订①退役）',
    );
    assert(
      (await page.locator('.lp-grid').count()) === 0,
      '画布无版式比例九宫格（自适应/A0/A3/A4/16:9/1:1 选项退役）',
    );
    await page.screenshot({ path: join(outDir, 'selftest-layout-a4.png') });
    console.log('[3/7] 纸面固定 A4 横 OK（无版式选项）');

    // 4. 导出弹窗 DPI 控件（缺省 300）＋ 300DPI = 3508×2480px（验收口径）
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    assert(await page.isVisible('.modal .exp-dpi'), 'DPI 控件在导出弹窗（占原「倍率」区）');
    const dpiValue = await page.inputValue('.modal .exp-num');
    assert(dpiValue === '300', `导出 DPI 默认 300（实际 ${dpiValue}）`);
    assert(
      (await page.locator('.modal .seg:has-text("1x")').count()) === 0,
      '倍率 seg（1x/2x/4x）已退役',
    );
    const sizeHint = (await page.textContent('.modal .lb:has-text("导出尺寸") ~ .hint')) ?? '';
    assert(
      sizeHint.includes('3508 × 2480'),
      `导出尺寸预览 = 3508×2480px（A4 横版纸面 × 300DPI/72，实际「${sizeHint.trim()}」）`,
    );
    await page.screenshot({ path: join(outDir, 'selftest-layout-export-dialog.png') });
    await page.click('.modal .mf .btn:has-text("取消")');
    await page.waitForSelector('.modal', { state: 'detached', timeout: 5000 });

    await exportPng(page, join(outDir, 'selftest-layout-a4-300dpi.png'));
    let size = pngSize(join(outDir, 'selftest-layout-a4-300dpi.png'));
    assert(
      size.w === 3508 && size.h === 2480,
      `300DPI 导出 = 3508×2480px（实际 ${size.w}×${size.h}）`,
    );

    // 纸面上打点取色不漂移：内容适配框（contain 居中）＋适应窗口视图换算
    const stageBox = await page.locator('.stage').boundingBox();
    const k = Math.min(PAGE_W / sceneW, PAGE_H / sceneH);
    const ox = (PAGE_W - sceneW * k) / 2;
    const oy = (PAGE_H - sceneH * k) / 2;
    const zoom = Math.min(stageBox.width / PAGE_W, stageBox.height / PAGE_H, 1);
    const panX = (stageBox.width - PAGE_W * zoom) / 2;
    const panY = (stageBox.height - PAGE_H * zoom) / 2;
    const clickX = (800 * fitScale * k + ox) * zoom + panX + stageBox.x;
    const clickY = (600 * fitScale * k + oy) * zoom + panY + stageBox.y;
    await page.mouse.click(clickX, clickY);
    await page.waitForSelector('.anno-card', { timeout: 5000 });
    const hex = (await page.evaluate(() => window.__CMF_TEST__.snapshot())).annotations.at(-1).hex;
    assert(hex === '#6E7F93', `纸面上打点取色 HEX 正确（${hex}，坐标经纸面适配框换算）`);
    console.log('[4/7] 300DPI = 3508×2480px + 纸面打点取色 OK');

    // 5. DPI 150 调节生效（slider ＋ 数值输入双通道）
    await page.keyboard.press('Escape');
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    await page.fill('.modal .exp-num', '150');
    await page.locator('.modal .exp-num').blur();
    await page.waitForTimeout(150);
    const hint150 = (await page.textContent('.modal .lb:has-text("导出尺寸") ~ .hint')) ?? '';
    assert(
      hint150.includes('1754 × 1240'),
      `DPI 150 预览 = 1754×1240px（DPI 可调生效，实际「${hint150.trim()}」）`,
    );
    await page.click('.modal .seg >> text=PNG');
    await downloadAs(
      page,
      () => page.click('.modal .mf .btn.primary'),
      join(outDir, 'selftest-layout-dpi150.png'),
    );
    await page.waitForSelector('.toast');
    await page.waitForSelector('.modal', { state: 'detached', timeout: 5000 });
    size = pngSize(join(outDir, 'selftest-layout-dpi150.png'));
    assert(size.w === 1754 && size.h === 1240, `150DPI 导出 = 1754×1240px（实际 ${size.w}×${size.h}）`);
    // 复原 300（后续 PDF 断言口径）
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    await page.fill('.modal .exp-num', '300');
    await page.locator('.modal .exp-num').blur();
    await page.waitForTimeout(150);
    console.log('[5/7] DPI 调节（slider］数值输入）OK');

    // 6. PDF 页面 = 物理 A4 横版（841.89×595.28pt = 297×210mm）
    await page.click('.modal .seg >> text=PDF');
    const pdfPath = join(outDir, 'selftest-layout-a4.pdf');
    await downloadAs(page, () => page.click('.modal .mf .btn.primary'), pdfPath);
    await page.waitForSelector('.toast');
    await page.waitForSelector('.modal', { state: 'detached', timeout: 5000 });
    const pdfText = latin1(readFileSync(pdfPath));
    assert(
      pdfText.includes('/MediaBox [0 0 841.89 595.28]'),
      'A4 横版 PDF 页面 = 物理纸面（841.89×595.28pt = 297×210mm）',
    );
    console.log('[6/7] PDF = 物理 A4 横版 OK');

    // 7. 工具栏「颜色库」浮层行为：开 → 拖头位移 → 再点收起（Esc 不参与，拍板②）
    await page.click('.toolbar .btn:has-text("颜色库")');
    await page.waitForSelector('.fpanel', { timeout: 5000 });
    assert(await page.isVisible('.fpanel .cl-panel'), '「颜色库」浮层打开（缺省贴右上）');
    const before = await page.locator('.fpanel').boundingBox();
    const head = await page.locator('.fpanel-head').boundingBox();
    await page.mouse.move(head.x + head.width / 2, head.y + head.height / 2);
    await page.mouse.down();
    await page.mouse.move(head.x + head.width / 2 - 120, head.y + head.height / 2 + 80, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    const after = await page.locator('.fpanel').boundingBox();
    assert(
      Math.abs(after.x - (before.x - 120)) < 3 && Math.abs(after.y - (before.y + 80)) < 3,
      `浮层壳头拖动位移跟手（Δ ${Math.round(after.x - before.x)},${Math.round(after.y - before.y)}）`,
    );
    await page.screenshot({ path: join(outDir, 'selftest-layout-float.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    assert(await page.isVisible('.fpanel'), 'Esc 不关浮层（收起只走按钮，拍板②）');
    await page.click('.toolbar .btn:has-text("颜色库")');
    await page.waitForSelector('.fpanel', { state: 'detached', timeout: 5000 });
    assert((await page.locator('.fpanel').count()) === 0, '再点工具栏按钮收起浮层');
    console.log('[7/7] 颜色库浮层（开/拖动/收起）OK');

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
