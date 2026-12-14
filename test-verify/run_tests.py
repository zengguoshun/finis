# -*- coding: utf-8 -*-
"""第 5 棒 测试验证：CMF 标注工具 MVP 独立用例执行（测试棒自写，不复用开发 selftest）。
运行：python .opencode/skills/webapp-testing-anthropic/scripts/with_server.py --server "npm run dev" --port 5173 -- python test-verify/run_tests.py
产物：test-verify/report.json / test-verify/shots/TC-*.png / test-verify/artifacts/
"""
import base64
import json
import os
import re
import shutil
import subprocess
import sys
import time
import traceback
import urllib.request
from datetime import date

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# 运行期产物写到临时目录：vite 会 watch 工程目录，运行中在工程内写文件会触发
# chokidar EBUSY 使 dev server 崩溃；跑完后统一拷回 test-verify/
OUT = os.path.join(os.environ.get("TEMP", "."), "opencode", "cmf-test-verify")
FINAL = os.path.join(ROOT, "test-verify")
SHOTS = os.path.join(OUT, "shots")
ART = os.path.join(OUT, "artifacts")
os.makedirs(SHOTS, exist_ok=True)
os.makedirs(ART, exist_ok=True)

URL = "http://localhost:5173"
IMG = os.path.join(ROOT, "out", "product-sample.png")  # 1600x1200 fixture（浅灰蓝底+中央产品色块#6E7F93+顶栏#C6CFD9）

# ---- 视口与场景常量（依据定稿技术方案常量表）----
VW, VH = 1440, 900
TOOLBAR_H = 56
NAT_W, NAT_H = 1600, 1200
FIT = min(VW / NAT_W, (VH - TOOLBAR_H) / NAT_H, 1.0)          # ≈0.70333
SCENE_W, SCENE_H = NAT_W * FIT, NAT_H * FIT                    # ≈1125.33 x 844
OFF_X = (VW - SCENE_W) / 2                                     # ≈157.33
OFF_Y = TOOLBAR_H + (VH - TOOLBAR_H - SCENE_H) / 2             # =56
CARD_W, CARD_H = 320, 260
CARD_OFF = (24, -24)          # 拍板①
LEAD_OUT = 24                 # 拍板②
CARD_GAP = 16
BADGE = 28

# ---- 参考色 ----
LEADER_ACTIVE = (47, 107, 255)    # #2F6BFF 选中主色
PRODUCT = (110, 127, 147)         # #6E7F93
BAND = (198, 207, 217)            # #C6CFD9
WHITE = (255, 255, 255)
ACCENT = (255, 107, 53)           # #FF6B35 锚点默认色


def nat(x, y):
    """图片自然像素坐标 → 屏幕 CSS 坐标"""
    return (OFF_X + x * FIT, OFF_Y + y * FIT)


def near(c, ref, tol=30):
    return all(abs(a - b) <= tol for a, b in zip(c[:3], ref))


def px(page, x, y):
    """屏幕（视口）CSS 坐标处的画布像素"""
    return page.evaluate(
        """([x,y]) => {
          const c = document.querySelector('.stage-canvas');
          const ctx = c.getContext('2d');
          const dpr = window.devicePixelRatio || 1;
          const r = c.getBoundingClientRect();
          const d = ctx.getImageData(Math.round((x-r.left)*dpr), Math.round((y-r.top)*dpr), 1, 1).data;
          return [d[0], d[1], d[2]];
        }""",
        [x, y],
    )


def blue_near(page, x, y, r=2, tol=60):
    for dx in range(-r, r + 1):
        for dy in range(-r, r + 1):
            if near(px(page, x + dx, y + dy), LEADER_ACTIVE, tol):
                return True
    return False


def png_size(path):
    with open(path, "rb") as f:
        b = f.read(24)
    return int.from_bytes(b[16:20], "big"), int.from_bytes(b[20:24], "big")


def png_px(page, path, x, y):
    """读取导出 PNG 像素（经浏览器解码），返回 (r,g,b,w,h)"""
    with open(path, "rb") as f:
        b64 = base64.b64encode(f.read()).decode()
    return page.evaluate(
        """async ([b64,x,y]) => {
          const img = new Image();
          img.src = 'data:image/png;base64,' + b64;
          await img.decode();
          const c = document.createElement('canvas');
          c.width = img.width; c.height = img.height;
          const ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0);
          const d = ctx.getImageData(x, y, 1, 1).data;
          return [d[0], d[1], d[2], img.width, img.height];
        }""",
        [b64, x, y],
    )


def fresh(browser):
    ensure_server()
    ctx = browser.new_context(viewport={"width": VW, "height": VH})
    page = ctx.new_page()
    page.goto(URL)
    page.wait_for_load_state("networkidle")
    return ctx, page


def import_img(page):
    page.set_input_files("input[type=file]", IMG)
    page.wait_for_selector(".drop", state="detached", timeout=10000)


def card_box(page):
    bb = page.locator(".anno-card").bounding_box()
    return bb["x"], bb["y"]


results = []


def run_tc(tid, title, expected, fn):
    steps = []
    status, note = "通过", ""
    try:
        fn(steps)
    except Exception as e:
        status = "失败"
        note = f"{type(e).__name__}: {e}"
        steps.append(f"✗ {note}")
        traceback.print_exc()
    results.append({"id": tid, "title": title, "expected": expected,
                    "steps": steps, "status": status, "note": note})
    print(f"[{status}] {tid} {title}" + (f" -- {note}" if note else ""), flush=True)


def check(cond, msg, steps):
    if not cond:
        raise AssertionError(msg)
    steps.append("✓ " + msg)


# ======================= 用例实现 =======================

def tc01(steps):
    ctx, page = fresh(browser)
    try:
        check(page.locator(".drop").is_visible(), "未导入时显示拖拽引导区", steps)
        import_img(page)
        check(page.locator(".drop").count() == 0, "导入后拖拽区消失、画布显示产品图", steps)
        zoom = page.text_content(".toolbar .zoom").strip()
        check(zoom == "70%", f"缩放读数=适应窗口比例（{zoom}，fitScale={FIT:.4f}）", steps)
        w = page.evaluate("document.querySelector('.stage-canvas').width")
        check(w > 0, "场景画布已渲染（产品图→引线→卡片→锚点同源绘制）", steps)
        page.screenshot(path=os.path.join(SHOTS, "TC-01-import.png"))
    finally:
        ctx.close()


def tc02(steps):
    ctx, page = fresh(browser)
    try:
        import_img(page)
        sx, sy = nat(800, 600)  # 产品色块中心
        page.mouse.move(sx, sy)
        page.wait_for_timeout(200)
        check(page.locator(".loupe-wrap").is_visible(), "打点模式悬停出现 3.5× 放大镜", steps)
        tag = page.text_content(".loupe-tag").strip()
        check(tag.startswith("#6E7F93"), f"放大镜取色读数正确（{tag}）", steps)
        page.screenshot(path=os.path.join(SHOTS, "TC-02-loupe.png"))
        page.mouse.click(sx, sy)
        page.wait_for_selector(".anno-card")
        hexv = page.input_value(".anno-card .hex")
        check(hexv == "#6E7F93", f"打点取色 HEX 正确（{hexv}，3×3 均色 sRGB 大写）", steps)
        rgb = re.sub(r"\s", "", page.text_content(".anno-card .rgb"))
        check(rgb == "R110G127B147", f"RGB 三值只读显示正确（{rgb}）", steps)
    finally:
        ctx.close()


def tc03(steps):
    ctx, page = fresh(browser)
    try:
        import_img(page)
        ax, ay = nat(800, 600)
        page.mouse.click(ax, ay)
        page.wait_for_selector(".anno-card")
        tt = page.text_content(".anno-card .tt").strip()
        check("标注卡" in tt and "编辑中" in tt, f"标注卡弹出（标题：{tt}）", steps)
        labels = [t.strip() for t in page.locator(".anno-card .lb").all_text_contents()]
        check(labels == ["颜色", "材料", "工艺", "备注"], f"字段=颜色/材料/工艺/备注＋编号徽标（{labels}）", steps)
        check("部件名称" not in page.text_content(".anno-card"), "拍板①：不加「部件名称」显示行", steps)
        num = page.text_content(".anno-card .num").strip()
        check(num == "1", f"编号徽标正确（#{num}）", steps)
        ph = page.evaluate("document.activeElement && document.activeElement.placeholder")
        check(ph == "点击输入材料", f"自动聚焦「材料」输入框（activeElement placeholder={ph}）", steps)
        # 拍板①：卡片弹出位置 = 锚点 + (24,−24)
        bx, by = card_box(page)
        ex, ey = ax + CARD_OFF[0], ay + CARD_OFF[1]
        check(abs(bx - ex) <= 3 and abs(by - ey) <= 3,
              f"卡片落位=锚点+(24,−24)（实际({bx:.0f},{by:.0f})，期望({ex:.0f},{ey:.0f})）", steps)
        page.screenshot(path=os.path.join(SHOTS, "TC-03-card.png"))
    finally:
        ctx.close()


def tc04(steps):
    ctx, page = fresh(browser)
    try:
        import_img(page)
        ax, ay = nat(800, 600)
        page.mouse.click(ax, ay)
        page.wait_for_selector(".anno-card")
        # 拍板②：折线 = P0 锚点 → P1 水平 24px → P2 卡片边缘中点
        check(blue_near(page, ax + 12, ay), "水平段（锚点→24px）绘制正确（采样 12px 处=选中主色 2.5px）", steps)
        check(blue_near(page, ax + 22, ay), "水平段长度≈24px（22px 处仍在段上）", steps)
        c = px(page, ax, ay)
        check(near(c, LEADER_ACTIVE, 40), f"锚点+端点圆点绘制（锚点中心={c}，选中主色）", steps)
        # 拖卡 → 引线跟随重算（卡片拖到锚点左侧，P1 反向、折点跟随）
        bx, by = card_box(page)
        hx, hy = bx + CARD_W / 2, by + 20  # 标题栏中心
        page.mouse.move(hx, hy)
        page.mouse.down()
        page.mouse.move(hx - 350, hy + 80, steps=8)
        page.mouse.up()
        page.wait_for_timeout(200)
        nbx, nby = card_box(page)
        check(abs(nbx - (bx - 350)) <= 6 and abs(nby - (by + 80)) <= 6,
              f"拖卡移动生效（卡片场景坐标 ({nbx-OFF_X:.0f},{nby-OFF_Y:.0f})）", steps)
        check(blue_near(page, ax - 12, ay), "拖到锚点左侧后 P1 水平段反向引出 24px（跟随重算）", steps)
        p1 = (ax - LEAD_OUT, ay)
        p2 = (nbx + CARD_W, nby + CARD_H / 2)  # 卡片右边缘中点
        # 转折段可见部分在卡片顶缘之上（方案口径：引线在卡片下层，入卡段被卡片盖住）
        t = 0.25
        mx, my = p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t
        check(blue_near(page, mx, my, r=3), "转折段（P1→卡片边缘中点）经拖卡后位置正确（可见段采样命中）", steps)
        page.screenshot(path=os.path.join(SHOTS, "TC-04-leader-drag.png"))
    finally:
        ctx.close()


def tc05(steps):
    ctx, page = fresh(browser)
    try:
        import_img(page)
        page.mouse.click(*nat(800, 600))
        page.wait_for_selector(".anno-card")
        page.click(".toolbar >> text=导出")
        page.wait_for_selector(".modal")
        sel = page.text_content(".modal .mb .row:nth-child(2) .seg .s.on").strip()
        check(sel == "2x", f"导出弹窗默认倍率 2x（实际 {sel}）", steps)
        svg = page.text_content(".modal .seg .s.disabled").strip()
        check(svg == "SVG", "格式：PNG 在位、SVG 置灰留 Phase 2（拍板：MVP 仅 PNG）", steps)
        fname = page.input_value(".modal .field")
        ymd = date.today().strftime("%Y%m%d")
        check(fname == f"product-sample-Finis-{ymd}.png", f"默认文件名格式正确（{fname}）", steps)
        with page.expect_download(timeout=15000) as dl:
            page.click(".modal .mf .btn.primary")
        d = dl.value
        out = os.path.join(ART, "TC-05-export-2x.png")
        d.save_as(out)
        check(d.suggested_filename == fname, f"下载文件名={d.suggested_filename}", steps)
        w, h = png_size(out)
        ew, eh = round(SCENE_W * 2), round(SCENE_H * 2)
        check((w, h) == (ew, eh), f"导出 2x 分辨率=画布显示尺寸×倍率（{w}×{h}，期望 {ew}×{eh}）", steps)
        toast = page.text_content(".toast").strip()
        check("导出成功" in toast, f"导出成功 toast（{toast}）", steps)
        # 成品内容抽检：产品图 + 引线 + 卡片同源绘制（导出坐标=场景坐标×2）
        # 产品区采样点避开锚点/引线/卡片：自然像素 (520,450)
        c = png_px(page, out, int(520 * FIT * 2), int(450 * FIT * 2))
        check(near(c, PRODUCT, 12), f"成品含产品图（产品区像素 {c[:3]}）", steps)
        # 引线水平段：场景 (锚点x+12, 锚点y)。导出无选中态（activeId=null），引线为默认色 #4A5568
        c = png_px(page, out, int((800 * FIT + 12) * 2), int(600 * FIT * 2))
        check(near(c, (74, 85, 104), 40), f"成品含引线（水平段像素 {c[:3]}=#4A5568 默认色，导出无选中态）", steps)
        # 卡片内部
        c = png_px(page, out, int((800 * FIT + CARD_OFF[0] + 160) * 2), int((600 * FIT + CARD_OFF[1] + 200) * 2))
        check(near(c, WHITE, 12), f"成品含标注卡（卡片区像素 {c[:3]}）", steps)
    finally:
        ctx.close()


def tc06(steps):
    # A. 右缘水平翻转
    ctx, page = fresh(browser)
    try:
        import_img(page)
        ax, ay = nat(1100, 600)  # 场景 x≈774，默认落位右缘超界（>1101=sceneW-24）
        page.mouse.click(ax, ay)
        page.wait_for_selector(".anno-card")
        bx, by = card_box(page)
        check(bx + CARD_W < ax, "右缘触发水平翻转（卡片翻到锚点左侧）", steps)
        check(abs((ax - (bx + CARD_W)) - LEAD_OUT) <= 3,
              f"翻转后卡片右缘距锚点 24px（实际 {ax-(bx+CARD_W):.0f}px）", steps)
        page.screenshot(path=os.path.join(SHOTS, "TC-06-flip-h.png"))
    finally:
        ctx.close()
    # B. 上缘垂直翻转
    ctx, page = fresh(browser)
    try:
        import_img(page)
        ax, ay = nat(800, 30)  # 顶部装饰条，场景 y≈21，默认落位上缘超界（<24）
        page.mouse.click(ax, ay)
        page.wait_for_selector(".anno-card")
        bx, by = card_box(page)
        check(by > ay, "上缘触发垂直翻转（卡片翻到锚点下方）", steps)
        check(abs((by - ay) - LEAD_OUT) <= 3,
              f"翻转后卡片顶缘距锚点 24px（实际 {by-ay:.0f}px）", steps)
        hexv = page.input_value(".anno-card .hex")
        check(hexv == "#C6CFD9", f"顶部装饰条取色正确（{hexv}）", steps)
        page.screenshot(path=os.path.join(SHOTS, "TC-06-flip-v.png"))
    finally:
        ctx.close()


def tc07(steps):
    ctx, page = fresh(browser)
    try:
        import_img(page)
        a1 = (700 * FIT, 500 * FIT)   # 锚点①场景坐标 ≈(492,352)
        a2 = (680 * FIT, 560 * FIT)   # 锚点②场景坐标 ≈(478,394)，默认落位与①卡 x 重叠、纵向过近
        page.mouse.click(*nat(700, 500))
        page.wait_for_selector(".anno-card")
        page.mouse.click(*nat(680, 560))
        page.wait_for_timeout(200)
        bx, by = card_box(page)
        s2y = by - OFF_Y
        default_y = a2[1] - LEAD_OUT
        check(s2y > default_y + 1, f"重叠时向下顺延（卡片 y={s2y:.0f} > 默认落位 {default_y:.0f}）", steps)
        # 实际口径：创建②时①仍是展开编辑卡，避让按其完整卡体（320×260）计算
        rect1_bottom = (a1[1] - LEAD_OUT) + CARD_H
        gap = s2y - rect1_bottom
        check(CARD_GAP - 1 <= gap <= CARD_GAP + 3,
              f"顺延后与被避让卡体间距 ≥16px（实际 {gap:.0f}px，CARD_GAP=16）", steps)
        steps.append("· 观察：顺延避让按①号「展开卡体」占位（创建②时①尚未收起），①随后收起为 28px 徽标后视觉间距偏大；≥16px 不变量成立，可优化为按收起徽标占位（P3 建议，非阻塞）")
        page.screenshot(path=os.path.join(SHOTS, "TC-07-cascade.png"))
    finally:
        ctx.close()


def tc08(steps):
    ctx, page = fresh(browser)
    try:
        import_img(page)
        page.mouse.click(*nat(800, 600))
        page.wait_for_selector(".anno-card")
        bx, by = card_box(page)
        hx, hy = bx + CARD_W / 2, by + 20
        target_dx = -80 - (bx - OFF_X)  # 把卡片拖到场景 x=-80（左侧出界 80px）
        page.mouse.move(hx, hy)
        page.mouse.down()
        page.mouse.move(hx + target_dx, hy, steps=8)
        page.mouse.up()
        page.wait_for_timeout(200)
        page.click(".toolbar >> text=导出")
        page.wait_for_selector(".modal")
        with page.expect_download(timeout=15000) as dl:
            page.click(".modal .mf .btn.primary")
        out = os.path.join(ART, "TC-08-export-crop.png")
        dl.value.save_as(out)
        w, h = png_size(out)
        ew, eh = round(SCENE_W * 2), round(SCENE_H * 2)
        check((w, h) == (ew, eh),
              f"拍板②：卡片出界导出裁剪、不扩展画布（{w}×{h}＝画布显示尺寸×2 不变）", steps)
        # 出界部分被裁掉：导出图左缘 x=4 处应为卡片白（卡片被边界截断），右出卡片外为底色
        c = png_px(page, out, 8, int((600 * FIT + CARD_OFF[1] + 200) * 2))
        check(near(c, WHITE, 12), f"出界卡片在边界处截断（左缘像素 {c[:3]}=卡片白）", steps)
        c2 = png_px(page, out, int((-80 + CARD_W + 30) * 2), int((600 * FIT + CARD_OFF[1] + 200) * 2))
        check(not near(c2, WHITE, 20), f"卡片右侧外为背景（像素 {c2[:3]}），无内容外溢", steps)
    finally:
        ctx.close()


def tc09(steps):
    ctx, page = fresh(browser)
    try:
        import_img(page)
        page.mouse.click(*nat(800, 600))
        page.wait_for_selector(".anno-card")
        page.click(".toolbar >> text=导出")
        page.wait_for_selector(".modal")
        page.keyboard.press("Escape")
        page.wait_for_selector(".modal", state="detached")
        check(True, "Esc ①：关闭导出弹窗", steps)
        page.keyboard.press("Escape")
        page.wait_for_selector(".anno-card", state="detached")
        check(True, "Esc ②：收起卡片编辑（转收起徽标）", steps)
        tool = page.text_content(".toolbar .btn.on").strip()
        check("打点" in tool, f"Esc②后仍在打点模式（当前 {tool}）", steps)
        page.keyboard.press("Escape")
        page.wait_for_timeout(150)
        tool = page.text_content(".toolbar .btn.on").strip()
        check("选择" in tool, f"Esc ③：逐级退出打点模式（当前 {tool}）", steps)
    finally:
        ctx.close()


def tc10(steps):
    ctx, page = fresh(browser)
    try:
        import_img(page)
        p1, p2, p3 = nat(800, 600), nat(700, 700), nat(900, 500)
        page.mouse.click(*p1)
        page.wait_for_selector(".anno-card")
        check(page.text_content(".anno-card .num").strip() == "1", "打点①编号 #1", steps)
        page.mouse.click(*p2)
        page.wait_for_timeout(200)
        check(page.text_content(".anno-card .num").strip() == "2", "打点②编号 #2（①自动收起）", steps)
        # 删除按钮：整条删除（锚点+引线+卡片）
        page.click(".anno-card .btn.ghost")  # 删除
        page.wait_for_selector(".anno-card", state="detached")
        page.wait_for_timeout(150)
        c = px(page, *p2)
        check(near(c, PRODUCT, 12), f"删除后锚点②消失、画布复原（像素 {c[:3]}=产品色）", steps)
        c = px(page, *p1)
        check(near(c, ACCENT, 40), f"标注①不受影响（锚点①仍在，像素 {c[:3]}）", steps)
        # 编号不重排
        page.mouse.click(*p3)
        page.wait_for_selector(".anno-card")
        check(page.text_content(".anno-card .num").strip() == "3",
              "删除后新打点编号续增不重排（#3）", steps)
        # Delete 键路径：选中后删除
        page.keyboard.press("Escape")   # 收起卡片
        page.keyboard.press("Escape")   # 退到选择模式
        page.mouse.click(*p3)           # 点锚点选中
        page.keyboard.press("Delete")
        page.wait_for_timeout(150)
        c = px(page, *p3)
        check(near(c, PRODUCT, 12), f"Delete 键删除选中整条标注（锚点③消失，像素 {c[:3]}）", steps)
    finally:
        ctx.close()


def tc11(steps):
    ctx, page = fresh(browser)
    try:
        import_img(page)
        d1, d2, d3 = nat(800, 600), nat(600, 500), nat(1120, 430)
        page.mouse.click(*d1)
        page.wait_for_selector(".anno-card")
        page.mouse.click(*d2)
        page.wait_for_timeout(150)
        page.mouse.click(*d3)
        page.wait_for_selector(".anno-card")
        # 观察项：焦点在「材料」输入框时 Ctrl+Z 不触发打点撤销（保护文本编辑）
        page.keyboard.press("Control+z")
        page.wait_for_timeout(150)
        c3 = px(page, *d3)
        still = near(c3, ACCENT, 40) or near(c3, LEADER_ACTIVE, 40)
        steps.append(f"· 观察：刚打点后焦点在输入框时 Ctrl+Z 不触发撤销（锚点③仍在={still}，像素 {c3[:3]}，与实现的 inInput 守卫一致）")
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        page.keyboard.press("Control+z")  # 焦点移出后撤销最近一次打点
        page.wait_for_timeout(150)
        c = px(page, *d3)
        check(near(c, PRODUCT, 12), f"Ctrl+Z 撤销最近一次打点（锚点③消失，像素 {c[:3]}）", steps)
        c1, c2 = px(page, *d1), px(page, *d2)
        check(near(c1, ACCENT, 40) and near(c2, ACCENT, 40),
              "单步撤销只回退最近一次（标注①②保留）", steps)
        # 观察项：Ctrl+Shift+Z（常规 redo 手势）当前会再执行一次撤销（历史栈无 redo）
        page.keyboard.press("Control+Shift+z")
        page.wait_for_timeout(150)
        gone2 = near(px(page, *d2), PRODUCT, 12)
        steps.append(f"· 观察：Ctrl+Shift+Z 当前再次执行撤销（标注②被回退={gone2}）；规格「无 redo」，建议后续忽略 Shift 或占位 redo——非阻塞")
    finally:
        ctx.close()


def tc12(steps):
    ctx, page = fresh(browser)
    try:
        bad = os.path.join(OUT, "bad.txt")
        with open(bad, "w", encoding="utf-8") as f:
            f.write("not an image")
        page.set_input_files("input[type=file]", bad)
        page.wait_for_selector(".toast", timeout=5000)
        t = page.text_content(".toast").strip()
        check("仅支持 JPG/PNG/WebP" in t, f"非图片导入被拒绝并提示（{t}）", steps)
        check(page.locator(".drop").is_visible(), "导入失败不进入画布，引导区保留", steps)
    finally:
        ctx.close()


def tc13(steps):
    ctx, page = fresh(browser)
    try:
        import_img(page)
        page.mouse.click(*nat(800, 600))
        page.wait_for_selector(".anno-card")
        page.fill(".anno-card .hex", "FF0000")
        v = page.input_value(".anno-card .hex")
        rgb = re.sub(r"\s", "", page.text_content(".anno-card .rgb"))
        check(v == "#FF0000" and rgb == "R255G0B0", f"手改色值：规范化大写并同步 RGB（{v} / {rgb}）", steps)
        page.fill(".anno-card .hex", "ZZZZZZ")
        page.keyboard.press("Tab")  # 失焦
        v = page.input_value(".anno-card .hex")
        check(v == "#FF0000", f"非法色值失焦回退最近合法值（{v}）", steps)
    finally:
        ctx.close()


# ======================= 汇总 =======================

_server = None


def start_server():
    """直接以 node 启动 vite（同开发 selftest 的可靠路径），日志落 vite.log"""
    log = open(os.path.join(OUT, "vite.log"), "w", encoding="utf-8")
    proc = subprocess.Popen(
        ["node", os.path.join(ROOT, "node_modules", "vite", "bin", "vite.js"),
         "--port", "5173", "--strictPort"],
        cwd=ROOT, stdout=log, stderr=subprocess.STDOUT,
    )
    for _ in range(60):
        try:
            urllib.request.urlopen(URL, timeout=2)
            return proc
        except Exception:
            if proc.poll() is not None:
                raise RuntimeError("vite 启动失败，见 vite.log")
            time.sleep(1)
    raise RuntimeError("vite 启动超时")


def ensure_server():
    global _server
    try:
        urllib.request.urlopen(URL, timeout=2)
        return
    except Exception:
        pass
    time.sleep(2)
    if _server is not None and _server.poll() is None:
        try:
            urllib.request.urlopen(URL, timeout=2)
            return
        except Exception:
            _server.kill()
    _server = start_server()
    print("[warn] dev server 未响应，已重启", flush=True)


def main():
    global _server
    _server = start_server()
    print("dev server 就绪：" + URL, flush=True)
    try:
        with sync_playwright() as p:
            global browser
            browser = p.chromium.launch(channel="msedge", headless=True)
            try:
                run_all()
            finally:
                browser.close()
    finally:
        if _server is not None:
            _server.kill()
    # 服务停止后再把产物拷回工程目录（运行中在工程内写文件会让 vite watch 崩溃）
    for name in ("shots", "artifacts"):
        src, dst = os.path.join(OUT, name), os.path.join(FINAL, name)
        if os.path.isdir(src):
            shutil.copytree(src, dst, dirs_exist_ok=True)
    for f in ("report.json", "summary.txt", "vite.log"):
        src = os.path.join(OUT, f)
        if os.path.exists(src):
            shutil.copy2(src, os.path.join(FINAL, f))
    print("产物已拷贝至 test-verify/", flush=True)


def run_all():
    global browser
    run_tc("TC-01", "导入产品图", "拖拽区消失、画布显示产品图、缩放读数=适应窗口比例", tc01)
    run_tc("TC-02", "打点取色（sRGB HEX）", "放大镜读数与标注卡 HEX=点击处 3×3 均色大写 #RRGGBB，RGB 三值同步", tc02)
    run_tc("TC-03", "标注卡弹出与落位", "字段=颜色/材料/工艺/备注＋编号徽标（无部件名称行）；自动聚焦材料；落位=锚点+(24,−24)", tc03)
    run_tc("TC-04", "折线引线与拖卡跟随", "P0→水平段 24px→转折段到卡片边缘中点；拖卡后引线 O(1) 重算跟随", tc04)
    run_tc("TC-05", "导出 2x PNG", "默认 2x；分辨率=画布显示尺寸×2；文件名 ${图名}-Finis-${YYYYMMDD}.png；成品含图/引线/卡片", tc05)
    run_tc("TC-06", "边缘翻转（水平/垂直）", "右缘水平翻转、上缘垂直翻转，距锚点 24px；取色不受影响", tc06)
    run_tc("TC-07", "多卡垂直顺延", "x 区间重叠且纵向过近时向下顺延，间距 ≥16px", tc07)
    run_tc("TC-08", "裁剪导出（卡片出界）", "拍板②：超出部分裁剪、不扩展画布，导出分辨率不变", tc08)
    run_tc("TC-09", "Esc 逐级退出", "弹窗 → 卡片编辑 → 打点模式 逐级退出", tc09)
    run_tc("TC-10", "删除（按钮/快捷键）", "删除按钮与 Delete 键均整条删除（锚点+引线+卡片）；编号不重排", tc10)
    run_tc("TC-11", "撤销", "Ctrl+Z 撤销最近一次打点（单步、无 redo）", tc11)
    run_tc("TC-12", "导入校验", "非 JPG/PNG/WebP 文件被拒绝并 toast 提示", tc12)
    run_tc("TC-13", "手改色值", "HEX 规范化大写、RGB 同步；非法值失焦回退最近合法值", tc13)

    with open(os.path.join(OUT, "report.json"), "w", encoding="utf-8") as f:
        json.dump(results, f, ensure_ascii=False, indent=2)
    n_ok = sum(1 for r in results if r["status"] == "通过")
    lines = [f"===== 结果：{n_ok}/{len(results)} 通过 ====="]
    for r in results:
        lines.append(f"{r['status']} {r['id']} {r['title']}" + (f" | {r['note']}" if r["note"] else ""))
        for s in r["steps"]:
            lines.append("    " + s)
    text = "\n".join(lines)
    with open(os.path.join(OUT, "summary.txt"), "w", encoding="utf-8") as f:
        f.write(text)
    print(text, flush=True)


main()
