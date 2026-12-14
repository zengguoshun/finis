/**
 * 线上冒烟（ZWORK-32）：对已部署的 Finis 网页版跑五步主链路
 * 导入产品图 → 打点（自动取色）→ 填写标注卡 → 一键整理 → 导出 PNG（文件名含 -Finis-）
 *
 * 运行：node scripts/smoke-online.mjs [baseURL]
 * 产物：out/smoke-online-*.png（截图）、out/smoke-online-export.png（导出成品）
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { makeTestImage } from './make-test-image.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
mkdirSync(outDir, { recursive: true });

const BASE = process.argv[2] || 'https://zengguoshun.github.io/finis/';
const TOOLBAR_H = 56;
const NAT_W = 1600;
const NAT_H = 1200;

function assert(cond, msg) {
  if (!cond) throw new Error(`线上冒烟失败：${msg}`);
  console.log(`  ? ${msg}`);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function ruleName(basename, ext) {
  const d = new Date();
  const ymd = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
  return `${basename}-Finis-${ymd}.${ext}`;
}

async function downloadAs(page, trigger, path) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    trigger(),
  ]);
  await download.saveAs(path);
  return download.suggestedFilename();
}

async function main() {
  // 0. 测试产品图 fixture（独立命名，不覆盖 out/product-sample.png）
  const imgPath = join(outDir, 'smoke-sample.png');
  makeTestImage(imgPath);
  console.log(`[1/5] 测试产品图就绪：${imgPath}`);
  console.log(`      目标站点：${BASE}`);

  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 60000 });
    const title = await page.title();
    assert(title.includes('Finis'), `页面 title 品牌为 Finis（${title}）`);

    // 1. 导入产品图
    await page.setInputFiles('input[type=file]', imgPath);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 15000 });
    await page.screenshot({ path: join(outDir, 'smoke-online-1-import.png') });
    console.log('[2/5] 导入产品图 OK');

    // 2. 打点 + 自动取色（固定测试图取色期望 #6E7F93）
    const fitScale = Math.min(1440 / NAT_W, (900 - TOOLBAR_H) / NAT_H, 1);
    const sceneW = NAT_W * fitScale;
    const sceneH = NAT_H * fitScale;
    const stageBox = await page.locator('.stage').boundingBox();
    const offsetX = stageBox.x + (stageBox.width - sceneW) / 2;
    const offsetY = stageBox.y + (stageBox.height - sceneH) / 2;
    await page.mouse.click(offsetX + 800 * fitScale, offsetY + 600 * fitScale);
    await page.waitForSelector('.anno-card', { timeout: 10000 });
    const hex = await page.inputValue('.anno-card .hex');
    assert(hex === '#6E7F93', `自动取色 HEX 正确（${hex}）`);
    await page.fill('.anno-card .row:has-text("M:") input.field', '铝合金 ADC12');
    await page.waitForTimeout(150);
    await page.screenshot({ path: join(outDir, 'smoke-online-2-card.png') });
    console.log('[3/5] 打点 + 取色 + 标注卡 OK');

    // 3. 一键整理
    await page.click('.toolbar >> text=一键整理');
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(outDir, 'smoke-online-3-tidy.png') });
    assert((await page.locator('.anno-card').count()) > 0, '一键整理后标注卡仍在');
    console.log('[4/5] 一键整理 OK');

    // 4. 导出 PNG（默认 2x），校验文件名含 -Finis-
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    await page.screenshot({ path: join(outDir, 'smoke-online-4-export-dialog.png') });
    const pngPath = join(outDir, 'smoke-online-export.png');
    const pngName = await downloadAs(page, () => page.click('.modal .mf .btn.primary'), pngPath);
    assert(pngName === ruleName('smoke-sample', 'png'), `导出文件名统一含 -Finis-（${pngName}）`);
    const buf = readFileSync(pngPath);
    assert(buf.readUInt32BE(12) === 0x49484452, 'PNG 成品合法（IHDR）');
    await page.waitForSelector('.toast');
    assert((await page.textContent('.toast')).includes('导出成功'), '导出成功 toast');
    await page.screenshot({ path: join(outDir, 'smoke-online-5-done.png') });
    console.log('[5/5] 导出 PNG OK');

    console.log('\n线上冒烟全部通过 ?');
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
