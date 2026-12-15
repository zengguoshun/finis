/**
 * 智能排版自测（ZWORK-34 ③ 排版避让产品图）：一键整理标注卡排到产品图两侧列。
 *
 * 运行：npm run selftest:tidy
 * 覆盖：宽 / 窄 / 高三种产品图场景（make-test-image 可变尺寸）
 *      → 打点 x6（左 3 右 3，打点即入列）→「一键整理」→ 卡体×产品图求交为零、
 *        卡片列排图两侧（左列贴图左缘以左 / 右列贴图右缘以右）、卡体两两不重叠
 *      → 幂等（重复执行画布渲染逐像素一致）→ hover 预览卡落在列卡位。
 * 产物：out/selftest-tidy-before.png、out/selftest-tidy-after.png（宽图场景对比截图）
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

const PORT = 5193;
const URL = `http://localhost:${PORT}`;

// 与 src/core/constants.ts / autoLayout.ts 一致的排版口径（ZWORK-34 卡高 288）
const CARD_W = 320;
const CARD_H = 288;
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

/** 卡片槽位矩形（场景坐标） */
const cardRect = (a) => ({ x: a.cardPos.x, y: a.cardPos.y, w: CARD_W, h: CARD_H });

/** 零重叠 / 列位 / 避让产品图几何断言（场景坐标，从快照现算）。
 *  pairwise=true 附加卡体两两零重叠（一键整理 stackColumn 保证；打点后为 TC-07 可见占位口径，
 *  收起徽标不占卡位，隐藏卡槽允许让位堆叠，全展开自动整理即归位） */
function assertLayout(snap, label, { pairwise = false } = {}) {
  const img = snap.scene.imageRect;
  const leftX = img.x - COLUMN_GAP - CARD_W;
  const rightX = img.x + img.w + COLUMN_GAP;
  const anns = snap.annotations;
  for (const a of anns) {
    const r = cardRect(a);
    assert(
      !intersects(r, img),
      `${label} #${a.index} 卡体×产品图求交为零（卡 x=${r.x.toFixed(0)}，图 ${img.x.toFixed(0)}..${(img.x + img.w).toFixed(0)}）`,
    );
    assert(
      Math.abs(r.x - leftX) <= 0.5 || Math.abs(r.x - rightX) <= 0.5,
      `${label} #${a.index} 落列（x=${r.x.toFixed(1)} ∈ {${leftX.toFixed(1)}, ${rightX.toFixed(1)}}）`,
    );
    const wantLeft = a.anchor.x < img.x + img.w / 2;
    assert(
      Math.abs(r.x - (wantLeft ? leftX : rightX)) <= 0.5,
      `${label} #${a.index} 锚点图${wantLeft ? '左' : '右'}半 → ${wantLeft ? '左' : '右'}列`,
    );
    if (pairwise) {
      for (const b of anns) {
        if (b.index <= a.index) continue;
        assert(!intersects(r, cardRect(b)), `${label} #${a.index}×#${b.index} 卡体零重叠`);
      }
    }
  }
}

async function main() {
  // 三场景：宽图 / 窄图 / 高图（自然像素；打点取产品块内左右半点位）
  const SCENARIOS = [
    { name: '宽图', w: 2400, h: 900, shots: true },
    { name: '窄图', w: 700, h: 1400, shots: false },
    { name: '高图', w: 1000, h: 2400, shots: false },
  ];

  console.log('[1/4] dev server 启动…');
  const dev = spawn(
    process.execPath,
    [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'],
    { cwd: root, stdio: 'ignore' },
  );
  let browser;
  try {
    await waitForServer(URL);
    console.log(`[2/4] dev server 就绪：${URL}`);

    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });

    for (const sc of SCENARIOS) {
      const page = await context.newPage();
      const imgPath = join(outDir, `product-${sc.name}.png`);
      makeTestImage(imgPath, sc.w, sc.h);
      await page.goto(URL);
      await page.setInputFiles('input[type=file]', imgPath);
      await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });

      // 实时映射（ZWORK-34：打点落列会扩画布＋自适应，静态视图值失效）
      const { snap, toScreen, sceneToScreen } = makeMapper(page);

      // 打 6 个点（产品块内，左 3 右 3；每行先右后左避开编辑卡覆盖层）
      const xs = [Math.round(sc.w * 0.62), Math.round(sc.w * 0.38)];
      const ys = [Math.round(sc.h * 0.36), Math.round(sc.h * 0.5), Math.round(sc.h * 0.64)];
      for (const y of ys) {
        for (const x of xs) {
          const p = await toScreen(x, y);
          await page.mouse.click(p.x, p.y);
          await page.waitForTimeout(200);
        }
      }
      await page.waitForSelector('.anno-card', { timeout: 5000 });
      await page.mouse.move(6, 6); // 收起放大镜（离开画布）
      await page.waitForTimeout(300);
      assert((await snap()).annotations.length === 6, `${sc.name}：打点 x6 完成（打点即入列）`);
      assertLayout(await snap(), `${sc.name} 打点后`);
      if (sc.shots) {
        await page.screenshot({ path: join(outDir, 'selftest-tidy-before.png') });
      }

      // 一键整理（左右双列）：列几何与打点同口径，幂等
      await page.click('button:has-text("一键整理")');
      await page.waitForSelector('.toast', { timeout: 5000 });
      const toast = await page.textContent('.toast');
      assert(
        (toast ?? '').includes('已按左右双列整理标注卡'),
        `${sc.name}：一键整理 toast 提示（${(toast ?? '').trim()}）`,
      );
      await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 });
      assertLayout(await snap(), `${sc.name} 整理后`, { pairwise: true });

      if (sc.shots) {
        // 幂等：再执行两次「一键整理」，卡位精确一致、画布渲染逐像素一致
        const posBefore = (await snap()).annotations.map((a) => a.cardPos);
        await page.click('button:has-text("一键整理")');
        await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 });
        const posAfter = (await snap()).annotations.map((a) => a.cardPos);
        assert(
          JSON.stringify(posBefore) === JSON.stringify(posAfter),
          '幂等：重复执行「一键整理」卡位精确一致',
        );
        const snap1 = await page.evaluate(() =>
          document.querySelector('.stage-canvas').toDataURL(),
        );
        await page.click('button:has-text("一键整理")');
        await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 });
        const snap2 = await page.evaluate(() =>
          document.querySelector('.stage-canvas').toDataURL(),
        );
        assert(snap1.length > 5000, `画布快照有效（${snap1.length} 字节）`);
        // 逐像素比对（±2/255 光栅 AA 噪声容差，口径同 selftest:viewport）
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
          diff.n >= 0 && diff.n <= 64 && diff.maxDelta <= 4,
          `幂等：重复执行「一键整理」画布渲染一致（仅光栅 AA/阴影噪声 ${diff.n}px / Δ${diff.maxDelta}）`,
        );

        // hover 预览：收起徽标 hover → 预览卡落在该卡列卡位（同一 drawCard 口径）
        await page.click('button:has-text("选择")');
        const s = await snap();
        const first = s.annotations[0];
        const badge = await sceneToScreen(first.anchor.x, first.anchor.y);
        await page.mouse.move(badge.x, badge.y);
        await page.waitForTimeout(300);
        const preview = await page.locator('.anno-card.preview').boundingBox();
        const slot = await sceneToScreen(first.cardPos.x, first.cardPos.y);
        assert(
          !!preview && Math.abs(preview.x - slot.x) <= 2 && Math.abs(preview.y - slot.y) <= 2,
          `hover 预览卡落在列卡位（预览 ${preview ? `${preview.x.toFixed(0)},${preview.y.toFixed(0)}` : 'n/a'}，槽位 ${slot.x.toFixed(0)},${slot.y.toFixed(0)}）`,
        );
        await page.mouse.move(6, 6);
        await page.screenshot({ path: join(outDir, 'selftest-tidy-hover.png') });

        // 整理前后对比截图（用户反馈口径：卡片排在图片上面遮挡产品 → 整理后排到产品图两边）：
        // 全展开后拖 3 张卡压到产品图上 = 整理前；一键整理 = 整理后（卡体×产品图零交）
        await page.click('button:has-text("全展开")');
        await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 });
        await page.click('button:has-text("选择")');
        const sShots = await snap();
        const imgC = sShots.scene.imageRect;
        for (const [i, a] of sShots.annotations.slice(0, 3).entries()) {
          const T = {
            x: imgC.x + 80 + i * 48,
            y: imgC.y + imgC.h / 2 - CARD_H / 2 + i * 56,
          };
          const head = await sceneToScreen(a.cardPos.x + CARD_W / 2, a.cardPos.y + 14);
          const dst = await sceneToScreen(T.x + CARD_W / 2, T.y + 14);
          await page.mouse.move(head.x, head.y);
          await page.mouse.down();
          await page.mouse.move(dst.x, dst.y, { steps: 6 });
          await page.mouse.up();
          await page.waitForTimeout(150);
        }
        // 点产品图空白取消选中（清锁标/定位浮层）＋鼠标移出画布（清 hover 预览）
        const clearPt = await sceneToScreen(imgC.x + imgC.w * 0.5, imgC.y + imgC.h * 0.12);
        await page.mouse.click(clearPt.x, clearPt.y);
        await page.mouse.move(6, 6);
        await page.waitForTimeout(300);
        await page.screenshot({ path: join(outDir, 'selftest-tidy-before.png') });

        await page.click('button:has-text("一键整理")');
        await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 });
        assertLayout(await snap(), `${sc.name} 对比整理后`, { pairwise: true });
        const clearPt2 = await sceneToScreen(imgC.x + imgC.w * 0.5, imgC.y + imgC.h * 0.12);
        await page.mouse.click(clearPt2.x, clearPt2.y);
        await page.mouse.move(6, 6);
        await page.waitForTimeout(300);
        await page.screenshot({ path: join(outDir, 'selftest-tidy-after.png') });
      }
      await page.close();
      console.log(`[3/4] ${sc.name} 场景通过（卡体×产品图零交、列位正确、两两零重叠）`);
    }

    console.log('[4/4] 截图：out/selftest-tidy-before.png / out/selftest-tidy-after.png');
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
