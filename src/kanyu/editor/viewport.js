import { corners, isItem } from './furniture.js';
import { edges, isOpening, openingFootprint, project } from './model.js';

// 直接投影图形，避免用旋转前的外接矩形估算斜墙，也不把盘心当作图纸的一部分。
export function drawingFrame(objects, center, rotation, image, draft = []) {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  function include(x, y, margin = 0) {
    const p = project({ x, y }, center, rotation);
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    left = Math.min(left, p.x - margin);
    right = Math.max(right, p.x + margin);
    top = Math.min(top, p.y - margin);
    bottom = Math.max(bottom, p.y + margin);
  }
  if (image) {
    for (const x of [image.left, image.left + image.width])
      for (const y of [image.top, image.top + image.height]) include(x, y);
  }
  for (const p of draft) include(p.x, p.y);
  for (const o of objects) {
    if (o.type === 'pen') {
      for (const [x, y] of o.points) include(x, y, 1);
    } else if (o.type === 'wall') {
      const half = (o.thickness || 5) / 2;
      include(o.x, o.y, half);
      include(o.x2, o.y2, half);
    } else if (o.w) {
      for (const [x, y] of edges(o)) include(x, y, 2.5);
    } else if (o.rings) {
      for (const [x, y] of o.rings[0]) include(x, y);
    } else if (isItem(o)) {
      for (const [x, y] of corners(o)) include(x, y);
    } else if (isOpening(o)) {
      for (const box of openingFootprint(o, objects)) for (const [x, y] of corners(box)) include(x, y, 3);
    } else include(o.x, o.y);
  }
  if (left === Infinity) return null;
  return { x: (left + right) / 2, y: (top + bottom) / 2, w: right - left, h: bottom - top };
}

// 留出底部工具栏与外侧标尺。小户型留有继续往外画的空间，空白画布沿用初始比例。
export function editView(w, h, frame, toolbar) {
  if (!frame) return { scale: Math.max(0.25, Math.min(w, h - 58) / 570), offsetX: 0, offsetY: -22 };
  const bar = Math.min(h / 3, toolbar);
  const margin = Math.max(23, Math.min(48, Math.min(w, h - bar) * 0.085));
  const scale = Math.min(
    2.5,
    Math.max(1, w - 2 * margin) / Math.max(1, frame.w),
    Math.max(1, h - bar - 2 * margin) / Math.max(1, frame.h),
  );
  return { scale, offsetX: -frame.x * scale, offsetY: -frame.y * scale - bar / 2 };
}

// 选中的目标已被平移出画面时，按当前视野缩放，避免突然跳回旧选区。
export function zoomFocus(stage, center, selection, toolbar) {
  const { w, h, scale, rotation, offsetX, offsetY } = stage;
  if (selection) {
    const p = project(
      selection.type === 'wall'
        ? { x: (selection.x + selection.x2) / 2, y: (selection.y + selection.y2) / 2 }
        : selection,
      center,
      rotation,
    );
    const x = w / 2 + offsetX + p.x * scale;
    const y = h / 2 + offsetY + p.y * scale;
    if (x >= 0 && x <= w && y >= 0 && y <= h - toolbar) return { x, y };
  }
  return { x: w / 2, y: (h - toolbar) / 2 };
}
