/**
 * 卡片常展开回归（ZWORK-36 去收起化；原 ZWORK-29 全展开/全收起自测就地重写）。
 *
 * 运行：npm run selftest:expand
 * 覆盖：6 卡打点（左 3 右 3，打点即入列）→ 6 张卡体全部常驻（含正在编辑的第 6 张，
 *      卡位间隙透出、双列无重叠）→ 工具栏无「全展开/全收起」按钮 → Esc / 完成编辑后
 *      卡体不收起（像素探针恒为卡体白）→ 导出 PNG 含 6 张卡体（像素探针）＋
 *      导出 SVG 文本断言 6 张卡体（标题式部件名「P0N ·」×6、C 行字母 ×6）。
 * 产物：out/selftest-expand-cards.png、out/selftest-expand-export.png（验收对比截图）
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

// 与 src/core/constants.ts / autoLayout.ts 一致的排版口径（ZWORK-36 卡高 140）
const CARD_W = 320;
const CARD_H = 140;
const COLUMN_GAP = 16;

// ZWORK-42 修订①：画布固定 A4 横版纸面（内容 contain 适配）——导出 PNG 探针坐标
// 需经纸面适配框（k/o）＋ DPI/72 换算（与 src/core/layoutCanvas.ts 同口径）
const MM_PT = 72 / 25.4;
const PAGE_W = 297 * MM_PT;
const PAGE_H = 210 * MM_PT;
const EXPORT_D = 300 / 72; // 缺省 300 DPI

function frameOf(s) {
  const sw = s.scene?.width ?? 0;
  const sh = s.scene?.height ?? 0;
  if (sw <= 0 || sh <= 0) return { k: 1, ox: 0, oy: 0 };
  const k = Math.min(PAGE_W / sw, PAGE_H / sh);
  return { k, ox: (PAGE_W - sw * k) / 2, oy: (PAGE_H - sh * k) / 2 };
}

function assert(cond, msg) {
  if (!cond) throw new Error(`自测失败：${msg}`);
  console.log(`  ok ${msg}`);
}

/** 全部探针命中期望分类，失败时列出异常探针（便于定位） */
function expectAll(got, want, label) {
  const bad = got.map((k, i) => (k === want ? null : `#${i}=${k}`)).filter(Boolean);
  assert(bad.length === 0, `${label}${bad.length ? `（异常：${bad.join(' ')}）` : ''}`);
}

/** 同列相邻卡位间隙 ≥ 0（卡体互不侵入 = 双列无重叠；卡位取自快照几何） */
function assertGapsFree(columns, label) {
  for (const c of columns) {
    for (let i = 0; i < c.ys.length - 1; i++) {
      assert(
        c.ys[i] + CARD_H <= c.ys[i + 1] + 0.5,
        `${label} 同列卡位间隙 ≥ 0（#${i + 1} 底 ${Math.round(c.ys[i] + CARD_H)} ≤ #${
          i + 2
        } 顶 ${Math.round(c.ys[i + 1])}）`,
      );
    }
  }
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

/** 探针分类：荧光绿徽标 / 卡体白（含 1px 淡描边容差）/ 其余（背景或产品图透出） */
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

/** 导出 PNG 像素探针（PNG 像素坐标） */
async function probePng(page, pngPath, probes) {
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
    [b64, probes.map((p) => ({ x: p.x, y: p.y }))],
  );
  return got.map(classify);
}

async function main() {
  // 1. 测试图片 fixture
  const imgPath = join(outDir, 'product-sample.png');
  makeTestImage(imgPath);
  console.log(`[1/7] 测试产品图生成：${imgPath}`);

  // 2. 启动 dev server（独立端口 5197，避免与其它模块自测冲突）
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
    await page.goto(URL);
    await page.setInputFiles('input[type=file]', imgPath);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });

    // 实时映射（ZWORK-34：打点即入列会扩画布＋自适应，静态视图值失效）
    const { snap, toScreen, sceneToScreen } = makeMapper(page);

    // 3. 连打 6 个点（产品图左右半各 3；场景同 selftest-tidy）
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
    console.log('[3/7] 打点 x6 完成（左 3 右 3，第 6 点编辑中）');

    // 4. 卡体常驻：6 张卡体全部可见（含正在编辑的第 6 张），双列无重叠
    //    工具栏无「全展开/全收起」按钮（ZWORK-36 随收起态退役）
    assert(
      (await page.locator('button:has-text("全展开")').count()) === 0 &&
        (await page.locator('button:has-text("全收起")').count()) === 0,
      '工具栏无「全展开/全收起」按钮',
    );
    const s1 = await snap();
    assert(s1.annotations.length === 6, `建标 6 张（实际 ${s1.annotations.length}）`);
    assert(s1.editingId === s1.annotations[5].id, '第 6 张进编辑态（卡片常驻不收起上一张）');
    const img = s1.scene.imageRect;
    const leftX = img.x - COLUMN_GAP - CARD_W;
    const rightX = img.x + img.w + COLUMN_GAP;
    const slots = s1.annotations.map((a) => ({ x: a.cardPos.x, y: a.cardPos.y }));
    for (const a of s1.annotations) {
      assert(
        Math.abs(a.cardPos.x - leftX) <= 0.5 || Math.abs(a.cardPos.x - rightX) <= 0.5,
        `#${a.index} 落列（x=${a.cardPos.x.toFixed(1)}）`,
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
    // 每卡 3 个卡体白探针（左右内边距 × 上下留白带，避开文字 / 边缘编号圆徽 / 色点）
    const cardProbes = columns.flatMap((c) =>
      c.ys.flatMap((y) => [
        { x: c.x + 8, y: y + 8 },
        { x: c.x + 8, y: y + CARD_H - 8 },
        { x: c.x + CARD_W - 8, y: y + CARD_H - 8 },
      ]),
    );
    // 同列相邻卡位间隙：卡体互不侵入（双列无重叠）。ZWORK-42 修订①后纸面白色与
    // 卡体白同色、「间隙透出」无法用单像素分类——改用快照卡位几何断言（间隙 ≥ 0）
    const toScreenAll = async (pts) => {
      const out = [];
      for (const p of pts) out.push(await sceneToScreen(p.x, p.y));
      return out;
    };
    const got1 = await probeCanvas(page, await toScreenAll(cardProbes));
    expectAll(got1, 'white', '6 张卡体全部常驻（18 探针卡体白）');
    assertGapsFree(columns, '打点后');
    await page.screenshot({ path: join(outDir, 'selftest-expand-cards.png') });
    console.log('[4/7] 卡体常驻 OK：6 卡体可见、双列无重叠（out/selftest-expand-cards.png）');

    // 5. Esc / 完成编辑后卡体不收起（像素探针恒为卡体白，覆盖层退出）
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    assert((await snap()).editingId === null, 'Esc 退出编辑态（editingId 清空）');
    assert((await page.locator('.anno-card').count()) === 0, 'Esc 后编辑覆盖层退出');
    const got2 = await probeCanvas(page, await toScreenAll(cardProbes));
    expectAll(got2, 'white', 'Esc 后卡体保持常驻（不收起，18 探针卡体白）');

    // 再入编辑 → 「完成」退出：卡体同样不收起
    const a1 = s1.annotations[0];
    const hit = await sceneToScreen(a1.cardPos.x + CARD_W / 2, a1.cardPos.y + 22);
    await page.mouse.dblclick(hit.x, hit.y);
    await page.waitForSelector('.anno-card', { timeout: 5000 });
    await page.click('.anno-card .btn.primary');
    await page.waitForTimeout(300);
    assert((await snap()).editingId === null, '「完成」退出编辑态');
    const got3 = await probeCanvas(page, await toScreenAll(cardProbes));
    expectAll(got3, 'white', '完成编辑后卡体保持常驻（18 探针卡体白）');
    console.log('[5/7] Esc / 完成编辑后卡体不收起 OK');

    // 6. 导出 PNG：成品含 6 张卡体（ZWORK-42 修订①：A4 横版纸面 × 300DPI/72，
    // 探针坐标经纸面适配框 k/o ＋ DPI/72 换算；双列无重叠已按卡位几何断言）
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    const pngPath = join(outDir, 'selftest-expand-export.png');
    await downloadAs(page, () => page.click('.modal .mf .btn.primary'), pngPath);
    await page.waitForSelector('.toast');
    const sPng = await snap();
    const fPng = frameOf(sPng);
    const pngPts = cardProbes.map((p) => ({
      x: (p.x * fPng.k + fPng.ox) * EXPORT_D,
      y: (p.y * fPng.k + fPng.oy) * EXPORT_D,
    }));
    const got4 = await probePng(page, pngPath, pngPts);
    expectAll(got4, 'white', '导出 PNG 含 6 张卡体（18 探针卡体白）');
    console.log('[6/7] 导出 PNG OK：6 张卡体（out/selftest-expand-export.png）');

    // 7. 导出 SVG 文本断言：6 张卡体（ZWORK-36 标题式部件名「P0N ·」×6、C 行字母 ×6）
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    await page.click('.modal .seg .s >> text=SVG');
    const svgPath = join(outDir, 'selftest-expand-export.svg');
    await downloadAs(page, () => page.click('.modal .mf .btn.primary'), svgPath);
    const svg = readFileSync(svgPath, 'utf8');
    const titles = (svg.match(/<text[^>]*>P\d+ ·<\/text>/g) || []).length;
    assert(titles === 6, `导出 SVG 含 6 张卡体（标题式部件名「P0N ·」×${titles}）`);
    const crows = (svg.match(/<text[^>]*>C<\/text>/g) || []).length;
    assert(crows === 6, `导出 SVG 含 C 行 ×${crows}（「色名 · 色号」段随卡导出，ZWORK-46 口径）`);
    assert((svg.match(/未命名部件/g) || []).length === 6, '部件名占位文案随卡导出（旧数据缺省兼容）');
    assert((svg.match(/stroke="#[0-9A-F]{6}" stroke-width="1.5"/g) || []).length === 6, '锚点外环按 C 行颜色描边（双环圆点随导出）');
    console.log('[7/7] 导出 SVG OK：6 张卡体文本断言（含锚点双环）');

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
