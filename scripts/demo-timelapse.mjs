/**
 * Finis 操作演示视频（顺序快照合成版）：
 * 导入产品图 → 打点（填 C/M/F/N）→ 取色（吸管/框选）→ 一键整理 → 导出 PNG。
 * 所有截图主线程顺序执行（与 selftest 同工况），停顿中 300ms 连拍。
 * 运行：node scripts/demo-timelapse.mjs
 * 产物：out/finis-demo.mp4（5fps 合成）
 */
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { makeTestImage } from './make-test-image.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
const framesDir = join(outDir, 'demo-frames-seq');
const FFMPEG = join(process.env.LOCALAPPDATA ?? '', 'Temp', 'opencode', 'ffbin', 'node_modules', 'ffmpeg-static', 'ffmpeg.exe');

rmSync(framesDir, { recursive: true, force: true });
mkdirSync(framesDir, { recursive: true });

const TOOLBAR_H = 56;
const NAT_W = 1600;
const NAT_H = 1200;
const PORT = 5193;
const URL = `http://localhost:${PORT}`;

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

let page;
let snapIdx = 0;
async function snap() {
  const n = String(snapIdx++).padStart(4, '0');
  await page
    .screenshot({ path: join(framesDir, `frame-${n}.png`), timeout: 8000 })
    .catch((e) => console.log('  截图失败:', e.message.split('\n')[0]));
}
/** 停顿并连拍（300ms/帧），保持视频时间连续 */
async function snapSleep(ms, gap = 300) {
  const end = Date.now() + ms;
  for (;;) {
    await snap();
    const left = end - Date.now();
    if (left <= 0) break;
    await sleep(Math.min(gap, left));
  }
}

async function main() {
  const imgPath = join(outDir, 'product-sample.png');
  makeTestImage(imgPath);
  console.log('[1/7] 产品图就绪');

  const dev = spawn(
    process.execPath,
    [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'],
    { cwd: root, stdio: 'ignore' },
  );
  let browser;
  try {
    await waitForServer(URL);
    console.log('[2/7] dev server 就绪');

    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    page = await context.newPage();
    await page.goto(URL);
    await snapSleep(1800);

    // ===== 导入产品图 =====
    await page.setInputFiles('input[type=file]', imgPath);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });
    await snapSleep(2200);
    console.log('[3/7] 导入产品图完成');

    const fitScale = Math.min(1440 / NAT_W, (900 - TOOLBAR_H) / NAT_H, 1);
    const sceneW = NAT_W * fitScale;
    const sceneH = NAT_H * fitScale;
    const stageBox = await page.locator('.stage').boundingBox();
    const zoom = Math.min(stageBox.width / sceneW, stageBox.height / sceneH, 1);
    const panX = stageBox.x + (stageBox.width - sceneW * zoom) / 2;
    const panY = stageBox.y + (stageBox.height - sceneH * zoom) / 2;
    const toScreen = (ix, iy) => ({
      x: panX + ix * fitScale * zoom,
      y: panY + iy * fitScale * zoom,
    });
    const clickAt = async (ix, iy, pause = 800) => {
      const p = toScreen(ix, iy);
      await page.mouse.move(p.x, p.y, { steps: 8 });
      await snap();
      await page.mouse.click(p.x, p.y);
      await snapSleep(pause);
    };

    // ===== 打点＋填卡 =====
    await page.click('.toolbar >> text=打点');
    await snapSleep(500);
    await clickAt(950, 150);
    await page.fill('.anno-card .row:has-text("M:") input.field', '铝合金 ADC12');
    await snapSleep(450);
    await page.fill('.anno-card .row:has-text("F:") input.field', '阳极氧化 二次着色');
    await snapSleep(450);
    await page.fill('.anno-card .row:has-text("N:") input.field', '色差 ΔE≤1.0');
    await snapSleep(700);
    await page.click('.anno-card >> text=完成');
    await snapSleep(900);

    await clickAt(650, 150);
    await page.fill('.anno-card .row:has-text("M:") input.field', 'PC 透明件');
    await snapSleep(700);
    await page.click('.anno-card >> text=完成');
    await snapSleep(900);

    await clickAt(950, 600);
    await snapSleep(1000);
    console.log('[4/7] 打点 x3 ＋ 填卡完成');

    // ===== 取色 =====
    await page.click('.toolbar >> text=吸管');
    await snapSleep(500);
    await clickAt(800, 600, 1300);
    await page.click('.toolbar >> text=框选');
    await snapSleep(500);
    const b0 = toScreen(350, 350);
    const b1 = toScreen(520, 470);
    await page.mouse.move(b0.x, b0.y, { steps: 6 });
    await page.mouse.down();
    await page.mouse.move(b1.x, b1.y, { steps: 12 });
    await snapSleep(350);
    await page.mouse.up();
    await snapSleep(1300);
    console.log('[5/7] 取色完成');

    // ===== 一键整理 =====
    await page.click('.toolbar >> text=一键整理');
    await page.waitForSelector('.toast', { timeout: 5000 });
    await snapSleep(3000);
    console.log('[6/7] 一键整理完成');

    // ===== 导出 PNG =====
    await page.click('.toolbar >> text=选择');
    await snapSleep(400);
    await page.click('.toolbar >> text=导出');
    await snapSleep(1600);
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      page.click('.modal .mf .btn.primary'),
    ]);
    await download.saveAs(join(outDir, 'demo-export.png'));
    await snapSleep(2400);
    console.log('[7/7] 导出 PNG 完成');

    await snapSleep(1000);
    await context.close();
  } finally {
    await browser?.close().catch(() => {});
    dev.kill();
  }

  // 合成 mp4（5fps）
  const mp4Out = join(outDir, 'finis-demo.mp4');
  await new Promise((resolve, reject) => {
    const ff = spawn(
      FFMPEG,
      ['-y', '-framerate', '5', '-i', join(framesDir, 'frame-%04d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', '-movflags', '+faststart', mp4Out],
      { stdio: 'ignore' },
    );
    ff.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('ffmpeg 合成失败: ' + code))));
  });
  console.log(`视频(mp4)：${mp4Out}（${snapIdx} 帧 @5fps ≈ ${Math.round(snapIdx / 5)}s）`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
