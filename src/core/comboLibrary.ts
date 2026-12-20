/**
 * CMF 组合记录层（ZWORK-46）：色名 × 色号 × M × F 四元组 ＋ 使用频次。
 *
 * 数据模型（组合记录层，非「色名→色号」简单映射）：
 *   色名库（色卡库导入） ──1:N──▶ 组合记录（四元组＋频次） ──N:1── 基础库（M/F 术语库）
 *
 * 口径（冻结边界，用户已确认）：
 * - 自定义值**默认不入**组合库：显式点「存为常用组合」才回写，防垃圾数据污染下拉；
 * - 同色名/色号配不同材质工艺＝不同 CMF 方案（四元组各自独立并存，可整组复用）；
 * - 修改 M/F 后查组合库：命中（色名×M×F）贴其默认色号，未命中形成新组合候选；
 * - 组合记录随用随记使用频次（USE_COMBO），历史组合在色号 / M / F 下拉中置顶；
 * - 持久化 localStorage（零联网本地库，与 ZWORK-38 用户库持久化推荐同口径），离线可用。
 */

/** 组合四元组草稿（存为常用 / 应用前的输入形态） */
export interface ComboDraft {
  colorName: string;
  colorCode: string;
  material: string;
  process: string;
  /** 参考 HEX（整组带入时落右上色点；可缺省） */
  hex?: string;
}

/** 组合记录（入库形态） */
export interface ComboRecord {
  /** 稳定 id = 四元组归一化键（同键即同组合） */
  id: string;
  colorName: string;
  colorCode: string;
  material: string;
  process: string;
  /** 参考 HEX */
  hex?: string;
  /** 使用频次（应用整组带入 +1；下拉置顶排序依据） */
  usage: number;
  createdAt: number;
}

/** 字段归一化：去首尾空白、合并中间空白、英文小写（色名/色号大小写不敏感） */
export function normComboField(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** 四元组归一化键（色名｜色号｜M｜F）：同键 = 同组合，可并存不同键的同名组合 */
export function comboKey(d: Pick<ComboDraft, 'colorName' | 'colorCode' | 'material' | 'process'>): string {
  return [d.colorName, d.colorCode, d.material, d.process].map(normComboField).join('|');
}

function clean(s: string): string {
  return s.trim().replace(/\s+/g, ' ');
}

/** 组合是否四项齐备（可入库 / 可整组带入） */
export function comboComplete(d: Pick<ComboDraft, 'colorName' | 'colorCode' | 'material' | 'process'>): boolean {
  return !!(clean(d.colorName) && clean(d.colorCode) && clean(d.material) && clean(d.process));
}

export function makeCombo(d: ComboDraft, usage = 1, createdAt = Date.now()): ComboRecord {
  return {
    id: comboKey(d),
    colorName: clean(d.colorName),
    colorCode: clean(d.colorCode),
    material: clean(d.material),
    process: clean(d.process),
    hex: d.hex,
    usage,
    createdAt,
  };
}

/**
 * 存为常用组合（回写组合库）：命中同四元组 → 使用频次 +1（参考 HEX 刷新为新值）；
 * 未命中 → 新增一条（usage 1）。返回新数组（纯函数）。
 */
export function saveCombo(list: readonly ComboRecord[], draft: ComboDraft): ComboRecord[] {
  const rec = makeCombo(draft);
  const idx = list.findIndex((c) => c.id === rec.id);
  if (idx < 0) return [...list, rec];
  const next = [...list];
  next[idx] = { ...next[idx], usage: next[idx].usage + 1, hex: rec.hex ?? next[idx].hex };
  return next;
}

/** 应用整组带入：使用频次 +1（记录内容不变）。未命中返回原数组。 */
export function useCombo(list: readonly ComboRecord[], id: string): ComboRecord[] {
  const idx = list.findIndex((c) => c.id === id);
  if (idx < 0) return [...list];
  const next = [...list];
  next[idx] = { ...next[idx], usage: next[idx].usage + 1 };
  return next;
}

/** 某色名的全部历史组合：使用频次降序（并列按最近创建）——下拉「历史组合置顶」数据源 */
export function combosForName(list: readonly ComboRecord[], colorName: string): ComboRecord[] {
  const key = normComboField(colorName);
  if (!key) return [];
  return list
    .filter((c) => normComboField(c.colorName) === key)
    .sort((a, b) => b.usage - a.usage || b.createdAt - a.createdAt);
}

/** 精确命中四元组（「存为常用」候选判定） */
export function findCombo(
  list: readonly ComboRecord[],
  d: Pick<ComboDraft, 'colorName' | 'colorCode' | 'material' | 'process'>,
): ComboRecord | null {
  const key = comboKey(d);
  return list.find((c) => c.id === key) ?? null;
}

/**
 * 色名 × M × F 命中（修改 M/F 后自动查组合库）：命中返回使用频次最高的组合
 * （其色号即「默认色号」，贴回 C 行色号格）；未命中 null。
 */
export function findComboByMF(
  list: readonly ComboRecord[],
  d: Pick<ComboDraft, 'colorName' | 'material' | 'process'>,
): ComboRecord | null {
  const hits = list
    .filter(
      (c) =>
        normComboField(c.colorName) === normComboField(d.colorName) &&
        normComboField(c.material) === normComboField(d.material) &&
        normComboField(c.process) === normComboField(d.process),
    )
    .sort((a, b) => b.usage - a.usage || b.createdAt - a.createdAt);
  return hits[0] ?? null;
}

/** 新组合候选：四项齐备且组合库未命中（显示「存为常用组合」按钮的条件） */
export function isComboCandidate(
  list: readonly ComboRecord[],
  d: Pick<ComboDraft, 'colorName' | 'colorCode' | 'material' | 'process'>,
): boolean {
  return comboComplete(d) && findCombo(list, d) === null;
}

/** 色名下拉「常用色名」聚合：组合库色名按最高频次排序（自定义色名入库后出现在下拉） */
export function comboColorNames(list: readonly ComboRecord[]): { name: string; usage: number }[] {
  const byName = new Map<string, number>();
  for (const c of list) {
    const key = normComboField(c.colorName);
    if (!key) continue;
    byName.set(key, Math.max(byName.get(key) ?? 0, c.usage));
  }
  return [...byName.entries()]
    .map(([key, usage]) => ({ name: list.find((c) => normComboField(c.colorName) === key)!.colorName, usage }))
    .sort((a, b) => b.usage - a.usage || a.name.localeCompare(b.name));
}

// ===== 持久化（localStorage，零联网本地库） =====

const STORAGE_KEY = 'finis.cmf-combos.v1';

/** Storage 形状（测试可注入；缺省全局 localStorage，node/无痕环境安全降级内存态） */
export interface ComboStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): ComboStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function isRecord(v: unknown): v is ComboRecord {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    typeof r.colorName === 'string' &&
    typeof r.colorCode === 'string' &&
    typeof r.material === 'string' &&
    typeof r.process === 'string' &&
    typeof r.usage === 'number'
  );
}

/** 读组合库（损坏行丢弃，不抛错） */
export function loadCombos(storage: ComboStorage | null = defaultStorage()): ComboRecord[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter(isRecord).map((c) => ({ ...c, usage: Math.max(1, Math.floor(c.usage)) }));
  } catch {
    return [];
  }
}

/** 写组合库（写失败静默：不阻断编辑主流程） */
export function persistCombos(
  list: readonly ComboRecord[],
  storage: ComboStorage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    /* 存储满 / 隐私模式：保持内存态 */
  }
}
