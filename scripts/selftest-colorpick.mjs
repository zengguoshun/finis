/**
 * ZWORK-16 点选取色升级 + 手改 HEX 校验 自测：
 * 吸管取色（写入编辑中卡片 C 行）→ 框选取色（区域均值建新标）→
 * HEX 手改非法值回滚＋提示（ZWORK-46 后手改在「属性 · 详情」参考位）→ 输入焦点内 Ctrl+Z 让位（不删标注）。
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
import { makeMapper } from './lib/live-screen.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
mkdirSync(outDir, { recursive: true });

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

    // 场景坐标 → 屏幕坐标（ZWORK-34：打点即入列会按需扩展画布并自动「适应窗口」，
    // zoom/pan/原点随每次建标变化——坐标改用实时映射，每次点击/拖动前现算，
    // 见 scripts/lib/live-screen.mjs）
    const { toScreen } = makeMapper(page);

    // ===== 2. 吸管：编辑中卡片 → 单击取色写入 C 行 =====
    const snapVal = () => page.evaluate(() => window.__CMF_TEST__.snapshot());
    const block = await toScreen(800, 600); // 产品色块 #6E7F93 中心（实时现算）
    await page.mouse.click(block.x, block.y); // 打点建标（进入编辑；建标后画布扩展+适应窗口）
    await page.waitForSelector('.anno-card');
    await page.click('.toolbar >> text=吸管');
    const bg = await toScreen(150, 950); // 背景 #DDE3EA（实时现算：建标后视图已变）
    await page.mouse.move(bg.x, bg.y);
    await page.waitForSelector('.loupe-wrap', { timeout: 3000 }); // 放大镜实时预览
    await page.mouse.click(bg.x, bg.y);
    await page.waitForTimeout(150);
    let hex = (await snapVal()).annotations.at(-1).hex;
    assert(hex === '#DDE3EA', `吸管单击取色写入编辑中卡片 C 行（${hex} = #DDE3EA）`);
    assert(
      (await page.locator('.anno-card').count()) === 1,
      '吸管写入 C 行时不新建标注（编辑中卡片优先）',
    );

    // ===== 3. HEX 手改：非法值 blur 回滚＋提示（拍板 D4-A）=====
    // ZWORK-46：HEX 降为参考位——手改入口在「属性 · 详情」弹窗（汇总表双击行），
    // 卡面 C 行为「色名（前置）＋ 色号」两格（悬停 title 参考 HEX）
    await page.click('button:has-text("汇总表")');
    await page.waitForSelector('.sm-panel', { timeout: 5000 });
    await page.locator('.sm-row').first().dblclick();
    await page.waitForSelector('.sm-props', { timeout: 5000 });
    const hexInput = page.locator('.sm-props .field.hex');
    await hexInput.fill('#12G456');
    await page.waitForTimeout(50);
    assert(
      await page.locator('.sm-props .field.hex.bad').isVisible(),
      '非法 HEX 输入中实时红框校验（详情参考位）',
    );
    await page.locator('.sm-props .lb').first().click(); // 焦点移出触发 blur
    await page.waitForTimeout(150);
    hex = await hexInput.inputValue();
    assert(hex === '#DDE3EA', `非法值 blur 回滚上一合法色值（${hex}）`);
    const toast = await page.textContent('.toast');
    assert(toast.includes('色值无效'), `回滚提示 toast（${toast.trim()}）`);
    // 合法手改即时生效
    await hexInput.fill('#123456');
    await page.waitForTimeout(100);
    assert((await hexInput.inputValue()) === '#123456', '合法 HEX 手改即时提交归一化');
    await page.click('.sm-props .mf button:has-text("完成")');
    await page.waitForSelector('.sm-props', { state: 'detached', timeout: 5000 });
    await page.click('button:has-text("汇总表")'); // 收起汇总表，恢复画布交互
    await page.waitForSelector('.sm-panel', { state: 'detached', timeout: 5000 });

    // ===== 4. 输入焦点内 Ctrl+Z 让位（P3：不删标注、走输入框原生撤销） =====
    // ZWORK-34 ①：卡片首输入行改为 P 部件名称后，`.field.plain` 首个是 P 行——
    // M 行按占位精确定位，保持「材料输入框内 Ctrl+Z」原语义
    const material = page.locator('.anno-card input[placeholder="点击输入材料成型"]');
    await material.fill('铝合金压铸');
    await material.press('Control+z');
    await page.waitForTimeout(100);
    assert(
      (await page.locator('.anno-card').count()) === 1,
      '输入焦点内 Ctrl+Z 让位：标注不被删除',
    );

    // ===== 5. 框选取色：区域均值建新标；Alt 框选更新选中卡片 =====
    await page.keyboard.press('Escape'); // 退出编辑态（卡体不收起）
    await page.click('.toolbar >> text=框选');
    const c1 = await toScreen(600, 480); // 实时现算（视图随建标变化）
    const c2 = await toScreen(1000, 720);
    await page.mouse.move(c1.x, c1.y);
    await page.mouse.down();
    await page.mouse.move(c2.x, c2.y, { steps: 6 });
    assert(await page.locator('.pick-box').isVisible(), '框选中显示选区框');
    await page.mouse.up();
    await page.waitForSelector('.anno-card');
    hex = (await snapVal()).annotations.at(-1).hex;
    assert(hex === '#6E7F93', `框选区域均值取色建新标（${hex} = #6E7F93）`);
    assert((await page.locator('.anno-card').count()) === 1, '框选松手建新标（编辑态互斥，仍为 1 张展开卡）');

    // Alt + 框选：更新选中卡片的 C 行（bg 重新现算：上一步框选建标已再次扩展画布/适应窗口）
    const bg2 = await toScreen(150, 950);
    await page.keyboard.down('Alt');
    await page.mouse.move(bg2.x, bg2.y);
    await page.mouse.down();
    await page.mouse.move(bg2.x + 60, bg2.y + 60, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await page.waitForTimeout(150);
    hex = (await snapVal()).annotations.at(-1).hex;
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
