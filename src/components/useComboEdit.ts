import { useMemo, useRef, useState } from 'react';
import { hexToRgb, normalizeHex } from '../core/color';
import { BUILTIN_LIBRARY, searchSwatches, type ColorSwatch } from '../core/colorLibrary';
import {
  comboColorNames,
  combosForName,
  findComboByMF,
  isComboCandidate,
  type ComboRecord,
} from '../core/comboLibrary';
import { builtinTerms, searchTerms, type TermKind } from '../core/termLibrary';
import type { Annotation } from '../types/annotation';
import { useAppDispatch, useAppState } from '../state/store';
import type { SuggestGroup, SuggestItem } from './SuggestInput';

/**
 * 色名驱动组合选择器（ZWORK-46）——卡片编辑器 C 行 / M / F 格共用联动逻辑。
 *
 * 需求口径：
 * 1. 色名为主键入口：选色名自动填充色号＋M＋F（命中组合一键填满）；
 * 2. 色名多组合（同色名不同材质工艺＝不同 CMF 方案）→ 弹组合候选列表，选组合整组带入；
 * 3. 色号 / M / F 三格「可输入＋可下拉」：下拉＝基础库（色号库 / 材质 65 项 / 工艺 76 项）
 *    ＋该色名历史组合置顶；打字＝自定义值；
 * 4. 修改 M/F 后自动查组合库：命中（色名×M×F）贴其默认色号，未命中形成新组合候选
 *    （「存为常用组合」显式回写——自定义值默认不入组合库）。
 */
export function useComboEdit(a: Annotation) {
  const dispatch = useAppDispatch();
  const { combos, userSwatches } = useAppState();
  /** 色名多组合候选接力态：非 null = 色名下拉临时切换为组合候选列表 */
  const [picking, setPicking] = useState<string | null>(null);
  /** M/F 联动查询去重（仅「修改后」查一次；整组带入同步基准，避免自触发） */
  const lastMFRef = useRef({ id: a.id, material: a.material, process: a.process });

  const library = useMemo(() => [...BUILTIN_LIBRARY, ...userSwatches], [userSwatches]);
  const terms = useMemo(() => builtinTerms(), []);

  const patch = (p: Partial<Annotation>) =>
    dispatch({ type: 'UPDATE_ANNOTATION', id: a.id, patch: p });

  // ===== 整组带入（组合候选 / 历史组合点选 / 色名自动填充命中） =====
  const applyCombo = (rec: ComboRecord) => {
    const rgb = rec.hex ? hexToRgb(normalizeHex(rec.hex) ?? rec.hex) : null;
    patch({
      colorName: rec.colorName,
      colorCode: rec.colorCode,
      material: rec.material,
      process: rec.process,
      ...(rgb && rec.hex ? { color: { hex: normalizeHex(rec.hex) ?? rec.hex, ...rgb } } : {}),
    });
    dispatch({ type: 'USE_COMBO', id: rec.id });
    // 整组带入即「未修改」：同步 M/F 基准，防止 blur 再触发一次联动查询
    lastMFRef.current = { id: a.id, material: rec.material, process: rec.process };
    setPicking(null);
  };

  const comboItem = (rec: ComboRecord, label: string, sub: string): SuggestItem => ({
    id: `combo-${rec.id}`,
    kind: 'combo',
    label,
    sub,
    badge: `用 ${rec.usage}`,
    payload: rec,
  });

  // ===== C 行 · 色名（前置主键） =====
  const nameGroups = (query: string): SuggestGroup[] => {
    // 多组合候选列表（选组合整组带入）：色名下拉临时接力
    if (picking) {
      return [
        {
          title: `「${picking}」组合候选 · 选组合整组带入`,
          items: combosForName(combos, picking).map((rec) =>
            comboItem(rec, rec.colorCode, `${rec.material} · ${rec.process}`),
          ),
        },
      ];
    }
    const q = query.trim().toLowerCase();
    const names = comboColorNames(combos)
      .filter((n) => !q || n.name.toLowerCase().includes(q))
      .slice(0, 5)
      .map((n) => ({
        id: `name-${n.name}`,
        kind: 'name' as const,
        label: n.name,
        badge: `用 ${n.usage}`,
        payload: { name: n.name },
      }));
    const swatches = searchSwatches(library, query)
      .slice(0, 8)
      .map((s) => ({
        id: `sw-${s.code}-${s.name}`,
        kind: 'swatch' as const,
        label: s.name,
        sub: s.code || undefined,
        badge: s.hex,
        payload: s,
      }));
    return [
      ...(names.length ? [{ title: '常用色名（组合库）', items: names }] : []),
      ...(swatches.length ? [{ title: '色名库（Pantone / RAL · 可自定义输入）', items: swatches }] : []),
    ];
  };

  /** 选色名 → 自动填充：命中组合整组带入；多组合弹候选列表；无组合贴色号（色卡库） */
  const onPickName = (item: SuggestItem): boolean | void => {
    if (item.kind === 'combo') {
      applyCombo(item.payload as ComboRecord);
      return;
    }
    const swatch = item.kind === 'swatch' ? (item.payload as ColorSwatch) : null;
    const name = swatch ? swatch.name : (item.payload as { name: string }).name;
    const rgb = swatch ? hexToRgb(swatch.hex) : null;
    patch({
      colorName: name,
      ...(swatch ? { colorCode: swatch.code, color: { hex: swatch.hex, ...rgb! } } : {}),
    });
    const hits = combosForName(combos, name);
    if (hits.length === 1) {
      applyCombo(hits[0]);
      return;
    }
    if (hits.length >= 2) {
      // 多组合：弹组合候选列表（保持展开接力），选组合整组带入
      setPicking(name);
      return true;
    }
  };

  // ===== C 行 · 色号 =====
  const codeGroups = (query: string): SuggestGroup[] => {
    const hist = combosForName(combos, a.colorName ?? '').map((rec) =>
      comboItem(rec, rec.colorCode, `${rec.material} · ${rec.process}`),
    );
    const lib = searchSwatches(library, query)
      .slice(0, 8)
      .map((s) => ({
        id: `sw-${s.code}-${s.name}`,
        kind: 'swatch' as const,
        label: s.code || s.name,
        sub: s.code ? s.name : undefined,
        badge: s.hex,
        payload: s,
      }));
    return [
      ...(hist.length ? [{ title: '该色名历史组合（置顶 · 整组带入）', items: hist }] : []),
      ...(lib.length ? [{ title: '色号库（可自定义输入）', items: lib }] : []),
    ];
  };

  const onPickCode = (item: SuggestItem): boolean | void => {
    if (item.kind === 'combo') {
      applyCombo(item.payload as ComboRecord);
      return;
    }
    const s = item.payload as ColorSwatch;
    const rgb = hexToRgb(s.hex);
    patch({
      colorCode: s.code,
      // 色名为空时补色卡名（色名前置口径：两格并列「色名 · 色号」）
      colorName: a.colorName || s.name,
      color: { hex: s.hex, ...rgb! },
    });
  };

  // ===== M / F（术语库 ＋ 该色名历史组合置顶；打字＝自定义值） =====
  const termGroups = (kind: TermKind, query: string): SuggestGroup[] => {
    const q = query.trim().toLowerCase();
    const valueOf = (rec: ComboRecord) => (kind === 'material' ? rec.material : rec.process);
    const otherOf = (rec: ComboRecord) => (kind === 'material' ? rec.process : rec.material);
    const hist = combosForName(combos, a.colorName ?? '')
      .filter(
        (rec) =>
          !q ||
          valueOf(rec).toLowerCase().includes(q) ||
          rec.colorCode.toLowerCase().includes(q),
      )
      .slice(0, 5)
      .map((rec) => comboItem(rec, valueOf(rec), `${rec.colorCode} · ${otherOf(rec)}`));
    const lib = searchTerms(terms, query, kind)
      .slice(0, 10)
      .map((t) => ({
        id: t.id,
        kind: 'term' as const,
        label: t.label,
        sub: t.group,
        payload: t,
      }));
    return [
      ...(hist.length ? [{ title: '该色名历史组合（置顶 · 整组带入）', items: hist }] : []),
      ...(lib.length
        ? [{ title: kind === 'material' ? '材质库 65 项' : '工艺库 76 项', items: lib }]
        : []),
    ];
  };

  const onPickTerm = (kind: TermKind, item: SuggestItem): boolean | void => {
    if (item.kind === 'combo') {
      applyCombo(item.payload as ComboRecord);
      return;
    }
    patch(kind === 'material' ? { material: item.label } : { process: item.label });
  };

  /** M/F 修改后联动（需求 6）：命中（色名×M×F）贴组合默认色号；未命中 = 新组合候选（按钮派生） */
  const onTermCommit = () => {
    const last = lastMFRef.current;
    if (last.id !== a.id) {
      lastMFRef.current = { id: a.id, material: a.material, process: a.process };
      return;
    }
    if (last.material === a.material && last.process === a.process) return;
    lastMFRef.current = { id: a.id, material: a.material, process: a.process };
    const colorName = (a.colorName ?? '').trim();
    if (!colorName) return;
    const hit = findComboByMF(combos, {
      colorName,
      material: a.material,
      process: a.process,
    });
    if (hit) {
      if (hit.colorCode !== a.colorCode) patch({ colorCode: hit.colorCode });
      dispatch({
        type: 'SHOW_TOAST',
        kind: 'ok',
        text: `命中常用组合 · 已贴默认色号 ${hit.colorCode}`,
      });
    }
  };

  // ===== 新组合候选 →「存为常用组合」（自定义值默认不回流，显式回写） =====
  const candidate = isComboCandidate(combos, {
    colorName: a.colorName ?? '',
    colorCode: a.colorCode ?? '',
    material: a.material,
    process: a.process,
  });

  const saveCandidate = () => {
    dispatch({
      type: 'SAVE_COMBO',
      draft: {
        colorName: a.colorName ?? '',
        colorCode: a.colorCode ?? '',
        material: a.material,
        process: a.process,
        hex: a.color.hex,
      },
    });
    dispatch({ type: 'SHOW_TOAST', kind: 'ok', text: '已存为常用组合（回写组合库）' });
  };

  return {
    /** 多组合候选接力中（色名下拉＝候选列表） */
    picking,
    /** Esc / blur 关浮层：清候选接力态 */
    clearPicking: () => setPicking(null),
    nameGroups,
    onPickName,
    codeGroups,
    onPickCode,
    termGroups,
    onPickTerm,
    onTermCommit,
    candidate,
    saveCandidate,
  };
}
