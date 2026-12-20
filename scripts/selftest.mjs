/**
 * 开发自测（开发口径）：npm run dev 走通
 * 导入 JPG/PNG → 打点取色（HEX 正确）→ 标注卡（自动聚焦材料）→ 折线引线 → 导出 PNG 成品（A4 横版纸面 × 300DPI/72）。
 *
 * 运行：npm run selftest
 * 产物：out/selftest-*.png（应用截图）、out/export-2x.png（导出成品）
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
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

function pngSize(path) {
  const buf = readFileSync(path);
  assert(buf.readUInt32BE(12) === 0x49484452, '导出文件是合法 PNG（含 IHDR）');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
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
  // 1. 测试图片 fixture
  const imgPath = join(outDir, 'product-sample.png');
  makeTestImage(imgPath);
  console.log(`[1/6] 测试产品图生成：${imgPath}`);

  // 2. 启动 npm run dev（vite，直接以 node 启动便于回收进程）
  const dev = spawn(
    process.execPath,
    [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'],
    { cwd: root, stdio: 'ignore' },
  );
  let browser;
  try {
    await waitForServer(URL);
    console.log(`[2/6] dev server 就绪：${URL}`);

    // 3. 打开应用、导入图片
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    await page.goto(URL);
    await page.setInputFiles('input[type=file]', imgPath);
    await page.waitForSelector('.drop', { state: 'detached', timeout: 10000 });
    console.log('[3/6] 导入产品图成功（拖拽区消失，画布显示图片）');

    // 4. 打点取色 + 标注卡 + 引线
    // ZWORK-34：打点即入列把卡片排到产品图两侧列、画布按需扩展并自动「适应窗口」——
    // 导入时算好的静态视图值（zoom/pan/原点）建标后即失效，坐标改用实时映射
    //（每次点击前重读 __CMF_TEST__ 快照，见 scripts/lib/live-screen.mjs）
    const { snap, toScreen } = makeMapper(page);

    // 产品色块中心（800,600）的屏幕坐标（实时现算）
    const pt = await toScreen(800, 600);
    await page.mouse.click(pt.x, pt.y);
    await page.waitForSelector('.anno-card', { timeout: 5000 });

    const hex = (await snap()).annotations[0].hex;
    assert(hex === '#6E7F93', `打点取色 HEX 正确（${hex} = #6E7F93，3×3 均色）`);

    // C 行 ZWORK-46 口径：「色名（前置）＋ 色号」两格（色名为主键入口）；
    // HEX 降为悬停/详情参考（卡面不再内嵌数值段），断言从 HEX 输入改为两格结构
    // ZWORK-34 ②：色名为可编辑 input（placeholder「未命名色」）语义不变
    const csegInputs = await page.locator('.anno-card .cseg input').count();
    assert(csegInputs === 2, 'C 行「色名（前置）＋ 色号」两格（cseg 内色名 / 色号两个输入）');
    const cNamePlaceholder = await page
      .locator('.anno-card .cseg input.field.cname')
      .getAttribute('placeholder');
    assert(
      cNamePlaceholder === '未命名色',
      `C 行色名为可编辑输入框（placeholder「${cNamePlaceholder}」，前置主键）`,
    );
    const cCodePlaceholder = await page
      .locator('.anno-card .cseg input.field.ccode')
      .getAttribute('placeholder');
    assert(cCodePlaceholder === '色号', `C 行色号格可输入可下拉（placeholder「${cCodePlaceholder}」）`);

    await page.waitForTimeout(300);
    const focused = await page.evaluate(() => {
      const el = document.activeElement;
      return el ? `${el.tagName}.${el.className}` : 'none';
    });
    assert(focused.includes('field'), `标注卡自动聚焦「材料」输入框（activeElement=${focused}）`);

    const numText = await page.textContent('.anno-card .num');
    assert(numText.includes('P'), `标注卡弹出（标题编号段 ${numText.trim()}）`);

    const canvasOk = await page.evaluate(() => {
      const c = document.querySelector('.stage-canvas');
      return c instanceof HTMLCanvasElement && c.width > 0;
    });
    assert(canvasOk, '场景画布已渲染（产品图 → 引线 → 卡片 → 锚点同源绘制）');

    // 悬停留出放大镜后截图（含 引线/卡片/锚点/放大镜）；基准点实时现算（建标后视图已变）
    const hoverA = await toScreen(800, 600);
    await page.mouse.move(hoverA.x - 320, hoverA.y + 200);
    await page.waitForTimeout(150);
    await page.screenshot({ path: join(outDir, 'selftest-app.png') });
    console.log('[4/6] 打点取色 + 标注卡 + 折线引线 OK（截图 out/selftest-app.png）');

    // 4b. 拖动卡片（标题栏）→ 引线跟随重算（像素校验引线已绘制）
    const head = await page.locator('.anno-card-head').boundingBox();
    await page.mouse.move(head.x + head.width / 2, head.y + head.height / 2);
    await page.mouse.down();
    await page.mouse.move(head.x + head.width / 2 - 410, head.y + head.height / 2 - 116, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    const leaderPixels = await page.evaluate(() => {
      const c = document.querySelector('.stage-canvas');
      const ctx = c.getContext('2d');
      const { data } = ctx.getImageData(0, 0, c.width, c.height);
      // 引线色 #1B2A16（默认近黑）或选中强调色 #C6F24E
      let n = 0;
      for (let i = 0; i < data.length; i += 4) {
        const near =
          (Math.abs(data[i] - 27) < 28 && Math.abs(data[i + 1] - 42) < 28 && Math.abs(data[i + 2] - 22) < 28) ||
          (Math.abs(data[i] - 198) < 28 && Math.abs(data[i + 1] - 242) < 28 && Math.abs(data[i + 2] - 78) < 28);
        if (near) n++;
      }
      return n;
    });
    assert(leaderPixels > 20, `折线引线已绘制且拖卡后跟随重算（引线像素 ${leaderPixels}）`);
    const hoverB = await toScreen(800, 600);
    await page.mouse.move(hoverB.x - 320, hoverB.y + 200);
    await page.screenshot({ path: join(outDir, 'selftest-drag.png') });

    // 5. 导出 PNG（ZWORK-42 修订① 一口径：A4 横版纸面 × DPI/72，缺省 300 DPI）
    await page.click('.toolbar >> text=导出');
    await page.waitForSelector('.modal');
    // ZWORK-42 修订①：DPI 控件移入导出弹窗（占原「倍率」区），倍率 seg（1x/2x/4x）退役
    const dpiOn = await page.inputValue('.modal .exp-num');
    assert(dpiOn === '300', `导出弹窗 DPI 默认 300（实际 ${dpiOn}）`);
    assert(
      (await page.textContent('.modal .exp-dpi-value')).includes('300 DPI'),
      '导出弹窗 DPI 数值显示（300 DPI）',
    );
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 15000 }),
      page.click('.modal .mf .btn.primary'),
    ]);
    const exportPath = join(outDir, 'export-2x.png');
    await download.saveAs(exportPath);
    const size = pngSize(exportPath);
    // ZWORK-42 修订①：导出尺寸一口径 = A4 横版纸面 × DPI/72（300 DPI = 3508×2480px）
    assert(
      size.width === 3508 && size.height === 2480,
      `导出 PNG 分辨率 = A4 横版纸面 × 300DPI/72（${size.width}×${size.height}，期望 3508×2480）`,
    );
    await page.waitForSelector('.toast');
    const toast = await page.textContent('.toast');
    assert(toast.includes('导出成功'), `导出成功 toast（${toast.trim()}）`);
    await page.screenshot({ path: join(outDir, 'selftest-export.png') });
    console.log(`[5/6] 导出成品 OK：out/export-2x.png（${size.width}×${size.height}）`);

    // 6. 快捷键抽样：Esc 逐级退出（退出卡片编辑态、卡体不收起 → 退出打点模式）
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    const toolAfter = await page.textContent('.toolbar .btn.on');
    assert(toolAfter.includes('选择'), 'Esc 逐级退出：退出卡片编辑态（卡体保持展开） → 退出打点模式');
    console.log('[6/6] 快捷键 Esc OK');

    console.log('\n自测全部通过 ✅');
  } finally {
    if (browser) await browser.close();
    dev.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
