import type { Pt } from '../types/annotation';

// ===== 卡片 =====
/** 卡片宽（min 288 / max 360，MVP 固定 320） */
export const CARD_W = 320;
export const CARD_MIN_W = 288;
export const CARD_MAX_W = 360;
/** 拍板①：卡片弹出 = 锚点 + (24, −24) */
export const CARD_OFFSET: Pt = { x: 24, y: -24 };
/** 距场景边缘 < 24px 触发翻转 */
export const CARD_EDGE_MARGIN = 24;
/** 多卡垂直顺延间距 */
export const CARD_GAP = 16;
export const CARD_HEAD_H = 28;
export const CARD_FOOT_H = 44;
export const CARD_ROW_H = 32;
export const CARD_ROW_GAP = 8;
export const CARD_BODY_PAD = 12;
/** 5 行字段（部件名称 P / C/M/F/N，ZWORK-34 ①）+ 4 个行间距 + 上下内边距 */
export const CARD_BODY_H = CARD_BODY_PAD * 2 + CARD_ROW_H * 5 + CARD_ROW_GAP * 4;
export const CARD_H = CARD_HEAD_H + CARD_BODY_H + CARD_FOOT_H;
/** 收起态徽标 */
export const CARD_BADGE_SIZE = 28;
/** 边缘编号圆徽直径（压卡片朝锚点侧边缘、引线起点，ZWORK-16 8 行映射 #3） */
export const CARD_BADGE_D = 22;

// ===== 引线（拍板②） =====
/** 水平段长度 */
export const LEAD_OUT = 24;
/** 视觉规范 2.0：引线 1px 近黑（选中 2.5px 强调色） */
export const LEADER_W = 1;
export const LEADER_W_ACTIVE = 2.5;
export const LEADER_DOT_R = 3;

// ===== 锚点（视觉规范 2.0：同心圆环＋实心点） =====
export const ANCHOR_R = 6;
export const ANCHOR_STROKE_W = 1;
/** 内部实心点半径（⌀4px） */
export const ANCHOR_DOT_R = 2;
/** hover 光圈直径 24px */
export const ANCHOR_HOVER_R = 12;

// ===== 放大镜 =====
export const LOUPE_SIZE = 72;
export const LOUPE_SCALE = 3.5;
export const LOUPE_OFFSET: Pt = { x: 16, y: 16 };

// ===== 界面 =====
export const TOOLBAR_H = 56;

// ===== Design Tokens（视觉规范 2.0 · 毛桃基准，docs/cmf-label-card-v2-spec.md） =====
export const COLOR = {
  /** 深绿黑：实心主按钮底 / 前缀字 */
  primary: '#1B2A16',
  primaryHover: '#24381C',
  primaryWeak: '#EEF5E2',
  /** 唯一强调色：荧光黄绿（编号圆徽 / 激活态 / 滑杆） */
  accent: '#C6F24E',
  accentWeak: '#F2FBD9',
  /** 荧光绿上的深字 / 文字前缀 */
  limeInk: '#1B2A16',
  ink1: '#1A1D21',
  ink2: '#5A6270',
  ink3: '#9AA1AC',
  leader: '#1B2A16',
  bg: '#F7F5EF',
  line: '#E5E5E5',
  white: '#FFFFFF',
  ok: '#16A34A',
  err: '#DC2626',
} as const;

export const FONT_STACK =
  '"MiSans", "PingFang SC", "Microsoft YaHei", -apple-system, "Segoe UI", sans-serif';
export const FONT_MONO = '"IBM Plex Mono", Consolas, monospace';
