/**
 * 快捷键判定（纯函数，可单测）。
 * P3「Ctrl+Shift+Z 误触发撤销」修复：撤销只认 Ctrl/Cmd+Z（不含 Shift），
 * 与重做组合键 Ctrl/Cmd+Shift+Z 解耦——重做键位留给重做，绝不触发撤销。
 */

export interface KeyCombo {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * 焦点是否在文本输入控件内（input / textarea / contenteditable）。
 * P3「输入焦点内 Ctrl+Z 让位」：为 true 时 App 级快捷键一律让位给控件原生行为
 * （撤销/重做走输入框自己的历史栈，不 preventDefault、不删标注）。
 */
export function isTypingTarget(el: { tagName?: string; isContentEditable?: boolean } | null): boolean {
  if (!el) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable === true;
}

/** 撤销：Ctrl/Cmd+Z（无 Shift、无 Alt） */
export function isUndoHotkey(e: KeyCombo): boolean {
  return (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z';
}

/** 重做组合键：Ctrl/Cmd+Shift+Z（本模块不绑定行为，仅与撤销解耦） */
export function isRedoHotkey(e: KeyCombo): boolean {
  return (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z';
}
