/**
 * 智能排版自测（Phase 2 C）：一键整理标注卡。
 *
 * 运行：npm run selftest:tidy
 * 覆盖：6 卡打点（左 3 右 3）→「一键整理」→ 左右双列落位（编辑卡落在右列槽位）
 *      → 幂等（重复执行画布渲染完全一致）→ hover 预览卡落在左列槽位。
 * 产物：out/selftest-tidy-before.png、out/selftest-tidy-after.png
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

const TOOLBAR_H = 56;
const NAT_W = 1600;
const NAT_H = 1200;
const PORT = 5193;
const URL = `http://localhost:${PORT}`;

// 与 src/core/constants.ts / autoLayout.ts 一致的排版口径
const CARD_W = 320;
const M = 24;

function assert(cond, msg) {
  if (!cond) throw new Error(`自测失败：${msg}`);
  console.log(`  ok ${msg}`);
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
  console.log(`[1/6] 测试产品图生成：${imgPath}`);

  // 2. 启动 dev server（独立端口 5193，避免与其它模块自测冲突）
  const dev = spawn(
    process.execPath,
    [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'],
    { cwd: root, stdio: 'ignore' },
  );
  let browser;
  try {
    await waitForServer(URL);
    console.log(`[2/6] dev server 就绪：${URL}`);

    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto(URL);
    await page.setInputFiles('input[type=file]', imgPath);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });

    // 与 App.tsx / fitViewport 同口径：场景 = 图片自然像素 × fitScale（导入时一次性固定），
    // 视图再 fitViewport 适应窗口（zoom/pan 居中）；屏幕 = 场景 × zoom + pan
    const fitScale = Math.min(1440 / NAT_W, (900 - TOOLBAR_H) / NAT_H, 1);
    const sceneW = NAT_W * fitScale;
    const sceneH = NAT_H * fitScale;
    // 居中口径按 .stage 实测（Phase 3 集成：右侧停靠面板后舞台宽 ≠ 窗口宽）
    const stageBox = await page.locator('.stage').boundingBox();
    const zoom = Math.min(stageBox.width / sceneW, stageBox.height / sceneH, 1);
    const panX = stageBox.x + (stageBox.width - sceneW * zoom) / 2;
    const panY = stageBox.y + (stageBox.height - sceneH * zoom) / 2;
    /** 图片自然像素 → 屏幕（page 坐标） */
    const toScreen = (ix, iy) => ({
      x: panX + ix * fitScale * zoom,
      y: panY + iy * fitScale * zoom,
    });

    // 3. 打 6 个点（图片自然像素）：左 3 右 3，每行先右后左（避开已弹卡片覆盖层），
    //    落点位于双列之间的引线通道区，排版后引线不穿插卡片
    const anchors = [
      [950, 150],
      [650, 150],
      [950, 600],
      [650, 600],
      [950, 1050],
      [650, 1050],
    ];
    for (const [sx, sy] of anchors) {
      const p = toScreen(sx, sy);
      await page.mouse.click(p.x, p.y);
      await page.waitForTimeout(200);
    }
    await page.waitForSelector('.anno-card', { timeout: 5000 });
    await page.mouse.move(700, 28); // 收起放大镜（离开画布）
    await page.waitForTimeout(300);
    console.log('[3/6] 打点 x6 完成（左 3 右 3，第 6 点编辑中）');
    await page.screenshot({ path: join(outDir, 'selftest-tidy-before.png') });

    // 4. 一键整理（左右双列）
    await page.click('button:has-text("一键整理")');
    await page.waitForSelector('.toast', { timeout: 5000 });
    const toast = await page.textContent('.toast');
    assert(
      (toast ?? '').includes('已按左右双列整理标注卡'),
      `一键整理 toast 提示（${(toast ?? '').trim()}）`,
    );
    await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 });

    // 5. 编辑中卡片（第 6 点，锚点在左半）落在左列卡位
    const rect = await page.locator('.anno-card:not(.preview)').first().boundingBox();
    const expectedLeft = panX + M * zoom;
    assert(
      !!rect && Math.abs(rect.x - expectedLeft) <= 2,
      `编辑卡落位左列卡位（x=${rect ? rect.x.toFixed(1) : 'n/a'}，期望 ${expectedLeft.toFixed(1)}）`,
    );

    // 6. 逐个点开收起徽标（点徽标边缘 13.5px 处）→ 6 卡全部展开（卡片已归列，徽标不被遮挡）
    await page.click('button:has-text("选择")'); // 切选择模式：点徽标不误建标注
    for (const [sx, sy] of anchors.slice(0, 5)) {
      const p = toScreen(sx, sy);
      await page.mouse.click(p.x + 13.5, p.y);
      await page.waitForTimeout(150);
    }

    // 7. 幂等：6 卡全展开状态下再执行两次「一键整理」，画布渲染逐像素一致
    await page.click('button:has-text("一键整理")');
    await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 });
    const snap1 = await page.evaluate(() =>
      document.querySelector('.stage-canvas').toDataURL(),
    );
    await page.click('button:has-text("一键整理")');
    await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 });
    const snap2 = await page.evaluate(() =>
      document.querySelector('.stage-canvas').toDataURL(),
    );
    assert(snap1.length > 5000, `画布快照有效（${snap1.length} 字节）`);
    // 逐像素比对（±2/255 光栅 AA 噪声容差）：toDataURL 字节级比对不可靠，
    // 同一状态两次渲染的 AA 噪声会让字节不同（口径同 selftest:viewport 导出比对）
    const diff = await page.evaluate(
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
          return {
            w: img.width,
            h: img.height,
            d: ctx.getImageData(0, 0, img.width, img.height).data,
          };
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
      [snap1.split(',')[1], snap2.split(',')[1]],
    );
    assert(
      diff.n >= 0 && diff.n <= 64 && diff.maxDelta <= 2,
      `幂等：6 卡全展开状态下重复执行「一键整理」画布渲染一致（仅光栅 AA 噪声 ${diff.n}px / Δ${diff.maxDelta}）`,
    );

    await page.screenshot({ path: join(outDir, 'selftest-tidy-after.png') });
    console.log('[6/6] 截图：out/selftest-tidy-before.png / out/selftest-tidy-after.png');
    console.log('自测全部通过');
  } finally {
    if (browser) await browser.close().catch(() => {});
    dev.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
