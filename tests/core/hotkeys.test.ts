import { describe, expect, it } from 'vitest';
import {
  isRedoHotkey,
  isTypingTarget,
  isUndoHotkey,
  type KeyCombo,
} from '../../src/core/hotkeys';

const combo = (over: Partial<KeyCombo>): KeyCombo => ({
  key: 'z',
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...over,
});

describe('isUndoHotkey（P3：Ctrl+Shift+Z 误触发撤销修复）', () => {
  it('Ctrl+Z = 撤销', () => {
    expect(isUndoHotkey(combo({ ctrlKey: true }))).toBe(true);
  });

  it('Cmd+Z = 撤销', () => {
    expect(isUndoHotkey(combo({ metaKey: true }))).toBe(true);
  });

  it('Ctrl+Shift+Z（重做组合键）不触发撤销', () => {
    expect(isUndoHotkey(combo({ ctrlKey: true, shiftKey: true }))).toBe(false);
  });

  it('Cmd+Shift+Z 同样不触发撤销', () => {
    expect(isUndoHotkey(combo({ metaKey: true, shiftKey: true }))).toBe(false);
  });

  it('Ctrl+Alt+Z 不触发撤销', () => {
    expect(isUndoHotkey(combo({ ctrlKey: true, altKey: true }))).toBe(false);
  });

  it('单独 Z / Shift+Z 不触发撤销', () => {
    expect(isUndoHotkey(combo({}))).toBe(false);
    expect(isUndoHotkey(combo({ shiftKey: true }))).toBe(false);
  });

  it('大小写不敏感', () => {
    expect(isUndoHotkey(combo({ ctrlKey: true, key: 'Z' }))).toBe(true);
  });
});

describe('isRedoHotkey（与撤销解耦的重做组合键）', () => {
  it('Ctrl+Shift+Z = 重做组合键', () => {
    expect(isRedoHotkey(combo({ ctrlKey: true, shiftKey: true }))).toBe(true);
  });

  it('Ctrl+Z 不是重做组合键（两键位互斥）', () => {
    expect(isRedoHotkey(combo({ ctrlKey: true }))).toBe(false);
    expect(
      isRedoHotkey(combo({ ctrlKey: true })) !== isUndoHotkey(combo({ ctrlKey: true })),
    ).toBe(true);
  });
});

describe('isTypingTarget（P3：输入焦点内 Ctrl+Z 让位）', () => {
  it('input / textarea 算输入焦点', () => {
    expect(isTypingTarget({ tagName: 'INPUT' })).toBe(true);
    expect(isTypingTarget({ tagName: 'TEXTAREA' })).toBe(true);
  });

  it('contenteditable 算输入焦点', () => {
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
  });

  it('普通元素与空目标不算输入焦点', () => {
    expect(isTypingTarget({ tagName: 'DIV' })).toBe(false);
    expect(isTypingTarget({ tagName: 'BUTTON' })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});
