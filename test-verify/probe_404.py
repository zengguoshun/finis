# -*- coding: utf-8 -*-
"""探针：定位控制台 404 资源"""
import os
from playwright.sync_api import sync_playwright

URL = "http://localhost:5173"
with sync_playwright() as pw:
    b = pw.chromium.launch(channel="msedge", headless=True)
    page = b.new_context(viewport={"width": 1440, "height": 900}).new_page()
    bad = []
    page.on("response", lambda r: bad.append((r.status, r.url)) if r.status >= 400 else None)
    page.on("requestfailed", lambda r: bad.append(("failed", r.url)))
    errs = []
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    page.goto(URL)
    page.wait_for_timeout(1500)
    print("4xx/5xx 或失败请求：", bad)
    print("console.error：", errs)
    b.close()
