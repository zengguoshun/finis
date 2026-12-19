import type { ImageDataLike } from '../core/color';
import type { Viewport } from '../core/viewport';

/** 全部坐标均为场景坐标（CSS px，导入「适应窗口」时一次性固定）。 */
export type Pt = { x: number; y: number };
export type Size = { w: number; h: number };
export type Rect = Pt & Size;

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface Annotation {
  id: string;
  /** 编号徽标 1..n，删除不重排 */
  index: number;
  anchor: Pt;
  /** 大写 #RRGGBB，可手改（手改后 RGB 同步） */
  color: { hex: string } & RgbColor;
  /** 荐色回填（Phase 2 E）：最近色卡自由色号/色名，如 cool-gray-20 / 冷灰色 20；未荐色时缺省 */
  colorCode?: string;
  colorName?: string;
  material: string;
  process: string;
  note: string;
  /** 预留字段（MVP 卡片不显示部件名称行） */
  partName?: string;
  /** 视图标记（汇总表「视图」列 / 标注卡视图标，Phase 4 B）：建标时按所属视图自动打标（P1 / P2 …） */
  view?: string;
  /** 卡片左上角；创建时由 layout 落位，拖动写回 */
  cardPos: Pt;
  // ZWORK-36 去收起化：collapsed 字段随收起态退役（卡片常驻展开，直接删字段；无工程落盘兼容负担）
  /** true = 锚点锁定（CLOWN 自动建标默认锁定），选中后点锁标可解锁微调 */
  anchorLocked?: boolean;
}

export interface Scene {
  /** 工作画布宽 ＝ 导出范围（ZWORK-34：产品图不再恒等于全幅，两侧列可落在图外） */
  width: number;
  /** 工作画布高 ＝ 导出范围 */
  height: number;
  /**
   * 产品图在场景坐标系中的矩形（ZWORK-34 ③④ 列几何基准）。
   * 缺省 {x:0, y:0, w:width, h:height}（导入即此值）；画布按需扩展时整体平移（applyExpand）。
   */
  imageRect?: Rect;
  bitmap: ImageBitmap;
  natural: { w: number; h: number };
  fitScale: number;
  /** 自然像素采样数据（点击取色 / 放大镜 / 框选均值，与 bitmap 同源；导入时生成） */
  sampleData?: ImageDataLike;
  annotations: Annotation[];
  selectedId: string | null;
  /** 一键整理后的工作表排版模式（缺省 = 自由落位，引线走拍板②折线） */
  layoutMode?: LayoutMode;
}

/** 多视图（Phase 4 B · ZWORK-23）：一视图一张产品图，新建标注编号跨视图顺延 */
export interface ViewDoc {
  id: string;
  /** 视图标记（P1 / P2 …）：新建标注缺省打此标（标注卡与汇总表「视图」属性同值） */
  label: string;
  scene: Scene;
  /** 该视图自己的缩放 / 平移，切换视图各自恢复 */
  viewport: Viewport;
}

export interface ExportInclude {
  image: boolean;
  cards: boolean;
  leaders: boolean;
}

/** Phase 2 F 导出引擎三格式 */
export type ExportFormat = 'png' | 'svg' | 'pdf';

/**
 * 纸面与导出设置（ZWORK-42 修订①：版式比例 / 方向切换退役，全局固定 A4 横版纸面）。
 * 三处 A4 口径统一：画布纸面页底 / 规格书 / 独立导出。
 */
export interface LayoutSettings {
  /** 导出 DPI 72–600（默认 300）：导出 = A4 横版纸面 × DPI / 72（300 DPI = 3508×2480px） */
  dpi: number;
}

export interface ExportOptions {
  /** 导出 DPI（72–600，钳制见 clampDpi）：导出 = A4 横版纸面 × DPI / 72 */
  dpi: number;
  include: ExportInclude;
  /** 去扩展名的图片名 */
  basename: string;
}

export type Tool = 'point' | 'select' | 'eyedropper' | 'boxpick';

/** 智能排版模式（CMF-FLOW 4 种排版模式；MVP：dual/left/right，surround 留位暂按 dual） */
export type LayoutMode = 'dual' | 'left' | 'right' | 'surround';
