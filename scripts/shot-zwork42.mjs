/**
 * ZWORK-42 验收截图（改后）：右停靠面板下线 → 颜色库浮层化（可拖动、缺省贴右上）＋
 * 工具栏分组整理 ＋ 规格书预览近全屏（92vw×92vh、设置区右侧栏）＋ 版式简化（DPI 入导出弹窗、
 * 画布纸面固定 A4 横）。
 *
 * 运行：node scripts/shot-zwork42.mjs
 * 产物：out/zwork42-after-app.png / -float.png / -float-drag.png / -export.png / -book.png
 *      （改前对照 out/zwork42-before-*.png 取自 git 基线，见交付贴卡）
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

const PORT = 5188;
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

async function main() {
  const imgPath = join(outDir, 'product-sample.png');
  makeTestImage(imgPath);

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

    // 打 2 点（左/右半各一）让标注卡与画布同框
    const { toScreen } = makeMapper(page);
    for (const [ix, iy] of [[520, 480], [1080, 720]]) {
      const p = await toScreen(ix, iy);
      await page.mouse.click(p.x, p.y);
      await page.waitForTimeout(250);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      await page.mouse.move(6, 6);
    }

    // 1. 画布全宽（右停靠下线）＋ 工具栏分组
    await page.screenshot({ path: join(outDir, 'zwork42-after-app.png') });

    // 2. 颜色库浮层：缺省贴右上
    await page.click('.toolbar .btn:has-text("颜色库")');
    await page.waitForSelector('.fpanel', { timeout: 5000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(outDir, 'zwork42-after-float.png') });

    // 3. 浮层拖动（壳头拖到画布中部）
    const box = await page.locator('.fpanel').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + 16);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 320, box.y + 180, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(outDir, 'zwork42-after-float-drag.png') });
    await page.click('.toolbar .btn:has-text("颜色库")'); // 收起
    await page.waitForSelector('.fpanel', { state: 'detached', timeout: 5000 });

    // 4. 导出弹窗：DPI 控件（占原「倍率」区）＋ A4 横版纸面 × DPI/72 尺寸预览
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    await page.waitForTimeout(300);
    await page.screenshot({
      path: join(outDir, 'zwork42-after-export.png'),
      clip: { x: 400, y: 100, width: 640, height: 700 },
    });
    await page.click('.modal .mf .btn:has-text("取消")');
    await page.waitForSelector('.modal', { state: 'detached', timeout: 5000 });

    // 5. 规格书预览近全屏（92vw×92vh、设置区右侧栏）
    await page.click('.toolbar >> text=规格书');
    await page.waitForSelector('.modal.book-modal', { timeout: 15000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(outDir, 'zwork42-after-book.png') });

    console.log('截图完成：out/zwork42-after-*.png');
  } finally {
    await browser?.close().catch(() => {});
    dev.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
