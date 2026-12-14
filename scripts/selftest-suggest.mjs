/**
 * 拾色荐色自测（Phase 2 E）：取色 → 荐色 → 应用建议 → 导入色卡 → 检索。
 *
 * 运行：npm run selftest:suggest
 * 覆盖：打点取色后 < 1s 出建议色（色名 · sRGB HEX · 色差 ΔE 三项齐备）→ 点建议色吸附应用
 *      → CSV 导入色卡 → 按中文色名检索命中 → 面板截图。
 * 产物：out/selftest-suggest.png、out/color-cards-sample.csv
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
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
const PORT = 5194;
const URL = `http://localhost:${PORT}`;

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
  // 1. 测试图片 fixture 与用户色卡 fixture
  const imgPath = join(outDir, 'product-sample.png');
  makeTestImage(imgPath);
  const csvPath = join(outDir, 'color-cards-sample.csv');
  writeFileSync(
    csvPath,
    'code,name,hex\nmy-01,我的专属绿,#4A5D23\nmy-02,珊瑚橙,#E8724A\n',
    'utf8',
  );
  console.log(`[1/7] fixture 就绪：${imgPath} / ${csvPath}`);

  // 2. 启动 dev server（独立端口 5194，避免与其它模块自测冲突）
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

    // 与 App.tsx 同口径：场景 = 图片自然像素 × fitScale；视图 fit 居中
    const fitScale = Math.min(1440 / NAT_W, (900 - TOOLBAR_H) / NAT_H, 1);
    const sceneW = NAT_W * fitScale;
    const sceneH = NAT_H * fitScale;
    // 居中口径按 .stage 实测（Phase 3 集成：右侧停靠面板后舞台宽 ≠ 窗口宽）
    const stageBox = await page.locator('.stage').boundingBox();
    const zoom = Math.min(stageBox.width / sceneW, stageBox.height / sceneH, 1);
    const panX = stageBox.x + (stageBox.width - sceneW * zoom) / 2;
    const panY = stageBox.y + (stageBox.height - sceneH * zoom) / 2;
    const toScreen = (ix, iy) => ({
      x: panX + ix * fitScale * zoom,
      y: panY + iy * fitScale * zoom,
    });
    console.log('[3/7] 产品图导入完成');

    // 3. 打点取色（点击即取色建标）→ 荐色面板必须 1 秒内给出建议色
    const p = toScreen(800, 500);
    const t0 = Date.now();
    await page.mouse.click(p.x, p.y);
    await page.waitForSelector('.cl-match', { timeout: 5000 });
    const dt = Date.now() - t0;
    assert(dt < 1000, `取色后 ${dt}ms 内给出建议色（验收 < 1s）`);

    // 4. 建议色行展示「色名 · sRGB HEX · 色差 ΔE」三项
    const names = await page.$$eval('.cl-match .cl-name', (els) => els.map((e) => e.textContent ?? ''));
    const hexes = await page.$$eval('.cl-match .cl-hex', (els) => els.map((e) => e.textContent ?? ''));
    const des = await page.$$eval('.cl-match .cl-de', (els) => els.map((e) => e.textContent ?? ''));
    assert(names.length === 3 && names.every((n) => n.trim().length > 0), `建议色色名齐备（${names.join(' / ')}）`);
    assert(hexes.length === 3 && hexes.every((h) => /^#[0-9A-F]{6}$/.test(h.trim())), `建议色 HEX 齐备（${hexes.join(' / ')}）`);
    assert(des.length === 3 && des.every((d) => /ΔE00 \d+\.\d{2}/.test(d)), `建议色 ΔE 齐备（${des.map((d) => d.trim()).join(' / ')}）`);
    const deNums = des.map((d) => parseFloat((d.match(/ΔE00 (\d+\.\d{2})/) ?? [])[1] ?? 'NaN'));
    assert(
      deNums.every((v, i) => i === 0 || v >= deNums[i - 1]),
      `ΔE 升序（${deNums.join(' ≤ ')}）`,
    );
    console.log('[4/7] 建议色三项齐备且按 ΔE00 升序');

    // 5. 点第一条建议色：吸附应用到标注（HEX 输入框同步），toast 确认
    await page.click('.cl-match');
    await page.waitForSelector('.toast', { timeout: 5000 });
    const appliedHex = await page.inputValue('.anno-card input.field.hex');
    assert(appliedHex.trim() === hexes[0].trim(), `建议色吸附应用（标注 HEX = ${appliedHex.trim()}）`);
    await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 });
    console.log('[5/7] 建议色应用成功，C 行取色与色卡一致');

    // 6. 导入用户色卡（CSV）→ toast 确认条数
    await page.setInputFiles('.cl-import-input', csvPath);
    await page.waitForSelector('.toast', { timeout: 5000 });
    const toast = await page.textContent('.toast');
    assert((toast ?? '').includes('已导入 2 条色卡'), `CSV 导入提示（${(toast ?? '').trim()}）`);
    await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 });

    // 7. 按中文色名检索用户色卡 → 命中 1 条且可点选
    await page.fill('.cl-search', '专属绿');
    await page.waitForTimeout(200);
    const rows = await page.$$('.cl-lib-row');
    assert(rows.length === 1, `检索「专属绿」命中 ${rows.length} 条`);
    const hitText = await page.textContent('.cl-lib-row');
    assert((hitText ?? '').includes('my-01') && (hitText ?? '').includes('#4A5D23'), `检索结果显示色号与 HEX（${(hitText ?? '').trim()}）`);

    await page.screenshot({ path: join(outDir, 'selftest-suggest.png') });
    console.log('[7/7] 截图：out/selftest-suggest.png');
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
