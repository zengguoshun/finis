import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// base 条件化（ZWORK-32）：构建产物适配 GitHub Pages 子路径 /finis/，
// dev server 与全部 selftest/playwright 本地脚本保持根路径不变
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/finis/' : '/',
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
}));
