import { useEffect, useRef } from 'react';
import { LOUPE_SIZE, LOUPE_SCALE } from '../core/constants';
import type { Pt } from '../types/annotation';

interface Props {
  /** 屏幕位置（stage 内 CSS px，左上角） */
  x: number;
  y: number;
  bitmap: ImageBitmap;
  /** 光标处场景坐标 */
  scenePt: Pt;
  fitScale: number;
  hex: string;
  /** 隐藏下方色值标签（拖锚点时由跨视图定位浮层承担色值展示，ref-14） */
  hideTag?: boolean;
}

/** 3.5× 放大镜（72×72px）＋ 中心十字 11px ＋ 3.5× HD 徽标 ＋ 下方色值标签（ref-14 口径） */
export default function Loupe({ x, y, bitmap, scenePt, fitScale, hex, hideTag }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = LOUPE_SIZE * dpr;
    canvas.height = LOUPE_SIZE * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;

    // 场景坐标 → 自然像素坐标，居中取景
    const cx = scenePt.x / fitScale;
    const cy = scenePt.y / fitScale;
    const sw = LOUPE_SIZE / LOUPE_SCALE;
    ctx.drawImage(bitmap, cx - sw / 2, cy - sw / 2, sw, sw, 0, 0, LOUPE_SIZE, LOUPE_SIZE);
  }, [bitmap, scenePt, fitScale]);

  return (
    <div className="loupe-wrap" style={{ left: x, top: y }}>
      <canvas ref={canvasRef} className="loupe-canvas" style={{ width: LOUPE_SIZE, height: LOUPE_SIZE }} />
      <div className="loupe-cross" />
      <div className="loupe-badge">3.5× HD</div>
      {!hideTag && <div className="loupe-tag">{hex} · sRGB</div>}
    </div>
  );
}
