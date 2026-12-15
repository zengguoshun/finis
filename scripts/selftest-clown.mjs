/**
 * 开发自测（Phase 2 D · CLOWN 自动建标）：
 * 导入 CLOWN 通道图 → 按色块自动建标（建标数 = 色块数、锚点落位准确、边界色块不漏不重、
 * 锚点取色块中心色值）→ 锚点默认锁定（拖不动）→ 锁标解锁 → 拖动微调 → 锁标重锁；
 * 已有产品图时同尺寸 CLOWN 图在其上建标、尺寸不一致报错拦截。
 *
 * 运行：npm run selftest:clown
 * 产物：out/clown-sample.png（fixture）、out/selftest-clown-*.png（应用截图）
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { encodePngRGB } from './make-test-image.mjs';
import {
  CLOWN_BG,
  CLOWN_BLOCKS,
  CLOWN_H,
  CLOWN_W,
  makeClownImage,
} from './make-clown-image.mjs';
import { makeMapper } from './lib/live-screen.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
mkdirSync(outDir, { recursive: true });

const PORT = 5173;
const URL = `http://localhost:${PORT}`;
const BLOCK_COUNT = CLOWN_BLOCKS.length + 1; // 7 部件块 + 1 背景块

function assert(cond, msg) {
  if (!cond) throw new Error(`自测失败：${msg}`);
  console.log(`  ✓ ${msg}`);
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

/** 自然像素序号 → 所属色块（几何判定，与 fixture 块表同源） */
function blockAt(x, y) {
  for (const b of CLOWN_BLOCKS) {
    const [x0, y0, x1, y1] = b.rect;
    if (x >= x0 && x < x1 && y >= y0 && y < y1) return b;
  }
  return CLOWN_BG;
}

/** 点按钮 → 文件选择器注入文件（走工具栏真实入口） */
async function pickFile(page, buttonText, filePath) {
  const chooserPromise = page.waitForEvent('filechooser', { timeout: 10000 });
  await page.click(`button:has-text("${buttonText}")`);
  const chooser = await chooserPromise;
  await chooser.setFiles(filePath);
}

/** 建标结果几何校验：锚点落位准确、取色 = 块中心色值、边界色块不漏不重 */
function verifyClownBuild(snap) {
  assert(snap.count === BLOCK_COUNT, `自动建标数量与色块数一致（${snap.count} = ${BLOCK_COUNT}）`);
  // 场景坐标 → 自然像素：减产品图原点（ZWORK-34 scene.imageRect，缺省全幅 = 旧口径）再除 fitScale
  const img = snap.scene?.imageRect ?? { x: 0, y: 0 };
  const seen = new Map();
  for (const a of snap.annotations) {
    const px = Math.round((a.anchor.x - img.x) / snap.fitScale);
    const py = Math.round((a.anchor.y - img.y) / snap.fitScale);
    const block = blockAt(px, py);
    assert(
      a.hex === block.hex,
      `标注 #${a.index} 锚点落在「${block.name}」块内，取色 = 块中心色值（${a.hex} = ${block.hex}）`,
    );
    assert(!seen.has(block.name), `色块「${block.name}」只建标一次（不重）`);
    seen.set(block.name, a);
    if (block.rect) {
      const cx = (block.rect[0] + block.rect[2] - 1) / 2;
      const cy = (block.rect[1] + block.rect[3] - 1) / 2;
      assert(
        Math.abs(px - cx) <= 2 && Math.abs(py - cy) <= 2,
        `标注 #${a.index} 锚点落位准确（距「${block.name}」块中心 ≤ 2px）`,
      );
    }
  }
  assert(
    seen.size === BLOCK_COUNT,
    `边界色块不漏不重（覆盖全部 ${BLOCK_COUNT} 色块：${[...seen.keys()].join(' ')}）`,
  );
  assert(
    snap.annotations.every((a) => a.anchorLocked),
    '自动建标锚点全部默认锁定',
  );
}

async function main() {
  // 1. fixtures：CLOWN 图（8 色块，含 3 个贴边/贴角块 + 贴四边背景块）＋同尺寸/异尺寸产品图
  const clownPath = join(outDir, 'clown-sample.png');
  makeClownImage(clownPath);
  const productPath = join(outDir, 'clown-product.png');
  writeFileSync(productPath, encodePngRGB(CLOWN_W, CLOWN_H, () => [0xdd, 0xe3, 0xea]));
  const smallPath = join(outDir, 'clown-small.png');
  writeFileSync(smallPath, encodePngRGB(100, 100, () => [0xdd, 0xe3, 0xea]));
  console.log(`[1/8] fixtures 生成：${clownPath}（${CLOWN_W}×${CLOWN_H}，${BLOCK_COUNT} 色块）`);

  const dev = spawn(
    process.execPath,
    [
      join(root, 'node_modules', 'vite', 'bin', 'vite.js'),
      '--port',
      String(PORT),
      '--strictPort',
    ],
    { cwd: root, stdio: 'ignore' },
  );
  let browser;
  try {
    await waitForServer(URL);
    console.log(`[2/8] dev server 就绪：${URL}`);

    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    // 实时屏幕映射（ZWORK-34）：打点即入列会按需扩展画布＋自动「适应窗口」，静态视图值失效，
    // 每次点击前现算（sceneToScreen = 场景坐标 → page 坐标）
    const map = makeMapper(page);
    await page.goto(URL);

    // 2. 点「CLOWN 建标」导入 CLOWN 图（无产品图：CLOWN 图直接作为画布图，双列排版）
    await pickFile(page, 'CLOWN 建标', clownPath);
    await page.waitForFunction(
      (n) => {
        const t = window.__CMF_TEST__;
        return t && t.snapshot().count === n;
      },
      BLOCK_COUNT,
      { timeout: 15000 },
    );
    console.log(`[3/8] CLOWN 自动建标完成（建标数 = 色块数 = ${BLOCK_COUNT}）`);

    const snap = await page.evaluate(() => window.__CMF_TEST__.snapshot());
    verifyClownBuild(snap);
    await page.waitForSelector('.toast', { timeout: 5000 });
    const toast = await page.textContent('.toast');
    assert(
      toast.includes(`已自动生成 ${BLOCK_COUNT} 个标注`),
      `建标成功 toast（${toast.trim()}）`,
    );
    console.log('[4/8] 锚点落位 / 取色 / 不漏不重 / 锁定校验 OK');

    // 3. 锁定交互：锁定拖不动 → 锁标解锁 → 拖动微调 → 锁标重锁
    const target = snap.annotations[0];
    const anchorScreen = await map.sceneToScreen(target.anchor.x, target.anchor.y);
    const sx = anchorScreen.x;
    const sy = anchorScreen.y;
    await page.mouse.click(sx, sy);
    await page.waitForSelector('.lock-chip', { timeout: 5000 });
    const chipLocked = await page.textContent('.lock-chip');
    assert(chipLocked.includes('锚点已锁定'), `选中锚点出现锁标（${chipLocked.trim()}）`);
    await page.screenshot({ path: join(outDir, 'selftest-clown-app.png') });

    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx + 60, sy + 50, { steps: 6 });
    await page.mouse.up();
    const afterLockedDrag = await page.evaluate(() => window.__CMF_TEST__.snapshot());
    const moved1 = afterLockedDrag.annotations.find((a) => a.id === target.id).anchor;
    assert(
      moved1.x === target.anchor.x && moved1.y === target.anchor.y,
      '锁定锚点拖不动（位移被拒绝）',
    );

    await page.click('.lock-chip');
    const chipUnlocked = await page.textContent('.lock-chip');
    assert(chipUnlocked.includes('锚点已解锁'), `点锁标解锁（${chipUnlocked.trim()}）`);

    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx + 60, sy + 50, { steps: 6 });
    await page.mouse.up();
    const afterUnlockDrag = await page.evaluate(() => window.__CMF_TEST__.snapshot());
    const moved2 = afterUnlockDrag.annotations.find((a) => a.id === target.id).anchor;
    assert(
      Math.abs(moved2.x - target.anchor.x) >= 30 && Math.abs(moved2.y - target.anchor.y) >= 30,
      '解锁后可拖动微调（锚点跟随位移）',
    );

    await page.click('.lock-chip');
    const afterRelock = await page.evaluate(() => window.__CMF_TEST__.snapshot());
    assert(
      afterRelock.annotations.find((a) => a.id === target.id).anchorLocked,
      '微调后可重新锁定锚点',
    );
    console.log('[5/8] 锚点锁定 → 解锁微调 → 重锁 OK');

    // 4. 主链路抽样：打点仍可用（CLOWN 建标未破坏手动打点）
    const before = (await map.snap()).count;
    // 双列卡片之间的空白处（场景坐标 (600, 40) 附近无卡、无锚点），映射实时现算
    const mx = await map.sceneToScreen(600, 40);
    await page.mouse.click(mx.x, mx.y);
    await page.waitForTimeout(200);
    const after = (await map.snap()).count;
    assert(after === before + 1, `手动打点主链路不受影响（${before} → ${after}）`);
    await page.screenshot({ path: join(outDir, 'selftest-clown-manual.png') });
    console.log('[6/8] 手动打点主链路 OK');

    // 5. 已有产品图：同尺寸 CLOWN 图在其上建标（锚点取色块中心色值、默认锁定）
    await page.reload();
    await pickFile(page, '导入图片', productPath);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });
    await pickFile(page, 'CLOWN 建标', clownPath);
    await page.waitForFunction(
      (n) => {
        const t = window.__CMF_TEST__;
        return t && t.snapshot().count === n;
      },
      BLOCK_COUNT,
      { timeout: 15000 },
    );
    const snapB = await page.evaluate(() => window.__CMF_TEST__.snapshot());
    verifyClownBuild(snapB);
    await page.screenshot({ path: join(outDir, 'selftest-clown-on-product.png') });
    console.log('[7/8] 产品图 + CLOWN 同尺寸建标 OK');

    // 6. 产品图与 CLOWN 图尺寸不一致 → 报错拦截，不产生标注
    await page.reload();
    await pickFile(page, '导入图片', smallPath);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });
    await pickFile(page, 'CLOWN 建标', clownPath);
    await page.waitForSelector('.toast.err', { timeout: 5000 });
    const errToast = await page.textContent('.toast');
    const snapErr = await page.evaluate(() => window.__CMF_TEST__.snapshot());
    assert(errToast.includes('不一致'), `尺寸不一致报错拦截（${errToast.trim()}）`);
    assert(snapErr.count === 0, '尺寸不一致时不产生标注');
    console.log('[8/8] 尺寸不一致拦截 OK');

    console.log('\nCLOWN 自测全部通过 ✅');
  } finally {
    if (browser) await browser.close();
    dev.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
