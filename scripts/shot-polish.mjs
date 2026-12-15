/**
 * ZWORK-35 UI 细节修润：逐区域对比截图（工具栏 / 右面板 / 标注卡 / 弹窗 / 汇总表）
 * 运行：node scripts/shot-polish.mjs before|after [baseURL]
 *  - 默认：自动起本地 dev server（before/after 同框对比）
 *  - 传 baseURL：不起服务，直接截线上站点（线上复核）
 * 产物：out/zz35/<tag>/01-toolbar.png … 07-props-modal.png（元素截图）＋ 00-overview.png（整窗）
 * 口径：稳态截图（等待过渡结束再截），fixture 与交互步骤固定，前后两轮逐张同框对比。
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { makeTestImage } from './make-test-image.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tag = process.argv[2] === 'after' ? 'after' : process.argv[2] === 'online' ? 'online' : 'before';
const remote = process.argv[3] || null;
const outDir = join(root, 'out', 'zz35', tag);
mkdirSync(outDir, { recursive: true });

const PORT = 5199;
const URL = remote || `http://localhost:${PORT}`;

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
  const imgPath = join(root, 'out', 'zz35-sample.png');
  makeTestImage(imgPath);
  const dev = remote
    ? null
    : spawn(
        process.execPath,
        [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'],
        { cwd: root, stdio: 'ignore' },
      );
  let browser;
  try {
    if (dev) await waitForServer(URL);
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto(URL);
    await page.setInputFiles('input[type=file]', imgPath);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });

    // 3 个锚点：最后一卡保持编辑态（HTML 卡体可见）
    for (const [x, y] of [
      [450, 300],
      [700, 450],
      [620, 620],
    ]) {
      await page.mouse.click(x, y);
      await page.waitForTimeout(200);
    }
    await page.mouse.move(700, 28); // 收起放大镜
    await page.waitForTimeout(400);

    await page.screenshot({ path: join(outDir, '00-overview.png') });
    await page.locator('.toolbar').screenshot({ path: join(outDir, '01-toolbar.png') });

    // 标注卡：卡体＋引线同框（围绕编辑卡裁一块）
    const box = await page.locator('.anno-card:not(.preview)').first().boundingBox();
    if (box) {
      const clip = {
        x: Math.max(0, box.x - 240),
        y: Math.max(56, box.y - 120),
        width: Math.min(1440, box.width + 480),
        height: Math.min(844, box.height + 260),
      };
      await page.screenshot({ path: join(outDir, '02-anno-card.png'), clip });
    }

    // 右面板：数据库（颜色库）页签 + 版式页签
    await page.click('.rdock-tab:has-text("数据库")');
    await page.waitForTimeout(400);
    await page.locator('.rdock').screenshot({ path: join(outDir, '03-right-dock-db.png') });
    await page.click('.rdock-tab:has-text("版式")');
    await page.waitForTimeout(400);
    await page.locator('.rdock').screenshot({ path: join(outDir, '04-right-dock-layout.png') });

    // 导出弹窗
    await page.click('.toolbar button:has-text("导出")');
    await page.waitForSelector('.modal', { timeout: 5000 });
    await page.waitForTimeout(300);
    await page.screenshot({
      path: join(outDir, '05-modal.png'),
      clip: { x: 420, y: 120, width: 600, height: 660 },
    });
    await page.click('.modal button:has-text("取消")');
    await page.waitForTimeout(300);

    // 汇总表
    await page.click('.toolbar button:has-text("汇总表")');
    await page.waitForSelector('.sm-panel', { timeout: 5000 });
    await page.waitForTimeout(400);
    await page.locator('.sm-panel').screenshot({ path: join(outDir, '06-summary.png') });
    // 汇总表属性弹窗（双击行）
    await page.dblclick('.sm-row');
    await page.waitForSelector('.sm-props', { timeout: 5000 });
    await page.waitForTimeout(300);
    await page.screenshot({
      path: join(outDir, '07-props-modal.png'),
      clip: { x: 420, y: 120, width: 600, height: 660 },
    });

    console.log(`截图完成：out/zz35/${tag}/`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    dev?.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
