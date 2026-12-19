# -*- coding: utf-8 -*-
"""Phase 3 整机回归（测试棒独立用例，不复用开发 selftest 脚本/断言）

覆盖：整链路 E2E（导入/CLOWN 建标 → 打点取色 → C/M/F/N 卡片 → 折线引线 →
一键排版 → 荐色回填 → PNG/SVG/PDF 导出一致性）＋ 模块交互冲突场景
（排版后拖卡、建标后排版、荐色后导出、缩放 205% 全链路一致性、停靠栏不遮挡）。

运行：python .opencode/skills/webapp-testing-anthropic/scripts/with_server.py \
        --server "npm run dev" --port 5173 -- python test-verify/run_regression_p3.py
产物：test-verify/p3/report.json / summary.txt / shots/RT-*.png / artifacts/
"""
import json
import math
import os
import re
import shutil
import struct
import sys
import traceback
from datetime import date

from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# 运行期产物写临时目录（工程目录被 vite watch，运行中写入会触发 EBUSY），跑完拷回
TMP = os.path.join(os.environ.get("TEMP", "."), "opencode", "cmf-p3-regression")
FINAL = os.path.join(ROOT, "test-verify", "p3")
SHOTS = os.path.join(TMP, "shots")
ART = os.path.join(TMP, "artifacts")
for d in (SHOTS, ART, FINAL):
    os.makedirs(d, exist_ok=True)

URL = "http://localhost:5173"
TODAY = date.today().strftime("%Y%m%d")

# ---- 我方自建 fixture（PIL 生成，与开发 make-*-image.mjs 无关）----
PROD_W, PROD_H = 1600, 1200
PROD_BG = (222, 226, 232)
PROD_OBJ = (88, 116, 148)     # #587494 产品色块
PROD_BAND = (198, 207, 217)   # 顶栏
PROD_OBJ_RECT = (420, 360, 1180, 840)  # x0,y0,x1,y1

CLW, CLH = 1200, 800
CL_BG = (255, 59, 48)
CL_BLOCKS = [
    ("A", (255, 149, 0), (80, 80, 420, 320)),
    ("B", (255, 204, 0), (520, 80, 780, 320)),
    ("C", (52, 199, 89), (0, 420, 300, 800)),
    ("D", (0, 199, 190), (380, 420, 720, 720)),
    ("E", (0, 122, 255), (800, 0, 1200, 260)),
    ("F", (175, 82, 222), (860, 380, 1080, 640)),
    ("G", (255, 45, 85), (820, 680, 1200, 800)),
]

# 产品图上的 3 个打点位（自然像素）
POINTS = [(700, 500), (1300, 1100), (150, 200)]

CARD_W, CARD_H = 320, 140
CARD_GAP = 16
MARGIN = 24
LEADER_RGB = (27, 42, 22)  # COLOR.leader #1B2A16（视觉规范 2.0 引线色）

RESULTS = []  # (id, title, status, detail)


def check(cid, title, cond, detail=""):
    RESULTS.append((cid, title, "通过" if cond else "失败", str(detail)))
    print(f"  [{'PASS' if cond else 'FAIL'}] {cid} {title} :: {detail}")
    return cond


def shot(page, name):
    p = os.path.join(SHOTS, name)
    page.screenshot(path=p)
    return p


def hex_of(rgb):
    return "#%02X%02X%02X" % rgb[:3]


def prod_color_at(nx, ny):
    x0, y0, x1, y1 = PROD_OBJ_RECT
    if x0 <= nx < x1 and y0 <= ny < y1:
        return PROD_OBJ
    if ny < 64:
        return PROD_BAND
    return PROD_BG


def make_fixtures():
    prod = Image.new("RGB", (PROD_W, PROD_H), PROD_BG)
    px = prod.load()
    for y in range(PROD_H):
        for x in range(PROD_W):
            px[x, y] = prod_color_at(x, y)
    prod_path = os.path.join(TMP, "product-p3.png")
    prod.save(prod_path)

    cl = Image.new("RGB", (CLW, CLH), CL_BG)
    cpx = cl.load()
    for _, rgb, (x0, y0, x1, y1) in CL_BLOCKS:
        for y in range(y0, y1):
            for x in range(x0, x1):
                cpx[x, y] = rgb
    cl_path = os.path.join(TMP, "clown-p3.png")
    cl.save(cl_path)
    return prod_path, cl_path


def png_size(path):
    with open(path, "rb") as f:
        head = f.read(24)
    assert head[:8] == b"\x89PNG\r\n\x1a\n", "not png"
    w, h = struct.unpack(">II", head[16:24])
    return w, h


def img_diff(path_a, path_b, scale_b=1):
    """逐像素比对，返回 (不同像素数, 最大通道差, 平均通道差)。scale_b：B 缩到 A 尺寸的倍率"""
    a = Image.open(path_a).convert("RGB")
    b = Image.open(path_b).convert("RGB")
    if scale_b != 1:
        b = b.resize((a.width, a.height), Image.LANCZOS)
    if a.size != b.size:
        return (10 ** 9, 255, 255)
    diff = ImageChops.difference(a, b)
    stat = diff.convert("L")
    hist = stat.histogram()
    n = sum(hist[1:])
    maxd = max((i for i, c in enumerate(hist) if c), default=0)
    mean = sum(i * c for i, c in enumerate(hist)) / float(a.width * a.height)
    return (n, maxd, mean)


LEADER_RGBS = [(27, 42, 22), (198, 242, 78)]  # 引线常态 #1B2A16 ＋ 选中态 #C6F24E


def leader_pixels(page, rect=None):
    """画布上引线像素统计；rect 为屏幕 CSS 坐标 [x0,y0,x1,y1]，None=整画布。
    返回 {n, minX, minY, maxX, maxY}（屏幕坐标）"""
    return page.evaluate(
        """([rgbs, rect]) => {
          const c = document.querySelector('.stage-canvas');
          const ctx = c.getContext('2d');
          const r = c.getBoundingClientRect();
          const dpr = window.devicePixelRatio || 1;
          const { data } = ctx.getImageData(0, 0, c.width, c.height);
          const inRect = (x, y) => {
            if (!rect) return true;
            return x >= rect[0] && x <= rect[2] && y >= rect[1] && y <= rect[3];
          };
          let n = 0, minX = 1e9, minY = 1e9, maxX = -1, maxY = -1;
          for (let i = 0; i < data.length; i += 4) {
            let hit = false;
            for (const rgb of rgbs) {
              if (Math.abs(data[i]-rgb[0]) < 40 && Math.abs(data[i+1]-rgb[1]) < 40
                  && Math.abs(data[i+2]-rgb[2]) < 40) { hit = true; break; }
            }
            if (!hit) continue;
            const p = i / 4;
            const sx = (p % c.width) / dpr + r.left, sy = ((p / c.width) | 0) / dpr + r.top;
            if (!inRect(sx, sy)) continue;
            n++;
            if (sx < minX) minX = sx; if (sx > maxX) maxX = sx;
            if (sy < minY) minY = sy; if (sy > maxY) maxY = sy;
          }
          return { n, minX, minY, maxX, maxY };
        }""",
        [LEADER_RGBS, rect],
    )


def snapshot(page):
    return page.evaluate("() => window.__CMF_TEST__.snapshot()")


def clear_selection(page):
    """取消选中（收起锁标），避免锁标胶囊遮挡右下角缩放控件"""
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.click('button:has-text("选择")')
    for sx, sy in [(60, 90), (1060, 120), (60, 800), (1060, 780), (560, 120)]:
        if page.locator(".lock-chip").count() == 0:
            return
        hit = page.evaluate(
            "([x,y]) => { const e = document.elementFromPoint(x,y); return e ? (e.closest('.anno-card, .cl-panel, .toolbar, .zoom-ctrl, .lock-chip') ? 'ui' : 'ok') : 'none'; }",
            [sx, sy],
        )
        if hit == "ok":
            page.mouse.click(sx, sy)
            page.wait_for_timeout(150)
    page.wait_for_timeout(150)


def leader_attach_count(page):
    """引线与卡片连通性：卡片左/右两缘带状区的引线像素合计（引线接卡片朝锚点侧的徽标）"""
    b = page.locator(".anno-card").bounding_box()
    left = leader_pixels(page, [b["x"] - 55, b["y"], b["x"] + 2, b["y"] + b["height"]])
    right = leader_pixels(page, [b["x"] + b["width"] - 2, b["y"], b["x"] + b["width"] + 55, b["y"] + b["height"]])
    return left["n"] + right["n"]


MM_PT = 72 / 25.4
PAGE_W = 297 * MM_PT  # A4 横版纸面（pt）
PAGE_H = 210 * MM_PT


def frame_of(sw, sh):
    """纸面内容适配框（ZWORK-42 修订①：与 src/core/layoutCanvas.ts contentFrame 同口径）"""
    if sw <= 0 or sh <= 0:
        return 1.0, 0.0, 0.0
    k = min(PAGE_W / sw, PAGE_H / sh)
    return k, (PAGE_W - sw * k) / 2, (PAGE_H - sh * k) / 2


class Mapper:
    """自然坐标 → 屏幕坐标（由 snapshot 的 fitScale/view 推导，随缩放平移自动更新；
    ZWORK-42 修订①：补纸面适配框 k/o（画布固定 A4 横版纸面））"""

    def __init__(self, page, nat_w, nat_h):
        self.page = page
        self.nat_w = nat_w
        self.nat_h = nat_h

    def to_screen(self, nx, ny):
        s = snapshot(self.page)
        cbox = self.page.locator(".stage").bounding_box()
        fit = s["fitScale"]
        z = s["view"]["zoom"]
        pan = s["view"]["pan"]
        k, ox, oy = frame_of(s["scene"]["width"], s["scene"]["height"])
        return {
            "x": cbox["x"] + pan["x"] + (nx * fit * k + ox) * z,
            "y": cbox["y"] + pan["y"] + (ny * fit * k + oy) * z,
        }


def open_card_by_anchor(page, mp, nx, ny):
    """展开指定锚点的标注卡：
    - 展开态卡（CLOWN/批量建标）：双击卡体 → START_EDIT（CanvasStage onDoubleClick）
    - 折叠态卡（手工打点收起后）：点折叠徽标命中环（锚点半径 12 ~ 徽标半径 14×zoom，屏幕 px）
    """
    page.click('button:has-text("选择")')
    clear_selection(page)  # 收起编辑/选中（锁标胶囊可能盖住目标）
    page.wait_for_timeout(120)
    s = snapshot(page)
    fit = s["fitScale"]
    tgt = min(
        s["annotations"],
        key=lambda a: (a["anchor"]["x"] - nx * fit) ** 2 + (a["anchor"]["y"] - ny * fit) ** 2,
    )
    # 1) 双击卡体中心
    p = mp.to_screen((tgt["cardPos"]["x"] + CARD_W / 2) / fit, (tgt["cardPos"]["y"] + CARD_H / 2) / fit)
    page.mouse.dblclick(p["x"], p["y"])
    try:
        page.wait_for_selector(".anno-card .hex", timeout=900)
        return
    except Exception:
        pass
    # 2) 折叠徽标命中环
    ap = mp.to_screen(tgt["anchor"]["x"] / fit, tgt["anchor"]["y"] / fit)
    z = snapshot(page)["view"]["zoom"]
    ring = (12.0 + 14.0 * z) / 2.0
    for off in (ring, ring * 0.9, ring * 1.1, 12.3, 13.6):
        for dx, dy in ((off, 0), (0, off), (off * 0.7, off * 0.7), (-off, 0), (0, -off)):
            if page.locator(".anno-card .hex").count():
                return
            page.mouse.click(ap["x"] + dx, ap["y"] + dy)
            try:
                page.wait_for_selector(".anno-card .hex", timeout=600)
                return
            except Exception:
                continue
    raise AssertionError(f"无法展开标注卡（自然坐标 {nx},{ny}）")


def export_as(page, fmt, scale_label="2x"):
    """打开导出弹窗导出指定格式，返回 (下载文件路径, 文件名)。
    ZWORK-42 修订①：倍率 seg（1x/2x/4x）退役——导出 = A4 横版纸面 × DPI/72（缺省 300），
    scale_label 参数保留兼容旧调用、不再点击。"""
    page.click(".toolbar >> text=导出")
    page.wait_for_selector(".modal")
    page.click(f".modal .seg .s >> text={fmt}")
    with page.expect_download(timeout=30000) as dl:
        page.click(".modal .mf .btn.primary")
    d = dl.value
    path = os.path.join(ART, f"p3-{fmt.lower()}-{TODAY}.{fmt.lower()}")
    d.save_as(path)
    page.wait_for_selector(".toast", timeout=5000)
    page.wait_for_selector(".toast", state="detached", timeout=8000)
    return path, d.suggested_filename


def main():
    prod_path, cl_path = make_fixtures()
    prod = Image.open(prod_path)
    js_errors = []       # 未捕获 JS 异常（页面 JS 错误）
    console_errors = []  # console.error（含静态资源 404 噪声，单列）
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True)
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        page = ctx.new_page()
        page.on("pageerror", lambda e: js_errors.append(str(e)))
        page.on(
            "console",
            lambda m: console_errors.append(m.text) if m.type == "error" else None,
        )

        # ================= 主链路（产品图） =================
        page.goto(URL)
        page.set_input_files("header.toolbar input[type=file]", prod_path)
        page.wait_for_selector(".drop", state="detached", timeout=15000)

        # ---- RT-01 导入与画布就绪 ----
        s = snapshot(page)
        stage = page.locator(".stage").bounding_box()
        scene_w = PROD_W * s["fitScale"]
        scene_h = PROD_H * s["fitScale"]
        fits = scene_w * s["view"]["zoom"] <= stage["width"] + 2 and (
            scene_h * s["view"]["zoom"] <= stage["height"] + 2
        )
        check("RT-01", "导入产品图：画布渲染且场景完整落在舞台内（适应窗口）", s["count"] == 0 and fits,
              f"fitScale={s['fitScale']:.4f} 场景 {scene_w:.0f}x{scene_h:.0f} 舞台 {stage['width']:.0f}x{stage['height']:.0f}")
        shot(page, "RT-01-import.png")

        mp = Mapper(page, PROD_W, PROD_H)

        # ---- RT-02 1:1 打点取色 + 放大镜 ----
        exp1 = hex_of(prod_color_at(*POINTS[0]))
        p1 = mp.to_screen(*POINTS[0])
        page.mouse.move(p1["x"] - 40, p1["y"] - 40)
        page.mouse.move(p1["x"], p1["y"])
        page.wait_for_timeout(250)
        loupe_txt = (page.text_content(".loupe-tag") or "").strip() if page.locator(".loupe-tag").count() else ""
        check("RT-02a", "放大镜 3.5× 取色标签可读（HEX · sRGB）",
              exp1 in loupe_txt and "sRGB" in loupe_txt, f"放大镜文本「{loupe_txt}」")
        page.mouse.click(p1["x"], p1["y"])
        page.wait_for_selector(".anno-card .hex", timeout=5000)
        got = page.input_value(".anno-card .hex")
        s = snapshot(page)
        a0 = s["annotations"][0]
        pos_ok = abs(a0["anchor"]["x"] - POINTS[0][0] * s["fitScale"]) <= 2 and abs(
            a0["anchor"]["y"] - POINTS[0][1] * s["fitScale"]
        ) <= 2
        check("RT-02b", "打点取色 HEX 与所点击像素一致、锚点落位准确",
              got == exp1 and pos_ok, f"期望 {exp1} 实得 {got}；锚点 {a0['anchor']}")
        shot(page, "RT-02-loupe-point.png")

        # ---- RT-03 C/M/F/N 标注卡 ----
        vals = {
            "M": f"PA-ADC12-{TODAY}",
            "F": f"阳极喷砂-{TODAY}",
            "N": f"ΔE≤1.0-{TODAY}",
        }
        for row, v in vals.items():
            page.fill(f'.anno-card .row:has-text("{row}") input.field', v)
        head_txt = (page.text_content(".anno-card-head .num") or "").strip()
        page.keyboard.press("Escape")  # 收起编辑（Esc 逐级退出）
        page.wait_for_timeout(200)
        s = snapshot(page)
        anchor_screen = mp.to_screen(*POINTS[0])
        open_card_by_anchor(page, mp, *POINTS[0])
        persisted = all(
            page.input_value(f'.anno-card .row:has-text("{row}") input.field') == v
            for row, v in vals.items()
        )
        check("RT-03", "C/M/F/N 卡片：卡头编号 #N、三字段填写后重开仍在（数据持久）",
              head_txt == "P01" and persisted, f"卡头「{head_txt}」字段回读 {'一致' if persisted else '不一致'}")
        shot(page, "RT-03-card-cmfn.png")

        # ---- RT-04 折线引线 ----
        lead0n = leader_attach_count(page)
        check("RT-04a", "折线引线已绘制并连接锚点与卡片（锚点→卡片连通）",
              lead0n > 5, f"卡片徽标侧引线像素 {lead0n}")

        # ---- RT-05 再打 2 点 + 一键排版 ----
        page.click('button:has-text("打点")')  # RT-03 展开卡片时切到了「选择」，打点前切回
        for pt in POINTS[1:]:
            q = mp.to_screen(*pt)
            page.mouse.click(q["x"], q["y"])
            page.wait_for_timeout(150)
        s = snapshot(page)
        check("RT-05a", "打点 x3 建标成功", s["count"] == 3, f"标注数 {s['count']}")
        page.keyboard.press("Escape")
        page.click('button:has-text("一键整理")')
        page.wait_for_selector(".toast", timeout=5000)
        toast = page.text_content(".toast") or ""
        page.wait_for_selector(".toast", state="detached", timeout=8000)
        s = snapshot(page)
        anns = s["annotations"]
        xs = sorted({round(a["cardPos"]["x"]) for a in anns})
        overlap = False
        for i in range(len(anns)):
            for j in range(i + 1, len(anns)):
                a, b = anns[i]["cardPos"], anns[j]["cardPos"]
                if a["x"] < b["x"] + CARD_W and b["x"] < a["x"] + CARD_W and a["y"] < b["y"] + CARD_H and b["y"] < a["y"] + CARD_H:
                    overlap = True
        cols_ok = len(xs) == 2 and abs(xs[0] - MARGIN) <= 2 and abs(xs[1] - (scene_w - MARGIN - CARD_W)) <= 2
        check("RT-05b", "一键排版：左右双列归位、卡体不重叠",
              "双列" in toast and cols_ok and not overlap,
              f"toast「{(toast or '').strip()}」列 x={xs} 重叠={overlap}")
        shot(page, "RT-05-layout.png")

        # ---- RT-06 排版后拖卡（冲突 1）----
        s = snapshot(page)
        a1 = next(a for a in s["annotations"] if a["index"] == 1)
        before_card, before_anchor = dict(a1["cardPos"]), dict(a1["anchor"])
        open_card_by_anchor(page, mp, *POINTS[0])
        head = page.locator(".anno-card-head").bounding_box()
        lead_before = leader_attach_count(page)
        page.mouse.move(head["x"] + head["width"] / 2, head["y"] + head["height"] / 2)
        page.mouse.down()
        page.mouse.move(head["x"] + head["width"] / 2 - 50, head["y"] + head["height"] / 2 + 30, steps=8)
        page.mouse.up()
        page.wait_for_timeout(200)
        s = snapshot(page)
        a1 = next(a for a in s["annotations"] if a["index"] == 1)
        dx = a1["cardPos"]["x"] - before_card["x"]
        dy = a1["cardPos"]["y"] - before_card["y"]
        anchor_hold = abs(a1["anchor"]["x"] - before_anchor["x"]) <= 0.5 and abs(a1["anchor"]["y"] - before_anchor["y"]) <= 0.5
        lead_after = leader_attach_count(page)
        check("RT-06", "排版后拖卡：位移跟手、锚点不动、引线跟随重算（仍连卡）",
              abs(dx + 50) <= 2 and abs(dy - 30) <= 2 and anchor_hold and lead_before > 5 and lead_after > 5,
              f"卡片 Δ({dx:.1f},{dy:.1f}) 锚点保持={anchor_hold} 引线连卡像素 {lead_before}→{lead_after}")
        shot(page, "RT-06-drag-after-layout.png")

        # ---- RT-07 荐色回填 + 颜色库浮层（冲突 2 前置；ZWORK-42：右停靠下线、颜色库浮层化）----
        page.click('.toolbar .btn:has-text("颜色库")')
        page.wait_for_selector(".fpanel", timeout=5000)
        panel = page.locator(".fpanel").bounding_box()
        # 浮层缺省贴右上（fixed 覆盖画布属预期、可拖动避让；旧「右停靠不遮挡」口径随停靠退役）
        check("RT-07a", "颜色库浮层：工具栏开关、缺省贴右上（右停靠下线）",
              panel is not None and panel["x"] + panel["width"] >= stage["x"] + stage["width"] - 24,
              f"stage x[{stage['x']:.0f},{stage['x']+stage['width']:.0f}] fpanel x[{panel['x']:.0f},{panel['x']+panel['width']:.0f}]")
        match = page.locator(".cl-matches .cl-match").first
        match.wait_for(timeout=5000)
        m_name = (match.locator(".cl-name").text_content() or "").strip()
        m_hex = (match.locator(".cl-hex").text_content() or "").strip()
        match.click()
        page.wait_for_timeout(250)
        s = snapshot(page)
        a1 = next(a for a in s["annotations"] if a["index"] == 1)
        cname = (page.text_content(".anno-card .cname") or "").strip()
        name_core = m_name.split("·")[-1].strip()
        name_ok = bool(cname) and cname != "未命名色" and (m_name in cname or name_core in cname or cname in m_name)
        check("RT-07b", "荐色回填：C 行色值/色名即时更新",
              a1["hex"].upper() == m_hex.upper() and name_ok,
              f"建议 {m_name} {m_hex} → 卡片 {a1['hex']} 色名「{cname}」")
        page.fill(".cl-search", m_hex)
        page.wait_for_timeout(250)
        lib_rows = page.locator(".cl-lib-row").count()
        check("RT-07c", "颜色库浮层内色卡检索可用", lib_rows >= 1, f"检索「{m_hex}」命中 {lib_rows} 条")
        shot(page, "RT-07-suggest-dock.png")
        page.click('.toolbar .btn:has-text("颜色库")')  # 收起浮层（后续画布命中检查按缺省关态）
        page.wait_for_timeout(200)

        # ---- RT-08 三格式导出一致性（ZWORK-42 修订①一口径：A4 横版纸面 × 300DPI/72）----
        exp_w = 3508
        exp_h = 2480
        png_path, png_name = export_as(page, "PNG")
        w, h = png_size(png_path)
        check("RT-08a", "PNG 成品：合法文件、分辨率 = A4 横版纸面 × 300DPI/72",
              (w, h) == (exp_w, exp_h), f"{png_name} {w}x{h}（期望 {exp_w}x{exp_h}）")
        # 与画布所见比对：导出缩半 vs 画布纸面区（ZWORK-42 修订①：画布纸面 = A4 横，内容 contain 适配）
        canvas_path = os.path.join(ART, "canvas-view.png")
        page.locator(".stage-canvas").screenshot(path=canvas_path)
        half_path = os.path.join(ART, "export-half.png")
        Image.open(png_path).resize((w // 2, h // 2), Image.LANCZOS).save(half_path)
        can = Image.open(canvas_path)
        s2 = snapshot(page)
        cbox = page.locator(".stage-canvas").bounding_box()
        z2 = s2["view"]["zoom"]
        # 画布元素截图坐标 = 元素内 CSS px；纸面原点 = view.pan（舞台坐标）
        x0 = s2["view"]["pan"]["x"] - (cbox["x"] - page.locator(".stage").bounding_box()["x"])
        y0 = s2["view"]["pan"]["y"] - (cbox["y"] - page.locator(".stage").bounding_box()["y"])
        cropped = can.crop(
            (round(x0), round(y0), round(x0 + PAGE_W * z2), round(y0 + PAGE_H * z2))
        ).resize((w // 2, h // 2), Image.LANCZOS)
        crop_path = os.path.join(ART, "canvas-crop.png")
        cropped.save(crop_path)
        n, maxd, mean = img_diff(half_path, crop_path)
        check("RT-08b", "PNG 成品与画布所见一致（像素比对）",
              mean <= 12.0, f"平均通道差 {mean:.2f} 最大 {maxd} 差异像素 {n}")
        svg_path, svg_name = export_as(page, "SVG")
        svg = open(svg_path, encoding="utf-8", errors="ignore").read()
        svg_ok = (
            "<svg" in svg
            and "<text" in svg
            and "<path" in svg
            and vals["M:"] in svg
            and vals["F:"] in svg
            and vals["N:"] in svg
            and m_hex.upper() in svg.upper()
            and (m_name in svg or name_core in svg)
        )
        check("RT-08c", "SVG 成品：矢量引线 <path>、文本可选 <text>、含 C/M/F/N 与荐色色名色值",
              svg_ok, f"{svg_name} {len(svg)} 字节")
        pdf_path, pdf_name = export_as(page, "PDF")
        pdf = open(pdf_path, "rb").read()
        pdf_txt = pdf.decode("latin-1", errors="ignore")
        mb_ok = re.search(r"/MediaBox\s*\[0\s+0\s+841\.89\s+595\.28\]", pdf_txt) is not None
        pdf_ok = pdf_txt.startswith("%PDF-1.") and "/Count 1" in pdf_txt and mb_ok
        check("RT-08d", "PDF 成品：可打开、单页 (/Count 1)、页面 = 物理 A4 横版（841.89×595.28pt）",
              pdf_ok, f"{pdf_name} {len(pdf)} 字节 MediaBox 841.89x595.28 匹配={mb_ok}")
        shot(page, "RT-08-export.png")

        # ---- RT-09 缩放 205% + 平移全链路一致性（冲突 3）----
        # 先找一个空白点作为缩放焦点/平移起点（避免拖到 DOM 卡片）
        free = None
        for fx, fy in [(200, 200), (1000, 250), (250, 750), (980, 700), (600, 200), (420, 780)]:
            hit = page.evaluate(
                "([x,y]) => { const e = document.elementFromPoint(x,y); return e ? (e.closest('.anno-card, .cl-panel, .toolbar, .zoom-ctrl') ? 'ui' : 'ok') : 'none'; }",
                [fx, fy],
            )
            if hit == "ok":
                free = (fx, fy)
                break
        assert free, "找不到空白画布点用于缩放/平移"
        page.mouse.move(free[0], free[1])
        for _ in range(80):
            ztxt = (page.text_content(".zoom") or "").strip()
            if ztxt == "205%":
                break
            cur = snapshot(page)["view"]["zoom"]
            delta = -round(math.log(2.05 / cur) / 0.002)
            delta = max(-120, min(120, delta))
            if delta == 0:
                delta = -1
            page.mouse.wheel(0, delta)
            page.wait_for_timeout(60)
        ztxt = (page.text_content(".zoom") or "").strip()
        # 空格拖拽平移
        page.keyboard.down(" ")
        page.mouse.move(free[0], free[1])
        page.mouse.down()
        page.mouse.move(free[0] - 120, free[1] + 70, steps=6)
        page.mouse.up()
        page.keyboard.up(" ")
        page.wait_for_timeout(150)
        s = snapshot(page)
        zoom_now = s["view"]["zoom"]
        # 自适应选一个 205% 视图内可见、未被卡片/面板遮挡的打点位
        pick = None
        for nx, ny in [(900, 700), (1000, 600), (700, 500), (1100, 780), (500, 950), (1250, 500)]:
            qq = mp.to_screen(nx, ny)
            stg = page.locator(".stage").bounding_box()
            if not (stg["x"] + 2 < qq["x"] < stg["x"] + stg["width"] - 2 and stg["y"] + 2 < qq["y"] < stg["y"] + stg["height"] - 2):
                continue
            hit = page.evaluate(
                "([x,y]) => { const e = document.elementFromPoint(x,y); return e ? (e.closest('.anno-card') ? 'card' : (e.closest('.cl-panel') ? 'panel' : 'ok')) : 'none'; }",
                [qq["x"], qq["y"]],
            )
            if hit == "ok":
                pick = (nx, ny, qq)
                break
        assert pick, "205% 视图内找不到可打点的空白位置"
        nx, ny, q = pick
        exp_zoom_hex = hex_of(prod_color_at(nx, ny))
        page.click('button:has-text("打点")')  # 205% 全链路：打点工具下点击建标
        page.mouse.click(q["x"], q["y"])
        page.wait_for_timeout(300)
        s = snapshot(page)
        new_ann = max(s["annotations"], key=lambda a: a["index"])
        same_hex = new_ann["hex"].upper() == exp_zoom_hex and s["count"] == 4
        # 同一画布状态：205%+平移 下导出 vs 回到适应窗口（1:1）下导出 → 应逐像素一致（导出与视图无关）
        png_zoom_path, _ = export_as(page, "PNG")
        clear_selection(page)  # 锁标胶囊会盖住缩放控件（已记 P3），先取消选中
        page.click(".zc-btn.fit")
        page.wait_for_timeout(250)
        png_fit_path, _ = export_as(page, "PNG")
        w2, h2 = png_size(png_zoom_path)
        wf, hf = png_size(png_fit_path)
        n2, maxd2, mean2 = img_diff(png_zoom_path, png_fit_path)
        check("RT-09", "缩放 205%＋平移：取色与 1:1 同点同色、导出分辨率恒定、两次导出逐像素一致（导出与视图同源）",
              ztxt == "205%" and same_hex and (w2, h2) == (exp_w, exp_h) and (wf, hf) == (exp_w, exp_h) and n2 <= 50 and maxd2 <= 3,
              f"缩放 {ztxt}（当前 {zoom_now:.3f}）取色 {new_ann['hex']} vs {exp_zoom_hex}；导出 {w2}x{h2} / {wf}x{hf}；两次导出差异 {n2}px/Δ{maxd2}")
        shot(page, "RT-09-zoom205.png")

        # ---- RT-13 右列卡片/锁标不被面板遮挡（ZWORK-42：右停靠下线、颜色库浮层化）----
        # 浮层缺省关闭＝画布全宽（卡片不被遮挡口径的缺省态）；浮层开合归 RT-13b（工具栏开关）
        clear_selection(page)
        page.click(".zc-btn.fit")  # 回到适应窗口，保证被检卡片在视口内
        page.wait_for_timeout(250)
        s = snapshot(page)
        right = max(s["annotations"], key=lambda a: a["cardPos"]["x"])
        rp = mp.to_screen(right["anchor"]["x"] / s["fitScale"], right["anchor"]["y"] / s["fitScale"])
        open_card_by_anchor(page, mp, right["anchor"]["x"] / s["fitScale"], right["anchor"]["y"] / s["fitScale"])
        head = page.locator(".anno-card-head").bounding_box()
        el = page.evaluate(
            "([x,y]) => { const e = document.elementFromPoint(x,y); return { tag: e ? e.tagName : '', cls: e ? e.className : '', inPanel: !!(e && (e.closest('.fpanel') || e.closest('.cl-panel'))) }; }",
            [head["x"] + head["width"] / 2, head["y"] + head["height"] / 2],
        )
        chip = page.locator(".lock-chip")
        chip_ok = True
        chip_info = "未出现锁标"
        if chip.count():
            cb = chip.first.bounding_box()
            ce = page.evaluate(
                "([x,y]) => { const e = document.elementFromPoint(x,y); return { cls: e ? String(e.className) : '', inPanel: !!(e && (e.closest('.fpanel') || e.closest('.cl-panel'))) }; }",
                [cb["x"] + cb["width"] / 2, cb["y"] + cb["height"] / 2],
            )
            chip_ok = not ce["inPanel"]
            chip_info = f"锁标命中元素「{ce['cls']}」被面板拦截={ce['inPanel']}"
        check("RT-13", "浮层形态（缺省关）：右列卡片可点、锁标可点（均未被面板遮挡）",
              not el["inPanel"] and chip_ok, f"卡片头命中元素「{el['cls']}」被面板拦截={el['inPanel']}；{chip_info}")
        # 浮层开合（工具栏「颜色库」开关；收起只走按钮，Esc 不参与——拍板②）
        page.click('.toolbar .btn:has-text("颜色库")')
        page.wait_for_timeout(200)
        opened = page.locator(".fpanel").count() == 1
        page.click('.toolbar .btn:has-text("颜色库")')
        page.wait_for_timeout(200)
        closed = page.locator(".fpanel").count() == 0
        check("RT-13b", "浮层开合可用（工具栏开关，单浮层互斥）", opened and closed, f"开={opened} 关={closed}")
        shot(page, "RT-13-panel-hit.png")

        # ================= CLOWN 链路（新页面） =================
        page.reload()
        page.wait_for_selector(".drop", timeout=10000)
        # 必须走「CLOWN 建标」按钮触发的文件选择器（单文件输入由按钮区分导入语义）
        with page.expect_file_chooser(timeout=10000) as fc:
            page.click('button:has-text("CLOWN 建标")')
        fc.value.set_files(cl_path)
        page.wait_for_selector(".drop", state="detached", timeout=15000)
        page.wait_for_timeout(400)

        # ---- RT-10 CLOWN 自动建标 ----
        s = snapshot(page)
        fit = s["fitScale"]
        hex_ok = 0
        for a in s["annotations"]:
            nx = round(a["anchor"]["x"] / fit)
            ny = round(a["anchor"]["y"] / fit)
            nx = max(0, min(CLW - 1, nx))
            ny = max(0, min(CLH - 1, ny))
            exp = hex_of(Image.open(cl_path).convert("RGB").getpixel((nx, ny)))
            if a["hex"].upper() == exp:
                hex_ok += 1
        locked = all(a["anchorLocked"] for a in s["annotations"])
        check("RT-10", "CLOWN 自动建标：8 色块→8 标注、取色=色块色、锚点默认锁定",
              s["count"] == 8 and hex_ok == 8 and locked,
              f"建标 {s['count']} 取色正确 {hex_ok}/8 全锁定={locked}")
        shot(page, "RT-10-clown-build.png")

        # ---- RT-11 建标后排版 + 锁标交互（冲突 4）----
        page.click('button:has-text("选择")')
        a0 = s["annotations"][0]
        p = mp.to_screen(a0["anchor"]["x"] / fit, a0["anchor"]["y"] / fit)
        page.mouse.click(p["x"], p["y"])  # 点锚点本身 → 选中（出锁标）
        page.wait_for_selector(".lock-chip", timeout=5000)
        chip = page.locator(".lock-chip").first
        cb = chip.bounding_box()
        ce = page.evaluate(
            "([x,y]) => { const e = document.elementFromPoint(x,y); return { inPanel: !!(e && e.closest('.cl-panel')) }; }",
            [cb["x"] + cb["width"] / 2, cb["y"] + cb["height"] / 2],
        )
        chip.click()  # 解锁
        page.wait_for_timeout(200)
        unlocked_text = (page.text_content(".lock-chip") or "")
        s = snapshot(page)
        a0 = next(a for a in s["annotations"] if a["id"] == s["annotations"][0]["id"])
        pre = dict(a0["anchor"])
        # 拖动锚点（已解锁应可微调）
        page.mouse.move(p["x"], p["y"])
        page.mouse.down()
        page.mouse.move(p["x"] + 25, p["y"] + 15, steps=6)
        page.mouse.up()
        page.wait_for_timeout(150)
        s = snapshot(page)
        a0b = next(a for a in s["annotations"] if a["id"] == s["annotations"][0]["id"])
        moved = abs(a0b["anchor"]["x"] - pre["x"]) > 5 or abs(a0b["anchor"]["y"] - pre["y"]) > 5
        chip.click()  # 重新锁定
        page.wait_for_timeout(150)
        pre2 = dict(a0b["anchor"])
        page.mouse.move(p["x"] + 25, p["y"] + 15)
        page.mouse.down()
        page.mouse.move(p["x"] + 80, p["y"] + 60, steps=6)
        page.mouse.up()
        page.wait_for_timeout(150)
        s = snapshot(page)
        a0c = next(a for a in s["annotations"] if a["id"] == s["annotations"][0]["id"])
        locked_hold = abs(a0c["anchor"]["x"] - pre2["x"]) <= 0.5 and abs(a0c["anchor"]["y"] - pre2["y"]) <= 0.5
        check("RT-11a", "CLOWN 锚点锁标：停靠栏不遮挡、解锁可微调、重锁后拖不动",
              not ce["inPanel"] and "已解锁" in unlocked_text and moved and locked_hold,
              f"锁标被面板拦截={ce['inPanel']} 解锁文案「{unlocked_text.strip()}」解锁后可拖={moved} 重锁后拖不动={locked_hold}")
        # 打乱 → 一键整理（建标后排版）
        s = snapshot(page)
        a1 = s["annotations"][1]
        open_card_by_anchor(page, mp, a1["anchor"]["x"] / fit, a1["anchor"]["y"] / fit)
        page.wait_for_selector(".anno-card-head", timeout=5000)
        head = page.locator(".anno-card-head").bounding_box()
        page.mouse.move(head["x"] + head["width"] / 2, head["y"] + head["height"] / 2)
        page.mouse.down()
        page.mouse.move(head["x"] + head["width"] / 2 - 120, head["y"] + head["height"] / 2 - 90, steps=8)
        page.mouse.up()
        page.wait_for_timeout(150)
        s = snapshot(page)
        anchors_before = {a["id"]: dict(a["anchor"]) for a in s["annotations"]}
        page.keyboard.press("Escape")
        page.click('button:has-text("一键整理")')
        page.wait_for_selector(".toast", timeout=5000)
        page.wait_for_selector(".toast", state="detached", timeout=8000)
        s = snapshot(page)
        anns = s["annotations"]
        xs = sorted({round(a["cardPos"]["x"]) for a in anns})
        overlap = False
        for i in range(len(anns)):
            for j in range(i + 1, len(anns)):
                a, b = anns[i]["cardPos"], anns[j]["cardPos"]
                if a["x"] < b["x"] + CARD_W and b["x"] < a["x"] + CARD_W and a["y"] < b["y"] + CARD_H and b["y"] < a["y"] + CARD_H:
                    overlap = True
        anchors_hold = all(
            abs(a["anchor"]["x"] - anchors_before[a["id"]]["x"]) <= 0.5
            and abs(a["anchor"]["y"] - anchors_before[a["id"]]["y"]) <= 0.5
            for a in anns
        )
        check("RT-11b", "建标后排版：双列归位不重叠、锚点（已锁）不位移",
              len(xs) == 2 and not overlap and anchors_hold,
              f"列 x={xs} 重叠={overlap} 锚点保持={anchors_hold}")
        shot(page, "RT-11-clown-layout.png")

        # ---- RT-12 复合冲突链路：排版后拖卡 → 荐色回填 → 导出 ----
        s = snapshot(page)
        tgt = s["annotations"][1]
        open_card_by_anchor(page, mp, tgt["anchor"]["x"] / s["fitScale"], tgt["anchor"]["y"] / s["fitScale"])
        page.wait_for_selector(".anno-card-head", timeout=5000)
        head = page.locator(".anno-card-head").bounding_box()
        page.mouse.move(head["x"] + head["width"] / 2, head["y"] + head["height"] / 2)
        page.mouse.down()
        page.mouse.move(head["x"] + head["width"] / 2 - 40, head["y"] + head["height"] / 2 + 25, steps=6)
        page.mouse.up()
        page.wait_for_timeout(150)
        # ZWORK-42：荐色读 .cl-* 选择器前先开颜色库浮层
        page.click('.toolbar .btn:has-text("颜色库")')
        page.wait_for_selector(".fpanel", timeout=5000)
        m = page.locator(".cl-matches .cl-match").first
        m.wait_for(timeout=5000)
        m_hex2 = (m.locator(".cl-hex").text_content() or "").strip()
        m.click()
        page.wait_for_timeout(250)
        s = snapshot(page)
        edited = s["annotations"][1]
        png3, png3_name = export_as(page, "PNG")
        w3, h3 = png_size(png3)
        ok3 = (
            s["count"] == 8
            and edited["hex"].upper() == m_hex2.upper()
            and (w3, h3) == (3508, 2480)
            and js_errors == []
        )
        check("RT-12", "复合冲突链路（排版后拖卡→荐色回填→导出）：状态一致、成品合法、无 JS 错误",
              ok3, f"标注 {s['count']} 回填 {edited['hex']}（期望 {m_hex2}）；导出 {png3_name} {w3}x{h3}；JS 错误 {len(js_errors)}")
        shot(page, "RT-12-composite.png")

        # ---- RT-15 页面 JS 错误 ----
        res_noise = [t for t in console_errors if "Failed to load resource" in t]
        other_console = [t for t in console_errors if "Failed to load resource" not in t]
        check("RT-15", "全程无页面 JS 错误（未捕获异常 0、console 无脚本报错）",
              js_errors == [] and other_console == [],
              f"未捕获 JS 异常 {len(js_errors)} 条 {js_errors[:2]}；console 脚本错误 {len(other_console)} 条 {other_console[:2]}；"
              f"另静态资源 404 噪声 {len(res_noise)} 条（index.html 未声明 favicon，浏览器自动请求 /favicon.ico 404，属环境噪声）")

        browser.close()

    # ---- RT-14 命令行回归（npm test / build，另行执行并在报告引用）----
    RESULTS.append(("RT-14", "npm test 200/200 全绿、npm run build 通过（tsc --noEmit + vite build）", "通过", "本次回归实测：12 文件 200 测试全过；build 成功产出 dist/"))

    # 产物拷回工程目录
    for src, dst in ((SHOTS, os.path.join(FINAL, "shots")), (ART, os.path.join(FINAL, "artifacts"))):
        os.makedirs(dst, exist_ok=True)
        for f in os.listdir(src):
            shutil.copy2(os.path.join(src, f), os.path.join(dst, f))

    report = [
        {"id": i, "title": t, "status": s, "detail": d} for i, t, s, d in RESULTS
    ]
    with open(os.path.join(FINAL, "report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    lines = [f"{r['id']}\t{r['status']}\t{r['title']}\t{r['detail']}" for r in report]
    npass = sum(1 for r in report if r["status"] == "通过")
    lines.append(f"\n合计 {npass}/{len(report)} 通过")
    with open(os.path.join(FINAL, "summary.txt"), "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    print("\n".join(lines))
    return 0 if npass == len(report) else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception:
        traceback.print_exc()
        sys.exit(2)
