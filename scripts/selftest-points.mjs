/**
 * 打点即入列自测（ZWORK-34 ④）。
 *
 * 运行：npm run selftest:points
 * 覆盖：连续打点 N 张 → 全部落列（锚点图左半→左列、右半→右列，TC-07 顺延）
 *      → 卡体与产品图零重叠 → 只增不重排（此前卡片卡位不动，「手动优先」）
 *      → 手动拖动共存：拖走一张卡后继续打点，手动位保留、新卡照常落列。
 * 产物：out/selftest-points.png
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { makeTestImage } from './make-test-image.mjs';
import { makeMapper, intersects } from './lib/live-screen.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
mkdirSync(outDir, { recursive: true });

const PORT = 5198;
const URL = `http://localhost:${PORT}`;

// 与 src/core/constants.ts / autoLayout.ts 一致（ZWORK-34 卡高 140）
const CARD_W = 320;
const CARD_H = 140;
const COLUMN_GAP = 16;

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

const cardRect = (a) => ({ x: a.cardPos.x, y: a.cardPos.y, w: CARD_W, h: CARD_H });

async function main() {
  // 测试图片 fixture（1600×1200 标准场景）
  const imgPath = join(outDir, 'product-sample.png');
  makeTestImage(imgPath);
  console.log(`[1/5] 测试产品图生成：${imgPath}`);

  const dev = spawn(
    process.execPath,
    [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'],
    { cwd: root, stdio: 'ignore' },
  );
  let browser;
  try {
    await waitForServer(URL);
    console.log(`[2/5] dev server 就绪：${URL}`);

    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto(URL);
    await page.setInputFiles('input[type=file]', imgPath);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });

    const { snap, toScreen } = makeMapper(page);

    // 连续打点 6 张（左右交替、y 纵深分布）：每点后断言落列 / 零压图 / 只增不重排
    const points = [
      [1100, 200], // 右
      [500, 200], // 左
      [1150, 600], // 右
      [450, 600], // 左
      [1050, 1000], // 右
      [550, 1000], // 左
    ];
    const before = [];
    for (let i = 0; i < points.length; i++) {
      const [ix, iy] = points[i];
      const p = await toScreen(ix, iy);
      await page.mouse.click(p.x, p.y);
      await page.waitForTimeout(250);
      const s = await snap();
      const img = s.scene.imageRect;
      const a = s.annotations[s.annotations.length - 1];
      assert(s.annotations.length === i + 1, `#${i + 1} 打点建标成功（连续打点 ${i + 1}/6）`);
      assert(s.editingId === a.id, `#${i + 1} 新卡进编辑态`);
      const wantLeft = a.anchor.x < img.x + img.w / 2;
      const colX = wantLeft ? img.x - COLUMN_GAP - CARD_W : img.x + img.w + COLUMN_GAP;
      assert(
        Math.abs(a.cardPos.x - colX) <= 0.5,
        `#${i + 1} 锚点图${wantLeft ? '左' : '右'}半 → 落${wantLeft ? '左' : '右'}列（x=${a.cardPos.x.toFixed(1)}）`,
      );
      assert(
        !intersects(cardRect(a), img),
        `#${i + 1} 卡体与产品图零重叠`,
      );
      // 只增不重排（手动优先）：此前卡片卡位全部不动
      const unchanged = before.every(
        (b, j) => b.x === s.annotations[j].cardPos.x && b.y === s.annotations[j].cardPos.y,
      );
      assert(unchanged, `#${i + 1} 只增不重排（此前 ${before.length} 张卡位不动）`);
      before.push({ x: a.cardPos.x, y: a.cardPos.y });
    }
    await page.mouse.move(6, 6); // 收起放大镜
    await page.waitForTimeout(200);
    console.log('[3/5] 连续打点 x6 全部落列、卡体与产品图零重叠、只增不重排');

    // 手动拖动共存：拖走编辑中的 #6 → 手动位；继续打点 #7 → #6 手动位保留、#7 照常落列
    const head = await page.locator('.anno-card:not(.preview) .anno-card-head').boundingBox();
    assert(!!head, '编辑卡拖拽条可见');
    // 拖拽方向按视口自适应（打点即入列卡在左/右列，固定向左拖可能出视口被钳制）
    const vp = page.viewportSize();
    const cx = head.x + head.width / 2;
    const cy = head.y + head.height / 2;
    const dirX = cx > vp.width / 2 ? -120 : 120;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + dirX, cy + 90, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(250);
    const dragged = (await snap()).annotations[5];
    const manual = { x: dragged.cardPos.x, y: dragged.cardPos.y };
    assert(
      manual.x !== before[5].x || manual.y !== before[5].y,
      `拖卡生效（卡位 ${before[5].x.toFixed(0)},${before[5].y.toFixed(0)} → ${manual.x.toFixed(0)},${manual.y.toFixed(0)}）`,
    );

    const p7 = await toScreen(800, 350);
    await page.mouse.click(p7.x, p7.y);
    await page.waitForTimeout(250);
    const s2 = await snap();
    const img2 = s2.scene.imageRect;
    assert(s2.annotations.length === 7, '#7 打点建标成功（拖动后继续打点）');
    assert(
      s2.annotations[5].cardPos.x === manual.x && s2.annotations[5].cardPos.y === manual.y,
      '手动优先：拖过的卡保持手动位，不被后续打点强制归列',
    );
    const a7 = s2.annotations[6];
    // 新卡照常落列：列位取两列几何之一（同列满载时按「溢到对列」口径让位，ZWORK-34 只增不重排）
    const leftColX = img2.x - COLUMN_GAP - CARD_W;
    const rightColX = img2.x + img2.w + COLUMN_GAP;
    assert(
      (Math.abs(a7.cardPos.x - leftColX) <= 0.5 || Math.abs(a7.cardPos.x - rightColX) <= 0.5) &&
        !intersects(cardRect(a7), img2),
      '#7 新卡照常落列（列位）且与产品图零重叠',
    );
    await page.mouse.move(6, 6);
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(outDir, 'selftest-points.png') });
    console.log('[4/5] 手动拖动共存 OK（手动位保留 + 新卡落列）');

    console.log('[5/5] 截图：out/selftest-points.png');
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
