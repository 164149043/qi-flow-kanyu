import { edges, isOpening, openingSpan } from '../../plan/schema.js';
import { binding, openingIssue } from './constraints.js';

const eps = 1e-5;
const clean = (n) => (Math.abs(n) < eps ? 0 : n);

// 将相交的实体墙投影到宿主墙上，只保留门窗中心两侧最近的接点。
function limits(objects, origin, ux, uy, size, center) {
  let lo = 0,
    hi = size,
    atCenter = false;
  const side = (x, y) => (y - origin.y) * ux - (x - origin.x) * uy;
  for (const wall of objects) {
    if (wall.virtual || !(wall.w || wall.type === 'wall')) continue;
    for (const [x, y, u, v] of edges(wall)) {
      const a = clean(side(x, y)),
        b = clean(side(u, v));
      if (a * b > 0 || (a === 0 && b === 0)) continue;
      const t = a / (a - b);
      const along = (x + (u - x) * t - origin.x) * ux + (y + (v - y) * t - origin.y) * uy;
      if (along <= eps || along >= size - eps) continue;
      if (along < center - eps) lo = Math.max(lo, along);
      else if (along > center + eps) hi = Math.min(hi, along);
      else atCenter = true;
    }
  }
  // 旧图纸的开口可能正压在交点上。选择较长的半段，让用户可以移回墙内。
  if (atCenter) {
    if (hi - center >= center - lo) lo = center;
    else hi = center;
  }
  return { lo, hi };
}

// 屏幕上的左端或上端始终为起点。翻转门扇或反向画墙不会交换标注。
export function openingPosition(objects, item, rotation = 0) {
  if (!item || !isOpening(item) || ![item.x, item.y, rotation].every(Number.isFinite)) return null;
  const host = binding(objects, item);
  if (!host) return null;
  const [x, y, u, v] = host.line;
  const size = Math.hypot(u - x, v - y),
    span = openingSpan(item);
  if (!Number.isFinite(size) || size < eps || !Number.isFinite(span) || span <= 0) return null;
  const dx = (u - x) / size,
    dy = (v - y) / size;
  const sx = dx * Math.cos(rotation) - dy * Math.sin(rotation);
  const sy = dx * Math.sin(rotation) + dy * Math.cos(rotation);
  const horizontal = Math.abs(sx) + 1e-10 >= Math.abs(sy);
  const reverse = (horizontal ? sx : sy) < 0;
  const origin = reverse ? { x: u, y: v } : { x, y };
  const ux = (reverse ? -dx : dx) || 0,
    uy = (reverse ? -dy : dy) || 0;
  const center = (item.x - origin.x) * ux + (item.y - origin.y) * uy;
  const { lo, hi } = limits(objects, origin, ux, uy, size, center);
  const at = (t) => ({ x: origin.x + ux * t, y: origin.y + uy * t });
  return {
    a: at(lo),
    b: at(hi),
    ux,
    uy,
    start: clean(center - lo - span / 2),
    end: clean(hi - center - span / 2),
    span,
    length: hi - lo,
    startLabel: horizontal ? '左端' : '上端',
    endLabel: horizontal ? '右端' : '下端',
  };
}

export function moveOpening(objects, item, rotation, fromEnd, distance) {
  const pos = openingPosition(objects, item, rotation);
  if (!pos) return { error: '请先把门窗吸附到实体墙上' };
  if (!Number.isFinite(distance) || distance < 0) return { error: '距离应为非负数' };
  const available = pos.length - pos.span;
  if (available < -eps) return { error: '两接点间的墙长不足，请先缩小开口宽度' };
  if (distance > available + eps) return { error: '距离过大，门窗会越过墙端或交点' };
  const start = Math.max(0, Math.min(available, fromEnd ? available - distance : distance));
  const along = start + pos.span / 2;
  const x = pos.a.x + pos.ux * along,
    y = pos.a.y + pos.uy * along;
  const error = openingIssue(objects, { ...item, x, y }, item);
  return error ? { error } : { x, y };
}
