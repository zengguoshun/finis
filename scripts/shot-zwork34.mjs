/**
 * ZWORK-34 交付截图（贴卡用）：
 *  1. out/zwork34-card-newrow.png  —— 标注卡新行特写（P 行部件名称 + C 行可编辑色名「深海蓝」）
 *  2. out/zwork34-hover-preview.png —— 收起徽标 hover 预览卡落在列卡位
 * 运行：node scripts/shot-zwork34.mjs
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { makeTestImage } from './make-test-image.mjs';
import { makeMapper } from './lib/live-screen.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
mkdirSync(outDir, { recursive: true });
const PORT = 5200;
const URL = `http://localhost:${PORT}`;

async function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await sleep(300);
  }
  throw new Error('dev server 启动超时');
}

const dev = spawn(
  process.execPath,
  [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'],
  { cwd: root, stdio: 'ignore' },
);
let browser;
try {
  await waitForServer(URL);
  const imgPath = join(outDir, 'product-sample.png');
  makeTestImage(imgPath);
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.goto(URL);
  await page.setInputFiles('input[type=file]', imgPath);
  await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });
  const { snap, toScreen, sceneToScreen } = makeMapper(page);

  // 1. 卡片新行特写：打点 → 填部件名称 / 颜色名 → 截卡片
  const p1 = await toScreen(500, 500);
  await page.mouse.click(p1.x, p1.y);
  await page.waitForSelector('.anno-card:not(.preview)', { timeout: 5000 });
  await page.fill('.anno-card:not(.preview) input[placeholder="点击输入部件名称"]', '中框外壳');
  await page.fill('.anno-card:not(.preview) input[placeholder="未命名色"]', '深海蓝');
  await page.fill('.anno-card .row:has-text("M:") input.field', '铝合金 ADC12');
  await page.fill('.anno-card .row:has-text("F:") input.field', '喷砂阳极');
  await page.waitForTimeout(300);
  const cardBox = await page.locator('.anno-card:not(.preview)').boundingBox();
  await page.screenshot({
    path: join(outDir, 'zwork34-card-newrow.png'),
    clip: {
      x: cardBox.x - 24,
      y: cardBox.y - 24,
      width: cardBox.width + 280,
      height: cardBox.height + 48,
    },
  });
  console.log('ok 卡片新行特写：out/zwork34-card-newrow.png');

  // 2. hover 预览：再打一点 → 一键整理 → 选择模式 hover 第一点收起徽标 → 预览卡落列卡位
  const p2 = await toScreen(1100, 300);
  await page.mouse.click(p2.x, p2.y);
  await page.waitForTimeout(250);
  await page.click('button:has-text("一键整理")');
  await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 });
  await page.click('button:has-text("选择")');
  const s = await snap();
  const first = s.annotations[0];
  const badge = await sceneToScreen(first.anchor.x, first.anchor.y);
  await page.mouse.move(badge.x, badge.y);
  await page.waitForTimeout(400);
  const previewBox = await page.locator('.anno-card.preview').boundingBox();
  const slot = await sceneToScreen(first.cardPos.x, first.cardPos.y);
  await page.screenshot({
    path: join(outDir, 'zwork34-hover-preview.png'),
    clip: {
      x: Math.max(0, Math.min(slot.x, previewBox.x) - 40),
      y: Math.max(0, Math.min(slot.y, previewBox.y) - 40),
      width: Math.abs(previewBox.x - slot.x) + previewBox.width + 360,
      height: Math.abs(previewBox.y - slot.y) + previewBox.height + 120,
    },
  });
  console.log('ok hover 预览截图：out/zwork34-hover-preview.png');
} finally {
  if (browser) await browser.close().catch(() => {});
  dev.kill();
}
