/**
 * CLOWN 通道图解析器（Phase 2 D）。
 *
 * 导入渲染器输出的 CLOWN 通道图（KeyShot/Blender 色块分区图），按色块自动生成标注：
 * 每色块一锚点＋标注卡，锚点取色块中心色值，建标后锚点默认锁定（选中后点锁标可解锁微调）。
 *
 * 算法约定（纯函数、可单测）：
 * - 色块 = 连通同色区域（4 连通，以种子色为准的容差合并）；同色不相连的区域分别建标，
 *   每像素至多归属一个色块——边界色块不漏不重；
 * - 抗噪：单通道差 ≤ tolerance 视为同色，覆盖 JPEG 压缩/渲染噪点；
 * - 碎屑剔除：面积 < minArea 的噪点块、最深内距 < minThickness 的细边条
 *   （抗锯齿/重采样残留）先剔除，其像素再按「就近并入保留块」吸收——
 *   分割结果是图像的完整划分（各块面积之和 = 图像像素数）；
 * - 锚点落位 = 色块最深内点（到异块边界最远的像素；同深取最靠近质心、再取左上），
 *   凹形/贴边色块也保证落在块内中心区；
 * - 坐标口径：色块坐标为自然像素序号（取像素左上角），场景坐标 = 序号 × fitScale，
 *   保证「锚点取色块中心色值」的取样像素与落位像素同一。
 */

import type { Annotation, Pt, Rect, RgbColor, Size } from '../types/annotation';
import { rgbToHex, sampleColor, type ImageDataLike } from './color';
import { CARD_H, CARD_W } from './constants';
import { placeCard } from './layout';

export interface SegmentOptions {
  /** 同块容差：单通道差 ≤ tolerance 视为同色（缺省 32） */
  tolerance?: number;
  /** 最小色块面积（像素）：更小的噪点块按碎屑剔除吸收（缺省 64） */
  minArea?: number;
  /** 最小厚度（像素）：最深内距 < minThickness 的细条按碎屑剔除吸收；1 = 关闭（缺省 2） */
  minThickness?: number;
}

export const CLOWN_DEFAULTS = { tolerance: 32, minArea: 64, minThickness: 2 } as const;

export interface ClownRegion {
  /** 色块主色（洪水填充核心像素均色；平色块即该色） */
  color: RgbColor;
  /** 大写 #RRGGBB = rgbToHex(color) */
  hex: string;
  /** 锚点（自然像素序号） */
  anchor: Pt;
  /** 面积（像素数；碎屑吸收后，全部色块面积之和 = 图像像素数） */
  area: number;
  /** 外接矩形（自然像素序号） */
  bounds: Rect;
}

/** 4 邻域偏移（左、右、上、下——碎屑吸收的同距取先序邻域） */
const DX = [-1, 1, 0, 0];
const DY = [0, 0, -1, 1];

/**
 * 到异块边界的最深内距（4 连通 BFS）：
 * 贴异块/贴图边的像素 = 1，向内逐层 +1。用于锚点落位与细边条剔除。
 */
function depthToBoundary(labels: Int32Array, w: number, h: number): Int32Array {
  const n = w * h;
  const depth = new Int32Array(n);
  const queue = new Int32Array(n);
  let qh = 0;
  let qt = 0;
  for (let p = 0; p < n; p++) {
    const lbl = labels[p];
    if (lbl < 0) continue;
    const x = p % w;
    const y = (p / w) | 0;
    const edge =
      x === 0 ||
      y === 0 ||
      x === w - 1 ||
      y === h - 1 ||
      labels[p - 1] !== lbl ||
      labels[p + 1] !== lbl ||
      labels[p - w] !== lbl ||
      labels[p + w] !== lbl;
    if (edge) {
      depth[p] = 1;
      queue[qt++] = p;
    }
  }
  while (qh < qt) {
    const p = queue[qh++];
    const lbl = labels[p];
    const d = depth[p] + 1;
    const x = p % w;
    const y = (p / w) | 0;
    for (let k = 0; k < 4; k++) {
      const nx = x + DX[k];
      const ny = y + DY[k];
      if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
      const q = ny * w + nx;
      if (labels[q] === lbl && depth[q] === 0) {
        depth[q] = d;
        queue[qt++] = q;
      }
    }
  }
  return depth;
}

/**
 * 碎屑吸收：未归属像素按「就近并入保留块」补全（前沿同距取颜色更接近的邻块，
 * 之后按 BFS 外扩），使分割结果成为图像的完整划分。labels 原地改写。
 */
function absorb(labels: Int32Array, img: ImageDataLike, w: number, h: number): void {
  const n = w * h;
  const queue = new Int32Array(n);
  let qh = 0;
  let qt = 0;
  const colorDist2 = (p: number, q: number): number => {
    const i = p * 4;
    const j = q * 4;
    const dr = img.data[i] - img.data[j];
    const dg = img.data[i + 1] - img.data[j + 1];
    const db = img.data[i + 2] - img.data[j + 2];
    return dr * dr + dg * dg + db * db;
  };
  // 前沿种子：贴保留块的未归属像素，取颜色最接近的邻块（同距取先序邻域）
  for (let p = 0; p < n; p++) {
    if (labels[p] >= 0) continue;
    const x = p % w;
    const y = (p / w) | 0;
    let best = -1;
    let bestD = Infinity;
    for (let k = 0; k < 4; k++) {
      const nx = x + DX[k];
      const ny = y + DY[k];
      if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
      const q = ny * w + nx;
      if (labels[q] < 0) continue;
      const d = colorDist2(p, q);
      if (d < bestD) {
        bestD = d;
        best = labels[q];
      }
    }
    if (best >= 0) {
      labels[p] = best;
      queue[qt++] = p;
    }
  }
  // BFS 外扩补全剩余未归属像素
  while (qh < qt) {
    const p = queue[qh++];
    const lbl = labels[p];
    const x = p % w;
    const y = (p / w) | 0;
    for (let k = 0; k < 4; k++) {
      const nx = x + DX[k];
      const ny = y + DY[k];
      if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
      const q = ny * w + nx;
      if (labels[q] < 0) {
        labels[q] = lbl;
        queue[qt++] = q;
      }
    }
  }
}

/**
 * 色块分割：CLOWN 图 → 色块列表。
 * 输出确定性排序：锚点自上而下、从左到右（编号即阅读顺序）。
 * 识别不到有效色块（全部按碎屑剔除）时返回空数组。
 */
export function segmentClown(img: ImageDataLike, opts: SegmentOptions = {}): ClownRegion[] {
  const tolerance = opts.tolerance ?? CLOWN_DEFAULTS.tolerance;
  const minArea = Math.max(1, opts.minArea ?? CLOWN_DEFAULTS.minArea);
  const minThickness = Math.max(1, opts.minThickness ?? CLOWN_DEFAULTS.minThickness);
  const w = img.width;
  const h = img.height;
  const n = w * h;
  const labels = new Int32Array(n).fill(-1);
  const stack = new Int32Array(n);
  const rawAreas: number[] = [];

  // Pass 1 洪水填充（4 连通；单通道差 ≤ tolerance 并入本块）
  for (let start = 0; start < n; start++) {
    if (labels[start] >= 0) continue;
    const i0 = start * 4;
    const sr = img.data[i0];
    const sg = img.data[i0 + 1];
    const sb = img.data[i0 + 2];
    const id = rawAreas.length;
    labels[start] = id;
    let sp = 0;
    stack[sp++] = start;
    let area = 0;
    const push = (q: number) => {
      if (labels[q] >= 0) return;
      const j = q * 4;
      if (
        Math.abs(img.data[j] - sr) > tolerance ||
        Math.abs(img.data[j + 1] - sg) > tolerance ||
        Math.abs(img.data[j + 2] - sb) > tolerance
      ) {
        return;
      }
      labels[q] = id;
      stack[sp++] = q;
    };
    while (sp > 0) {
      const p = stack[--sp];
      area++;
      const x = p % w;
      const y = (p / w) | 0;
      if (x > 0) push(p - 1);
      if (x < w - 1) push(p + 1);
      if (y > 0) push(p - w);
      if (y < h - 1) push(p + w);
    }
    rawAreas.push(area);
  }

  // 剔除噪点块/细边条（按原始块判定最深内距），保留块构成图像的完整划分
  const depth0 = depthToBoundary(labels, w, h);
  const rawMax = new Int32Array(rawAreas.length);
  for (let p = 0; p < n; p++) {
    const lbl = labels[p];
    if (lbl >= 0 && depth0[p] > rawMax[lbl]) rawMax[lbl] = depth0[p];
  }
  const kept = new Int32Array(rawAreas.length).fill(-1);
  let keepCount = 0;
  for (let id = 0; id < rawAreas.length; id++) {
    if (rawAreas[id] >= minArea && rawMax[id] >= minThickness) kept[id] = keepCount++;
  }
  if (keepCount === 0) return [];
  // 色块主色取洪水填充核心像素均色（碎屑吸收不参与均色，抗污染）
  const coreN = new Float64Array(keepCount);
  const coreR = new Float64Array(keepCount);
  const coreG = new Float64Array(keepCount);
  const coreB = new Float64Array(keepCount);
  for (let p = 0; p < n; p++) {
    const lbl = labels[p];
    if (lbl < 0) continue;
    const id = kept[lbl];
    const i = p * 4;
    coreN[id] += 1;
    coreR[id] += img.data[i];
    coreG[id] += img.data[i + 1];
    coreB[id] += img.data[i + 2];
    labels[p] = id;
  }
  absorb(labels, img, w, h);

  // 最终统计（碎屑并入后：面积/质心/外接矩形按最终归属，主色按核心像素）
  const area = new Float64Array(keepCount);
  const sumX = new Float64Array(keepCount);
  const sumY = new Float64Array(keepCount);
  const minX = new Int32Array(keepCount).fill(w);
  const minY = new Int32Array(keepCount).fill(h);
  const maxX = new Int32Array(keepCount).fill(-1);
  const maxY = new Int32Array(keepCount).fill(-1);
  for (let p = 0; p < n; p++) {
    const lbl = labels[p];
    if (lbl < 0) continue;
    const x = p % w;
    const y = (p / w) | 0;
    area[lbl] += 1;
    sumX[lbl] += x;
    sumY[lbl] += y;
    if (x < minX[lbl]) minX[lbl] = x;
    if (x > maxX[lbl]) maxX[lbl] = x;
    if (y < minY[lbl]) minY[lbl] = y;
    if (y > maxY[lbl]) maxY[lbl] = y;
  }

  // 锚点 = 最深内点（同深取最靠近质心，再取左上）
  const depth = depthToBoundary(labels, w, h);
  const bestD = new Int32Array(keepCount);
  const bestDist = new Float64Array(keepCount).fill(Infinity);
  const bestP = new Int32Array(keepCount).fill(-1);
  for (let p = 0; p < n; p++) {
    const lbl = labels[p];
    if (lbl < 0) continue;
    const x = p % w;
    const y = (p / w) | 0;
    const d = depth[p];
    const dx = x - sumX[lbl] / area[lbl];
    const dy = y - sumY[lbl] / area[lbl];
    const dist = dx * dx + dy * dy;
    const bp = bestP[lbl];
    if (
      bp < 0 ||
      d > bestD[lbl] ||
      (d === bestD[lbl] && (dist < bestDist[lbl] || (dist === bestDist[lbl] && p < bp)))
    ) {
      bestD[lbl] = d;
      bestDist[lbl] = dist;
      bestP[lbl] = p;
    }
  }

  const regions: ClownRegion[] = [];
  for (let id = 0; id < keepCount; id++) {
    const p = bestP[id];
    const color: RgbColor = {
      r: Math.round(coreR[id] / coreN[id]),
      g: Math.round(coreG[id] / coreN[id]),
      b: Math.round(coreB[id] / coreN[id]),
    };
    regions.push({
      color,
      hex: rgbToHex(color),
      anchor: { x: p % w, y: (p / w) | 0 },
      area: area[id],
      bounds: {
        x: minX[id],
        y: minY[id],
        w: maxX[id] - minX[id] + 1,
        h: maxY[id] - minY[id] + 1,
      },
    });
  }
  // 阅读顺序编号：锚点自上而下、从左到右（面积大者优先，保证确定性）
  regions.sort(
    (a, b) => a.anchor.y - b.anchor.y || a.anchor.x - b.anchor.x || b.area - a.area,
  );
  return regions;
}

/** 卡片落位策略：输入全部新标注，返回 id → 卡片左上角（每项必有条目） */
export type CardPlacer = (
  items: Array<{ id: string; index: number; anchor: Pt }>,
  bounds: Size,
) => Map<string, Pt>;

export interface BuildOptions {
  /** 场景坐标 = 自然像素序号 × fitScale */
  fitScale: number;
  /** 产品图原点偏移（ZWORK-34：扩画布后产品图矩形 x/y，缺省 {0,0} 旧口径恒等） */
  origin?: Pt;
  /** 卡片落位边界（场景尺寸） */
  bounds: Size;
  /** 起始编号（缺省 1） */
  nextIndex?: number;
  /** id 生成器（缺省 crypto.randomUUID） */
  makeId?: () => string;
  /** 卡片落位策略（缺省 placeCard 级联避让，与手动打点一致） */
  place?: CardPlacer;
}

/**
 * 色块 → 标注（Phase 2 D 自动建标）：
 * 每色块一锚点＋标注卡；锚点取色块中心色值（与打点取色同为 3×3 均色）；
 * 锚点默认锁定（anchorLocked），可解锁后拖动微调。
 */
export function buildClownAnnotations(
  img: ImageDataLike,
  regions: ClownRegion[],
  opts: BuildOptions,
): Annotation[] {
  const { fitScale, bounds } = opts;
  const origin = opts.origin ?? { x: 0, y: 0 };
  const nextIndex = opts.nextIndex ?? 1;
  const makeId = opts.makeId ?? (() => crypto.randomUUID());

  const base = regions.map((r, i) => {
    const c = sampleColor(img, r.anchor.x, r.anchor.y);
    return {
      id: makeId(),
      index: nextIndex + i,
      anchor: { x: origin.x + r.anchor.x * fitScale, y: origin.y + r.anchor.y * fitScale },
      color: { hex: rgbToHex(c), ...c },
      material: '',
      process: '',
      note: '',
      collapsed: false,
      anchorLocked: true,
    };
  });

  const items = base.map((a) => ({ id: a.id, index: a.index, anchor: a.anchor }));
  const positions: Map<string, Pt> = new Map();
  if (opts.place) {
    for (const [id, pos] of opts.place(items, bounds)) positions.set(id, pos);
  } else {
    const occupied: Rect[] = [];
    for (const it of items) {
      const pos = placeCard(it.anchor, { w: CARD_W, h: CARD_H }, bounds, occupied);
      occupied.push(pos);
      positions.set(it.id, pos);
    }
  }
  return base.map((a) => ({
    ...a,
    cardPos: positions.get(a.id) ?? { x: a.anchor.x, y: a.anchor.y },
  }));
}
