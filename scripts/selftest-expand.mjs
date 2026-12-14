/**
 * 一键全展开/全收起自测（ZWORK-29）。
 *
 * 运行：npm run selftest:expand
 * 覆盖：6 卡打点（左 3 右 3）→「全展开」→ 6 张卡体可见、双列无重叠（卡位间隙透出产品图）
 *      →「全收起」→ 6 个锚点徽标（荧光绿 ⌀28）、卡位回到产品图 → 再「全展开」导出 PNG
 *      含 6 张卡体（像素探针）＋ 导出 SVG 文本断言 6 张卡体（C 行「sRGB HEX」×6）。
 * 产物：out/selftest-expand-expand.png、out/selftest-expand-collapse.png（验收对比截图）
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
const PORT = 5197;
const URL = `http://localhost:${PORT}`;

// 与 src/core/constants.ts / autoLayout.ts 一致的排版口径
const CARD_W = 320;
const CARD_H = 248;
const CARD_GAP = 16;
const M = 24; // CARD_EDGE_MARGIN

function assert(cond, msg) {
  if (!cond) throw new Error(`自测失败：${msg}`);
  console.log(`  ok ${msg}`);
}

/** 全部探针命中期望分类，失败时列出异常探针（便于定位） */
function expectAll(got, want, label) {
  const bad = got.map((k, i) => (k === want ? null : `#${i}=${k}`)).filter(Boolean);
  assert(bad.length === 0, `${label}${bad.length ? `（异常：${bad.join(' ')}）` : ''}`);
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

/**
 * 与 src/core/autoLayout.ts stackColumn 一致的期望卡位 y（纯函数复刻）：
 * 卡片垂直中心对齐锚点 y → 相邻不足 pitch 对向均摊 → 贴下边距回收 → 贴上边距恢复间距。
 */
function stackColumnYs(anchorYs, boundsH) {
  const n = anchorYs.length;
  if (n === 0) return [];
  const m = M;
  const pitch = CARD_H + CARD_GAP;
  const ys = anchorYs.map((y) => y - CARD_H / 2);
  for (let pass = 0; pass < 2 * n + 2; pass++) {
    let clean = true;
    for (let i = 1; i < n; i++) {
      const deficit = ys[i - 1] + pitch - ys[i];
      if (deficit > 0) {
        ys[i - 1] -= deficit / 2;
        ys[i] += deficit / 2;
        clean = false;
      }
    }
    if (clean) break;
  }
  ys[n - 1] = Math.min(ys[n - 1], boundsH - m - CARD_H);
  for (let i = n - 2; i >= 0; i--) ys[i] = Math.min(ys[i], ys[i + 1] - pitch);
  ys[0] = Math.max(ys[0], m);
  for (let i = 1; i < n; i++) ys[i] = Math.max(ys[i], ys[i - 1] + pitch);
  return ys;
}

/** 探针分类：荧光绿徽标 / 卡体白（含 1px 淡描边容差）/ 其余（产品图透出） */
function classify([r, g, b]) {
  if (r >= 160 && g >= 210 && b <= 130) return 'accent';
  if (Math.min(r, g, b) >= 225) return 'white';
  return 'notWhite';
}

/** 画布像素探针（screen 坐标 = page 坐标） */
async function probeCanvas(page, probes) {
  const got = await page.evaluate((pts) => {
    const canvas = document.querySelector('.stage-canvas');
    const rect = canvas.getBoundingClientRect();
    const k = canvas.width / rect.width;
    const ctx = canvas.getContext('2d');
    return pts.map((p) => {
      const d = ctx.getImageData(
        Math.round((p.x - rect.left) * k),
        Math.round((p.y - rect.top) * k),
        1,
        1,
      ).data;
      return [d[0], d[1], d[2]];
    });
  }, probes.map((p) => ({ x: p.x, y: p.y })));
  return got.map(classify);
}

/** 导出 PNG 像素探针（scene 坐标 × scale = 成品像素） */
async function probePng(page, pngPath, probes, scale) {
  const b64 = readFileSync(pngPath).toString('base64');
  const got = await page.evaluate(
    async ([data, pts]) => {
      const img = new Image();
      await new Promise((res) => {
        img.onload = res;
        img.src = 'data:image/png;base64,' + data;
      });
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      return pts.map((p) => {
        const d = ctx.getImageData(Math.round(p.x), Math.round(p.y), 1, 1).data;
        return [d[0], d[1], d[2]];
      });
    },
    [b64, probes.map((p) => ({ x: p.x * scale, y: p.y * scale }))],
  );
  return got.map(classify);
}

async function main() {
  // 1. 测试图片 fixture
  const imgPath = join(outDir, 'product-sample.png');
  makeTestImage(imgPath);
  console.log(`[1/8] 测试产品图生成：${imgPath}`);

  // 2. 启动 dev server（独立端口 5197，避免与其它模块自测冲突）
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
    await page.goto(URL);
    await page.setInputFiles('input[type=file]', imgPath);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });

    // 与 App.tsx / fitViewport 同口径（同 selftest-tidy）：屏幕 = 图片自然像素 × fitScale × zoom + pan
    const fitScale = Math.min(1440 / NAT_W, (900 - TOOLBAR_H) / NAT_H, 1);
    const sceneW = NAT_W * fitScale;
    const sceneH = NAT_H * fitScale;
    const stageBox = await page.locator('.stage').boundingBox();
    const zoom = Math.min(stageBox.width / sceneW, stageBox.height / sceneH, 1);
    const panX = stageBox.x + (stageBox.width - sceneW * zoom) / 2;
    const panY = stageBox.y + (stageBox.height - sceneH * zoom) / 2;
    /** 图片自然像素 → 屏幕 */
    const toScreen = (ix, iy) => ({
      x: panX + ix * fitScale * zoom,
      y: panY + iy * fitScale * zoom,
    });
    /** scene 坐标 → 屏幕 */
    const sceneToScreen = (sx, sy) => ({ x: panX + sx * zoom, y: panY + sy * zoom });

    // 3. 打 6 个点（左 3 右 3，场景同 selftest-tidy）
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
    console.log('[3/8] 打点 x6 完成（左 3 右 3，第 6 点编辑中）');

    // 期望卡位（autoLayout 'dual' 口径）：按锚点方位分组、列内 stackColumnYs
    const anchorsScene = anchors.map(([x, y]) => ({ x: x * fitScale, y: y * fitScale }));
    const mid = sceneW / 2;
    const byY = (a, b) => a.y - b.y;
    const ysL = stackColumnYs(
      anchorsScene.filter((p) => p.x < mid).sort(byY).map((p) => p.y),
      sceneH,
    );
    const ysR = stackColumnYs(
      anchorsScene.filter((p) => p.x >= mid).sort(byY).map((p) => p.y),
      sceneH,
    );
    const columns = [
      { x: M, ys: ysL },
      { x: sceneW - M - CARD_W, ys: ysR },
    ];
    // 每卡 3 个卡体白探针（左右内边距 × 上下留白带，避开行线 / 边缘编号圆徽 / 色点）
    const cardProbes = columns.flatMap((c) =>
      c.ys.flatMap((y) => [
        { x: c.x + 8, y: y + 32 },
        { x: c.x + 8, y: y + 198 },
        { x: c.x + CARD_W - 8, y: y + 32 },
      ]),
    );
    // 同列相邻卡位间隙中点：产品图透出 → 卡体互不侵入（双列无重叠）
    const gapProbes = columns.flatMap((c) =>
      c.ys.slice(0, -1).map((y, i) => ({ x: c.x + 8, y: (y + CARD_H + c.ys[i + 1]) / 2 })),
    );

    // 4. 「全展开」：全部展开 + 自动一键整理（双列落位）
    await page.click('button:has-text("全展开")');
    await page.waitForTimeout(400);
    assert(
      (await page.locator('button:has-text("全收起")').count()) === 1,
      '按钮文案切换为「全收起」',
    );
    // 画布探针走屏幕坐标（scene → screen），导出探针走 scene 坐标（probePng × scale）
    const got1 = await probeCanvas(
      page,
      [...cardProbes, ...gapProbes].map((p) => sceneToScreen(p.x, p.y)),
    );
    expectAll(got1.slice(0, cardProbes.length), 'white', '全展开 6 张卡体全部可见（18 探针卡体白）');
    expectAll(got1.slice(cardProbes.length), 'notWhite', '双列无重叠（4 个卡位间隙透出产品图）');
    await page.screenshot({ path: join(outDir, 'selftest-expand-expand.png') });
    console.log('[4/8] 全展开 OK：6 卡体可见、双列无重叠（out/selftest-expand-expand.png）');

    // 5. 「全收起」：全部收起、清编辑/选中
    await page.click('button:has-text("全收起")');
    await page.waitForTimeout(400);
    assert(
      (await page.locator('button:has-text("全展开")').count()) === 1,
      '按钮文案切换回「全展开」',
    );
    const badgeProbes = anchorsScene.map((p) => ({ x: p.x - 8, y: p.y }));
    const got2 = await probeCanvas(
      page,
      [...badgeProbes, ...cardProbes].map((p) => sceneToScreen(p.x, p.y)),
    );
    expectAll(got2.slice(0, 6), 'accent', '全收起 6 个锚点徽标（荧光绿 ⌀28）');
    expectAll(got2.slice(6), 'notWhite', '全收起卡位回到产品图（卡体消失）');
    await page.screenshot({ path: join(outDir, 'selftest-expand-collapse.png') });
    console.log('[5/8] 全收起 OK：6 徽标（out/selftest-expand-collapse.png）');

    // 6. 全展开状态导出 PNG：成品含 6 张卡体、双列无重叠
    await page.click('button:has-text("全展开")');
    await page.waitForTimeout(400);
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    const pngPath = join(outDir, 'selftest-expand-export.png');
    await downloadAs(page, () => page.click('.modal .mf .btn.primary'), pngPath);
    await page.waitForSelector('.toast');
    const scale = 2; // exportOpts.scale 缺省 2×
    const got3 = await probePng(page, pngPath, [...cardProbes, ...gapProbes], scale);
    expectAll(got3.slice(0, cardProbes.length), 'white', '导出 PNG 含 6 张卡体（18 探针卡体白）');
    expectAll(got3.slice(cardProbes.length), 'notWhite', '导出 PNG 双列无重叠（间隙透出产品图）');
    console.log(`[6/8] 导出 PNG OK：6 张卡体（out/selftest-expand-export.png）`);

    // 7. 导出 SVG 文本断言：6 张卡体（每卡 C 行「· sRGB HEX」×1，收起徽标无此文本）
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    await page.click('.modal .seg .s >> text=SVG');
    const svgPath = join(outDir, 'selftest-expand-export.svg');
    await downloadAs(page, () => page.click('.modal .mf .btn.primary'), svgPath);
    const svg = readFileSync(svgPath, 'utf8');
    const cards = (svg.match(/sRGB HEX/g) || []).length;
    assert(cards === 6, `导出 SVG 含 6 张卡体（C 行「sRGB HEX」×${cards}）`);
    console.log('[7/8] 导出 SVG OK：6 张卡体文本断言');

    console.log('[8/8] 自测全部通过');
  } finally {
    if (browser) await browser.close().catch(() => {});
    dev.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
