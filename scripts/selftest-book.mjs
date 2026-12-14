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

const snap = (page) => page.evaluate(() => window.__CMF_TEST__.snapshot());

/** 场景坐标 → 屏幕坐标（与 selftest-multiview 同口径） */
async function toScreen(page, scenePt) {
  const s = await snap(page);
  const stage = await page.locator('.stage').boundingBox();
  return {
    x: stage.x + scenePt.x * s.view.zoom + s.view.pan.x,
    y: stage.y + scenePt.y * s.view.zoom + s.view.pan.y,
  };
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
    await page.goto(URL);
    console.log('[2/6] dev server 就绪');

    // 1. 导入 P1 打 4 点（#1-#4）；添加 P2 打 1 点（#5）
    await pickFile(page, '导入图片', img1);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });
    await page.waitForSelector('.view-bar', { timeout: 5000 });
    for (const p of [
      { x: 300, y: 300 },
      { x: 600, y: 300 },
      { x: 300, y: 600 },
      { x: 600, y: 600 },
    ]) {
      const s = await toScreen(page, p);
      await page.mouse.click(s.x, s.y);
      await page.keyboard.press('Escape');
    }
    await pickFile(page, '＋ 视图', img2);
    await page.waitForFunction(
      () => window.__CMF_TEST__.snapshot().views.length === 2,
      undefined,
      { timeout: 15000 },
    );
    const p2 = await toScreen(page, { x: 400, y: 400 });
    await page.mouse.click(p2.x, p2.y);
    await page.keyboard.press('Escape');
    const s = await snap(page);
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
