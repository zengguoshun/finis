/**
 * 实时屏幕映射（ZWORK-34）：产品图自然像素 / 场景坐标 → page 屏幕坐标。
 *
 * 打点即入列 / 一键整理会按需扩展画布（imageRect 整体平移 + 自动「适应窗口」），
 * 导入时算好的静态视图值会失效；本映射每次点击前读 __CMF_TEST__ 快照（只读钩子）取
 * fitScale / view / scene.imageRect 实时值，任意扩展与缩放平移下点击落点精确。
 *
 * ZWORK-42 修订①：画布固定 A4 横版纸面（内容 contain 适配进纸面），屏幕映射补
 * 纸面适配框（k / ox / oy，与 core/layoutCanvas contentFrame 同口径）。
 */
const MM_PT = 72 / 25.4;
/** A4 横版纸面（pt）：297×210mm */
const PAGE_W = 297 * MM_PT;
const PAGE_H = 210 * MM_PT;

/** 纸面内容适配框（contain 居中，与 src/core/layoutCanvas.ts contentFrame 同口径） */
export function frameOf(s) {
  const sw = s.scene?.width ?? 0;
  const sh = s.scene?.height ?? 0;
  if (sw <= 0 || sh <= 0) return { k: 1, ox: 0, oy: 0 };
  const k = Math.min(PAGE_W / sw, PAGE_H / sh);
  return { k, ox: (PAGE_W - sw * k) / 2, oy: (PAGE_H - sh * k) / 2 };
}

export function makeMapper(page) {
  const snap = () => page.evaluate(() => window.__CMF_TEST__.snapshot());
  const stageBox = async () => {
    const b = await page.locator('.stage').boundingBox();
    if (!b) throw new Error('舞台不可见');
    return b;
  };
  /** 产品图自然像素 → page 坐标 */
  const toScreen = async (ix, iy) => {
    const s = await snap();
    const b = await stageBox();
    const img = s.scene?.imageRect ?? { x: 0, y: 0 };
    const f = frameOf(s);
    return {
      x: b.x + s.view.pan.x + ((img.x + ix * s.fitScale) * f.k + f.ox) * s.view.zoom,
      y: b.y + s.view.pan.y + ((img.y + iy * s.fitScale) * f.k + f.oy) * s.view.zoom,
    };
  };
  /** 场景坐标 → page 坐标 */
  const sceneToScreen = async (sx, sy) => {
    const s = await snap();
    const b = await stageBox();
    const f = frameOf(s);
    return {
      x: b.x + s.view.pan.x + (sx * f.k + f.ox) * s.view.zoom,
      y: b.y + s.view.pan.y + (sy * f.k + f.oy) * s.view.zoom,
    };
  };
  /** 产品图自然像素 → 场景坐标（imageRect 原点 + fitScale） */
  const toScene = async (ix, iy) => {
    const s = await snap();
    const img = s.scene?.imageRect ?? { x: 0, y: 0 };
    return { x: img.x + ix * s.fitScale, y: img.y + iy * s.fitScale };
  };
  return { snap, stageBox, toScreen, sceneToScreen, toScene, frameOf };
}

/** 卡体 × 产品图求交为零断言（ZWORK-34 ③④：产品图区域绝不落卡） */
export function intersects(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
