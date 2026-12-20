/**
 * 线上冒烟（ZWORK-32）：对已部署的 Finis 网页版跑五步主链路
 * 导入产品图 → 打点（自动取色）→ 填写标注卡 → 一键整理 → 导出 PNG（文件名含 -Finis-）
 *
 * 运行：node scripts/smoke-online.mjs [baseURL]
 *   缺省 baseURL = 线上站点；本地验证可传 http://localhost:4173（npm run build &&
 *   npx vite preview --port 4173 --strictPort 后指向预览服务）。
 * 产物：out/smoke-online-*.png（截图）、out/smoke-online-export.png（导出成品）
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { makeTestImage } from './make-test-image.mjs';
import { makeMapper } from './lib/live-screen.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
mkdirSync(outDir, { recursive: true });

const BASE = process.argv[2] || 'https://zengguoshun.github.io/finis/';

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
    // 坐标为产品图自然像素，实时映射（ZWORK-34：打点即入列扩画布＋自适应，静态视图值失效）
    const { toScreen } = makeMapper(page);
    const pt = await toScreen(800, 600);
    await page.mouse.click(pt.x, pt.y);
    await page.waitForSelector('.anno-card', { timeout: 10000 });
    const hex = (await page.evaluate(() => window.__CMF_TEST__.snapshot())).annotations.at(-1).hex;
    assert(hex === '#6E7F93', `自动取色 HEX 正确（${hex}）`);
    await page.fill('.anno-card .row:has-text("M") input.field', '铝合金 ADC12');
    await page.waitForTimeout(150);
    await page.screenshot({ path: join(outDir, 'smoke-online-2-card.png') });
    console.log('[3/5] 打点 + 取色 + 标注卡 OK');

    // 3. 一键整理
    await page.click('.toolbar >> text=一键整理');
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(outDir, 'smoke-online-3-tidy.png') });
    assert((await page.locator('.anno-card').count()) > 0, '一键整理后标注卡仍在');
    console.log('[4/5] 一键整理 OK');

    // 4. 导出 PNG（ZWORK-42 修订①：A4 横版纸面 × 300DPI/72），校验文件名含 -Finis-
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
