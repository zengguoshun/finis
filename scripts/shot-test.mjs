/**
 * 最小复现：page.screenshot 是否能写盘，不吞错误
 */
import { mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const testDir = join(root, 'out', 'shot-test');
mkdirSync(testDir, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
await page.goto('http://example.invalid').catch(() => {});
try {
  await page.screenshot({ path: join(testDir, 'shot-0000.png') });
  console.log('screenshot OK');
} catch (e) {
  console.log('screenshot FAILED:', e.message);
}
console.log('files:', readdirSync(testDir));
await browser.close();
