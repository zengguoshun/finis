/**
 * Muse 品牌 Logo 三方向概念稿（正方形元素 × M 字标）
 * 运行：node scripts/gen-muse-logo.mjs → out/muse-logo-1/2/3.png
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
const tmpDir = join(outDir, 'muse-logo-html');
mkdirSync(tmpDir, { recursive: true });

const CSS = `
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family:"MiSans","PingFang SC","Microsoft YaHei",sans-serif; background:#EFEDE8; color:#171717; }
  .page { width:1200px; height:820px; padding:48px 56px; display:flex; flex-direction:column; align-items:center; }
  .kicker { font:600 15px/1 Consolas,monospace; letter-spacing:.22em; color:#8A5CF6; }
  h1 { font-size:34px; font-weight:800; margin:12px 0 4px; }
  .sub { color:#6B7280; font-size:15px; margin-bottom:30px; }
  .stage { background:#fff; border-radius:22px; border:1px solid #E4E1DA; width:100%; flex:1;
           display:flex; align-items:center; justify-content:center; gap:70px; box-shadow:0 12px 32px rgba(16,24,40,.08); }
  .mark { width:300px; height:300px; border-radius:64px; display:flex; align-items:center; justify-content:center; }
  .wordmark { text-align:center; }
  .wordmark .w { font-size:64px; font-weight:800; letter-spacing:.01em; }
  .wordmark .d { color:#8A8F98; font-size:15px; margin-top:8px; letter-spacing:.28em; }
  .samples { display:flex; gap:18px; align-items:center; margin-top:26px; }
  .mini { width:92px; height:92px; border-radius:22px; display:flex; align-items:center; justify-content:center; }
  .mono { filter:grayscale(1); }
`;

function iconSvg(concept, size) {
  const s = size;
  const u = s / 100;
  const sq = 15 * u, r = 4 * u;
  const cols = [6, 26, 46, 66, 86].map((x) => x - 3);
  const rows = [20, 45, 70];
  const pattern = [
    [1, 0, 0, 0, 1],
    [1, 1, 0, 1, 1],
    [1, 0, 1, 0, 1],
  ];
  if (concept === 1 || concept === 2) {
    const onTile = concept === 2;
    const mk = (x, y, c) => `<rect x="${x * u}" y="${y * u}" width="${sq}" height="${sq}" rx="${r}" fill="${c}"/>`;
    let cells = '';
    for (let ry = 0; ry < 3; ry++) {
      for (let cx = 0; cx < 5; cx++) {
        if (!pattern[ry][cx]) continue;
        let c = onTile ? '#FFFFFF' : '#7C5CFC';
        if (!onTile && cx === 3 && ry === 1) c = '#A78BFA';
        if (!onTile && cx === 2 && ry === 2) c = '#F472B6';
        cells += mk(cols[cx], rows[ry], c);
      }
    }
    const tile = onTile ? `<rect x="0" y="0" width="${s}" height="${s}" rx="${22 * u}" fill="#171717"/>` : '';
    return `<svg width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">${tile}${cells}</svg>`;
  }
  const r3 = 6 * u;
  const mk = (x, y, w, h, c, rot) =>
    `<rect x="${x * u}" y="${y * u}" width="${w * u}" height="${h * u}" rx="${r3}" fill="${c}" ${rot ? `transform="rotate(${rot} ${x * u + (w * u) / 2} ${y * u + (h * u) / 2})"` : ''}/>`;
  return `<svg width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
    ${mk(18, 20, 20, 60, '#3B82F6')}
    ${mk(62, 20, 20, 60, '#F59E0B')}
    ${mk(38, 34, 24, 20, '#8B5CF6', 45)}
    ${mk(38, 34, 24, 20, '#EC4899', -45)}
  </svg>`;
}

const variants = [
  { n: 1, title: '方块阵列 —— 像素拼合', desc: '圆角方块按网格拼 M，紫为主、浅紫/粉色点睛；模块化、数字感，像素材一块块归位', bg: '#F3F0FF', markBg: 'transparent' },
  { n: 2, title: '切角方块 —— 负形 M', desc: '白色方块阵列从深色方砖中"透"出 M（负空间）；最像 App 图标，缩到 16px 依然清晰', bg: '#fff', markBg: 'transparent' },
  { n: 3, title: '叠层彩方 —— 多彩素材', desc: '蓝/琥珀立柱＋紫粉旋转方块拼 M 斜笔；呼应「素材库」的多彩本质，气质最年轻', bg: '#FAFAF9', markBg: '#171717' },
];

for (const v of variants) {
  const html = `<!doctype html><meta charset="utf-8"><style>${CSS}</style>
  <div class="page">
    <div class="kicker">MUSE · LOGO CONCEPT ${String(v.n).padStart(2, '0')}</div>
    <h1>${v.title}</h1>
    <div class="sub">${v.desc}</div>
    <div class="stage" style="background:${v.bg}">
      <div class="mark" style="background:${v.markBg}">
        ${iconSvg(v.n, 300)}
      </div>
      <div class="wordmark">
        <div class="w">Muse</div>
        <div class="d">ASSET LIBRARY</div>
        <div class="samples">
          <div class="mini" style="background:${v.n === 2 ? '#171717' : v.n === 3 ? '#171717' : '#EDE9FE'}">${iconSvg(v.n, 72)}</div>
          <div class="mini mono" style="background:#EFEDE8">${iconSvg(v.n, 72)}</div>
          <div class="mini" style="background:#fff;border:1px solid #E4E1DA">${iconSvg(v.n, 72)}</div>
        </div>
      </div>
    </div>
  </div>`;
  writeFileSync(join(tmpDir, `muse-logo-${v.n}.html`), html, 'utf-8');
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });
for (const v of variants) {
  const p = await browser.newPage({ viewport: { width: 1200, height: 820 } });
  await p.goto('file:///' + join(tmpDir, `muse-logo-${v.n}.html`).replace(/\\/g, '/'));
  await p.waitForTimeout(300);
  await p.screenshot({ path: join(outDir, `muse-logo-${v.n}.png`) });
  await p.close();
  console.log('saved muse-logo-' + v.n + '.png');
}
await browser.close();
