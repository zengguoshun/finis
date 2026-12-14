/**
 * webm 播放探测：真实时长 + 可播性 + 抽帧
 * 运行：node scripts/probe-video.mjs
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
const framesDir = join(outDir, 'demo-frames');
mkdirSync(framesDir, { recursive: true });

const html = `<!doctype html><meta charset="utf-8">
<video id="v" src="finis-demo.webm" muted playsinline></video>`;
writeFileSync(join(outDir, 'probe-video.html'), html, 'utf-8');

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto('file:///' + join(outDir, 'probe-video.html').replace(/\\/g, '/'));

// 等元数据
await page.waitForFunction(() => {
  const v = document.getElementById('v');
  return v && v.readyState >= 1;
}, { timeout: 15000 });

const meta = await page.evaluate(async () => {
  const v = document.getElementById('v');
  // 时长 Infinity/NaN 时用 seek 探底
  let dur = v.duration;
  if (!isFinite(dur) || dur === 0) {
    v.currentTime = 1e9;
    await new Promise((r) => v.addEventListener('seeked', r, { once: true }));
    dur = v.currentTime;
    v.currentTime = 0;
    await new Promise((r) => v.addEventListener('seeked', r, { once: true }));
  }
  return { dur, w: v.videoWidth, h: v.videoHeight, readyState: v.readyState };
});
console.log('视频元数据:', JSON.stringify(meta));

// 可播性：从头播放 3 秒，确认 currentTime 前进、无解码错误
const play = await page.evaluate(async () => {
  const v = document.getElementById('v');
  v.currentTime = 0;
  await new Promise((r) => v.addEventListener('seeked', r, { once: true }));
  await v.play();
  await new Promise((r) => setTimeout(r, 2500));
  const t1 = v.currentTime;
  await new Promise((r) => setTimeout(r, 1500));
  return { t1, t2: v.currentTime, err: v.error ? v.error.code : null, paused: v.paused };
});
console.log('播放探测:', JSON.stringify(play));

// 抽 3 帧（15% / 50% / 85% 处）
for (const frac of [0.15, 0.5, 0.85]) {
  await page.evaluate(async (f) => {
    const v = document.getElementById('v');
    v.pause();
    v.currentTime = v.duration * f;
    await new Promise((r) => v.addEventListener('seeked', r, { once: true }));
  }, frac);
  await sleep(300);
  await page.locator('#v').screenshot({ path: join(framesDir, `frame-${Math.round(frac * 100)}.png`) });
}
console.log('抽帧完成 →', framesDir);
await browser.close();
