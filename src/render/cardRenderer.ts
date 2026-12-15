import type { Annotation, Rect } from '../types/annotation';
import { leaderAttachPoint } from '../core/geometry';
import {
  CARD_BADGE_D,
  CARD_BADGE_SIZE,
  CARD_BODY_PAD,
  CARD_FOOT_H,
  CARD_HEAD_H,
  CARD_H,
  CARD_ROW_GAP,
  CARD_ROW_H,
  CARD_W,
  COLOR,
  FONT_MONO,
  FONT_STACK,
} from '../core/constants';

/** 字段布局常量与 drawCard 一一对应，SVG 镜像渲染（svgRenderer.ts）共用（ZWORK-16 卡片 2.0 映射） */
export const FIELD_PREFIX_W = 24;
export const FIELD_H = 32;
export const HEX_W = 86;
/** 右上角色点 ⌀12px（8 行映射 #2） */
export const DOT_D = 12;
/** C 行色名段占位（拍板 D1-A：待 Phase 2 E 荐色回填 colorCode/colorName） */
export const CNAME_PLACEHOLDER = '未命名色';

/** C 行色名段：荐色回填的「色号 · 色名」，无则占位 */
export function colorLabelText(a: Annotation): string {
  const segs = [a.colorCode, a.colorName].filter((s): s is string => !!s);
  return segs.length ? segs.join(' · ') : CNAME_PLACEHOLDER;
}

/** 编号圆徽中心（8 行映射 #3 · ZWORK-26）：压卡片朝锚点侧边缘、垂直居中，为引线起点；
 *  与引线端点同心（唯一口径 leaderAttachPoint，排版后 / 拖卡后保持） */
export function badgeCenter(a: Annotation): { x: number; y: number } {
  return leaderAttachPoint(a.anchor, cardRect(a));
}

export function cardRect(a: Annotation): Rect {
  return { x: a.cardPos.x, y: a.cardPos.y, w: CARD_W, h: CARD_H };
}

export function collapsedBadgeRect(a: Annotation): Rect {
  return {
    x: a.anchor.x - CARD_BADGE_SIZE / 2,
    y: a.anchor.y - CARD_BADGE_SIZE / 2,
    w: CARD_BADGE_SIZE,
    h: CARD_BADGE_SIZE,
  };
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

/** 字段行前缀（C: / M: / F: / N:）：粗体深绿黑（8 行映射 #4–#7） */
function drawPrefix(ctx: CanvasRenderingContext2D, x: number, y: number, letter: string): void {
  ctx.fillStyle = COLOR.limeInk;
  ctx.font = `600 13px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${letter}:`, x, y + 0.5);
}

/** 右上角色点（8 行映射 #2）：⌀12px＝部件颜色，1px 淡描边防融色 */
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

/** 视图标记胶囊（Phase 4 B）：头部 #n 右侧「P1 / P2 …」，与汇总表「视图」列同值 */
function drawViewTag(ctx: CanvasRenderingContext2D, x: number, cy: number, label: string): void {
  ctx.font = `500 10px ${FONT_MONO}`;
  const w = ctx.measureText(label).width + 10;
  const h = 16;
  ctx.fillStyle = COLOR.accentWeak;
  roundRect(ctx, x, cy - h / 2, w, h, 4);
  ctx.fill();
  ctx.strokeStyle = COLOR.line;
  ctx.lineWidth = 1;
  roundRect(ctx, x + 0.5, cy - h / 2 + 0.5, w - 1, h - 1, 4);
  ctx.stroke();
  ctx.fillStyle = COLOR.limeInk;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 5, cy + 0.5);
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

/** 标注卡（编辑/预览态由 HTML 覆盖层承担；canvas 版用于导出与只读展示） */
export function drawCard(
  ctx: CanvasRenderingContext2D,
  a: Annotation,
  opts: { active: boolean },
): void {
  const { x, y } = a.cardPos;

  // 卡片主体（白底、圆角 8、细线框、柔阴影，8 行映射 #1）
  ctx.save();
  ctx.shadowColor = 'rgba(16,24,40,.12)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = COLOR.white;
  roundRect(ctx, x, y, CARD_W, CARD_H, 8);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = COLOR.line;
  ctx.lineWidth = 1;
  roundRect(ctx, x + 0.5, y + 0.5, CARD_W - 1, CARD_H - 1, 8);
  ctx.stroke();

  // 头/脚分隔线
  ctx.strokeStyle = COLOR.line;
  ctx.beginPath();
  ctx.moveTo(x, y + CARD_HEAD_H + 0.5);
  ctx.lineTo(x + CARD_W, y + CARD_HEAD_H + 0.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, y + CARD_H - CARD_FOOT_H + 0.5);
  ctx.lineTo(x + CARD_W, y + CARD_H - CARD_FOOT_H + 0.5);
  ctx.stroke();

  // 头部拖拽条：左 #n ＋ 视图标（mono 11px），右 [×] [色点]
  ctx.fillStyle = COLOR.ink3;
  ctx.font = `400 11px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`#${a.index}`, x + 12, y + CARD_HEAD_H / 2 + 0.5);
  // 视图属性（Phase 4 B）：所属视图标记
  ctx.font = `400 11px ${FONT_MONO}`;
  const numW = ctx.measureText(`#${a.index}`).width;
  drawViewTag(ctx, x + 12 + numW + 6, y + CARD_HEAD_H / 2, a.view ?? 'P1');
  const dotX = x + CARD_W - 12 - DOT_D / 2;
  const dotY = y + CARD_HEAD_H / 2;
  drawColorDot(ctx, dotX, dotY, a.color.hex);
  ctx.fillStyle = COLOR.ink3;
  ctx.font = `400 14px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.fillText('×', dotX - DOT_D / 2 - 13, dotY + 0.5);
  ctx.textAlign = 'left';

  // 字段五行（部件名称 P ＋ C/M/F/N，ZWORK-34 ① 部件名称行）
  const bodyTop = y + CARD_HEAD_H + CARD_BODY_PAD;
  const prefixX = x + 12;
  const contentX = x + 12 + FIELD_PREFIX_W;
  const contentW = CARD_W - 12 - 12 - FIELD_PREFIX_W;
  const rowY = (i: number) => bodyTop + i * (CARD_ROW_H + CARD_ROW_GAP) + FIELD_H / 2;

  // P 行：部件名称（ZWORK-34 ①，前缀 P: 见拍板 C2 推荐值）
  drawPrefix(ctx, prefixX, rowY(0), 'P');
  ctx.font = `400 12px ${FONT_STACK}`;
  ctx.fillStyle = a.partName ? COLOR.ink1 : COLOR.ink3;
  ctx.textBaseline = 'middle';
  ctx.fillText(
    fitText(ctx, a.partName || '点击输入部件名称', contentW),
    contentX,
    rowY(0) + 0.5,
  );

  // C 行：[色名段] · sRGB HEX [值]（8 行映射 #4）
  drawPrefix(ctx, prefixX, rowY(1), 'C');
  const nameSeg = colorLabelText(a);
  const isPlaceholder = nameSeg === CNAME_PLACEHOLDER;
  const sep = ' · sRGB HEX ';
  ctx.font = `400 11px ${FONT_MONO}`;
  const sepW = ctx.measureText(sep).width;
  ctx.font = `500 12px ${FONT_MONO}`;
  const hexW = ctx.measureText(a.color.hex).width;
  ctx.font = `400 12px ${FONT_STACK}`;
  const nameText = fitText(ctx, nameSeg, contentW - sepW - hexW);
  const nameW = ctx.measureText(nameText).width;
  ctx.fillStyle = isPlaceholder ? COLOR.ink3 : COLOR.ink1;
  ctx.textBaseline = 'middle';
  ctx.fillText(nameText, contentX, rowY(1) + 0.5);
  ctx.fillStyle = COLOR.ink2;
  ctx.font = `400 11px ${FONT_MONO}`;
  ctx.fillText(sep, contentX + nameW, rowY(1) + 0.5);
  ctx.fillStyle = COLOR.ink1;
  ctx.font = `500 12px ${FONT_MONO}`;
  ctx.fillText(a.color.hex, contentX + nameW + sepW, rowY(1) + 0.5);

  // M / F / N 行（8 行映射 #5–#7）
  const rows: Array<[string, string, string]> = [
    ['M', a.material, '点击输入材料成型'],
    ['F', a.process, '点击输入表面处理'],
    ['N', a.note, '如 控制色差 ΔE≤1.0'],
  ];
  rows.forEach(([letter, value, ph], i) => {
    drawPrefix(ctx, prefixX, rowY(i + 2), letter);
    ctx.font = `400 12px ${FONT_STACK}`;
    ctx.fillStyle = value ? COLOR.ink1 : COLOR.ink3;
    ctx.textBaseline = 'middle';
    ctx.fillText(fitText(ctx, value || ph, contentW), contentX, rowY(i + 2) + 0.5);
  });

  // 脚部按钮
  const footY = y + CARD_H - CARD_FOOT_H;
  ctx.font = `400 12px ${FONT_STACK}`;
  const doneW = 72;
  const doneX = x + CARD_W - 12 - doneW;
  ctx.fillStyle = COLOR.primary;
  roundRect(ctx, doneX, footY + (CARD_FOOT_H - 32) / 2, doneW, 32, 4);
  ctx.fill();
  ctx.fillStyle = COLOR.white;
  ctx.textAlign = 'center';
  ctx.fillText('完成', doneX + doneW / 2, footY + CARD_FOOT_H / 2 + 0.5);
  const delW = 56;
  const delX = doneX - 8 - delW;
  ctx.fillStyle = COLOR.ink2;
  ctx.fillText('删除', delX + delW / 2, footY + CARD_FOOT_H / 2 + 0.5);
  ctx.textAlign = 'left';

  // 选中描边（白色垫底 + 2px 强调色，浅色底可读）
  if (opts.active) {
    ctx.strokeStyle = COLOR.white;
    ctx.lineWidth = 3;
    roundRect(ctx, x - 1, y - 1, CARD_W + 2, CARD_H + 2, 9);
    ctx.stroke();
    ctx.strokeStyle = COLOR.accent;
    ctx.lineWidth = 2;
    roundRect(ctx, x - 1, y - 1, CARD_W + 2, CARD_H + 2, 9);
    ctx.stroke();
  }

  drawEdgeBadge(ctx, a);
}

/** 收起态：28px 圆形编号徽标（锚点处，规格不变） */
export function drawCollapsedBadge(
  ctx: CanvasRenderingContext2D,
  a: Annotation,
  opts: { active: boolean },
): void {
  const r = CARD_BADGE_SIZE / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(16,24,40,.12)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = COLOR.accent;
  ctx.beginPath();
  ctx.arc(a.anchor.x, a.anchor.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = COLOR.white;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(a.anchor.x, a.anchor.y, r - 1, 0, Math.PI * 2);
  ctx.stroke();
  if (opts.active) {
    ctx.strokeStyle = COLOR.limeInk;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(a.anchor.x, a.anchor.y, r + 1.5, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = COLOR.limeInk;
  ctx.font = `700 12px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(a.index), a.anchor.x, a.anchor.y + 0.5);
  ctx.textAlign = 'left';
}
