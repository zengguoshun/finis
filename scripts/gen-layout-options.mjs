/**
 * 三套布局方案静态图（方案1 单排左栏 / 方案2 极简图标坞 / 方案3 左坞+缩略图导航）
 * 运行：node scripts/gen-layout-options.mjs → out/layout-option-1/2/3.png
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
const tmpDir = join(outDir, 'layout-opts-html');
mkdirSync(tmpDir, { recursive: true });

const CSS = `
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family:"MiSans","PingFang SC","Microsoft YaHei",sans-serif; background:#E9E7E1; color:#1A1D21; }
  .page { width:1400px; height:1000px; padding:44px 52px; display:flex; flex-direction:column; gap:22px; }
  .hd .kicker { font:600 15px/1 "SFMono-Regular",Consolas,monospace; letter-spacing:.18em; color:#B45309; }
  .hd h1 { font-size:40px; font-weight:800; margin-top:10px; }
  .hd p { color:#5A6270; font-size:17px; margin-top:8px; }
  .stage { flex:1; background:#F7F5EF; border-radius:18px; border:1px solid #E2E0D8; position:relative; overflow:hidden; }
  .dock { position:absolute; top:22px; bottom:22px; left:22px; width:118px; background:#171717; border-radius:14px;
          display:flex; flex-direction:column; align-items:center; padding:14px 0; gap:6px; color:#F2F1EC; }
  .dock.wide { width:230px; align-items:stretch; padding:14px 12px; }
  .brand { font-weight:800; font-size:17px; letter-spacing:.04em; color:#C6F24E; padding:6px 0 10px; }
  .grp { width:70%; height:1px; background:#2E2E2E; margin:8px 0; }
  .it { width:92px; padding:9px 0; border-radius:8px; text-align:center; font-size:13px; color:#D9D8D2; }
  .it.small { width:52px; height:44px; line-height:44px; padding:0; font-weight:700; font-size:15px; }
  .it.on { background:#C6F24E; color:#1B2A16; font-weight:700; }
  .it .k { display:block; font:600 10px/1.6 monospace; opacity:.55; letter-spacing:.12em; }
  .pg { width:92px; height:64px; border-radius:8px; background:#242424; border:1px solid #333; position:relative;
        display:flex; align-items:center; justify-content:center; color:#9AA1AC; font:700 13px monospace; }
  .pg.on { border:2px solid #C6F24E; color:#C6F24E; }
  .plus { width:92px; height:44px; border:1px dashed #4A4A4A; border-radius:8px; color:#A6A6A0;
          display:flex; align-items:center; justify-content:center; font-size:22px; }
  .board { position:absolute; left:172px; right:22px; top:22px; bottom:22px; background:#fff; border-radius:10px;
           border:1px solid #E5E3DC; box-shadow:0 8px 24px rgba(16,24,40,.10); overflow:hidden; }
  .board.shift { left:300px; }
  .bhd { height:40px; background:#171717; display:flex; align-items:center; padding:0 16px; gap:10px; }
  .bhd .chip { background:#C6F24E; color:#1B2A16; font-weight:800; font-size:12px; padding:3px 9px; border-radius:6px; }
  .bhd .t { color:#F2F1EC; font-size:13px; font-weight:600; }
  .bhd .line { flex:1; height:2px; background:#C6F24E; margin-left:8px; }
  .sec { margin:18px 22px 8px; font-size:15px; font-weight:800; }
  .cards { position:absolute; left:22px; top:112px; width:250px; display:flex; flex-direction:column; gap:14px; }
  .card { background:#fff; border:1px solid #E5E3DC; border-radius:10px; padding:12px 14px; box-shadow:0 2px 8px rgba(16,24,40,.06); }
  .card b { font-size:13px; }
  .card div { font-size:11px; color:#5A6270; margin-top:5px; }
  .card .dot { position:absolute; }
  .imgblk { position:absolute; right:36px; top:130px; width:360px; height:300px; background:#DDE3EA; border-radius:8px; }
  .ring { position:absolute; width:18px; height:18px; border-radius:50%; border:4px solid #B8141E; background:#fff; }
  .ring:after { content:""; position:absolute; inset:3.5px; border-radius:50%; background:#233043; }
  .lead { position:absolute; height:2px; background:#233043; transform-origin:left center; }
  .thumb { width:206px; background:#fff; border:1px solid #E5E3DC; border-radius:10px; overflow:hidden; }
  .thumb .th { height:22px; background:#171717; color:#C6F24E; font:700 11px/22px monospace; padding-left:8px; }
  .thumb .tb { height:96px; background:#F7F5EF; position:relative; }
  .thumb .tb .b1 { position:absolute; left:10px; top:12px; width:74px; height:56px; background:#fff; border:1px solid #E0DED6; border-radius:6px; }
  .thumb .tb .b2 { position:absolute; right:12px; top:18px; width:86px; height:46px; background:#DDE3EA; border-radius:6px; }
  .thumb.on { border:2px solid #C6F24E; }
  .thumbs { position:absolute; left:14px; top:250px; width:230px; display:flex; flex-direction:column; gap:12px; }
  .thumbs .cap { font:600 11px monospace; color:#8C8C84; letter-spacing:.14em; margin:2px 2px -2px; }
  .pop { position:absolute; left:270px; top:120px; width:250px; background:#171717; border-radius:12px; padding:12px; color:#F2F1EC; box-shadow:0 12px 32px rgba(0,0,0,.35); }
  .pop .ph { font:700 11px monospace; letter-spacing:.14em; color:#C6F24E; margin-bottom:8px; }
  .pop .row { display:flex; gap:8px; align-items:center; background:#202020; border-radius:8px; padding:7px 9px; margin-top:6px; font-size:11px; }
  .pop .sw { width:16px; height:16px; border-radius:4px; }
  .dockrow { position:absolute; left:14px; top:150px; width:102px; display:flex; flex-direction:column; gap:8px; align-items:center; }
  .note { position:absolute; font:600 12px monospace; color:#8C8C84; letter-spacing:.10em; }
  .badge { position:absolute; width:20px; height:20px; border-radius:50%; background:#C6F24E; color:#1B2A16;
           font:800 11px/20px monospace; text-align:center; }
  .foot { display:flex; gap:12px; }
  .foot .f { flex:1; background:#fff; border:1px solid #E2E0D8; border-radius:12px; padding:12px 16px; font-size:13.5px; }
  .foot .f b { display:block; font-size:12px; letter-spacing:.1em; margin-bottom:4px; }
  .foot .ok b { color:#16A34A; } .foot .no b { color:#B45309; }
`;

function page(inner) { return `<!doctype html><meta charset="utf-8"><style>${CSS}</style>${inner}`; }

const board = (shift = false, label = 'P1 · 主视图（4 部件已关联）') => `
  <div class="board ${shift ? 'shift' : ''}">
    <div class="bhd"><span class="chip">FINIS</span><span class="t">头戴式无线耳机 · CMF V1</span><span class="line"></span></div>
    <div class="sec">${label}</div>
    <div class="cards">
      <div class="card"><b>P01 · 透气穹网</b><div>C　暖米白 #F2EFE9</div><div>M　弹性高强度单丝网布</div><div>F　精密经编 + 张力热定型</div></div>
      <div class="card"><b>P02 · 头梁包胶</b><div>C　暖米白 #EFECE6</div><div>M　医用液态硅胶 LSR</div></div>
    </div>
    <div class="imgblk"></div>
    <div class="ring" style="right:250px;top:200px"></div>
    <div class="lead" style="right:150px;top:209px;width:96px"></div>
  </div>`;

const S1 = page(`
  <div class="page">
    <div class="hd"><div class="kicker">OPTION 1 · LAYOUT</div><h1>单排左栏 —— 一根竖栏收纳一切</h1>
      <p>顶栏 / 页签条 / 底部提示全部移除，纵向 100% 留给画板；全局 · 工具 · 页码三段自上而下。</p></div>
    <div class="stage">
      <div class="dock">
        <div class="brand">FINIS</div>
        <div class="it">← 全览</div><div class="it">汇总表</div><div class="it on">导出</div>
        <div class="grp"></div>
        <div class="it small on">V</div><div class="it small">A</div><div class="it small">E</div><div class="it small">库</div>
        <div class="grp"></div>
        <div class="pg on">P1</div><div class="pg">P2</div><div class="plus">＋</div>
      </div>
      ${board()}
      <div class="note" style="right:40px;bottom:16px">纵向空间 100% 属于画板 · 竖栏三段一目了然</div>
    </div>
    <div class="foot">
      <div class="f ok"><b>＋ 优点</b>一处收纳 · 学习成本最低 · 纵向零浪费</div>
      <div class="f no"><b>－ 代价</b>竖栏较长，视图多时页码段滚动</div>
    </div>
  </div>`);

const S2 = page(`
  <div class="page">
    <div class="hd"><div class="kicker">OPTION 2 · LAYOUT</div><h1>极简图标坞 —— 按需弹出</h1>
      <p>左坞仅 5 个图标：菜单 / 工具 / 色库 / 页面 / 导出；点击向右弹出面板，用完即收。画面最纯粹。</p></div>
    <div class="stage">
      <div class="dock" style="width:64px">
        <div class="brand" style="font-size:13px">F</div>
        <div class="it small">≡</div><div class="it small on">工具</div><div class="it small">库</div><div class="it small">页</div>
        <div class="grp"></div>
        <div class="it small">⇩</div>
      </div>
      <div class="dockrow" style="left:92px;top:120px;width:120px">
        <div class="it small on" style="width:104px;height:38px;line-height:38px">V　选择</div>
        <div class="it small" style="width:104px;height:38px;line-height:38px">A　打点</div>
        <div class="it small" style="width:104px;height:38px;line-height:38px">E　吸管</div>
      </div>
      <div class="pop">
        <div class="ph">COLOR LIBRARY · 色库</div>
        <div class="row"><span class="sw" style="background:#EFECE6"></span>暖米白 #EFECE6</div>
        <div class="row"><span class="sw" style="background:#B8141E"></span>绯红 #B8141E</div>
        <div class="row"><span class="sw" style="background:#B9BDC4"></span>星灰色 #B9BDC4</div>
      </div>
      ${board(false, 'P1 · 主视图（4 部件已关联）')}
      <div class="badge" style="right:120px;bottom:120px">＋</div>
      <div class="note" style="right:40px;bottom:16px">弹出面板用完即收 · 「＋」右缘常驻不被挡</div>
    </div>
    <div class="foot">
      <div class="f ok"><b>＋ 优点</b>最省面积 · 画面最纯粹 · 上下文极简</div>
      <div class="f no"><b>－ 代价</b>每个功能多一跳（点开再点）</div>
    </div>
  </div>`);

const S3 = page(`
  <div class="page">
    <div class="hd"><div class="kicker">OPTION 3 · RECOMMENDED</div><h1>左坞 + 缩略图导航 —— 视图即清单</h1>
      <p>左坞收纳全局与工具；页面以缩略图列表管理：点缩略图跳页 · 拖缩略图排序 · 「＋」常驻底部永不被挡。</p></div>
    <div class="stage">
      <div class="dock wide">
        <div class="brand">FINIS</div>
        <div class="it">← 全览</div><div class="it">汇总表</div><div class="it on">导出</div>
        <div class="grp"></div>
        <div style="display:flex;gap:6px;justify-content:center">
          <div class="it small on" style="width:44px">V</div><div class="it small" style="width:44px">A</div>
          <div class="it small" style="width:44px">E</div><div class="it small" style="width:44px">库</div>
        </div>
        <div class="grp"></div>
        <div class="thumbs" style="position:static;width:auto">
          <div class="cap">PAGES · 页面</div>
          <div class="thumb"><div class="th">COVER</div><div class="tb"></div></div>
          <div class="thumb on"><div class="th">P1 · 主视图</div><div class="tb"><div class="b1"></div><div class="b2"></div></div></div>
          <div class="thumb"><div class="th">P2 · 俯视图</div><div class="tb"><div class="b2"></div></div></div>
          <div class="plus" style="width:206px">＋ 新建视图</div>
        </div>
      </div>
      ${board(true)}
      <div class="note" style="right:40px;bottom:16px">拖缩略图 = 排序 · 点缩略图 = 跳页 · ＋ 在列表底部</div>
    </div>
    <div class="foot">
      <div class="f ok"><b>＋ 优点</b>视图管理最直觉（所见即所得）· 排序/切换/加页一区搞定</div>
      <div class="f no"><b>－ 代价</b>左坞宽一点；小屏折叠为「单排左栏」形态</div>
    </div>
  </div>`);

const htmls = [['layout-option-1', S1], ['layout-option-2', S2], ['layout-option-3', S3]];

const browser = await chromium.launch({ channel: 'msedge', headless: true });
for (const [name, html] of htmls) {
  const file = join(tmpDir, name + '.html');
  writeFileSync(file, html, 'utf-8');
  const pageCtx = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  await pageCtx.goto('file:///' + file.replace(/\\/g, '/'));
  await pageCtx.waitForTimeout(400);
  await pageCtx.screenshot({ path: join(outDir, name + '.png') });
  await pageCtx.close();
  console.log('saved', name + '.png');
}
await browser.close();
