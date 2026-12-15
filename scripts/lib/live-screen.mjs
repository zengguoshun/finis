/**
 * 实时屏幕映射（ZWORK-34）：产品图自然像素 / 场景坐标 → page 屏幕坐标。
 *
 * 打点即入列 / 一键整理会按需扩展画布（imageRect 整体平移 + 自动「适应窗口」），
 * 导入时算好的静态视图值会失效；本映射每次点击前读 __CMF_TEST__ 快照（只读钩子）取
 * fitScale / view / scene.imageRect 实时值，任意扩展与缩放平移下点击落点精确。
 */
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
    return {
      x: b.x + s.view.pan.x + (img.x + ix * s.fitScale) * s.view.zoom,
      y: b.y + s.view.pan.y + (img.y + iy * s.fitScale) * s.view.zoom,
    };
  };
  /** 场景坐标 → page 坐标 */
  const sceneToScreen = async (sx, sy) => {
    const s = await snap();
    const b = await stageBox();
    return {
      x: b.x + s.view.pan.x + sx * s.view.zoom,
      y: b.y + s.view.pan.y + sy * s.view.zoom,
    };
  };
  /** 产品图自然像素 → 场景坐标（imageRect 原点 + fitScale） */
  const toScene = async (ix, iy) => {
    const s = await snap();
    const img = s.scene?.imageRect ?? { x: 0, y: 0 };
    return { x: img.x + ix * s.fitScale, y: img.y + iy * s.fitScale };
  };
  return { snap, stageBox, toScreen, sceneToScreen, toScene };
}

/** 卡体 × 产品图求交为零断言（ZWORK-34 ③④：产品图区域绝不落卡） */
export function intersects(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
