import type { Annotation, ExportInclude, LayoutMode } from '../types/annotation';
import {
  ANCHOR_DOT_R,
  ANCHOR_R,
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
  LEADER_DOT_R,
  LEADER_W,
} from '../core/constants';
import { buildAlignedLeader } from '../core/autoLayout';
import { buildLeader, imageRectOf } from '../core/geometry';
import type { PageFrame } from '../core/layoutCanvas';
import type { SceneSize } from '../core/exportBase';
import {
  badgeCenter,
  cardRect,
  collapsedBadgeRect,
  colorLabelText,
  CNAME_PLACEHOLDER,
  DOT_D,
  FIELD_PREFIX_W,
} from './cardRenderer';

/**
 * SVG 矢量场景渲染：与 renderScene（canvas）同源几何、同绘制顺序
 * （产品图 → 引线 → 卡片 → 锚点），文本输出为 <text> 元素（可选中/可编辑）。
 * 视觉取值与 cardRenderer/sceneRenderer 一一对应（所见即所得）；
 * cardRenderer 换肤时本文件须同步（见 ZWORK-16 卡片 2.0 映射）。
 */
export interface SvgScene {
  width: number;
  height: number;
  /** 产品图矩形（ZWORK-34）：缺省 = 全幅（旧口径恒等） */
  imageRect?: { x: number; y: number; w: number; h: number };
  annotations: Annotation[];
  /** 排版模式（引线对齐折线；缺省 = 拍板②折线） */
  layoutMode?: LayoutMode;
}

function num(v: number): string {
  return String(Math.round(v * 100) / 100);
}

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// ===== 文本宽度测量（与 canvas fitText 同口径；node 环境退化为估算） =====

let measureCtx: CanvasRenderingContext2D | null | undefined;

function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (measureCtx !== undefined) return measureCtx;
  if (typeof document === 'undefined') {
    measureCtx = null;
    return null;
  }
  measureCtx = document.createElement('canvas').getContext('2d');
  return measureCtx;
}

function estimateWidth(text: string, fontPx: number): number {
  let w = 0;
  for (const ch of text) {
    w += (ch.codePointAt(0) ?? 0) > 0xff ? fontPx : fontPx * 0.55;
  }
  return w;
}

function measureText(text: string, font: string): number {
  const ctx = getMeasureCtx();
  if (ctx) {
    ctx.font = font;
    return ctx.measureText(text).width;
  }
  const m = /(\d+(?:\.\d+)?)px/.exec(font);
  return estimateWidth(text, m ? Number(m[1]) : 12);
}

/** 与 cardRenderer.fitText 同口径：超宽截断加 … */
function fitText(text: string, maxWidth: number, font: string): string {
  if (measureText(text, font) <= maxWidth) return text;
  let t = text;
  while (t.length > 0 && measureText(t + '…', font) > maxWidth) {
    t = t.slice(0, -1);
  }
  return t + '…';
}

// ===== 元素构造 =====

interface TextOpts {
  x: number;
  y: number;
  size: number;
  fill: string;
  weight?: number;
  mono?: boolean;
  anchor?: 'start' | 'middle';
}

function textEl(content: string, o: TextOpts): string {
  const font = o.mono ? FONT_MONO : FONT_STACK;
  const weight = o.weight ?? 400;
  return (
    `<text x="${num(o.x)}" y="${num(o.y)}" font-family='${font}' font-size="${o.size}" ` +
    `font-weight="${weight}" fill="${o.fill}" text-anchor="${o.anchor ?? 'start'}" ` +
    `dominant-baseline="central">${esc(content)}</text>`
  );
}

function rrect(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  attrs: string,
): string {
  return `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" rx="${r}" ${attrs}/>`;
}

function circleEl(cx: number, cy: number, r: number, attrs: string): string {
  return `<circle cx="${num(cx)}" cy="${num(cy)}" r="${r}" ${attrs}/>`;
}

function leaderEl(a: Annotation, layoutMode?: LayoutMode): string {
  const card = a.collapsed ? collapsedBadgeRect(a) : cardRect(a);
  // 与 sceneRenderer.drawLeader 同源：排版模式走正交对齐折线，自由落位走拍板②折线
  const points =
    !a.collapsed && layoutMode
      ? buildAlignedLeader(a.anchor, card)
      : buildLeader(a.anchor, card).points;
  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${num(p.x)} ${num(p.y)}`).join(' ');
  return (
    `<path d="${d}" fill="none" stroke="${COLOR.leader}" stroke-width="${LEADER_W}" ` +
    `stroke-linecap="round" stroke-linejoin="round"/>` +
    circleEl(points[0].x, points[0].y, LEADER_DOT_R, `fill="${COLOR.leader}"`)
  );
}

/** 锁标（canvas drawLockGlyph 的 SVG 镜像）；cx/cy = 锁标中心 */
function lockGlyphEl(cx: number, cy: number): string {
  const w = 9;
  const h = 7;
  const x = cx - w / 2;
  const y = cy - h / 2 + 1.5;
  return (
    `<path d="M ${num(cx - 2.6)} ${num(y)} A 2.6 2.6 0 0 1 ${num(cx + 2.6)} ${num(y)}" ` +
    `fill="none" stroke="${COLOR.ink1}" stroke-width="1.2"/>` +
    rrect(x, y, w, h, 1.5, `fill="${COLOR.white}" stroke="${COLOR.ink1}" stroke-width="1.2"`)
  );
}

/** 锚点（视觉规范 2.0：同心圆环＋实心点；编号圆徽移至卡片边缘） */
function anchorEl(a: Annotation): string {
  const { x, y } = a.anchor;
  const ring = a.anchorLocked
    ? circleEl(x, y, ANCHOR_R + 4, `fill="none" stroke="${COLOR.white}" stroke-width="1.5"`) +
      lockGlyphEl(x + ANCHOR_R + 5, y - ANCHOR_R - 5)
    : '';
  return (
    circleEl(x, y, ANCHOR_R, `fill="${COLOR.white}"`) +
    circleEl(
      x,
      y,
      ANCHOR_R,
      `fill="none" stroke="${COLOR.limeInk}" stroke-width="1"`,
    ) +
    circleEl(x, y, ANCHOR_DOT_R, `fill="${COLOR.limeInk}"`) +
    ring
  );
}

/** 边缘编号圆徽（canvas drawEdgeBadge 的 SVG 镜像，引线起点） */
function edgeBadgeEl(a: Annotation): string {
  const c = badgeCenter(a);
  const r = CARD_BADGE_D / 2;
  return (
    circleEl(c.x, c.y, r + 2, `fill="${COLOR.white}" filter="url(#badge-shadow)"`) +
    circleEl(c.x, c.y, r, `fill="${COLOR.accent}"`) +
    textEl(String(a.index), {
      x: c.x,
      y: c.y + 0.5,
      size: 13,
      fill: COLOR.limeInk,
      weight: 700,
      anchor: 'middle',
    })
  );
}

/** 标注卡（canvas drawCard 的 SVG 镜像，ZWORK-16 卡片 2.0 映射） */
function cardEl(a: Annotation): string {
  const { x, y } = a.cardPos;
  const parts: string[] = [];

  // 卡片主体（白底、圆角 8、细线框、柔阴影）
  parts.push(
    rrect(x, y, CARD_W, CARD_H, 8, `fill="${COLOR.white}" filter="url(#card-shadow)"`),
  );
  parts.push(
    rrect(x + 0.5, y + 0.5, CARD_W - 1, CARD_H - 1, 8, `fill="none" stroke="${COLOR.line}" stroke-width="1"`),
  );

  // 头/脚分隔线
  parts.push(
    `<line x1="${num(x)}" y1="${num(y + CARD_HEAD_H + 0.5)}" x2="${num(x + CARD_W)}" y2="${num(y + CARD_HEAD_H + 0.5)}" stroke="${COLOR.line}" stroke-width="1"/>`,
  );
  parts.push(
    `<line x1="${num(x)}" y1="${num(y + CARD_H - CARD_FOOT_H + 0.5)}" x2="${num(x + CARD_W)}" y2="${num(y + CARD_H - CARD_FOOT_H + 0.5)}" stroke="${COLOR.line}" stroke-width="1"/>`,
  );

  // 头部拖拽条：左 #n（mono 11px），右 [×] [色点]
  const dotX = x + CARD_W - 12 - DOT_D / 2;
  const dotY = y + CARD_HEAD_H / 2;
  parts.push(
    textEl(`#${a.index}`, {
      x: x + 12,
      y: dotY,
      size: 11,
      fill: COLOR.ink3,
      mono: true,
    }),
  );
  // 视图属性（Phase 4 B）：所属视图标记（与 cardRenderer.drawViewTag 同口径）
  const numW = measureText(`#${a.index}`, `400 11px ${FONT_MONO}`);
  const vLabel = a.view ?? 'P1';
  const vFont = `500 10px ${FONT_MONO}`;
  const vW = measureText(vLabel, vFont) + 10;
  const vX = x + 12 + numW + 6;
  parts.push(
    rrect(vX, dotY - 8, vW, 16, 4, `fill="${COLOR.accentWeak}" stroke="${COLOR.line}" stroke-width="1"`),
  );
  parts.push(
    textEl(vLabel, {
      x: vX + 5,
      y: dotY,
      size: 10,
      fill: COLOR.limeInk,
      weight: 500,
      mono: true,
    }),
  );
  parts.push(
    circleEl(dotX, dotY, DOT_D / 2, `fill="${a.color.hex}" stroke="rgba(0,0,0,.08)" stroke-width="1"`),
  );
  parts.push(
    textEl('×', {
      x: dotX - DOT_D / 2 - 13,
      y: dotY,
      size: 14,
      fill: COLOR.ink3,
      anchor: 'middle',
    }),
  );

  // 字段五行（部件名称 P ＋ C/M/F/N，ZWORK-34 ① 部件名称行，与 cardRenderer.drawCard 镜像）
  const bodyTop = y + CARD_HEAD_H + CARD_BODY_PAD;
  const prefixX = x + 12;
  const contentX = x + 12 + FIELD_PREFIX_W;
  const contentW = CARD_W - 12 - 12 - FIELD_PREFIX_W;
  const rowY = (i: number) => bodyTop + i * (CARD_ROW_H + CARD_ROW_GAP) + 16;

  // P 行：部件名称（前缀 P:，占位「点击输入部件名称」）
  parts.push(
    textEl('P:', { x: prefixX, y: rowY(0), size: 13, fill: COLOR.limeInk, weight: 600 }),
  );
  const partFont = `400 12px ${FONT_STACK}`;
  parts.push(
    textEl(fitText(a.partName || '点击输入部件名称', contentW, partFont), {
      x: contentX,
      y: rowY(0),
      size: 12,
      fill: a.partName ? COLOR.ink1 : COLOR.ink3,
    }),
  );

  // C 行：[色名段] · sRGB HEX [值]
  parts.push(
    textEl('C:', { x: prefixX, y: rowY(1), size: 13, fill: COLOR.limeInk, weight: 600 }),
  );
  const nameSeg = colorLabelText(a);
  const isPlaceholder = nameSeg === CNAME_PLACEHOLDER;
  const sep = ' · sRGB HEX ';
  const sepFont = `400 11px ${FONT_MONO}`;
  const nameFont = `400 12px ${FONT_STACK}`;
  const hexFont = `500 12px ${FONT_MONO}`;
  const sepW = measureText(sep, sepFont);
  const hexW = measureText(a.color.hex, hexFont);
  const nameText = fitText(nameSeg, contentW - sepW - hexW, nameFont);
  const nameW = measureText(nameText, nameFont);
  parts.push(
    textEl(nameText, {
      x: contentX,
      y: rowY(1),
      size: 12,
      fill: isPlaceholder ? COLOR.ink3 : COLOR.ink1,
    }),
  );
  parts.push(
    textEl(sep, { x: contentX + nameW, y: rowY(1), size: 11, fill: COLOR.ink2, mono: true }),
  );
  parts.push(
    textEl(a.color.hex, {
      x: contentX + nameW + sepW,
      y: rowY(1),
      size: 12,
      fill: COLOR.ink1,
      weight: 500,
      mono: true,
    }),
  );

  // M / F / N 行
  const rows: Array<[string, string, string]> = [
    ['M', a.material, '点击输入材料成型'],
    ['F', a.process, '点击输入表面处理'],
    ['N', a.note, '如 控制色差 ΔE≤1.0'],
  ];
  rows.forEach(([letter, value, ph], i) => {
    parts.push(
      textEl(`${letter}:`, {
        x: prefixX,
        y: rowY(i + 2),
        size: 13,
        fill: COLOR.limeInk,
        weight: 600,
      }),
    );
    const font = `400 12px ${FONT_STACK}`;
    parts.push(
      textEl(fitText(value || ph, contentW, font), {
        x: contentX,
        y: rowY(i + 2),
        size: 12,
        fill: value ? COLOR.ink1 : COLOR.ink3,
      }),
    );
  });

  // 脚部按钮
  const footY = y + CARD_H - CARD_FOOT_H;
  const doneW = 72;
  const doneX = x + CARD_W - 12 - doneW;
  parts.push(
    rrect(doneX, footY + (CARD_FOOT_H - 32) / 2, doneW, 32, 4, `fill="${COLOR.primary}"`),
  );
  parts.push(
    textEl('完成', {
      x: doneX + doneW / 2,
      y: footY + CARD_FOOT_H / 2 + 0.5,
      size: 12,
      fill: COLOR.white,
      anchor: 'middle',
    }),
  );
  const delW = 56;
  const delX = doneX - 8 - delW;
  parts.push(
    textEl('删除', {
      x: delX + delW / 2,
      y: footY + CARD_FOOT_H / 2 + 0.5,
      size: 12,
      fill: COLOR.ink2,
      anchor: 'middle',
    }),
  );

  parts.push(edgeBadgeEl(a));

  return `<g>${parts.join('')}</g>`;
}

/** 收起态徽标（canvas drawCollapsedBadge 的 SVG 镜像） */
function collapsedBadgeEl(a: Annotation): string {
  const r = CARD_BADGE_SIZE / 2;
  return (
    circleEl(a.anchor.x, a.anchor.y, r, `fill="${COLOR.accent}" filter="url(#badge-shadow)"`) +
    circleEl(a.anchor.x, a.anchor.y, r - 1, `fill="none" stroke="${COLOR.white}" stroke-width="2"`) +
    textEl(String(a.index), {
      x: a.anchor.x,
      y: a.anchor.y + 0.5,
      size: 12,
      fill: COLOR.limeInk,
      weight: 700,
      anchor: 'middle',
    })
  );
}

/**
 * 场景 → SVG 字符串。
 * 绘制顺序与 renderScene 一致：产品图 → 引线 → 卡片 → 锚点；
 * include 取消勾选的项不出现在成品中（锚点随标注恒绘制，与画布一致）。
 * @param imageHref 产品图 data URL（include.image 未勾选时传 null 即可）
 * @param opts 版式画布（Phase 4 D）：固定版式传 frame（viewBox＝版式页 pt、内容 contain 适配、
 *   纸白页底）＋ outSize（输出像素尺寸＝版式尺寸×DPI/72）；缺省 = 自适应旧口径（viewBox＝场景）
 */
export function buildSceneSvg(
  scene: SvgScene,
  include: ExportInclude,
  imageHref: string | null,
  opts?: { frame?: PageFrame | null; outSize?: SceneSize },
): string {
  const frame = opts?.frame ?? null;
  const vbW = frame ? frame.page.w : scene.width;
  const vbH = frame ? frame.page.h : scene.height;
  const outW = opts?.outSize ? opts.outSize.width : vbW;
  const outH = opts?.outSize ? opts.outSize.height : vbH;
  const parts: string[] = [];
  parts.push('<?xml version="1.0" encoding="UTF-8"?>');
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
      `width="${num(outW)}" height="${num(outH)}" viewBox="0 0 ${num(vbW)} ${num(vbH)}">`,
  );
  parts.push(
    '<defs>' +
      '<filter id="card-shadow" x="-20%" y="-20%" width="140%" height="160%">' +
      '<feDropShadow dx="0" dy="8" stdDeviation="12" flood-color="#101828" flood-opacity="0.12"/>' +
      '</filter>' +
      '<filter id="badge-shadow" x="-50%" y="-50%" width="200%" height="200%">' +
      '<feDropShadow dx="0" dy="2" stdDeviation="4" flood-color="#101828" flood-opacity="0.12"/>' +
      '</filter>' +
      '</defs>',
  );

  if (frame) {
    // 版式页纸白底（与画布/导出同源）＋内容适配组（变换取 6 位小数，避免取整错位）
    const t = (v: number): string => String(Math.round(v * 1e6) / 1e6);
    parts.push(`<rect x="0" y="0" width="${num(vbW)}" height="${num(vbH)}" fill="#ffffff"/>`);
    parts.push(
      `<g transform="translate(${t(frame.ox)},${t(frame.oy)}) scale(${t(frame.k)})">`,
    );
  }

  if (include.image && imageHref) {
    // 产品图矩形（ZWORK-34）：工作画布＝导出范围，产品图不再恒等于全幅
    const img = imageRectOf(scene);
    parts.push(
      `<image href="${esc(imageHref)}" x="${num(img.x)}" y="${num(img.y)}" width="${num(img.w)}" height="${num(img.h)}" preserveAspectRatio="none"/>`,
    );
  }

  const anns = scene.annotations;

  if (include.leaders) {
    for (const a of anns) parts.push(leaderEl(a, scene.layoutMode));
  }
  if (include.cards) {
    for (const a of anns) parts.push(a.collapsed ? collapsedBadgeEl(a) : cardEl(a));
  }
  for (const a of anns) parts.push(anchorEl(a));

  if (frame) parts.push('</g>');
  parts.push('</svg>');
  return parts.join('\n');
}
