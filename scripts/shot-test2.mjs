/**
 * 实验：应用页连续截图是否卡死（区分 导航竞争 / 画布渲染 / 连续截图）
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const testDir = join(root, 'out', 'shot-test2');
mkdirSync(testDir, { recursive: true });

const dev = spawn(
  process.execPath,
  [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', '5193', '--strictPort'],
  { cwd: root, stdio: 'ignore' },
);
await sleep(3000);

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

// A：导航后连续 5 张，每张限 5s
await page.goto('http://localhost:5193');
await sleep(1500);
for (let i = 0; i < 5; i++) {
  const t0 = Date.now();
  try {
    await page.screenshot({ path: join(testDir, `a-${i}.png`), timeout: 5000 });
    console.log(`A${i} ok ${Date.now() - t0}ms`);
  } catch (e) {
    console.log(`A${i} FAIL ${Date.now() - t0}ms:`, e.message.split('\n')[0]);
  }
  await sleep(250);
}

// B：两路并发截图试试
const t0 = Date.now();
const rs = await Promise.allSettled(
  [0, 1].map((i) => page.screenshot({ path: join(testDir, `b-${i}.png`), timeout: 5000 })),
);
console.log('B 并发:', rs.map((r) => r.status).join(','), `${Date.now() - t0}ms`);

console.log('files:', readdirSync(testDir).length);
await browser.close();
dev.kill();
process.exit(0);
