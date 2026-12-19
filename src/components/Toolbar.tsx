import { useRef } from 'react';
import { useAppDispatch, useAppState } from '../state/store';
import type { Tool } from '../types/annotation';

interface Props {
  onImportFile: (file: File) => void;
  /** CLOWN 自动建标（Phase 2 D）：导入 CLOWN 通道图按色块建标 */
  onClownFile: (file: File) => void;
  onExportClick: () => void;
}

/**
 * 顶部工具栏（ZWORK-42 分组整理）：视觉分隔线 .tb-sep 分组，所有按钮保留 .btn 类与
 * 现有 title（ZWORK-37 快捷键 hover 提示口径不破，自测 :has-text 选择器零影响）。
 *
 * 分组表（合并态）：
 * 品牌 | 工程 | 工具（打点 · 选择 · 吸管）| 整理 | 建标 | 浮层（颜色库）| 表册 | 出口（spacer·zoom·导出）
 * - 「版式」浮层按钮随修订①退役（DPI 移入导出弹窗，比例/方向全局固定 A4 横）；
 * - 「导入图片」留工程组位（ZWORK-37 启动屏「新建/打开」落地后由其工程入口承接）；
 * - 「框选」留工具组位（ZWORK-41 并入吸管拖动后移除）。
 */
export default function Toolbar({ onImportFile, onClownFile, onExportClick }: Props) {
  const { tool, scene, view, summaryOpen, floatPanel } = useAppState();
  const dispatch = useAppDispatch();
  const fileRef = useRef<HTMLInputElement>(null);
  /** 单文件输入复用：记录由哪个按钮触发（导入产品图 / CLOWN 建标） */
  const pendingRef = useRef<'image' | 'clown'>('image');

  const setTool = (t: Tool) => dispatch({ type: 'SET_TOOL', tool: t });

  const pickFile = (kind: 'image' | 'clown') => {
    pendingRef.current = kind;
    fileRef.current?.click();
  };

  return (
    <header className="toolbar">
      <div className="logo">Finis · CMF 标注</div>
      {/* 工程组 */}
      <button
        className={`btn ${scene ? '' : 'primary'}`}
        onClick={() => pickFile('image')}
      >
        导入图片
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          const kind = pendingRef.current;
          if (f) (kind === 'clown' ? onClownFile : onImportFile)(f);
          e.target.value = '';
        }}
      />
      <span className="tb-sep" aria-hidden="true" />
      {/* 工具组 */}
      <button
        className={`btn ${tool === 'point' ? 'on' : ''}`}
        onClick={() => setTool('point')}
      >
        ✦ 打点
      </button>
      <button
        className={`btn ${tool === 'select' ? 'on' : ''}`}
        onClick={() => setTool('select')}
      >
        选择
      </button>
      <button
        className={`btn ${tool === 'eyedropper' ? 'on' : ''}`}
        title="吸管取色：移动实时预览（放大镜＋色值），单击取色——编辑中的卡片写入 C 行，否则建新标"
        onClick={() => setTool('eyedropper')}
      >
        吸管
      </button>
      <button
        className={`btn ${tool === 'boxpick' ? 'on' : ''}`}
        title="框选取色：拖出选区取区域均值——松手建新标（锚点落框中心）；按住 Alt 松手更新选中卡片的 C 行"
        onClick={() => setTool('boxpick')}
      >
        框选
      </button>
      <span className="tb-sep" aria-hidden="true" />
      {/* 整理组 */}
      <button
        className="btn"
        title="按锚点方位自动分组、排序与间距：卡片不重叠（同列间距 ≥16px）、引线水平对齐（左右双列）"
        disabled={!scene || scene.annotations.length === 0}
        onClick={() => {
          dispatch({ type: 'AUTO_LAYOUT' });
          dispatch({ type: 'SHOW_TOAST', kind: 'ok', text: '已按左右双列整理标注卡' });
        }}
      >
        一键整理
      </button>
      {/* ZWORK-36 去收起化：「全展开/全收起」按钮（ZWORK-29）随收起态退役——卡体常驻展开，
          无收起态可管理；历史演化：ZWORK-29 曾有全展开/全收起＋自动整理，ZWORK-36 移除 */}
      <span className="tb-sep" aria-hidden="true" />
      {/* 建标组 */}
      <button
        className="btn"
        title="CLOWN 自动建标：导入 KeyShot/Blender CLOWN 通道图，按色块自动生成标注（每色块一锚点＋标注卡，锚点取色块中心色值并锁定，选中锚点点锁标可解锁微调）。已有产品图时 CLOWN 图需与其同尺寸。"
        onClick={() => pickFile('clown')}
      >
        CLOWN 建标
      </button>
      <span className="tb-sep" aria-hidden="true" />
      {/* 浮层组（ZWORK-42）：颜色库浮层开关；同一时刻至多一个浮层，再点收起 */}
      <button
        className={`btn ${floatPanel === 'colorLib' ? 'on' : ''}`}
        title="颜色库浮层：荐色（ΔE00 最近色卡）、色卡检索、导入 CSV / JSON 色卡；可拖动，再点收起"
        disabled={!scene}
        onClick={() => dispatch({ type: 'TOGGLE_FLOAT_PANEL', panel: 'colorLib' })}
      >
        颜色库
      </button>
      <span className="tb-sep" aria-hidden="true" />
      {/* 表册组 */}
      <button
        className={`btn ${summaryOpen ? 'on' : ''}`}
        title="CMF 规格汇总表：与标注卡 C/M/F/N 映射一致，超出页高自动分页；点行定位标注、点标注高亮行（ID 关联），双击行打开属性编辑，右键删除 / 收回数据库 / 快速定位标签"
        disabled={!scene}
        onClick={() => dispatch({ type: 'SET_SUMMARY_OPEN', open: !summaryOpen })}
      >
        汇总表
      </button>
      <button
        className="btn"
        title="规格书（多页贯通）：一键生成封面 → 多视图标注页 → CMF 汇总表页 → 签核尾页（A4 横版 297×210），同画布滚动浏览，导出 PDF 含全部页面"
        disabled={!scene}
        onClick={() => dispatch({ type: 'OPEN_BOOK' })}
      >
        规格书
      </button>
      <div className="spacer" />
      <div className="zoom" title="视图缩放（100% = 画布显示尺寸 1:1）">
        {scene ? `${Math.round(view.zoom * 100)}%` : '100%'}
      </div>
      <button className="btn primary" onClick={onExportClick}>
        导出
      </button>
    </header>
  );
}
