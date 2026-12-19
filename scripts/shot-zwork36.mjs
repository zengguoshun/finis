/**
 * ZWORK-36 交付截图（参考图对齐核对）。
 *
 * 运行：node scripts/shot-zwork36.mjs
 * 产出：out/zwork36-cards.png（卡面常驻展示态，参考图样张数据）、
 *      out/zwork36-anchor.png（锚点双环特写：外环按 C 行颜色描边）。
 * 数据取参考图样张（P07 透气穹网 / P06 头梁包胶 / P04 声学耳垫），
 * 卡面为非编辑态 canvas 渲染（画布/导出/SVG 同源即此）。
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { makeTestImage } from './make-test-image.mjs';
import { makeMapper } from './lib/live-screen.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
mkdirSync(outDir, { recursive: true });

const PORT = 5196;
const URL = `http://localhost:${PORT}`;

/** 参考图样张数据（毛桃设计 CMF 卡片版式参考图） */
const SAMPLES = [
  {
    ix: 450,
    iy: 260,
    partName: '透气穹网',
    colorName: '暖米白',
    hex: '#F2EFE9',
    material: '弹性高强度单丝网布',
    process: '精密经编 + 张力热定型',
    note: '控制色差 ΔE≤3.0',
  },
  {
    ix: 360,
    iy: 620,
    partName: '头梁包胶',
    colorName: '暖米白',
    hex: '#EFECE6',
    material: '医用液态硅胶 LSR',
    process: '精密包胶 + 哑光防污涂层',
    note: '',
  },
  {
    ix: 520,
    iy: 960,
    partName: '声学耳垫',
    colorName: '浅冷灰',
    hex: '#D9DBDE',
    material: '记忆海绵 + 针织网布',
    process: '3D 针织 + 防污疏油涂层',
    note: '透气率 ≥ 5000 g/m²·24h',
  },
  {
    ix: 700,
    iy: 1100,
    partName: '内腔防尘网',
    colorName: '绯红',
    hex: '#B8141E',
    material: '高透声涤纶网布',
    process: '活性染色 + 固色定型',
    note: '色差 ΔE≤2.0',
  },
];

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
  const imgPath = join(outDir, 'product-sample.png');
  makeTestImage(imgPath);

  const dev = spawn(
    process.execPath,
    [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'],
    { cwd: root, stdio: 'ignore' },
  );
  let browser;
  try {
    await waitForServer(URL);
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const page = await (await browser.newContext({ viewport: { width: 2000, height: 1200 } })).newPage();
    await page.goto(URL);
    await page.setInputFiles('input[type=file]', imgPath);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });

    const { snap, toScreen, sceneToScreen } = makeMapper(page);

    // 1. 打点 ×3（图左半 → 左列）并填参考图样张数据
    for (const s of SAMPLES) {
      const p = await toScreen(s.ix, s.iy);
      await page.mouse.click(p.x, p.y);
      await page.waitForSelector('.anno-card', { timeout: 5000 });
      await page.fill('.anno-card input[placeholder="点击输入部件名称"]', s.partName);
      // HEX 先填（手改色值会清荐色回填的色名），色名后填（ZWORK-34 ② 可编辑口径）
      await page.fill('.anno-card .field.hex', s.hex);
      await page.fill('.anno-card .row:has-text("M") input.field', s.material);
      await page.fill('.anno-card .row:has-text("F") input.field', s.process);
      if (s.note) await page.fill('.anno-card .row:has-text("N") input.field', s.note);
      await page.fill('.anno-card input[placeholder="未命名色"]', s.colorName);
      await page.waitForTimeout(150);
      await page.click('.anno-card .btn.primary'); // 完成 = 退出编辑态（卡体保持展开）
      await page.waitForTimeout(200);
    }
    await page.mouse.move(6, 6);
    await page.waitForTimeout(300);

    // 记录布局（导出 = 场景 × 2x，供精确裁切对比图）
    const sLayout = await snap();
    writeFileSync(
      join(outDir, 'zwork36-layout.json'),
      JSON.stringify(
        sLayout.annotations.map((a) => ({ index: a.index, anchor: a.anchor, cardPos: a.cardPos })),
        null,
        2,
      ),
    );

    // 2. 导出 PNG 2x（画布/导出同源即卡面展示态）——从成品裁切对比图，无放大镜/覆盖层干扰
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    const [dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      page.click('.modal .mf .btn.primary'),
    ]);
    await dl.saveAs(join(outDir, 'zwork36-export.png'));
    await page.waitForSelector('.toast');
    console.log('ok 导出成品：out/zwork36-export.png（卡面与导出同源）');

    // 3. 交互态截图（编辑覆盖层 = 标题可点改部件名 / 色名+HEX 同排 / 毛边输入）
    const s2 = await snap();
    const a0 = s2.annotations[0];
    const cardPt = await sceneToScreen(a0.cardPos.x + 160, a0.cardPos.y + 70);
    await page.mouse.dblclick(cardPt.x, cardPt.y);
    await page.waitForSelector('.anno-card', { timeout: 5000 });
    await page.waitForTimeout(400); // 等 rAF 自动聚焦落定后再退出焦点
    // 先退出输入焦点（编辑卡自动聚焦「材料」输入框：不 blur 时空格进字、拖拽成选区/误打点）
    await page.evaluate(() => {
      const el = document.activeElement;
      if (el && typeof el.blur === 'function') el.blur();
      const sel = window.getSelection();
      if (sel) sel.removeAllRanges();
    });
    await page.waitForTimeout(150);
    // 以卡片左缘为锚放大 2×（锚在卡中心会把左半推出视口），截图完整卡面
    const cardPt2 = await sceneToScreen(a0.cardPos.x + 24, a0.cardPos.y + 70);
    await page.mouse.move(cardPt2.x, cardPt2.y);
    for (let i = 0; i < 3; i++) {
      await page.mouse.wheel(0, -120);
      await page.waitForTimeout(60);
    }
    await page.mouse.move(6, 6);
    await page.waitForTimeout(300);
    // 清掉手势残留的文本选区/焦点（截图干净）
    await page.evaluate(() => {
      const el = document.activeElement;
      if (el && typeof el.blur === 'function') el.blur();
      const sel = window.getSelection();
      if (sel) sel.removeAllRanges();
    });
    await page.waitForTimeout(150);
    const box = await page.locator('.anno-card').boundingBox();
    await page.screenshot({
      path: join(outDir, 'zwork36-edit.png'),
      clip: {
        x: Math.max(0, box.x - 16),
        y: Math.max(0, box.y - 16),
        width: box.width + 32,
        height: box.height + 32,
      },
    });
    console.log('ok 编辑态截图：out/zwork36-edit.png');
  } finally {
    if (browser) await browser.close().catch(() => {});
    dev.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
