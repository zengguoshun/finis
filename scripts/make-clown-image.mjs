/**
 * CLOWN 通道图 fixture 生成器（Phase 2 D 自测用）。
 *
 * 1200×800 平坦色块分区图（8 色块：1 个贴四边背景块 + 7 个部件块，其中 C/E/G 贴边贴角），
 * 模拟 KeyShot/Blender CLOWN 通道图输出。块表 CLOWN_BLOCKS 与 selftest-clown.mjs 共用。
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePngRGB } from './make-test-image.mjs';

export const CLOWN_W = 1200;
export const CLOWN_H = 800;

/** 背景色块（未被矩形覆盖的其余像素，贴四边/四角，连通为一整块） */
export const CLOWN_BG = { name: 'bg', hex: '#FF3B30' };

/** 部件色块矩形表（[x0, y0, x1, y1) 半开区间） */
export const CLOWN_BLOCKS = [
  { name: 'A', hex: '#FF9500', rect: [80, 80, 420, 320] }, // 内部
  { name: 'B', hex: '#FFCC00', rect: [520, 80, 780, 320] }, // 内部
  { name: 'C', hex: '#34C759', rect: [0, 420, 300, 800] }, // 贴左+下
  { name: 'D', hex: '#00C7BE', rect: [380, 420, 720, 720] }, // 内部
  { name: 'E', hex: '#007AFF', rect: [800, 0, 1200, 260] }, // 贴上+右
  { name: 'F', hex: '#AF52DE', rect: [860, 380, 1080, 640] }, // 内部
  { name: 'G', hex: '#FF2D55', rect: [820, 680, 1200, 800] }, // 贴右+下
];

export function hexToRgb(hex) {
  const s = hex.replace(/^#/, '');
  return [
    parseInt(s.slice(0, 2), 16),
    parseInt(s.slice(2, 4), 16),
    parseInt(s.slice(4, 6), 16),
  ];
}

/** 像素 → [r, g, b]（部件矩形覆盖优先，其余为背景块） */
export function clownPixel(x, y) {
  for (const b of CLOWN_BLOCKS) {
    const [x0, y0, x1, y1] = b.rect;
    if (x >= x0 && x < x1 && y >= y0 && y < y1) return hexToRgb(b.hex);
  }
  return hexToRgb(CLOWN_BG.hex);
}

/** 生成 CLOWN 测试图；返回文件路径 */
export function makeClownImage(outPath) {
  writeFileSync(outPath, encodePngRGB(CLOWN_W, CLOWN_H, clownPixel));
  return outPath;
}

// 直接运行时生成默认 fixture
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = join(
    dirname(fileURLToPath(import.meta.url)),
    '..',
    'tests',
    'fixtures',
    'clown-sample.png',
  );
  mkdirSync(dirname(out), { recursive: true });
  makeClownImage(out);
  console.log(`生成 CLOWN 测试图：${out}`);
}
