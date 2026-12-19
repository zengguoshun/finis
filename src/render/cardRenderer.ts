import type { Annotation, Rect } from '../types/annotation';
import { leaderAttachPoint } from '../core/geometry';
import {
  CARD_BADGE_D,
  CARD_BODY_PAD,
  CARD_HEAD_H,
  CARD_H,
  CARD_R,
  CARD_ROW_GAP,
  CARD_ROW_H,
  CARD_W,
  COLOR,
  FONT_MONO,
  FONT_STACK,
} from '../core/constants';

/** 字段布局常量（drawCard 一一对应，SVG 镜像渲染（svgRenderer.ts）共用；ZWORK-36 参考图版式） */
export const FIELD_PREFIX_W = 26;
export const FIELD_H = 30;
/** 卡面水平内边距（参考图留白节奏） */
export const CARD_PAD_X = 20;
/** 右上角色点 ⌀16px（C 行当前色，参考图同款） */
export const DOT_D = 16;
/** C 行色名段占位（拍板 D1-A：待 Phase 2 E 荐色回填 colorCode/colorName） */
export const CNAME_PLACEHOLDER = '未命名色';
/** 标题部件名占位（ZWORK-36 标题式部件名：「编号 · 部件名称」缺省落此占位） */
export const PNAME_PLACEHOLDER = '未命名部件';
/** 标题字号（加粗「编号 · 部件名称」；参考图比例 ≈ 卡宽 0.063） */
export const CARD_TITLE_SIZE = 20;
/** 字段行字号（字母前缀加粗同号；参考图比例 ≈ 卡宽 0.048） */
export const CARD_ROW_SIZE = 15;
/** C 行 #HEX 数值段（mono） */
export const CARD_HEX_SIZE = 14;

/** C 行色名段：荐色回填的「色号 · 色名」，无则占位 */
export function colorLabelText(a: Annotation): string {
  const segs = [a.colorCode, a.colorName].filter((s): s is string => !!s);
  return segs.length ? segs.join(' · ') : CNAME_PLACEHOLDER;
}

/** 标题编号段（参考图「P07 · 透气穹网」）：P + 两位序号 */
export function cardTitleLabel(a: Annotation): string {
  return `P${String(a.index).padStart(2, '0')}`;
}

/** 编号圆徽中心（8 行映射 #3 · ZWORK-26）：压卡片朝锚点侧边缘、垂直居中，为引线起点；
 *  与引线端点同心（唯一口径 leaderAttachPoint，排版后 / 拖卡后保持） */
export function badgeCenter(a: Annotation): { x: number; y: number } {
  return leaderAttachPoint(a.anchor, cardRect(a));
}

export function cardRect(a: Annotation): Rect {
  return { x: a.cardPos.x, y: a.cardPos.y, w: CARD_W, h: CARD_H };
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 0 && ctx.measureText(t + '…').width > maxWidth) {
    t = t.slice(0, -1);
  }
  return t + '…';
}

/** 字段行字母前缀（C / M / F / N）：加粗深绿黑，保持家族特征（ZWORK-36 参考图去冒号） */
function drawRowLetter(ctx: CanvasRenderingContext2D, x: number, y: number, letter: string): void {
  ctx.fillStyle = COLOR.limeInk;
  ctx.font = `700 ${CARD_ROW_SIZE}px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(letter, x, y + 0.5);
}

/** 右上角色点（参考图同款）：⌀16px = C 行当前色，1px 淡描边防融色 */
function drawColorDot(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  hex: string,
): void {
  ctx.fillStyle = hex;
  ctx.beginPath();
  ctx.arc(cx, cy, DOT_D / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.08)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** 边缘编号圆徽（8 行映射 #3）：荧光绿底＋深绿黑字＋白环光晕，引线起点 */
function drawEdgeBadge(ctx: CanvasRenderingContext2D, a: Annotation): void {
  const c = badgeCenter(a);
  const r = CARD_BADGE_D / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(16,24,40,.12)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = COLOR.white;
  ctx.beginPath();
  ctx.arc(c.x, c.y, r + 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = COLOR.accent;
  ctx.beginPath();
  ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = COLOR.limeInk;
  ctx.font = `700 13px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(a.index), c.x, c.y + 0.5);
  ctx.textAlign = 'left';
}

/**
 * 标注卡（ZWORK-36 参考图版式；编辑态由 HTML 覆盖层承担，canvas 版用于导出与只读展示）：
 * 标题行加粗「P07 · 部件名称」＋右上角色点 → C/M/F/N 四行纯文本（字母加粗、无输入框痕迹）；
 * 卡面圆角（token --r-card）/ 细描边 / 留白节奏对齐参考图；圆徽压右缘、斜角引线保持现状。
 */
export function drawCard(
  ctx: CanvasRenderingContext2D,
  a: Annotation,
  opts: { active: boolean },
): void {
  const { x, y } = a.cardPos;

  // 卡片主体（白底、圆角 CARD_R、细线框、柔阴影）
  ctx.save();
  ctx.shadowColor = 'rgba(16,24,40,.12)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = COLOR.white;
  roundRect(ctx, x, y, CARD_W, CARD_H, CARD_R);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = COLOR.line;
  ctx.lineWidth = 1;
  roundRect(ctx, x + 0.5, y + 0.5, CARD_W - 1, CARD_H - 1, CARD_R);
  ctx.stroke();

  const titleY = y + CARD_HEAD_H / 2;

  // 标题行：加粗「P07 · 透气穹网」（部件名称缺省落占位灰）
  const titleX = x + CARD_PAD_X;
  const numSeg = `${cardTitleLabel(a)} ·`;
  ctx.font = `700 ${CARD_TITLE_SIZE}px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = COLOR.ink1;
  const numW = ctx.measureText(numSeg).width;
  const nameAvail = CARD_W - CARD_PAD_X * 2 - numW - 8 - DOT_D - 12;
  const nameText = fitText(ctx, a.partName || PNAME_PLACEHOLDER, nameAvail);
  ctx.fillText(numSeg, titleX, titleY + 0.5);
  ctx.fillStyle = a.partName ? COLOR.ink1 : COLOR.ink3;
  ctx.fillText(nameText, titleX + numW + 8, titleY + 0.5);

  // 右上角色点（C 行当前色，参考图同款）
  drawColorDot(ctx, x + CARD_W - CARD_PAD_X - DOT_D / 2, titleY, a.color.hex);

  // C / M / F / N 四行纯文本（ZWORK-36：非编辑态无输入框描边痕迹）
  const bodyTop = y + CARD_HEAD_H + CARD_BODY_PAD;
  const letterX = x + CARD_PAD_X;
  const contentX = letterX + FIELD_PREFIX_W;
  const contentW = x + CARD_W - CARD_PAD_X - contentX;
  const rowY = (i: number) => bodyTop + i * (CARD_ROW_H + CARD_ROW_GAP) + FIELD_H / 2;

  // C 行：色名 ＋ #HEX 同排（色名段含荐色色号，HEX 走 mono 数值段）
  drawRowLetter(ctx, letterX, rowY(0), 'C');
  const nameSeg = colorLabelText(a);
  const isPlaceholder = nameSeg === CNAME_PLACEHOLDER;
  const hexFont = `500 ${CARD_HEX_SIZE}px ${FONT_MONO}`;
  ctx.font = hexFont;
  const hexW = ctx.measureText(a.color.hex).width;
  const rowFont = `400 ${CARD_ROW_SIZE}px ${FONT_STACK}`;
  ctx.font = rowFont;
  const cnameText = fitText(ctx, nameSeg, contentW - hexW - 8);
  const cnameW = ctx.measureText(cnameText).width;
  ctx.fillStyle = isPlaceholder ? COLOR.ink3 : COLOR.ink1;
  ctx.textBaseline = 'middle';
  ctx.fillText(cnameText, contentX, rowY(0) + 0.5);
  ctx.fillStyle = COLOR.ink1;
  ctx.font = hexFont;
  ctx.fillText(a.color.hex, contentX + cnameW + 8, rowY(0) + 0.5);

  // M / F / N 行
  const rows: Array<[string, string, string]> = [
    ['M', a.material, '点击输入材料成型'],
    ['F', a.process, '点击输入表面处理'],
    ['N', a.note, '※控制色差 ΔE≤3.0'],
  ];
  rows.forEach(([letter, value, ph], i) => {
    drawRowLetter(ctx, letterX, rowY(i + 1), letter);
    ctx.font = rowFont;
    ctx.fillStyle = value ? COLOR.ink1 : COLOR.ink3;
    ctx.textBaseline = 'middle';
    ctx.fillText(fitText(ctx, value || ph, contentW), contentX, rowY(i + 1) + 0.5);
  });

  // 选中描边（白色垫底 + 2px 强调色，浅色底可读）
  if (opts.active) {
    ctx.strokeStyle = COLOR.white;
    ctx.lineWidth = 3;
    roundRect(ctx, x - 1, y - 1, CARD_W + 2, CARD_H + 2, CARD_R + 1);
    ctx.stroke();
    ctx.strokeStyle = COLOR.accent;
    ctx.lineWidth = 2;
    roundRect(ctx, x - 1, y - 1, CARD_W + 2, CARD_H + 2, CARD_R + 1);
    ctx.stroke();
  }

  drawEdgeBadge(ctx, a);
}
