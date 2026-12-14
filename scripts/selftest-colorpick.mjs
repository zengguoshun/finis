/**
 * ZWORK-16 点选取色升级 + 手改 HEX 校验 自测：
 * 吸管取色（写入编辑中卡片 C 行）→ 框选取色（区域均值建新标）→
 * HEX 手改非法值回滚＋提示 → 输入焦点内 Ctrl+Z 让位（不删标注）。
 *
 * 运行：npm run selftest:colorpick
 * 产物：out/selftest-colorpick.png（应用截图）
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
const PORT = 5173;
const URL = `http://localhost:${PORT}`;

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

async function main() {
  const imgPath = join(outDir, 'product-sample.png');
  makeTestImage(imgPath);
  console.log('[1/5] 测试产品图生成');

  const dev = spawn(
    process.execPath,
    [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'],
    { cwd: root, stdio: 'ignore' },
  );
  let browser;
  try {
    await waitForServer(URL);
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto(URL);
    await page.setInputFiles('input[type=file]', imgPath);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });

    // 场景坐标 → 屏幕坐标（与 selftest.mjs 同一换算）
    const fitScale = Math.min(1440 / NAT_W, (900 - TOOLBAR_H) / NAT_H, 1);
    const sceneW = NAT_W * fitScale;
    const sceneH = NAT_H * fitScale;
    // 居中口径按 .stage 实测（Phase 3 集成：右侧停靠面板后舞台宽 ≠ 窗口宽）
    const stageBox = await page.locator('.stage').boundingBox();
    const offsetX = stageBox.x + (stageBox.width - sceneW) / 2;
    const offsetY = stageBox.y + (stageBox.height - sceneH) / 2;
    const toScreen = (nx, ny) => ({ x: offsetX + nx * fitScale, y: offsetY + ny * fitScale });
    const block = toScreen(800, 600); // 产品色块 #6E7F93 中心
    const bg = toScreen(150, 950); // 背景 #DDE3EA

    // ===== 2. 吸管：编辑中卡片 → 单击取色写入 C 行 =====
    await page.mouse.click(block.x, block.y); // 打点建标（进入编辑）
    await page.waitForSelector('.anno-card');
    await page.click('.toolbar >> text=吸管');
    await page.mouse.move(bg.x, bg.y);
    await page.waitForSelector('.loupe-wrap', { timeout: 3000 }); // 放大镜实时预览
    await page.mouse.click(bg.x, bg.y);
    await page.waitForTimeout(150);
    let hex = await page.inputValue('.anno-card .hex');
    assert(hex === '#DDE3EA', `吸管单击取色写入编辑中卡片 C 行（${hex} = #DDE3EA）`);
    assert(
      (await page.locator('.anno-card').count()) === 1,
      '吸管写入 C 行时不新建标注（编辑中卡片优先）',
    );

    // ===== 3. HEX 手改：非法值 blur 回滚＋提示（拍板 D4-A） =====
    const hexInput = page.locator('.anno-card .hex');
    await hexInput.fill('#12G456');
    await page.waitForTimeout(50);
    assert(
      await page.locator('.anno-card .hex.bad').isVisible(),
      '非法 HEX 输入中实时红框校验',
    );
    await page.locator('.anno-card .pfx').first().click(); // 焦点移出触发 blur
    await page.waitForTimeout(150);
    hex = await page.inputValue('.anno-card .hex');
    assert(hex === '#DDE3EA', `非法值 blur 回滚上一合法色值（${hex}）`);
    const toast = await page.textContent('.toast');
    assert(toast.includes('色值无效'), `回滚提示 toast（${toast.trim()}）`);
    // 合法手改即时生效
    await hexInput.fill('#123456');
    await page.waitForTimeout(100);
    assert((await page.inputValue('.anno-card .hex')) === '#123456', '合法 HEX 手改即时提交归一化');

    // ===== 4. 输入焦点内 Ctrl+Z 让位（P3：不删标注、走输入框原生撤销） =====
    const material = page.locator('.anno-card .field.plain').first();
    await material.fill('铝合金压铸');
    await material.press('Control+z');
    await page.waitForTimeout(100);
    assert(
      (await page.locator('.anno-card').count()) === 1,
      '输入焦点内 Ctrl+Z 让位：标注不被删除',
    );

    // ===== 5. 框选取色：区域均值建新标；Alt 框选更新选中卡片 =====
    await page.keyboard.press('Escape'); // 收起编辑
    await page.click('.toolbar >> text=框选');
    const c1 = toScreen(600, 480);
    const c2 = toScreen(1000, 720);
    await page.mouse.move(c1.x, c1.y);
    await page.mouse.down();
    await page.mouse.move(c2.x, c2.y, { steps: 6 });
    assert(await page.locator('.pick-box').isVisible(), '框选中显示选区框');
    await page.mouse.up();
    await page.waitForSelector('.anno-card');
    hex = await page.inputValue('.anno-card .hex');
    assert(hex === '#6E7F93', `框选区域均值取色建新标（${hex} = #6E7F93）`);
    assert((await page.locator('.anno-card').count()) === 1, '框选松手建新标（编辑态互斥，仍为 1 张展开卡）');

    // Alt + 框选：更新选中卡片的 C 行
    await page.keyboard.down('Alt');
    await page.mouse.move(bg.x, bg.y);
    await page.mouse.down();
    await page.mouse.move(bg.x + 60, bg.y + 60, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await page.waitForTimeout(150);
    hex = await page.inputValue('.anno-card .hex');
    assert(hex === '#DDE3EA', `Alt 框选更新选中卡片 C 行（${hex} = #DDE3EA）`);

    await page.screenshot({ path: join(outDir, 'selftest-colorpick.png') });
    console.log('[5/5] 截图 out/selftest-colorpick.png');
    console.log('\n点选取色自测全部通过 ✅');
  } finally {
    if (browser) await browser.close();
    dev.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
