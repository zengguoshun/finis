# Finis · CMF 标注（参考 CMF-FLOW 3.8）

Finis 主链路：产品图点击打点 → 弹出 CMF 标注卡（自动取色 sRGB HEX）→ 折线引线 → 导出 PNG 成品。

## 快速开始

```bash
npm install
npm run dev        # 本地起服务（Vite，默认 http://localhost:5173）
```

1. 点击「导入图片」或拖拽产品图（JPG / PNG / WebP，≤ 20MB，最长边 ≤ 4096px）
2. 「打点」模式下点击部件 → 自动生成锚点并取色（3×3 邻域均值 → sRGB HEX）
3. 弹出标注卡：颜色（可手改）/ 材料 / 工艺 / 备注 + 编号徽标（数据模型预留 `partName`）
4. 折线引线自动连接锚点与卡片（水平段 24px + 转折段），拖卡实时跟随
5. 「导出」→ PNG（1x/2x/4x，默认 2x），文件名 `图片名-Finis-YYYYMMDD.png`

快捷键：`Esc` 逐级退出 · `Delete` 删除标注 · `Ctrl/Cmd+Z` 撤销最近一次打点 · `Enter` 完成卡片编辑

## 命令

```bash
npm test           # Vitest 单元测试（取色/几何/落位/导出尺寸，30 用例）
npm run build      # tsc --noEmit + vite build
npm run selftest   # 浏览器端到端自测（自动起 dev server，产出 out/*.png 截图与导出成品）
```

## 结构

技术方案见 issue 卡第 3 棒产出；视觉与状态规范以 `docs/cmf-mvp-interaction-spec.html`（交互稿 v1.1）为准。

```
src/core/     纯函数核心（取色 / 引线几何 / 卡片落位 / 导出 PNG / 撤销历史）
src/render/   Canvas 场景渲染（屏幕与导出同源：产品图 → 引线 → 卡片 → 锚点）
src/state/    useReducer + Context 单一数据源
src/components/ Toolbar / CanvasStage / Loupe / AnnotationCard / ExportDialog / Toast
tests/        Vitest 单元测试
scripts/      自测脚本与测试图生成
```

MVP 范围外（Phase 2/3）：无限画布、智能排版、CLOWN 自动建标、拾色荐色、材料/工艺库、
中英双语、深色主题、SVG 及六格式导出、旧工程兼容。
