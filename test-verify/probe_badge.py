# -*- coding: utf-8 -*-
"""定向探针：折叠徽标点击展开在「一键排版后」是否被预览卡/卡体遮挡（P3 缺陷定位）"""
import os
import sys
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TMP = os.path.join(os.environ.get("TEMP", "."), "opencode", "cmf-p3-regression")
URL = "http://localhost:5173"
CL = os.path.join(TMP, "clown-p3.png")

with sync_playwright() as pw:
    b = pw.chromium.launch(channel="msedge", headless=True)
    ctx = b.new_context(viewport={"width": 1440, "height": 900})
    page = ctx.new_page()
    page.goto(URL)
    with page.expect_file_chooser(timeout=10000) as fc:
        page.click('button:has-text("CLOWN 建标")')
    fc.value.set_files(CL)
    page.wait_for_selector(".drop", state="detached", timeout=15000)
    page.wait_for_timeout(400)
    s = page.evaluate("() => window.__CMF_TEST__.snapshot()")
    fit = s["fitScale"]
    z = s["view"]["zoom"]
    pan = s["view"]["pan"]
    stage = page.locator(".stage").bounding_box()
    print(f"fitScale={fit:.4f} zoom={z:.4f} pan={pan} 舌台={stage}")

    def to_screen(a):
        return {
            "x": stage["x"] + pan["x"] + a["anchor"]["x"] * z,
            "y": stage["y"] + pan["y"] + a["anchor"]["y"] * z,
        }

    page.click('button:has-text("选择")')
    for a in s["annotations"][:3]:
        p = to_screen(a)
        page.mouse.move(p["x"] - 200, p["y"] - 200)
        page.mouse.move(p["x"], p["y"])
        page.wait_for_timeout(250)
        el = page.evaluate(
            """([x,y]) => {
              const e = document.elementFromPoint(x,y);
              return { cls: e ? String(e.className) : 'null', tag: e ? e.tagName : '' };
            }""",
            [p["x"], p["y"]],
        )
        preview = page.locator(".anno-card.preview").count()
        pv_box = page.locator(".anno-card.preview").bounding_box() if preview else None
        print(f"anchor#{a['index']} screen=({p['x']:.1f},{p['y']:.1f}) 徽标处命中={el} 预览卡数={preview} 预览卡box={pv_box}")
        # 尝试环上各偏移点击
        z2 = page.evaluate("() => window.__CMF_TEST__.snapshot()")["view"]["zoom"]
        ring = (12 + 14 * z2) / 2
        opened = False
        for off in (ring, ring * 0.9, ring * 1.1, 12.2, 13.8):
            for dx, dy in ((off, 0), (0, off), (-off, 0), (0, -off)):
                page.mouse.click(p["x"] + dx, p["y"] + dy)
                page.wait_for_timeout(120)
                if page.locator(".anno-card .hex").count():
                    opened = True
                    print(f"  点击偏移 ({dx:.2f},{dy:.2f}) 成功展开")
                    page.keyboard.press("Escape")
                    page.wait_for_timeout(120)
                    break
            if opened:
                break
        print(f"  anchor#{a['index']} 可展开={opened}")
    b.close()
