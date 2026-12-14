/**
 * 打点命令栈（MVP 只记「打点」，单步撤销、无 redo）。
 * 手动删除的标注从历史中遗忘，避免撤销复活已删除项。
 */

export interface History {
  undoStack: string[];
}

export const emptyHistory: History = { undoStack: [] };

export function pushCreate(h: History, id: string): History {
  return { undoStack: [...h.undoStack, id] };
}

/** 弹出最近一次打点的标注 id；空栈返回 null */
export function popUndo(h: History): { history: History; id: string } | null {
  if (h.undoStack.length === 0) return null;
  const undoStack = h.undoStack.slice(0, -1);
  return { history: { undoStack }, id: h.undoStack[h.undoStack.length - 1] };
}

/** 删除标注时从历史中移除 */
export function forget(h: History, id: string): History {
  return { undoStack: h.undoStack.filter((x) => x !== id) };
}
