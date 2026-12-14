import type { RgbColor } from '../types/annotation';
import { normalizeHex } from './color';
import { deltaE76, deltaE2000, hexToLab, labToHex, rgbToLab, type LabColor } from './colorScience';

/**
 * 色卡库（Phase 2 E · 拾色荐色）：内置自由色名库 ＋ 用户色卡导入 ＋ CIELAB 荐色/检索。
 *
 * 版权口径：内置库**不使用任何商用色库数据**（Pantone 等色号仅作参考口径，不内置、不展示其
 * 色值表）；内置库为自研「自由色名体系」——按 Lab 色相/明度/彩度网格系统化生成，
 * 命名 `cool-gray-20 · 冷灰色 20`（色系-序号 双语），与商用色库无对应关系。
 * 用户自有色卡（CSV/JSON）可导入合并参与荐色与检索。
 */

export interface ColorSwatch {
  /** 自由色号（如 cool-gray-20）；用户导入行可缺省（空串） */
  code: string;
  /** 色名（如 冷灰色 20） */
  name: string;
  /** 大写 #RRGGBB */
  hex: string;
  /** builtin = 内置自由色名库；user = 用户导入 */
  source: 'builtin' | 'user';
}

export interface ColorMatch {
  swatch: ColorSwatch;
  /** CIEDE2000 色差（默认排序口径） */
  deltaE00: number;
  /** CIE76 色差（对照口径） */
  deltaE76: number;
}

// ===== 内置自由色名库（确定性生成） =====

interface Family {
  code: string;
  cn: string;
  /** Lab 色相角（度） */
  h: number;
  /** 3 档彩度（取该明度下 sRGB 色域最大彩度的比例，保证不出色域、档档互异） */
  satRatios: number[];
  /** 明度阶梯 */
  lSteps: number[];
}

/** 该明度/色相下 sRGB 可表示的最大彩度（二分 + hex↔lab 往返一致校验） */
function gamutMaxC(L: number, h: number): number {
  const ok = (C: number): boolean => {
    const nominal = labFromLCh(L, C, h);
    const back = hexToLab(labToHex(nominal));
    return back !== null && deltaE76(nominal, back) <= 1.0;
  };
  let lo = 0;
  let hi = 120;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid;
    else hi = mid;
  }
  return lo * 0.95;
}

const CHROMATIC: Family[] = [
  { code: 'red', cn: '红色', h: 35, satRatios: [0.35, 0.65, 0.95], lSteps: [88, 78, 68, 58, 48, 38, 28] },
  { code: 'orange', cn: '橙色', h: 55, satRatios: [0.35, 0.65, 0.95], lSteps: [88, 78, 68, 58, 48, 38, 28] },
  { code: 'yellow', cn: '黄色', h: 95, satRatios: [0.35, 0.65, 0.95], lSteps: [88, 78, 68, 58, 48, 38, 28] },
  { code: 'green', cn: '绿色', h: 140, satRatios: [0.35, 0.65, 0.95], lSteps: [88, 78, 68, 58, 48, 38, 28] },
  { code: 'teal', cn: '青色', h: 200, satRatios: [0.35, 0.65, 0.95], lSteps: [88, 78, 68, 58, 48, 38, 28] },
  { code: 'blue', cn: '蓝色', h: 265, satRatios: [0.35, 0.65, 0.95], lSteps: [88, 78, 68, 58, 48, 38, 28] },
  { code: 'violet', cn: '紫色', h: 305, satRatios: [0.35, 0.65, 0.95], lSteps: [88, 78, 68, 58, 48, 38, 28] },
  { code: 'magenta', cn: '品红', h: 335, satRatios: [0.35, 0.65, 0.95], lSteps: [88, 78, 68, 58, 48, 38, 28] },
  { code: 'pink', cn: '粉色', h: 20, satRatios: [0.1, 0.2, 0.3], lSteps: [88, 78, 68, 58, 48, 38, 28] },
  { code: 'brown', cn: '棕色', h: 60, satRatios: [0.15, 0.3, 0.45], lSteps: [88, 78, 68, 58, 48, 38, 28] },
];

const NEUTRAL: Family[] = [
  { code: 'warm-gray', cn: '暖灰色', h: 85, satRatios: [0.05, 0.12], lSteps: [88, 76, 64, 52, 40, 30, 22, 14] },
  { code: 'cool-gray', cn: '冷灰色', h: 270, satRatios: [0.05, 0.12], lSteps: [88, 76, 64, 52, 40, 30, 22, 14] },
  { code: 'gray', cn: '灰色', h: 0, satRatios: [0], lSteps: [98, 90, 82, 74, 66, 58, 50, 42, 34, 26, 18, 10] },
];

function labFromLCh(L: number, C: number, hDeg: number): LabColor {
  return { L, a: C * Math.cos((hDeg * Math.PI) / 180), b: C * Math.sin((hDeg * Math.PI) / 180) };
}

function generateFamily(f: Family): ColorSwatch[] {
  const cells: { L: number; C: number }[] = [];
  for (const L of f.lSteps) {
    const maxC = gamutMaxC(L, f.h);
    for (const ratio of f.satRatios) {
      cells.push({ L, C: ratio * maxC });
    }
  }
  // 排序：明度降序 → 彩度升序；序号 01..NN（如 cool-gray-20 · 冷灰色 20）
  cells.sort((p, q) => q.L - p.L || p.C - q.C);
  return cells.map((cell, i) => ({
    code: `${f.code}-${String(i + 1).padStart(2, '0')}`,
    name: `${f.cn} ${String(i + 1).padStart(2, '0')}`,
    hex: labToHex(labFromLCh(cell.L, cell.C, f.h)),
    source: 'builtin' as const,
  }));
}

/** 内置自由色名库（确定性生成，模块加载一次） */
export const BUILTIN_LIBRARY: ColorSwatch[] = [
  ...CHROMATIC.flatMap(generateFamily),
  ...NEUTRAL.flatMap(generateFamily),
];

// ===== Lab 缓存与荐色 =====

const labCache = new Map<string, LabColor>();

function swatchLab(s: ColorSwatch): LabColor {
  let lab = labCache.get(s.hex);
  if (!lab) {
    lab = hexToLab(s.hex) ?? { L: 0, a: 0, b: 0 };
    labCache.set(s.hex, lab);
  }
  return lab;
}

/** 荐色：比对色卡库，返回按 ΔE00 升序的最近 topN 个建议色（并附 ΔE76 对照） */
export function suggestColors(
  target: RgbColor | string,
  library: ColorSwatch[],
  topN = 3,
): ColorMatch[] {
  const lab = typeof target === 'string' ? hexToLab(target) : rgbToLab(target);
  if (!lab) return [];
  const matches: ColorMatch[] = library.map((swatch) => {
    const sLab = swatchLab(swatch);
    return {
      swatch,
      deltaE00: deltaE2000(lab, sLab),
      deltaE76: deltaE76(lab, sLab),
    };
  });
  matches.sort((p, q) => p.deltaE00 - q.deltaE00 || p.swatch.code.localeCompare(q.swatch.code));
  return matches.slice(0, Math.max(0, topN));
}

/** 检索色卡：按色号/色名/HEX 子串匹配（大小写不敏感），空查询返回全库 */
export function searchSwatches(library: ColorSwatch[], query: string): ColorSwatch[] {
  const q = query.trim().toLowerCase();
  if (!q) return library;
  const qHex = q.replace(/^#/, '');
  return library.filter(
    (s) =>
      s.code.toLowerCase().includes(q) ||
      s.name.toLowerCase().includes(q) ||
      s.hex.toLowerCase().replace(/^#/, '').includes(qHex),
  );
}

// ===== 用户色卡导入（CSV / JSON） =====

export interface ImportResult {
  swatches: ColorSwatch[];
  /** 行级错误（跳过非法行，逐条说明） */
  errors: string[];
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuote = false;
  for (const ch of line) {
    if (ch === '"') inQuote = !inQuote;
    else if (ch === ',' && !inQuote) {
      cells.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  cells.push(cur.trim());
  return cells.map((c) => c.replace(/^"(.*)"$/, '$1'));
}

function pickField(
  obj: Record<string, unknown>,
  keys: string[],
): string {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number') return String(v);
  }
  return '';
}

/**
 * 导入用户色卡（文本 → 色卡行）。
 * - JSON：`[{ "code": "...", "name": "...", "hex": "#RRGGBB" }]`（code 可缺省；
 *   键名兼容 色号/色名/色值 中文键）；
 * - CSV：首行可为表头（code/name/hex 或 色号/色名/色值），列序兼容
 *   `code,name,hex` 与 `name,hex` 两种；无表头时按列数推断；
 * - 色值接受 #RGB/#RRGGBB（# 可省），归一化为大写 6 位；非法行跳过并记错误。
 */
export function parseLibraryText(text: string): ImportResult {
  const trimmed = text.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    return parseJsonLibrary(trimmed);
  }
  return parseCsvLibrary(trimmed);
}

function parseJsonLibrary(text: string): ImportResult {
  const swatches: ColorSwatch[] = [];
  const errors: string[] = [];
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { swatches, errors: ['JSON 解析失败，请检查文件格式'] };
  }
  const rows = Array.isArray(data) ? data : [data];
  rows.forEach((row, i) => {
    const label = `第 ${i + 1} 条`;
    if (typeof row !== 'object' || row === null) {
      errors.push(`${label}：不是对象，已跳过`);
      return;
    }
    const obj = row as Record<string, unknown>;
    const hex = normalizeHex(
      pickField(obj, ['hex', 'HEX', 'Hex', '色值', '#', 'color', 'rgb']),
    );
    const name = pickField(obj, ['name', 'Name', '色名', '名称', '颜色名', 'cn']);
    const code = pickField(obj, ['code', 'Code', '色号', '编号', 'id']);
    if (!hex) {
      errors.push(`${label}：色值无效，已跳过`);
      return;
    }
    if (!name && !code) {
      errors.push(`${label}：缺少色名/色号，已跳过`);
      return;
    }
    swatches.push({ code, name: name || code, hex, source: 'user' });
  });
  return { swatches, errors };
}

function parseCsvLibrary(text: string): ImportResult {
  const swatches: ColorSwatch[] = [];
  const errors: string[] = [];
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length === 0) {
    return { swatches, errors: ['文件为空'] };
  }

  // 表头识别：首行不含合法 HEX 且含关键字
  let header: string[] | null = null;
  const first = splitCsvLine(lines[0]);
  const firstHasHex = first.some((c) => normalizeHex(c) !== null);
  const headerRe = /code|name|hex|色号|色名|色值|名称|编号/i;
  if (!firstHasHex && first.some((c) => headerRe.test(c))) header = first;

  const colOf = (keys: string[], fallback: number): number => {
    if (header) {
      const idx = header.findIndex((h) => keys.some((k) => h.toLowerCase().includes(k)));
      if (idx >= 0) return idx;
    }
    return fallback;
  };

  const rows = header ? lines.slice(1) : lines;
  rows.forEach((line, i) => {
    const label = `第 ${header ? i + 2 : i + 1} 行`;
    const cells = splitCsvLine(line);
    // 列推断：3 列 = code,name,hex；2 列 = name,hex
    const codeIdx = header ? colOf(['code', '色号', '编号', 'id'], 0) : cells.length >= 3 ? 0 : -1;
    const nameIdx = header
      ? colOf(['name', '色名', '名称', '颜色'], cells.length >= 3 ? 1 : 0)
      : cells.length >= 3
        ? 1
        : 0;
    const hexIdx = header ? colOf(['hex', '色值', 'color', '#'], cells.length - 1) : cells.length - 1;

    const hex = normalizeHex(cells[hexIdx] ?? '');
    const name = (cells[nameIdx] ?? '').trim();
    const code = codeIdx >= 0 ? (cells[codeIdx] ?? '').trim() : '';
    if (!hex) {
      errors.push(`${label}：色值无效「${cells[hexIdx] ?? ''}」，已跳过`);
      return;
    }
    if (!name && !code) {
      errors.push(`${label}：缺少色名/色号，已跳过`);
      return;
    }
    swatches.push({ code, name: name || code, hex, source: 'user' });
  });
  return { swatches, errors };
}

/** 展示名：`code · name`（无色号时只显示色名） */
export function swatchLabel(s: ColorSwatch): string {
  return s.code ? `${s.code} · ${s.name}` : s.name;
}
