/**
 * Phase 3 集成联调 smoke（ZWORK-21 · 整链路 E2E 一条过）：
 *
 * A. 产品图主链路：导入 → 打点取色 → 标注卡（C/M/F/N）→ 折线引线 → 一键排版
 *    →（排版后拖卡）→ 荐色回填 →（缩放下全链路一致性）→ 导出 PNG / SVG / PDF；
 * B. CLOWN 建标链路：CLOWN 建标 → 一键排版（CLOWN 建标后排版）→ 导出 PNG。
 *
 * 本脚本是联调收口 smoke（步骤 1 全栈整合自测）；正式集成用例由 @CMF 测试在步骤 2 设计执行。
 * 运行：npm run selftest:integration
 * 产物：out/export-int-*.png/.svg/.pdf、out/selftest-integration.png
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { makeTestImage } from './make-test-image.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
mkdirSync(outDir, { recursive: true });

const TOOLBAR_H = 56;
const NAT_W = 1600;
const NAT_H = 1200;
const PORT = 5195;
const URL = `http://localhost:${PORT}`;

// 与 src/core/constants.ts 排版口径一致
const CARD_W = 320;
const CARD_H = 248;
const CARD_GAP = 16;
const MARGIN = 24;

function assert(cond, msg) {
  if (!cond) throw new Error(`集成 smoke 失败：${msg}`);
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

function pngSize(path) {
  const buf = readFileSync(path);
  assert(buf.readUInt32BE(12) === 0x49484452, `导出文件是合法 PNG（${path}）`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/** 解码两幅 PNG 逐像素比对（±2/255 光栅 AA 噪声容差，口径同 selftest:viewport） */
async function comparePngPixels(page, pathA, pathB) {
  const a = readFileSync(pathA).toString('base64');
  const b = readFileSync(pathB).toString('base64');
  return page.evaluate(
    async ([aB64, bB64]) => {
      const load = (b64) =>
        new Promise((res) => {
          const img = new Image();
          img.onload = () => res(img);
          img.src = 'data:image/png;base64,' + b64;
        });
      const [ia, ib] = await Promise.all([load(aB64), load(bB64)]);
      const grab = (img) => {
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        return { w: img.width, h: img.height, d: ctx.getImageData(0, 0, img.width, img.height).data };
      };
      const A = grab(ia);
      const B = grab(ib);
      if (A.w !== B.w || A.h !== B.h) return { n: -1, maxDelta: 255 };
      let n = 0;
      let maxDelta = 0;
      for (let i = 0; i < A.d.length; i += 4) {
        const d = Math.max(
          Math.abs(A.d[i] - B.d[i]),
          Math.abs(A.d[i + 1] - B.d[i + 1]),
          Math.abs(A.d[i + 2] - B.d[i + 2]),
        );
        if (d > 0) {
          n++;
          if (d > maxDelta) maxDelta = d;
        }
      }
      return { n, maxDelta };
    },
    [a, b],
  );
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

async function pickFile(page, buttonText, filePath) {
  const chooserPromise = page.waitForEvent('filechooser', { timeout: 10000 });
  await page.click(`button:has-text("${buttonText}")`);
  const chooser = await chooserPromise;
  await chooser.setFiles(filePath);
}

/** 排版校验：左右双列 x 归位、列内间距 ≥ 16px（ZWORK-26 错位排布，贴锚点不等距）、卡体互不重叠 */
function verifyDualColumns(snap, label) {
  const { leftX, rightX, mid } = snap.cols;
  const left = [];
  const right = [];
  for (const a of snap.annotations) {
    (a.anchor.x < mid ? left : right).push(a);
  }
  for (const [col, x] of [
    [left, leftX],
    [right, rightX],
  ]) {
    col.sort((p, q) => p.anchor.y - q.anchor.y || p.anchor.x - q.anchor.x || p.index - q.index);
    for (let i = 0; i < col.length; i++) {
      assert(
        Math.abs(col[i].cardPos.x - x) <= 1,
        `${label}：#${col[i].index} 落位${x === leftX ? '左' : '右'}列 x=${col[i].cardPos.x.toFixed(1)}`,
      );
      if (i > 0) {
        const dy = col[i].cardPos.y - col[i - 1].cardPos.y;
        assert(
          dy >= CARD_H + CARD_GAP - 1,
          `${label}：#${col[i].index} 与 #${col[i - 1].index} 列内间距 ${dy.toFixed(1)}（≥卡高+16）`,
        );
      }
    }
  }
  // 互不重叠（同列间距已覆盖；跨列 x 分离，兜底全量校验）
  const all = [...left, ...right];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i].cardPos;
      const b = all[j].cardPos;
      const overlap =
        a.x < b.x + CARD_W && b.x < a.x + CARD_W && a.y < b.y + CARD_H && b.y < a.y + CARD_H;
      assert(!overlap, `${label}：#${all[i].index} 与 #${all[j].index} 卡体不重叠`);
    }
  }
}

async function main() {
  const imgPath = join(outDir, 'product-sample.png');
  makeTestImage(imgPath);
  const clownPath = join(root, 'tests', 'fixtures', 'clown-sample.png');
  console.log(`[1/8] fixture 就绪：${imgPath}`);

  const dev = spawn(
    process.execPath,
    [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'],
    { cwd: root, stdio: 'ignore' },
  );
  let browser;
  try {
    await waitForServer(URL);
    console.log(`[2/8] dev server 就绪：${URL}`);
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    await page.goto(URL);
    await page.setInputFiles('input[type=file]', imgPath);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });

    // 居中口径按 .stage 实测（与各模块自测一致）
    const fitScale = Math.min(1440 / NAT_W, (900 - TOOLBAR_H) / NAT_H, 1);
    const sceneW = NAT_W * fitScale;
    const sceneH = NAT_H * fitScale;
    const stageBox = await page.locator('.stage').boundingBox();
    const zoom0 = Math.min(stageBox.width / sceneW, stageBox.height / sceneH, 1);
    const panX = stageBox.x + (stageBox.width - sceneW * zoom0) / 2;
    const panY = stageBox.y + (stageBox.height - sceneH * zoom0) / 2;
    const toScreen = (nx, ny) => ({
      x: panX + nx * fitScale * zoom0,
      y: panY + ny * fitScale * zoom0,
    });

    // ===== A1. 打点取色 + 标注卡（C/M/F/N）+ 引线 =====
    // 落点口径同 selftest:tidy（避开已弹卡片覆盖区；P1 在 #6E7F93 色块内）
    const p1 = toScreen(650, 480);
    await page.mouse.click(p1.x, p1.y);
    await page.waitForSelector('.anno-card .hex', { timeout: 5000 });
    assert((await page.inputValue('.anno-card .hex')) === '#6E7F93', '打点取色 HEX 正确（#6E7F93）');
    await page.fill('.anno-card .row:has-text("M:") input.field', '铝合金 ADC12');
    await page.fill('.anno-card .row:has-text("F:") input.field', '阳极氧化 二次着色');
    await page.fill('.anno-card .row:has-text("N:") input.field', '色差 ΔE≤1.0');
    for (const [nx, ny] of [
      [950, 1050],
      [950, 150],
    ]) {
      const p = toScreen(nx, ny);
      await page.mouse.click(p.x, p.y);
      await page.waitForTimeout(200);
    }
    await page.waitForSelector('.anno-card', { timeout: 5000 });
    await page.mouse.move(700, 28); // 收起放大镜
    await page.waitForTimeout(300);
    let snap = await page.evaluate(() => window.__CMF_TEST__.snapshot());
    assert(snap.count === 3, `打点主链路：3 点 3 卡（${snap.count}）`);
    assert(
      snap.annotations[0].hex === '#6E7F93',
      `C 行取色入卡（#${snap.annotations[0].index} = ${snap.annotations[0].hex}）`,
    );
    console.log('[3/8] 打点取色 + C/M/F/N 标注卡 + 折线引线 OK');

    // ===== A2. 一键排版（左右双列）=====
    await page.click('button:has-text("一键整理")');
    await page.waitForSelector('.toast', { timeout: 5000 });
    assert(
      ((await page.textContent('.toast')) ?? '').includes('已按左右双列整理标注卡'),
      '一键整理 toast 提示',
    );
    await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 });
    snap = await page.evaluate(() => window.__CMF_TEST__.snapshot());
    verifyDualColumns(
      { ...snap, cols: { leftX: MARGIN, rightX: sceneW - MARGIN - CARD_W, mid: sceneW / 2 } },
      '排版后',
    );
    console.log('[4/8] 一键排版：左右双列归位、列内间距 ≥16px（错位排布）、不重叠 OK');

    // ===== A3. 排版后拖卡：位移跟手、引线跟随 =====
    await page.keyboard.press('Escape'); // 收起编辑
    await page.click('button:has-text("选择")');
    const anchor1 = toScreen(650, 480);
    await page.mouse.click(anchor1.x + 13.5, anchor1.y); // 点徽标展开 #1
    await page.waitForSelector('.anno-card .hex', { timeout: 5000 });
    snap = await page.evaluate(() => window.__CMF_TEST__.snapshot());
    const before1 = snap.annotations.find((a) => a.index === 1).cardPos;
    const head = await page.locator('.anno-card-head').boundingBox();
    await page.mouse.move(head.x + head.width / 2, head.y + head.height / 2);
    await page.mouse.down();
    await page.mouse.move(head.x + head.width / 2 - 60, head.y + head.height / 2 + 40, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    snap = await page.evaluate(() => window.__CMF_TEST__.snapshot());
    const moved = snap.annotations.find((a) => a.index === 1).cardPos;
    assert(
      Math.abs(moved.x - (before1.x - 60)) <= 2 && Math.abs(moved.y - (before1.y + 40)) <= 2,
      `排版后拖卡位移跟手（#1 卡位 Δ${(moved.x - before1.x).toFixed(1)}, ${(moved.y - before1.y).toFixed(1)}）`,
    );
    const leaderPixels = await page.evaluate(() => {
      const c = document.querySelector('.stage-canvas');
      const ctx = c.getContext('2d');
      const { data } = ctx.getImageData(0, 0, c.width, c.height);
      let n = 0;
      for (let i = 0; i < data.length; i += 4) {
        // 引线 #1B2A16（视觉规范 2.0）
        if (Math.abs(data[i] - 27) < 40 && Math.abs(data[i + 1] - 42) < 40 && Math.abs(data[i + 2] - 22) < 40) n++;
      }
      return n;
    });
    assert(leaderPixels > 20, `排版后拖卡引线跟随重算（引线像素 ${leaderPixels}）`);
    console.log('[5/8] 排版后拖卡 + 引线跟随 OK');

    // ===== A4. 荐色回填 =====
    const match = page.locator('.cl-matches .cl-match').first();
    const matchName = (await match.locator('.cl-name').textContent())?.trim() ?? '';
    const matchHex = (await match.locator('.cl-hex').textContent())?.trim() ?? '';
    await match.click();
    await page.waitForTimeout(200);
    snap = await page.evaluate(() => window.__CMF_TEST__.snapshot());
    assert(
      snap.annotations.find((a) => a.index === 1).hex === matchHex,
      `荐色回填写入卡片 C 行（${matchHex}）`,
    );
    const targetName = (await page.textContent('.cl-target .cl-name'))?.trim() ?? '';
    assert(targetName !== '未命名色' && targetName.length > 0, `荐色回填色名生效（${targetName}）`);
    console.log('[6/8] 荐色回填 OK');

    // ===== A5. 导出 PNG / SVG / PDF + 缩放下全链路一致性 =====
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    await page.click('.modal .seg .s >> text=PNG');
    const pngA = join(outDir, 'export-int-a.png');
    const [dlA] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      page.click('.modal .mf .btn.primary'),
    ]);
    await dlA.saveAs(pngA);
    await page.waitForSelector('.toast');
    assert(
      dlA.suggestedFilename() === ruleName('product-sample', 'png'),
      `PNG 文件名规则统一（${dlA.suggestedFilename()}）`,
    );
    const expW = Math.round(sceneW * 2);
    const expH = Math.round(sceneH * 2);
    const szA = pngSize(pngA);
    assert(szA.width === expW && szA.height === expH, `PNG 2x 分辨率 = 画布显示尺寸 × 2（${expW}×${expH}）`);

    // 缩放 + 平移后再导出：内容与视图同源（分辨率恒定、逐像素一致）
    await page.keyboard.down('Space');
    await page.mouse.move(toScreen(800, 600).x, toScreen(800, 600).y);
    await page.mouse.down();
    await page.mouse.move(toScreen(800, 600).x + 120, toScreen(800, 600).y - 80, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Space');
    await page.mouse.move(toScreen(800, 600).x, toScreen(800, 600).y);
    for (let i = 0; i < 3; i++) {
      await page.mouse.wheel(0, -120);
      await page.waitForTimeout(30);
    }
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    const pngB = join(outDir, 'export-int-b.png');
    const [dlB] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      page.click('.modal .mf .btn.primary'),
    ]);
    await dlB.saveAs(pngB);
    await page.waitForSelector('.toast');
    const szB = pngSize(pngB);
    assert(szB.width === expW && szB.height === expH, '缩放平移后导出分辨率不变（与视图无关）');
    const diff = await comparePngPixels(page, pngA, pngB);
    assert(
      diff.n >= 0 && diff.n <= 64 && diff.maxDelta <= 2,
      `缩放下全链路一致性：两次导出逐像素一致（AA 噪声 ${diff.n}px / Δ${diff.maxDelta}）`,
    );

    // SVG：矢量文本 + 荐色回填内容 + C/M/F/N 字段
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    await page.click('.modal .seg .s >> text=SVG');
    const svgPath = join(outDir, 'export-int.svg');
    const [dlS] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      page.click('.modal .mf .btn.primary'),
    ]);
    await dlS.saveAs(svgPath);
    await page.waitForSelector('.toast');
    const svg = readFileSync(svgPath, 'utf8');
    assert(svg.includes('<svg'), 'SVG 成品可打开（<svg> 根元素）');
    assert(/<text[^>]*>#1<\/text>/.test(svg), 'SVG 文本为 <text> 元素（卡头 #1 可选中/可编辑）');
    assert(svg.includes('铝合金 ADC12') && svg.includes('阳极氧化 二次着色'), 'SVG 含 C/M/F/N 字段文本');
    assert(svg.includes(matchHex) && svg.includes(matchName), `SVG 含荐色回填色名与色值（${matchName} ${matchHex}）`);
    assert(svg.includes('<path'), 'SVG 引线为矢量 <path>');

    // PDF：单页排版、页面 = 导出像素 1:1pt
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    await page.click('.modal .seg .s >> text=PDF');
    const pdfPath = join(outDir, 'export-int.pdf');
    const [dlP] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      page.click('.modal .mf .btn.primary'),
    ]);
    await dlP.saveAs(pdfPath);
    await page.waitForSelector('.toast');
    const pdf = readFileSync(pdfPath).toString('latin1');
    assert(pdf.startsWith('%PDF-1.4'), 'PDF 成品可打开（%PDF 头）');
    assert(/\/Count 1/.test(pdf), 'PDF 单页排版（/Count 1）');
    const box = /\/MediaBox \[0 0 (\d+) (\d+)\]/.exec(pdf);
    assert(
      box && Number(box[1]) === expW && Number(box[2]) === expH,
      `PDF 页面尺寸 = 导出像素 1:1pt（${box ? `${box[1]}×${box[2]}` : '缺失'}）`,
    );
    console.log('[7/8] 导出 PNG / SVG / PDF + 缩放一致性 OK');

    // ===== B. CLOWN 建标后排版 → 导出 =====
    await page.reload();
    await pickFile(page, 'CLOWN 建标', clownPath);
    await page.waitForFunction(
      () => {
        const t = window.__CMF_TEST__;
        return t && t.snapshot().count === 8;
      },
      undefined,
      { timeout: 15000 },
    );
    snap = await page.evaluate(() => window.__CMF_TEST__.snapshot());
    const clownSceneW = 1200 * snap.fitScale;
    assert(
      snap.annotations.every((a) => a.anchorLocked === true),
      'CLOWN 建标：8 锚点默认锁定',
    );
    await page.click('button:has-text("一键整理")');
    await page.waitForSelector('.toast', { timeout: 5000 });
    await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 });
    snap = await page.evaluate(() => window.__CMF_TEST__.snapshot());
    verifyDualColumns(
      {
        ...snap,
        cols: {
          leftX: MARGIN,
          rightX: clownSceneW - MARGIN - CARD_W,
          mid: clownSceneW / 2,
        },
      },
      'CLOWN 后排版',
    );
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    await page.click('.modal .seg .s >> text=PNG');
    const clownPng = join(outDir, 'export-int-clown.png');
    const [dlC] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      page.click('.modal .mf .btn.primary'),
    ]);
    await dlC.saveAs(clownPng);
    await page.waitForSelector('.toast');
    const szC = pngSize(clownPng);
    assert(
      szC.width === Math.round(clownSceneW * 2) && szC.height === Math.round(800 * snap.fitScale * 2),
      `CLOWN 链路导出分辨率 = 画布显示尺寸 × 2（${szC.width}×${szC.height}）`,
    );
    console.log('[8/8] CLOWN 建标 → 一键排版 → 导出 PNG OK');

    await page.keyboard.press('Escape');
    await page.screenshot({ path: join(outDir, 'selftest-integration.png') });
    assert(pageErrors.length === 0, `全程无页面 JS 错误（${pageErrors.length} 个）`);
    console.log('\nPhase 3 集成 smoke 全部通过 ✅（截图 out/selftest-integration.png）');
  } finally {
    if (browser) await browser.close().catch(() => {});
    dev.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
