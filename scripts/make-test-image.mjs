/**
 * 无依赖 PNG 编码器（仅生成自测用产品图 fixture）。
 * 输出 1600×1200 RGB PNG：浅灰蓝背景 + 中央「产品」色块 #6E7F93。
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

/** 通用 RGB PNG 编码（pixel(x,y) → [r,g,b]），供各 fixture 生成器共用 */
export function encodePngRGB(width, height, pixel) {
  const raw = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 3);
    raw[rowStart] = 0; // filter: None
    for (let x = 0; x < width; x++) {
      const c = pixel(x, y);
      const i = rowStart + 1 + x * 3;
      raw[i] = c[0];
      raw[i + 1] = c[1];
      raw[i + 2] = c[2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** 生成产品图 fixture；返回文件路径 */
export function makeTestImage(outPath) {
  const W = 1600;
  const H = 1200;
  const raw = Buffer.alloc(H * (1 + W * 3));
  const bg = [0xdd, 0xe3, 0xea]; // #DDE3EA
  const obj = [0x6e, 0x7f, 0x93]; // #6E7F93
  const band = [0xc6, 0xcf, 0xd9]; // #C6CFD9 分界条纹，验证取色邻域

  for (let y = 0; y < H; y++) {
    const rowStart = y * (1 + W * 3);
    raw[rowStart] = 0; // filter: None
    for (let x = 0; x < W; x++) {
      let c = bg;
      // 中央产品色块 700×420（中心 800,600），自测点击其中心
      if (x >= 450 && x < 1150 && y >= 390 && y < 810) c = obj;
      // 顶部装饰条（验证取色不越界）
      else if (y < 60) c = band;
      const i = rowStart + 1 + x * 3;
      raw[i] = c[0];
      raw[i + 1] = c[1];
      raw[i + 2] = c[2];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: RGB
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  writeFileSync(outPath, png);
  return outPath;
}

// 直接运行时生成默认 fixture
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures', 'product-sample.png');
  mkdirSync(dirname(out), { recursive: true });
  makeTestImage(out);
  console.log(`生成测试图片：${out}`);
}
