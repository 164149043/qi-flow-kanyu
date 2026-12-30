import { edges, isOpening, openingSpan } from '../../plan/schema.js';

const eps = 1e-5;

// 把墙段裁到两条平行墙之间，再投到所选墙上。只截取实际挡住测量线的部分。
function shadow(line, near, far) {
  const { x, y, u, v, radius } = line;
  if (Math.max(y, v) < near - eps || Math.min(y, v) > far + eps) return;
  if (Math.abs(v - y) < eps) {
    if (Math.abs(y - near) < eps || Math.abs(y - far) < eps) return;
    return [Math.min(x, u), Math.max(x, u)];
  }
  const at = (h) => x + (u - x) * Math.max(0, Math.min(1, (h - y) / (v - y)));
  const a = at(near);
  const b = at(far);
  const pad = (radius * Math.abs(v - y)) / Math.hypot(u - x, v - y);
  return [Math.min(a, b) - pad, Math.max(a, b) + pad];
}

// 从共同投影里扣掉门窗与遮挡区间，选择最长连续空段的中点。
function visibleSpan(target, lines, openings) {
  const { lo, hi, y } = target;
  const near = Math.min(0, y);
  const far = Math.max(0, y);
  const blocked = [];
  for (const line of lines) {
    const interval = shadow(line, near, far);
    if (interval && interval[0] < hi && interval[1] > lo) blocked.push(interval);
  }
  for (const hole of openings) {
    if (Math.abs(hole.y) < eps || Math.abs(hole.y - y) < eps)
      blocked.push([hole.x - hole.radius, hole.x + hole.radius]);
  }
  let start = lo;
  let best = { width: 0 };
  const consider = (end) => {
    const width = end - start;
    if (width > best.width + eps) best = { width, middle: (start + end) / 2 };
  };
  for (const [a, b] of blocked.sort((m, n) => m[0] - n[0])) {
    if (a >= hi || start >= hi) break;
    consider(a);
    start = Math.max(start, b);
  }
  consider(hi);
  return best;
}

// X 顺墙、Y 垂直墙体。所有距离与端点均使用图纸单位，旋转仅影响方位名称。
export function wallSpacing(objects, wall, rotation = 0) {
  if (wall?.type !== 'wall' || wall.virtual) return [];
  const size = Math.hypot(wall.x2 - wall.x, wall.y2 - wall.y);
  if (!Number.isFinite(size) || size < eps) return [];
  const dx = (wall.x2 - wall.x) / size;
  const dy = (wall.y2 - wall.y) / size;
  const local = (x, y) => [(x - wall.x) * dx + (y - wall.y) * dy, (y - wall.y) * dx - (x - wall.x) * dy];
  const lines = [];
  const targets = [];
  const openings = [];
  for (const o of objects) {
    if (o === wall || o.virtual) continue;
    if (isOpening(o) && !o.detached) {
      const angle = ((o.angle || 0) * Math.PI) / 180;
      if (Math.abs(Math.sin(angle) * dx - Math.cos(angle) * dy) > eps) continue;
      const [x, y] = local(o.x, o.y);
      openings.push({ x, y, radius: openingSpan(o) / 2 });
    } else if (o.type === 'wall' || (o.type !== 'pen' && o.w)) {
      for (const [a, b, c, d] of edges(o)) {
        const [x, y] = local(a, b);
        const [u, v] = local(c, d);
        if (Math.hypot(u - x, v - y) < eps) continue;
        const line = { x, y, u, v, radius: (o.thickness || 5) / 2 };
        lines.push(line);
        if (Math.abs(y - v) > eps || Math.abs(y) < eps) continue;
        const lo = Math.max(0, Math.min(x, u));
        const hi = Math.min(size, Math.max(x, u));
        if (hi - lo > eps) targets.push({ ...line, lo, hi });
      }
    }
  }
  targets.sort((a, b) => Math.abs(a.y) - Math.abs(b.y) || b.radius - a.radius);
  const nx = -dy * Math.cos(rotation) - dx * Math.sin(rotation);
  const ny = dx * Math.cos(rotation) - dy * Math.sin(rotation);
  const horizontal = Math.abs(nx) + eps >= Math.abs(ny);
  const labels = horizontal ? ['左侧', '右侧'] : ['上方', '下方'];
  const result = [];
  for (const [i, label] of labels.entries()) {
    const sign = Math.sign(horizontal ? nx : ny) * (i ? 1 : -1);
    let best;
    for (const target of targets) {
      const distance = target.y * sign;
      if (distance <= 0) continue;
      if (best && distance > best.distance + eps) break;
      const span = visibleSpan(target, lines, openings);
      if (!span.width || (best && span.width <= best.width + eps)) continue;
      best = { ...span, distance, radius: target.radius };
    }
    if (!best) continue;
    const { middle, distance, radius } = best;
    const ux = -dy * sign || 0;
    const uy = dx * sign || 0;
    const a = { x: wall.x + dx * middle, y: wall.y + dy * middle };
    const b = { x: a.x + ux * distance, y: a.y + uy * distance };
    const clearance = Math.max(0, distance - (wall.thickness || 5) / 2 - radius);
    result.push({ label, ux, uy, distance, clearance, insetB: radius, a, b });
  }
  return result;
}
