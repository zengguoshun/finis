/**
 * 开发自测（Phase 2 F 导出引擎）：npm run dev 走通
 * 导入产品图 → 打点 → 导出 PNG（A4 横版纸面 × DPI/72）/ SVG（矢量、勾选过滤）/ PDF（单页 A4 横版）三格式成品
 * → 文件名规则统一 → Ctrl+Shift+Z 不误触发撤销（P3）。
 *
 * 运行：npm run selftest:export
 * 产物：out/export-f-*.png/.svg/.pdf、out/selftest-export-dialog.png
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { makeTestImage } from './make-test-image.mjs';
import { makeMapper } from './lib/live-screen.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
mkdirSync(outDir, { recursive: true });

const PORT = 5173;
const URL = `http://localhost:${PORT}`;

function assert(cond, msg) {
  if (!cond) throw new Error(`自测失败：${msg}`);
  console.log(`  ✓ ${msg}`);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function ruleName(basename, ext) {
  const d = new Date();
  const ymd = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
  return `${basename}-Finis-${ymd}.${ext}`;
}

function latin1(buf) {
  return Buffer.from(buf).toString('latin1');
}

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

async function downloadAs(page, trigger, path) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    trigger(),
  ]);
  await download.saveAs(path);
  return download.suggestedFilename();
}

async function main() {
  // 1. 测试图片 fixture
  const imgPath = join(outDir, 'product-sample.png');
  makeTestImage(imgPath);
  console.log(`[1/7] 测试产品图生成：${imgPath}`);

  // 2. 启动 dev server
  const dev = spawn(
    process.execPath,
    [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'],
    { cwd: root, stdio: 'ignore' },
  );
  let browser;
  try {
    await waitForServer(URL);
    console.log(`[2/7] dev server 就绪：${URL}`);

    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto(URL);
    await page.setInputFiles('input[type=file]', imgPath);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });

    // 3. 打点 → 标注卡（材料 / 部件名称 / 颜色名填写，供 SVG 文本校验）
    // 实时映射（ZWORK-34：打点即入列会扩画布＋自适应）；导出范围 = 工作画布（扩展后）
    const { snap, toScreen } = makeMapper(page);
    const p3 = await toScreen(800, 600);
    await page.mouse.click(p3.x, p3.y);
    await page.waitForSelector('.anno-card', { timeout: 5000 });
    const hex = (await snap()).annotations[0].hex;
    assert(hex === '#6E7F93', `打点取色 HEX 正确（${hex}）`);
    // 卡片 2.0（ZWORK-16）：M 行前缀 "M:"（v1「材料」行文案已废）
    await page.fill('.anno-card .row:has-text("M") input.field', '铝合金 ADC12');
    // ZWORK-34 ①②：部件名称行 + 颜色名可编辑（新行与色名回归 → 导出 SVG 文本断言）
    await page.fill('.anno-card input[placeholder="点击输入部件名称"]', '中框外壳');
    await page.fill('.anno-card input[placeholder="未命名色"]', '深海蓝');
    await page.waitForTimeout(150);
    const s3 = await snap();
    assert(
      s3.annotations[0].partName === '中框外壳' && s3.annotations[0].colorName === '深海蓝',
      '部件名称 / 颜色名写入标注（卡片 P 行 / C 行输入）',
    );
    assert(s3.annotations[0].hex === hex, '改色名不动 HEX（导出同步基准）');
    // 导出范围 = A4 横版纸面（ZWORK-42 修订①一口径：纸面 × DPI/72，缺省 300 DPI）
    const expW = 3508;
    const expH = 2480;
    console.log(
      `[3/7] 打点 + 标注卡 OK（画布 ${Math.round(s3.scene.width)}×${Math.round(s3.scene.height)}，导出 300DPI ${expW}×${expH}）`,
    );

    // 4. 导出 PNG（A4 横版纸面 × 300DPI/72）
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    await page.screenshot({ path: join(outDir, 'selftest-export-dialog.png') });
    const pngPath = join(outDir, 'export-f-2x.png');
    const pngName = await downloadAs(page, () => page.click('.modal .mf .btn.primary'), pngPath);
    assert(pngName === ruleName('product-sample', 'png'), `PNG 文件名规则统一（${pngName}）`);
    const pngBuf = readFileSync(pngPath);
    assert(pngBuf.readUInt32BE(12) === 0x49484452, 'PNG 成品合法（含 IHDR）');
    assert(
      pngBuf.readUInt32BE(16) === expW && pngBuf.readUInt32BE(20) === expH,
      `PNG 分辨率 = A4 横版纸面 × 300DPI/72（${pngBuf.readUInt32BE(16)}×${pngBuf.readUInt32BE(20)}）`,
    );
    await page.waitForSelector('.toast');
    assert((await page.textContent('.toast')).includes('导出成功'), 'PNG 导出成功 toast');
    console.log(`[4/7] PNG 成品 OK：out/export-f-2x.png（${expW}×${expH}）`);

    // 5. 导出 SVG（矢量、文本可选中、勾选过滤）——弹窗每次导出后关闭，需重开
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    await page.click('.modal .seg .s >> text=SVG');
    assert(
      (await page.inputValue('.modal .field')).endsWith('.svg'),
      '切换格式后文件名扩展名同步为 .svg',
    );
    const svgPath = join(outDir, 'export-f.svg');
    const svgName = await downloadAs(page, () => page.click('.modal .mf .btn.primary'), svgPath);
    assert(svgName === ruleName('product-sample', 'svg'), `SVG 文件名规则统一（${svgName}）`);
    const svg = readFileSync(svgPath, 'utf8');
    assert(svg.includes('<svg'), 'SVG 成品可打开（<svg> 根元素）');
    assert(
      svg.includes(`width="${expW}" height="${expH}"`),
      'SVG 画框 = A4 横版纸面 × 300DPI/72（矢量 viewBox＝纸面 pt，任意精度）',
    );
    // 卡片 2.0（ZWORK-16）：卡头编号 #n 为 <text>（可选中/可编辑；v1「标注卡」卡头文案已废）
    assert(/<text[^>]*>P01 ·<\/text>/.test(svg), 'SVG 文本为 <text> 元素（可选中/可编辑；标题编号段 P01 ·）');
    assert(svg.includes('铝合金 ADC12'), 'SVG 含标注卡字段文本（材料）');
    // ZWORK-46：C 行「色名 · 色号」口径，HEX 降为参考位（卡面不内嵌数值段、色点不变）
    assert(!/<text[^>]*>#6E7F93/.test(svg), 'SVG 卡面不内嵌 HEX 数值段（HEX 降为悬停/详情参考）');
    assert(svg.includes('fill="#6E7F93"'), 'SVG 右上角色点取当前色（ZWORK-46 展示态不变）');
    // ZWORK-34 ①②：部件名称行（P: + 文本）与改后颜色名同步进导出
    assert(svg.includes('中框外壳'), 'SVG 含标题式部件名（ZWORK-36 「编号 · 部件名称」同步进导出）');
    assert(svg.includes('深海蓝'), 'SVG 含改后颜色名（改名导出同步、HEX 不动）');
    assert(svg.includes('<image'), 'SVG 内嵌产品图');
    assert(svg.includes('<path'), 'SVG 引线为矢量折线');

    // 勾选过滤：取消 产品图 / 引线（导出后弹窗关闭，选项在应用态保留）
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    await page.click('.modal .chk >> text=产品图');
    await page.click('.modal .chk >> text=引线');
    const svg2Path = join(outDir, 'export-f-noimg.svg');
    await downloadAs(page, () => page.click('.modal .mf .btn.primary'), svg2Path);
    const svg2 = readFileSync(svg2Path, 'utf8');
    assert(!svg2.includes('<image'), '取消「产品图」勾选后成品无产品图');
    assert(!svg2.includes('<path'), '取消「引线」勾选后成品无引线');
    assert(svg2.includes('铝合金 ADC12'), '「标注卡」勾选保留，卡片仍在成品里');
    console.log('[5/7] SVG 成品 OK：可选中文本 + 勾选过滤（out/export-f.svg）');

    // 6. 导出 PDF 单页（先复原勾选）
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    assert(
      (await page.locator('.modal .chk .box.on').count()) === 1,
      '勾选项状态跨弹窗保留（仅「标注卡」勾选）',
    );
    await page.click('.modal .chk >> text=产品图');
    await page.click('.modal .chk >> text=引线');
    await page.click('.modal .seg .s >> text=PDF');
    assert(
      (await page.inputValue('.modal .field')).endsWith('.pdf'),
      '切换格式后文件名扩展名同步为 .pdf',
    );
    const pdfPath = join(outDir, 'export-f.pdf');
    const pdfName = await downloadAs(page, () => page.click('.modal .mf .btn.primary'), pdfPath);
    assert(pdfName === ruleName('product-sample', 'pdf'), `PDF 文件名规则统一（${pdfName}）`);
    const pdf = latin1(readFileSync(pdfPath));
    assert(pdf.startsWith('%PDF-1.4'), 'PDF 成品可打开（%PDF 头）');
    assert(/\/Count 1/.test(pdf), 'PDF 单页排版（/Count 1）');
    const box = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(pdf);
    assert(
      !!box && box[1] === '841.89' && box[2] === '595.28',
      `PDF 页面 = 物理 A4 横版（${box ? `${box[1]}×${box[2]}` : '缺失'}pt = 297×210mm）`,
    );
    console.log('[6/7] PDF 成品 OK：out/export-f.pdf（单页 A4 横版 841.89×595.28pt）');

    // 7. P3 快捷键：Ctrl+Shift+Z 不触发撤销；Ctrl+Z 正常撤销
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    assert(await page.locator('.anno-card').count(), '快捷键前标注存在（卡片 DOM 在）');
    await page.keyboard.press('Control+Shift+Z');
    await page.waitForTimeout(150);
    assert(
      (await page.locator('.anno-card').count()) === 1,
      'Ctrl+Shift+Z（重做组合键）不再误触发撤销',
    );
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(150);
    assert((await page.locator('.anno-card').count()) === 0, 'Ctrl+Z 撤销仍正常（打点被撤销）');
    console.log('[7/7] P3 快捷键解耦 OK');

    console.log('\n自测全部通过 ✅');
  } finally {
    if (browser) await browser.close();
    dev.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
