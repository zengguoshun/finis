/**
 * 一键全展开/全收起自测（ZWORK-29 ＋ ZWORK-34 新行回归）。
 *
 * 运行：npm run selftest:expand
 * 覆盖：6 卡打点（左 3 右 3，打点即入列）→「全展开」→ 6 张卡体可见、双列无重叠
 *      （卡位间隙透出）→「全收起」→ 6 个锚点徽标（荧光绿 ⌀28）、卡位消失 → 再「全展开」
 *      导出 PNG 含 6 张卡体（像素探针）＋ 导出 SVG 文本断言 6 张卡体（C 行「sRGB HEX」×6、
 *      部件名称行「P:」×6，ZWORK-34 ① 新行回归）。
 * 产物：out/selftest-expand-expand.png、out/selftest-expand-collapse.png（验收对比截图）
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { makeTestImage } from './make-test-image.mjs';
import { makeMapper, intersects } from './lib/live-screen.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
mkdirSync(outDir, { recursive: true });

const PORT = 5197;
const URL = `http://localhost:${PORT}`;

// 与 src/core/constants.ts / autoLayout.ts 一致的排版口径（ZWORK-34 卡高 288）
const CARD_W = 320;
const CARD_H = 288;
const COLUMN_GAP = 16;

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

/** 探针分类：荧光绿徽标 / 卡体白（含 1px 淡描边容差）/ 其余（背景或产品图透出）。
 *  徽标容差按低缩放宽放（ZWORK-34 扩画布后 zoom<1，徽标 AA 混色仍显著绿高于红/蓝）。 */
function classify([r, g, b]) {
  if (g >= 120 && g > r + 20 && g > b + 20) return 'accent';
  if (Math.min(r, g, b) >= 225) return 'white';
  return 'notWhite';
}

/** 画布像素探针（page 坐标） */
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

    // 实时映射（ZWORK-34：打点即入列会扩画布＋自适应，静态视图值失效）
    const { snap, toScreen, sceneToScreen } = makeMapper(page);

    // 3. 打 6 个点（产品图左右半各 3；场景同 selftest-tidy）
    const anchors = [
      [950, 150],
      [650, 150],
      [950, 600],
      [650, 600],
      [950, 1050],
      [650, 1050],
    ];
    for (const [sx, sy] of anchors) {
      const p = await toScreen(sx, sy);
      await page.mouse.click(p.x, p.y);
      await page.waitForTimeout(200);
    }
    await page.waitForSelector('.anno-card', { timeout: 5000 });
    await page.mouse.move(700, 28); // 收起放大镜（离开画布）
    await page.waitForTimeout(300);
    console.log('[3/8] 打点 x6 完成（左 3 右 3，第 6 点编辑中）');

    // 4. 「全展开」：全部展开 + 自动一键整理（列排产品图两侧，ZWORK-34 双列几何）
    await page.click('button:has-text("全展开")');
    await page.waitForTimeout(400);
    assert(
      (await page.locator('button:has-text("全收起")').count()) === 1,
      '按钮文案切换为「全收起」',
    );
    const s1 = await snap();
    const img = s1.scene.imageRect;
    const leftX = img.x - COLUMN_GAP - CARD_W;
    const rightX = img.x + img.w + COLUMN_GAP;
    // 期望卡位：列 x 走列几何（图两侧），y 取快照实位（stackColumn 算法由 unit 覆盖）
    const slots = s1.annotations.map((a) => ({ x: a.cardPos.x, y: a.cardPos.y }));
    for (const a of s1.annotations) {
      assert(
        Math.abs(a.cardPos.x - leftX) <= 0.5 || Math.abs(a.cardPos.x - rightX) <= 0.5,
        `#${a.index} 全展开后落列（x=${a.cardPos.x.toFixed(1)}）`,
      );
      assert(
        !intersects({ x: a.cardPos.x, y: a.cardPos.y, w: CARD_W, h: CARD_H }, img),
        `#${a.index} 卡体×产品图零重叠`,
      );
    }
    const columns = [
      {
        x: leftX,
        ys: slots.filter((s) => Math.abs(s.x - leftX) <= 0.5).map((s) => s.y).sort((a, b) => a - b),
      },
      {
        x: rightX,
        ys: slots.filter((s) => Math.abs(s.x - rightX) <= 0.5).map((s) => s.y).sort((a, b) => a - b),
      },
    ];
    // 每卡 3 个卡体白探针（左右内边距 × 上下留白带，避开行线 / 边缘编号圆徽 / 色点）
    const cardProbes = columns.flatMap((c) =>
      c.ys.flatMap((y) => [
        { x: c.x + 8, y: y + 32 },
        { x: c.x + 8, y: y + 198 },
        { x: c.x + CARD_W - 8, y: y + 32 },
      ]),
    );
    // 同列相邻卡位间隙中点：透出（非卡体白）→ 卡体互不侵入（双列无重叠）
    const gapProbes = columns.flatMap((c) =>
      c.ys.slice(0, -1).map((y, i) => ({ x: c.x + 8, y: (y + CARD_H + c.ys[i + 1]) / 2 })),
    );
    const toScreenAll = async (pts) => {
      const out = [];
      for (const p of pts) out.push(await sceneToScreen(p.x, p.y));
      return out;
    };
    const got1 = await probeCanvas(page, await toScreenAll([...cardProbes, ...gapProbes]));
    expectAll(got1.slice(0, cardProbes.length), 'white', '全展开 6 张卡体全部可见（18 探针卡体白）');
    expectAll(got1.slice(cardProbes.length), 'notWhite', '双列无重叠（卡位间隙透出）');
    await page.screenshot({ path: join(outDir, 'selftest-expand-expand.png') });
    console.log('[4/8] 全展开 OK：6 卡体可见、双列无重叠（out/selftest-expand-expand.png）');

    // 5. 「全收起」：全部收起、清编辑/选中
    await page.click('button:has-text("全收起")');
    await page.waitForTimeout(400);
    assert(
      (await page.locator('button:has-text("全展开")').count()) === 1,
      '按钮文案切换回「全展开」',
    );
    const anchorsScene = s1.annotations.map((a) => ({ x: a.anchor.x, y: a.anchor.y }));
    // 徽标探针取环带中段（锚点白环 r=6 与徽标边 r=14 之间），低缩放 AA 混色有容差
    const badgeProbes = anchorsScene.map((p) => ({ x: p.x - 10, y: p.y }));
    const got2 = await probeCanvas(page, await toScreenAll([...badgeProbes, ...cardProbes]));
    expectAll(got2.slice(0, 6), 'accent', '全收起 6 个锚点徽标（荧光绿 ⌀28）');
    expectAll(got2.slice(6), 'notWhite', '全收起卡位消失（卡体不在画布上）');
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
    expectAll(got3.slice(cardProbes.length), 'notWhite', '导出 PNG 双列无重叠（间隙透出）');
    console.log(`[6/8] 导出 PNG OK：6 张卡体（out/selftest-expand-export.png）`);

    // 7. 导出 SVG 文本断言：6 张卡体（C 行「sRGB HEX」×6；ZWORK-34 部件名称行「P:」×6）
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    await page.click('.modal .seg .s >> text=SVG');
    const svgPath = join(outDir, 'selftest-expand-export.svg');
    await downloadAs(page, () => page.click('.modal .mf .btn.primary'), svgPath);
    const svg = readFileSync(svgPath, 'utf8');
    const cards = (svg.match(/sRGB HEX/g) || []).length;
    assert(cards === 6, `导出 SVG 含 6 张卡体（C 行「sRGB HEX」×${cards}）`);
    const prows = (svg.match(/<text[^>]*>P:<\/text>/g) || []).length;
    assert(prows === 6, `导出 SVG 含部件名称行（ZWORK-34 ①：「P:」×${prows}）`);
    assert((svg.match(/点击输入部件名称/g) || []).length === 6, '部件名称行占位文案随卡导出（旧数据缺省兼容）');
    console.log('[7/8] 导出 SVG OK：6 张卡体文本断言（含部件名称行新行回归）');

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
