/**
 * ZWORK-31 深色面板交付截图（一次性辅助脚本）：
 * 稳态截图（切换页签后等 400ms 过渡结束再截，避开 selftest 抓到过渡中间帧的问题）。
 * 产物：out/after-dark-db.png（颜色库页签）、out/after-dark-layout.png（版式页签）
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { makeTestImage } from './make-test-image.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
mkdirSync(outDir, { recursive: true });

const PORT = 5198;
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
    // 打 2 点让画布与卡片同框（对照参考图的工具栏/画布/面板共存视角）
    await page.mouse.click(500, 300);
    await page.waitForTimeout(200);
    await page.mouse.click(700, 500);
    await page.waitForTimeout(200);
    await page.mouse.move(700, 28); // 收起放大镜
    await page.click('button:has-text("全收起")');
    await page.waitForTimeout(400);
    await page.click('.rdock-tab:has-text("版式")');
    await page.waitForTimeout(500); // 过渡结束（0.12s）再截稳态
    await page.screenshot({ path: join(outDir, 'after-dark-layout.png') });
    await page.click('.rdock-tab:has-text("数据库")');
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(outDir, 'after-dark-db.png') });
    console.log('截图完成：out/after-dark-layout.png / out/after-dark-db.png');
  } finally {
    if (browser) await browser.close().catch(() => {});
    dev.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
