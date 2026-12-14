/**
 * CMF-FLOW 操作演示视频录制：
 * 导入产品图 → 打点（填 C/M/F/N）→ 取色（吸管/框选）→ 一键整理 → 导出 PNG。
 * 运行：node scripts/demo-video.mjs
 * 产物：out/finis-demo.webm / out/finis-demo.mp4（若 ffmpeg 转码可用）
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, renameSync, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { makeTestImage } from './make-test-image.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
const videoDir = join(outDir, 'demo-video');
mkdirSync(videoDir, { recursive: true });

const TOOLBAR_H = 56;
const NAT_W = 1600;
const NAT_H = 1200;
const PORT = 5193;
const URL = `http://localhost:${PORT}`;
const FFMPEG = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'ffmpeg-1013', 'ffmpeg-win64.exe');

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
  // 1. 测试产品图
  const imgPath = join(outDir, 'product-sample.png');
  makeTestImage(imgPath);
  console.log('[1/7] 产品图就绪');

  // 2. dev server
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
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      recordVideo: { dir: videoDir, size: { width: 1440, height: 900 } },
    });
    const page = await context.newPage();
    await page.goto(URL);
    await sleep(2000); // 空画布开场

    // ===== 3. 导入产品图 =====
    await page.setInputFiles('input[type=file]', imgPath);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });
    await sleep(2500);
    console.log('[3/7] 导入产品图完成');

    // 场景 → 屏幕换算（与 selftest-tidy 同口径）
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
    const clickAt = async (ix, iy, pause = 900) => {
      const p = toScreen(ix, iy);
      await page.mouse.move(p.x, p.y, { steps: 8 });
      await page.mouse.click(p.x, p.y);
      await sleep(pause);
    };

    // ===== 4. 打点＋填卡（2 个点收起，第 3 个保持编辑）=====
    await page.click('.toolbar >> text=打点');
    await sleep(600);
    await clickAt(950, 150);
    await page.fill('.anno-card .row:has-text("M:") input.field', '铝合金 ADC12');
    await sleep(500);
    await page.fill('.anno-card .row:has-text("F:") input.field', '阳极氧化 二次着色');
    await sleep(500);
    await page.fill('.anno-card .row:has-text("N:") input.field', '色差 ΔE≤1.0');
    await sleep(800);
    await page.click('.anno-card >> text=完成');
    await sleep(1000);

    await clickAt(650, 150);
    await page.fill('.anno-card .row:has-text("M:") input.field', 'PC 透明件');
    await sleep(800);
    await page.click('.anno-card >> text=完成');
    await sleep(1000);

    await clickAt(950, 600); // 第 3 点保持编辑态
    await sleep(1200);
    console.log('[4/7] 打点 x3 ＋ 填卡完成');

    // ===== 5. 取色：吸管单击 → C 行更新 =====
    await page.click('.toolbar >> text=吸管');
    await sleep(600);
    await clickAt(800, 600, 1500); // 吸管写入编辑中卡片 C 行
    // 框选均值取色 → 新建标注
    await page.click('.toolbar >> text=框选');
    await sleep(600);
    const b0 = toScreen(350, 350);
    const b1 = toScreen(520, 470);
    await page.mouse.move(b0.x, b0.y, { steps: 6 });
    await page.mouse.down();
    await page.mouse.move(b1.x, b1.y, { steps: 12 });
    await sleep(400);
    await page.mouse.up();
    await sleep(1500);
    console.log('[5/7] 取色（吸管＋框选）完成');

    // ===== 6. 一键整理 =====
    await page.click('.toolbar >> text=一键整理');
    await page.waitForSelector('.toast', { timeout: 5000 });
    await sleep(3200); // 展示排版结果
    console.log('[6/7] 一键整理完成');

    // ===== 7. 导出 PNG（默认 2x）=====
    await page.click('.toolbar >> text=选择');
    await sleep(400);
    await page.click('.toolbar >> text=导出');
    await sleep(1800); // 展示导出弹窗
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      page.click('.modal .mf .btn.primary'),
    ]);
    await download.saveAs(join(outDir, 'demo-export.png'));
    await sleep(2600); // 展示导出成功 toast
    console.log('[7/7] 导出 PNG 完成');

    await page.mouse.move(700, 28);
    await sleep(1500);
    await context.close(); // 落盘视频
  } finally {
    await browser?.close().catch(() => {});
    dev.kill();
  }

  // 收视频 → webm → mp4
  const webms = readdirSync(videoDir)
    .filter((f) => f.endsWith('.webm'))
    .map((f) => join(videoDir, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (!webms.length) throw new Error('未录到视频');
  const webmOut = join(outDir, 'finis-demo.webm');
  renameSync(webms[0], webmOut);
  console.log('视频(webm)：', webmOut);

  if (existsSync(FFMPEG)) {
    const mp4Out = join(outDir, 'finis-demo.mp4');
    await new Promise((resolve, reject) => {
      const ff = spawn(FFMPEG, ['-y', '-i', webmOut, '-c:v', 'mpeg4', '-qscale:v', '4', '-pix_fmt', 'yuv420p', mp4Out], {
        stdio: 'ignore',
      });
      ff.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('ffmpeg 转码失败: ' + code))));
    });
    console.log('视频(mp4)：', mp4Out);
  } else {
    console.log('未找到 ffmpeg，交付 webm');
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
