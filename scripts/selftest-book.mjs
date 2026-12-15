/**
 * 开发自测（Phase 4 C · ZWORK-24 多页画布贯通交付）：npm run dev 走通——
 * 导入产品图 P1（打 4 点）→「＋ 视图」加 P2（打 1 点）→「规格书」一键生成贯通版面
 * （封面 → P1/P2 标注页 → CMF 汇总表页 → 签核尾页，A4 横版 297×210）→ 导出 PDF 含全部页面。
 *
 * 运行：npm run selftest:book
 * 产物：out/selftest-book-dialog.png（规格书预览截图）、out/selftest-book.pdf（多页 PDF 成品）
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { makeTestImage } from './make-test-image.mjs';
import { makeClownImage } from './make-clown-image.mjs';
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

/** 点按触发文件选择（与 selftest-multiview 同口径） */
async function pickFile(page, buttonText, filePath) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 10000 }),
    page.getByRole('button', { name: buttonText }).click(),
  ]);
  await chooser.setFiles(filePath);
}

async function downloadAs(page, trigger, path) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 60000 }),
    trigger(),
  ]);
  await download.saveAs(path);
  return download.suggestedFilename();
}

async function main() {
  const img1 = join(outDir, 'book-view1.png');
  const img2 = join(outDir, 'book-view2.png');
  makeTestImage(img1);
  makeClownImage(img2);
  console.log('[1/6] fixtures 生成（P1 / P2 两张产品图）');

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
    // 实时屏幕映射（ZWORK-34）：打点即入列会按需扩展画布＋自动「适应窗口」，静态视图值失效，
    // 每次点击前现算（toScreen = 产品图自然像素 → page 坐标）
    const { snap, toScreen } = makeMapper(page);
    await page.goto(URL);
    console.log('[2/6] dev server 就绪');

    // 1. 导入 P1 打 4 点（#1-#4）；添加 P2 打 1 点（#5）；打点坐标为产品图自然像素，逐点现算映射
    await pickFile(page, '导入图片', img1);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });
    await page.waitForSelector('.view-bar', { timeout: 5000 });
    for (const [ix, iy] of [
      [300, 300],
      [600, 300],
      [300, 600],
      [600, 600],
    ]) {
      const pt = await toScreen(ix, iy);
      await page.mouse.click(pt.x, pt.y);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150); // 扩展＋「适应窗口」落定后再算下一点
    }
    await pickFile(page, '＋ 视图', img2);
    await page.waitForFunction(
      () => window.__CMF_TEST__.snapshot().views.length === 2,
      undefined,
      { timeout: 15000 },
    );
    await page.waitForTimeout(300); // P2 首显「适应窗口」落定（各视图各自 imageRect / view）
    const p2 = await toScreen(400, 400);
    await page.mouse.click(p2.x, p2.y);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    const s = await snap();
    assert(
      s.views.map((v) => v.indexes.length).join(',') === '4,1',
      `两视图标注就绪（P1 4 条 / P2 1 条：${s.views.map((v) => v.indexes.length).join(',')}）`,
    );
    console.log('[3/6] 多视图标注就绪 OK');

    // 2.「规格书」一键生成贯通版面
    await page.getByRole('button', { name: '规格书' }).click();
    await page.waitForSelector('.book-modal', { timeout: 5000 });
    await page.waitForFunction(
      () => document.querySelectorAll('.book-page img').length >= 5,
      undefined,
      { timeout: 20000 },
    );
    const chain = (await page.textContent('.book-chain')).replace(/\s+/g, ' ');
    assert(
      chain.includes('封面') &&
        chain.includes('P1 标注页') &&
        chain.includes('P2 标注页') &&
        chain.includes('CMF 汇总表') &&
        chain.includes('签核尾页'),
      `页面链条完整：封面 → 多视图标注页 → CMF 汇总表 → 签核尾页（${chain.trim()}）`,
    );
    assert(
      (await page.locator('.book-page').count()) === 5,
      '贯通版面 5 页：封面 + P1 + P2 标注页 + 汇总表 + 签核尾页（A4 横版）',
    );
    const hint = (await page.textContent('.hint')).replace(/\s+/g, ' ');
    assert(hint.includes('5 页') && hint.includes('2 个视图') && hint.includes('5 条标注'), `统计行：${hint.trim()}`);
    await page.screenshot({ path: join(outDir, 'selftest-book-dialog.png') });
    // 预览逐页落盘（72 DPI 浏览口径，供人工核版）
    const srcs = await page.$$eval('.book-page img', (els) => els.map((e) => e.src));
    for (let i = 0; i < srcs.length; i++) {
      const b64 = srcs[i].slice(srcs[i].indexOf(',') + 1);
      writeFileSync(join(outDir, `selftest-book-page-${i + 1}.png`), Buffer.from(b64, 'base64'));
    }
    console.log(`  ✓ 逐页预览图 ${srcs.length} 张落盘（out/selftest-book-page-*.png）`);
    console.log('[4/6] 一键生成贯通版面 OK · 截图 out/selftest-book-dialog.png');

    // 3. 导出 PDF（含全部页面）
    const pdfPath = join(outDir, 'selftest-book.pdf');
    const pdfName = await downloadAs(
      page,
      () => page.click('.modal .mf .btn.primary'),
      pdfPath,
    );
    assert(
      /-CMF规格书-\d{8}\.pdf$/.test(pdfName),
      `规格书文件名规则（${pdfName}）`,
    );
    const pdf = latin1(readFileSync(pdfPath));
    assert(pdf.startsWith('%PDF-1.4'), 'PDF 成品可打开（%PDF 头）');
    assert(/\/Count 5/.test(pdf), 'PDF 含全部 5 页（/Count 5）');
    assert(
      pdf.includes('/Kids [3 0 R 6 0 R 9 0 R 12 0 R 15 0 R]'),
      '页树顺序 = 封面 → 标注页 → 汇总表页 → 签核尾页',
    );
    const boxes = pdf.match(/\/MediaBox \[0 0 841\.89 595\.28\]/g) ?? [];
    assert(
      boxes.length === 5,
      `每页 = A4 横版 297×210（841.89×595.28pt）× ${boxes.length} 页`,
    );
    assert(
      (pdf.match(/\/Subtype \/Image/g) ?? []).length === 5,
      '每页各自成像（封面/标注页/汇总表页/签核尾页页面内容互不串页）',
    );
    assert(pdf.trimEnd().endsWith('%%EOF'), 'PDF xref / EOF 完整');
    console.log('[5/6] 多页 PDF 成品 OK：out/selftest-book.pdf（5 页 A4 横版）');

    await page.waitForSelector('.toast', { timeout: 5000 });
    assert((await page.textContent('.toast')).includes('规格书导出成功'), '导出成功 toast');
    console.log('[6/6] 导出反馈 OK');

    console.log('\n规格书多页贯通自测全部通过 ✓');
  } finally {
    await browser?.close();
    dev.kill();
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
