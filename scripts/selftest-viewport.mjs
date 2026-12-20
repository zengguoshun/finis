/**
 * ZWORK-15 自测（Phase 2 A · 无限画布 + 缩放平移）：
 * 1. 滚轮缩放 25%~400%：同一位置打点取色 HEX 与 1:1 一致；
 * 2. 缩放钳制与按钮步进、"适应"回到 100%；
 * 3. 平移（空格拖拽 / 选择模式空白拖拽）后取色换算不漂移；
 * 4. 200% 缩放下拖卡：引线跟随无跳动；
 * 5. 平移+缩放后导出与视图同源：两次导出内容逐像素一致（Chromium 光栅 AA 噪声 ±1/255 除外）、
 *    分辨率恒为 A4 横版纸面 × DPI/72（ZWORK-42 修订①一口径）。
 *
 * 运行：npm run selftest:viewport
 * 产物：out/selftest-viewport-zoom.png、out/export-view-a.png、out/export-view-b.png
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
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
const PORT = 5174;
const URL = `http://localhost:${PORT}`;

// 与 src/components/CanvasStage.tsx / src/core/viewport.ts 保持一致
const WHEEL_ZOOM_K = 0.002;
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 4;
const ZOOM_STEP = 1.25;

function assert(cond, msg) {
  if (!cond) throw new Error(`自测失败：${msg}`);
  console.log(`  ✓ ${msg}`);
}

function clampZoom(z) {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
}

function pngSize(path) {
  const buf = readFileSync(path);
  assert(buf.readUInt32BE(12) === 0x49484452, '导出文件是合法 PNG（含 IHDR）');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/** 解码两幅 PNG 逐像素比对（导出内容一致性） */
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
      if (A.w !== B.w || A.h !== B.h) return { diffPixels: -1, maxDelta: 255 };
      let diff = 0;
      let maxDelta = 0;
      for (let i = 0; i < A.d.length; i += 4) {
        const d = Math.max(
          Math.abs(A.d[i] - B.d[i]),
          Math.abs(A.d[i + 1] - B.d[i + 1]),
          Math.abs(A.d[i + 2] - B.d[i + 2]),
        );
        if (d > 0) {
          diff++;
          if (d > maxDelta) maxDelta = d;
        }
      }
      return { diffPixels: diff, maxDelta };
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

async function main() {
  // 1. 测试图片 fixture
  const imgPath = join(outDir, 'product-sample.png');
  makeTestImage(imgPath);
  console.log(`[1/7] 测试产品图生成：${imgPath}`);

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
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    await page.goto(URL);
    await page.setInputFiles('input[type=file]', imgPath);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });
    console.log('[3/7] 导入产品图成功');

    // 适应窗口后的视图几何（导入即 fit、居中；ZWORK-42 修订①：画布纸面固定 A4 横、
    // 内容 contain 适配进纸面，屏幕 = ((场景 × k + o) × zoom + pan)，与 core/layoutCanvas 同口径）
    const fitScale = Math.min(1440 / NAT_W, (900 - TOOLBAR_H) / NAT_H, 1);
    const sceneW = NAT_W * fitScale;
    const sceneH = NAT_H * fitScale;
    const MM_PT = 72 / 25.4;
    const pageW = 297 * MM_PT;
    const pageH = 210 * MM_PT;
    const k = Math.min(pageW / sceneW, pageH / sceneH);
    const ox = (pageW - sceneW * k) / 2;
    const oy = (pageH - sceneH * k) / 2;
    // 居中口径按 .stage 实测（Phase 3 集成：面板开合后舞台宽 ≠ 窗口宽）
    const stageBox = await page.locator('.stage').boundingBox();
    const fitZoom = Math.min(stageBox.width / pageW, stageBox.height / pageH, 1);
    const panX = (stageBox.width - pageW * fitZoom) / 2;
    const panY = (stageBox.height - pageH * fitZoom) / 2;
    // 产品色块中心（800,600）的屏幕坐标
    const px = stageBox.x + panX + (800 * fitScale * k + ox) * fitZoom;
    const py = stageBox.y + panY + (600 * fitScale * k + oy) * fitZoom;

    const readZoomPct = async () =>
      parseInt((await page.textContent('.toolbar .zoom')).replace('%', ''), 10);
    assert(
      (await readZoomPct()) === 100,
      '导入即「适应窗口」100%（本用例以此为缩放基准）',
    );

    /** 点击打点 → 读 HEX（ZWORK-46：HEX 走快照，卡面不内嵌数值段） → Esc 退出编辑态 → Delete 删除，回到干净状态 */
    const clickAndReadHex = async (x, y, expectIndex) => {
      await page.mouse.click(x, y);
      await page.waitForSelector('.anno-card', { timeout: 5000 });
      const hex = (await page.evaluate(() => window.__CMF_TEST__.snapshot())).annotations.at(-1).hex;
      const num = await page.textContent('.anno-card-head .num');
      // ZWORK-36 参考图版式：标题编号段为「P0N ·」（与 selftest.mjs 口径一致）
      assert(num.trim() === `P${String(expectIndex).padStart(2, '0')} ·`, `打点生成第 ${expectIndex} 条标注（标题编号 ${num.trim()}）`);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Delete');
      await page.waitForSelector('.anno-card', { state: 'detached', timeout: 5000 });
      return hex;
    };

    /** 悬停留出放大镜 → 读 HEX */
    const hoverHex = async (x, y) => {
      await page.mouse.move(x, y);
      await page.waitForTimeout(150);
      const tag = await page.textContent('.loupe-tag');
      const m = tag.match(/#[0-9A-F]{6}/);
      assert(!!m, `放大镜取色标签可读（${tag.trim()}）`);
      return m[0];
    };

    // ===== 4. 1:1 基准 + 缩放 25%~400% 取色一致（验收） =====
    const baselineHex = await clickAndReadHex(px, py, 1);
    assert(baselineHex === '#6E7F93', `1:1 打点取色 HEX 正确（${baselineHex}）`);
    let zoom = (await readZoomPct()) / 100;
    const wheelTo = async (totalDeltaY, at = null) => {
      // 滚轮以光标为锚：特征点保持在光标下（at 缺省 = 基准点，可指定锚点）
      const anchor = at ?? { x: px, y: py };
      await page.mouse.move(anchor.x, anchor.y);
      // ZWORK-34 打点即入列会扩画布＋自动「适应窗口」：缩放模型每次以当前读数为基准
      zoom = (await readZoomPct()) / 100;
      const chunk = totalDeltaY > 0 ? 120 : -120;
      for (let d = 0; d < Math.abs(totalDeltaY); d += 120) {
        await page.mouse.wheel(0, chunk);
        zoom = clampZoom(zoom * Math.exp(-chunk * WHEEL_ZOOM_K));
        await page.waitForTimeout(30);
      }
      const pct = await readZoomPct();
      assert(Math.abs(pct - Math.round(zoom * 100)) <= 1, `滚轮缩放后读数 = ${Math.round(zoom * 100)}%（当前 ${pct}%）`);
    };
    let idx = 1;
    // 依次到 ~205% → 400%（钳制）→ ~195% → ~38% → 25%（钳制）
    for (const delta of [-360, -360, 360, 720, 720]) {
      await wheelTo(delta);
      idx += 1;
      const hex = await clickAndReadHex(px, py, idx);
      assert(
        hex === baselineHex,
        `缩放 ${Math.round(zoom * 100)}% 打点取色 HEX 与 1:1 一致（${hex}）`,
      );
    }
        assert((await readZoomPct()) === 25, '滚轮到底钳制 25%');
    zoom = (await readZoomPct()) / 100;
    await page.click('.zoom-ctrl button[aria-label="放大"]');
    zoom = clampZoom(zoom * ZOOM_STEP);
    assert(Math.abs((await readZoomPct()) - Math.round(zoom * 100)) <= 1, `放大按钮步进（${Math.round(zoom * 100)}%）`);
    await page.click('.zoom-ctrl button[aria-label="缩小"]');
    await page.click('.zoom-ctrl button[aria-label="缩小"]');
    zoom = clampZoom(clampZoom(zoom / ZOOM_STEP) / ZOOM_STEP);
    assert(Math.abs((await readZoomPct()) - Math.round(zoom * 100)) <= 1, `缩小按钮步进并钳制（${Math.round(zoom * 100)}%）`);
    await page.click('.zoom-ctrl .zc-btn.fit');
    // ZWORK-42 修订①：「适应」= A4 横版纸面进窗（内容 contain 适配），zoom 缺省 100%
    const boxFit = await page.locator('.stage').boundingBox();
    const MM_FIT = 72 / 25.4;
    const fitPct = Math.round(
      Math.min(boxFit.width / (297 * MM_FIT), boxFit.height / (210 * MM_FIT), 1) * 100,
    );
    zoom = fitPct / 100;
    assert(Math.abs((await readZoomPct()) - fitPct) <= 1, `「适应」回到 ${fitPct}%（场景重新居中）`);
    console.log('[4/7] 缩放 25%~400% 取色与 1:1 一致、钳制与按钮步进 OK');

    // ===== 5. 平移换算不漂移（空格拖拽 + 选择模式空白拖拽） =====
    // ZWORK-42 修订①：纸面 contain 适配（k≈0.45）后同样屏幕位移 = 更大场景位移，
    // 平移量取 150×120——保证「原屏幕位置」落在产品图背景（#DDE3EA）而非纸面白
    const dx1 = 150;
    const dy1 = 120;
    await page.keyboard.down('Space');
    await page.mouse.move(px, py);
    await page.mouse.down();
    await page.mouse.move(px + dx1, py + dy1, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.up('Space');
    assert(
      (await hoverHex(px + dx1, py + dy1)) === baselineHex,
      `空格拖拽平移后，同一场景点取色 HEX 一致（${baselineHex}）`,
    );
    assert(
      (await hoverHex(px, py)) === '#DDE3EA',
      '平移后原屏幕位置取到背景色（视图确实移动、无残留）',
    );

    // 选择模式：空白处左键拖拽 = 平移
    await page.keyboard.press('Escape'); // 打点 → 选择
    await page.mouse.move(60, 400); // 图片左侧空白
    await page.mouse.down();
    await page.mouse.move(60 - 90, 400 - 70, { steps: 6 });
    await page.mouse.up();
    await page.click('.toolbar .btn:has-text("打点")');
    idx += 1;
    const hexAfterPan = await clickAndReadHex(px + dx1 - 90, py + dy1 - 70, idx);
    assert(
      hexAfterPan === baselineHex,
      `拖拽平移后打点取色 HEX 与 1:1 一致（${hexAfterPan}）`,
    );
    console.log('[5/7] 平移（空格拖拽 / 空白拖拽）坐标换算不漂移 OK');

    // ===== 6. 200% 缩放下拖卡：引线跟随无跳动 =====
    await page.click('.zoom-ctrl .zc-btn.fit');
    zoom = 1;
    idx += 1;
    await page.mouse.click(px, py);
    await page.waitForSelector('.anno-card', { timeout: 5000 });
    await page.waitForTimeout(300);
    // ZWORK-34 打点即入列：卡在列位（200% 下可能在视口外）——以卡片标题栏为锚滚到 200%，
    // 保证拖拽目标在视口内、拖拽起点落在标题栏上
    let head = await page.locator('.anno-card-head').boundingBox();
    await wheelTo(-Math.round(Math.log(2) / WHEEL_ZOOM_K), {
      x: head.x + head.width / 2,
      y: head.y + head.height / 2,
    });
    head = await page.locator('.anno-card-head').boundingBox();
    await page.mouse.move(head.x + head.width / 2, head.y + head.height / 2);
    await page.mouse.down();
    await page.mouse.move(head.x + head.width / 2 - 180, head.y + head.height / 2 + 90, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    const headAfter = await page.locator('.anno-card-head').boundingBox();
    assert(
      Math.abs(headAfter.x - head.x + 180) < 3 && Math.abs(headAfter.y - head.y - 90) < 3,
      `200% 缩放下拖卡位移与鼠标一致（Δx ${(headAfter.x - head.x).toFixed(1)}, Δy ${(headAfter.y - head.y).toFixed(1)}）`,
    );
    const leaderPixels = await page.evaluate(() => {
      const c = document.querySelector('.stage-canvas');
      const ctx = c.getContext('2d');
      const { data } = ctx.getImageData(0, 0, c.width, c.height);
      let n = 0;
      for (let i = 0; i < data.length; i += 4) {
        const near =
          (Math.abs(data[i] - 74) < 28 && Math.abs(data[i + 1] - 85) < 28 && Math.abs(data[i + 2] - 104) < 28) ||
          (Math.abs(data[i] - 47) < 28 && Math.abs(data[i + 1] - 107) < 28 && Math.abs(data[i + 2] - 255) < 28);
        if (near) n++;
      }
      return n;
    });
    assert(leaderPixels > 20, `200% 缩放下拖卡后引线跟随重算（引线像素 ${leaderPixels}）`);
    await page.screenshot({ path: join(outDir, 'selftest-viewport-zoom.png') });
    await page.keyboard.press('Escape'); // 退出编辑态（卡体不收起） → 导出含徽标/引线
    console.log('[6/7] 拖卡引线跟随无跳动 OK（截图 out/selftest-viewport-zoom.png）');

    // ===== 7. 平移+缩放后导出与视图同源（验收） =====
    const doExport = async (saveName) => {
      await page.click('.toolbar >> text=导出');
      await page.waitForSelector('.modal');
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 15000 }),
        page.click('.modal .mf .btn.primary'),
      ]);
      const p = join(outDir, saveName);
      await download.saveAs(p);
      await page.waitForSelector('.toast');
      return p;
    };
    const expA = await doExport('export-view-a.png');
    // 平移 + 缩放后再导出
    await page.keyboard.down('Space');
    await page.mouse.move(px, py);
    await page.mouse.down();
    await page.mouse.move(px + 210, py - 140, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Space');
    await wheelTo(-720);
    const expB = await doExport('export-view-b.png');

    const sizeA = pngSize(expA);
    const sizeB = pngSize(expB);
    // ZWORK-42 修订①：导出尺寸一口径 = A4 横版纸面 × DPI/72（缺省 300 DPI = 3508×2480px），
    // 倍率 seg（1x/2x/4x）退役——与缩放平移无关的「导出与视图同源」断言照旧
    assert(
      sizeA.width === 3508 && sizeA.height === 2480,
      `导出分辨率恒为 A4 横版纸面 × DPI/72（${sizeA.width}×${sizeA.height}，期望 3508×2480 @300DPI），与缩放平移无关`,
    );
    assert(sizeA.width === sizeB.width && sizeA.height === sizeB.height, '平移缩放前后导出分辨率一致');
    const hashA = sha256(expA);
    const hashB = sha256(expB);
    // 字节级比对不可靠：Chromium 光栅 AA 噪声会让同一状态的两次导出相差 ±1/255 的个别像素，
    // 以解码逐像素比对为准（视图若有泄漏会移动上千像素、差值远超 1）
    const diff = await comparePngPixels(page, expA, expB);
    assert(
      diff.diffPixels <= 64 && diff.maxDelta <= 2,
      `平移+缩放后导出与视图同源（内容逐像素一致，仅光栅噪声 ${diff.diffPixels}px / Δ${diff.maxDelta}；SHA ${hashA.slice(0, 8)} vs ${hashB.slice(0, 8)}）`,
    );
    assert(pageErrors.length === 0, `全程无页面 JS 错误（${pageErrors.length} 个）`);
    console.log('[7/7] 导出与视图同源 OK：out/export-view-a.png == out/export-view-b.png');

    console.log('\nZWORK-15 自测全部通过 ✅');
  } finally {
    if (browser) await browser.close();
    dev.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
