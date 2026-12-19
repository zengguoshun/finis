/**
 * ZWORK-31 深色面板交付截图（一次性辅助脚本）：
 * 稳态截图（切换页签后等 400ms 过渡结束再截，避开 selftest 抓到过渡中间帧的问题）。
 * 产物：out/after-dark-db.png（颜色库浮层开合态全屏）、out/after-dark-float.png（浮层面板特写）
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
    // ZWORK-36 去收起化：原「全收起」步骤移除（卡体常驻）
    // ZWORK-42：右停靠下线、颜色库浮层化（深色面板 = 浮层壳）；「版式」浮层随修订①退役
    await page.click('.toolbar .btn:has-text("颜色库")');
    await page.waitForSelector('.fpanel', { timeout: 5000 });
    await page.waitForTimeout(500); // 过渡结束（0.12s）再截稳态
    await page.screenshot({ path: join(outDir, 'after-dark-db.png') });
    await page.locator('.fpanel').screenshot({ path: join(outDir, 'after-dark-float.png') });
    console.log('截图完成：out/after-dark-db.png / out/after-dark-float.png');
  } finally {
    if (browser) await browser.close().catch(() => {});
    dev.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
