import type { Annotation, ExportInclude, LayoutMode, Scene } from '../types/annotation';
import {
  ANCHOR_DOT_R,
  ANCHOR_HOVER_R,
  ANCHOR_R,
  ANCHOR_STROKE_W,
  COLOR,
  LEADER_DOT_R,
  LEADER_W,
  LEADER_W_ACTIVE,
} from '../core/constants';
import { buildAlignedLeader } from '../core/autoLayout';
import { buildLeader, imageRectOf } from '../core/geometry';
import type { PageFrame } from '../core/layoutCanvas';
import { cardRect, drawCard } from './cardRenderer';

export interface RenderOpts {
  /** 输出倍率：屏幕 = devicePixelRatio × 视图缩放；导出 = 倍率（自适应）或 DPI/72（固定版式） */
  scale: number;
  include: ExportInclude;
  activeId?: string | null;
  /** 屏幕 hover 高亮（可选扩展） */
  hoverId?: string | null;
  mode: 'screen' | 'export';
  /** 版式画布（Phase 4 D）：固定版式时铺纸白页底、内容按 (k,o) contain 适配；缺省 = 自适应（旧口径，不加页底） */
  frame?: PageFrame | null;
}

function drawLeader(
  ctx: CanvasRenderingContext2D,
  a: Annotation,
  active: boolean,
  layoutMode?: LayoutMode,
): void {
  const card = cardRect(a);
  // 一键整理后引线走正交对齐折线（Phase 2 C「引线水平对齐」）；自由落位走拍板②折线
  const points = layoutMode
    ? buildAlignedLeader(a.anchor, card)
    : buildLeader(a.anchor, card).points;
  // 视觉规范 2.0：1px 近黑；选中 2.5px 强调色（白色垫底保浅色底可读）
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const draw = (color: string, width: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.stroke();
  };
  if (active) draw(COLOR.white, LEADER_W_ACTIVE + 1.5);
  draw(active ? COLOR.accent : COLOR.leader, active ? LEADER_W_ACTIVE : LEADER_W);
  // 端点圆点（锚点端）
  ctx.fillStyle = active ? COLOR.accent : COLOR.leader;
  ctx.beginPath();
  ctx.arc(points[0].x, points[0].y, LEADER_DOT_R, 0, Math.PI * 2);
  ctx.fill();
}

/** 锁标（Phase 2 D）：白色锁体＋深色描边，任意底图可读；cx/cy = 锁标中心 */
function drawLockGlyph(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  const w = 9;
  const h = 7;
  const x = cx - w / 2;
  const y = cy - h / 2 + 1.5;
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = COLOR.ink1;
  ctx.beginPath();
  ctx.arc(cx, y, 2.6, Math.PI, 0); // 锁梁
  ctx.stroke();
  ctx.fillStyle = COLOR.white;
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.fill();
  ctx.stroke();
}

/** 锚点外环颜色（ZWORK-36 双环圆点）：外环按该标注 C 行颜色描边；未取色时中性灰环 */
export function anchorRingColor(a: Annotation): string {
  return /^#[0-9A-Fa-f]{6}$/.test(a.color.hex) ? a.color.hex : '#9AA1AC';
}

function drawAnchor(
  ctx: CanvasRenderingContext2D,
  a: Annotation,
  active: boolean,
  hover: boolean,
): void {
  const { x, y } = a.anchor;
  if (hover && !active) {
    ctx.strokeStyle = 'rgba(198,242,78,.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, ANCHOR_HOVER_R, 0, Math.PI * 2);
    ctx.stroke();
  }
  // ZWORK-36 双环圆点（参考图同款）：白底圆盘＋外环（C 行颜色描边）＋实心内点
  ctx.fillStyle = COLOR.white;
  ctx.beginPath();
  ctx.arc(x, y, ANCHOR_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = anchorRingColor(a);
  ctx.lineWidth = active ? 2.5 : ANCHOR_STROKE_W;
  ctx.stroke();
  ctx.fillStyle = COLOR.limeInk;
  ctx.beginPath();
  ctx.arc(x, y, ANCHOR_DOT_R, 0, Math.PI * 2);
  ctx.fill();

  // 选中态：外侧强调色光圈（C 行颜色描边口径不变）
  if (active && !a.anchorLocked) {
    ctx.strokeStyle = COLOR.accent;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, ANCHOR_R + 4, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 锚点锁定态（Phase 2 D）：外圈细环 + 小锁标（画布与导出同源）
  if (a.anchorLocked) {
    ctx.strokeStyle = COLOR.white;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, ANCHOR_R + 4, 0, Math.PI * 2);
    ctx.stroke();
    drawLockGlyph(ctx, x + ANCHOR_R + 5, y - ANCHOR_R - 5);
  }
}

/**
 * 场景绘制（屏幕与导出同源）。
 * 绘制顺序固定：产品图 → 引线 → 卡片 → 锚点。
 * 超出场景边界的内容由 canvas 自然裁剪（拍板②：自适应导出裁剪超出部分）；
 * 固定版式（Phase 4 D）传 frame：先铺版式页纸白底，再把内容 contain 适配进版式页。
 */
export function renderScene(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  opts: RenderOpts,
): void {
  ctx.save();
  ctx.scale(opts.scale, opts.scale);

  const frame = opts.frame;
  if (frame) {
    // 版式页纸白底（画布所见 = 导出成品）；屏幕态加 1 设备像素细线框勾出纸缘
    ctx.fillStyle = COLOR.white;
    ctx.fillRect(0, 0, frame.page.w, frame.page.h);
    if (opts.mode === 'screen') {
      ctx.strokeStyle = 'rgba(26,29,33,0.16)';
      ctx.lineWidth = 1 / opts.scale;
      ctx.strokeRect(0, 0, frame.page.w, frame.page.h);
    }
    ctx.translate(frame.ox, frame.oy);
    ctx.scale(frame.k, frame.k);
  }

  if (opts.include.image && scene.bitmap) {
    // 产品图矩形（ZWORK-34）：工作画布＝导出范围，产品图不再恒等于全幅（缺省全幅，旧口径恒等）
    const img = imageRectOf(scene);
    ctx.drawImage(scene.bitmap, img.x, img.y, img.w, img.h);
  }

  const anns = scene.annotations;

  if (opts.include.leaders) {
    for (const a of anns) {
      drawLeader(ctx, a, a.id === opts.activeId, scene.layoutMode);
    }
  }

  if (opts.include.cards) {
    for (const a of anns) {
      // ZWORK-36 去收起化：卡体常驻展开，恒走 drawCard（收起态徽标渲染随收起态退役）
      drawCard(ctx, a, { active: a.id === opts.activeId });
    }
  }

  for (const a of anns) {
    drawAnchor(ctx, a, a.id === opts.activeId, a.id === opts.hoverId);
  }

  ctx.restore();
}
