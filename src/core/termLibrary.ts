/**
 * 材质 / 工艺术语库（ZWORK-46 消费端数据层 · 与 ZWORK-38 termLibrary 接口约定对齐）：
 * - 内置基础库：材质 65 项 / 工艺 76 项（毛桃设计基准 docs/design-reference/README.md §三），
 *   按行业分组（塑料/金属/玻璃陶瓷/橡胶/复合 · 机械/涂装/电镀/阳极/IMD/印刷/纹理/成型）；
 * - 检索：子串＋字符覆盖模糊匹配，分组排序；术语是**建议不是枚举**——选库填入后仍可手改自由文本；
 * - 导入：CSV/JSON 本地导入（键名兼容中英），格式沿用 ZWORK-38 本地导入格式，零联网约束不变。
 */

import { MATERIAL_TERMS, PROCESS_TERMS, type RawTerm } from './termLibraryData';

export interface TermEntry {
  id: string;
  kind: 'material' | 'process';
  /** 行业分组（塑料/金属/表面处理/涂装/电镀/IMD…） */
  group: string;
  /** 术语（如「铝合金 ADC12」「阳极氧化」） */
  label: string;
  source: 'builtin' | 'user';
}

export type TermKind = TermEntry['kind'];

export interface TermImportResult {
  terms: TermEntry[];
  /** 行级错误（跳过非法行，逐条说明） */
  errors: string[];
}

// ===== 内置基础库（静态数据见 termLibraryData.ts：材质 65 项 / 工艺 76 项） =====

/** 内置基础库（模块加载一次）：材质 65 项 ＋ 工艺 76 项 */
export function builtinTerms(): TermEntry[] {
  const map = (rows: RawTerm[], kind: TermKind, prefix: string): TermEntry[] =>
    rows.map((r, i) => ({
      id: `${prefix}-${String(i + 1).padStart(2, '0')}`,
      kind,
      group: r.group,
      label: r.label,
      source: 'builtin' as const,
    }));
  return [...map(MATERIAL_TERMS, 'material', 'm'), ...map(PROCESS_TERMS, 'process', 'f')];
}

// ===== 检索（子串＋字符覆盖模糊匹配，分组排序） =====

function norm(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** 字符覆盖模糊：查询的全部字符按序出现在候选里（"阳氧" 命中「阳极氧化」） */
function covers(label: string, query: string): boolean {
  let i = 0;
  for (const ch of label) {
    if (ch === query[i]) i += 1;
    if (i === query.length) return true;
  }
  return false;
}

/**
 * 检索术语（指定 kind）：精确 > 前缀 > 子串 > 字符覆盖；同档按分组序稳定排序。
 * 空查询返回该 kind 全库（分组排序）。
 */
export function searchTerms(all: readonly TermEntry[], query: string, kind: TermKind): TermEntry[] {
  const pool = all.filter((t) => t.kind === kind);
  const q = norm(query);
  if (!q) return pool;
  const scored: { t: TermEntry; rank: number }[] = [];
  for (const t of pool) {
    const label = norm(t.label);
    const group = norm(t.group);
    let rank = -1;
    if (label === q || label.startsWith(q) || group.startsWith(q)) rank = 0;
    else if (label.includes(q) || group.includes(q)) rank = 1;
    else if (covers(label, q)) rank = 2;
    if (rank >= 0) scored.push({ t, rank });
  }
  scored.sort((a, b) => a.rank - b.rank);
  return scored.map((s) => s.t);
}

// ===== 导入（CSV / JSON，键名兼容中英；沿用 ZWORK-38 本地导入格式） =====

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

function pickField(obj: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number') return String(v);
  }
  return '';
}

function parseKind(raw: string): TermKind | null {
  const v = norm(raw);
  if (['material', 'm', '材质', '材料', 'material(s)'].includes(v)) return 'material';
  if (['process', 'f', '工艺', '表面处理', 'process(es)'].includes(v)) return 'process';
  return null;
}

/**
 * 导入用户术语库（文本 → 术语行）。
 * - JSON：`[{ "kind": "material|process", "group": "…", "label": "…" }]`
 *   （键名兼容 类别/分组/术语/名称 中文键；kind 缺省按 label 启发不可判时跳过）；
 * - CSV：列序 `kind,group,label`，首行可为表头（kind/group/label 或 类别/分组/术语）；
 * - 非法行（缺 label / kind 不可识别）跳过并记错误。
 */
export function parseTermLibraryText(text: string): TermImportResult {
  const trimmed = text.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) return parseJsonTerms(trimmed);
  return parseCsvTerms(trimmed);
}

function parseJsonTerms(text: string): TermImportResult {
  const terms: TermEntry[] = [];
  const errors: string[] = [];
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { terms, errors: ['JSON 解析失败，请检查文件格式'] };
  }
  const rows = Array.isArray(data) ? data : [data];
  rows.forEach((row, i) => {
    const label = `第 ${i + 1} 条`;
    if (typeof row !== 'object' || row === null) {
      errors.push(`${label}：不是对象，已跳过`);
      return;
    }
    const obj = row as Record<string, unknown>;
    const termLabel = pickField(obj, ['label', 'Label', 'term', '术语', '名称', 'name', 'Name']);
    const kind = parseKind(pickField(obj, ['kind', 'Kind', '类别', '类型', 'type']));
    if (!termLabel) {
      errors.push(`${label}：缺少术语名称，已跳过`);
      return;
    }
    if (!kind) {
      errors.push(`${label}：类别不可识别（应为 material/process / 材质/工艺），已跳过`);
      return;
    }
    const group = pickField(obj, ['group', 'Group', '分组', '行业']) || '自定义';
    terms.push({ id: `user-${terms.length + 1}`, kind, group, label: termLabel, source: 'user' });
  });
  return { terms, errors };
}

function parseCsvTerms(text: string): TermImportResult {
  const terms: TermEntry[] = [];
  const errors: string[] = [];
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length === 0) return { terms, errors: ['文件为空'] };

  let header: string[] | null = null;
  const first = splitCsvLine(lines[0]);
  const headerRe = /kind|group|label|term|类别|分组|术语|名称|类型/i;
  if (first.some((c) => headerRe.test(c)) && first.every((c) => !parseKind(c) || c.length > 4)) header = first;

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
    const kindIdx = colOf(['kind', '类别', '类型', 'type'], 0);
    const groupIdx = colOf(['group', '分组', '行业'], 1);
    const labelIdx = colOf(['label', 'term', '术语', '名称'], 2);
    const kind = parseKind(cells[kindIdx] ?? '');
    const termLabel = (cells[labelIdx] ?? '').trim();
    if (!termLabel) {
      errors.push(`${label}：缺少术语名称，已跳过`);
      return;
    }
    if (!kind) {
      errors.push(`${label}：类别不可识别「${cells[kindIdx] ?? ''}」，已跳过`);
      return;
    }
    const group = (cells[groupIdx] ?? '').trim() || '自定义';
    terms.push({ id: `user-${terms.length + 1}`, kind, group, label: termLabel, source: 'user' });
  });
  return { terms, errors };
}
