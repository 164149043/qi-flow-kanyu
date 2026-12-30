import { closest, doorSwingSide, edges, isOpening, local, openingSpan } from '../../plan/schema.js';

// 手柄在图纸中定位，显示尺寸与命中半径按屏幕像素计算。
const cornerRadius = 5;
const gripWidth = 18;
const gripHeight = 10;

function nearOpening(objects, point, margin) {
  return objects.some((o) => {
    if (!isOpening(o)) return false;
    const [u, v] = local(o, point.x, point.y);
    const half = openingSpan(o) / 2;
    if (Math.abs(u) <= half + margin && Math.abs(v) <= margin + 3) return true;
    if (o.type === 'window' || Math.abs(u + half) > margin + 1.25) return false;
    const depth = doorSwingSide(o, objects) ? v : -v;
    return depth >= -margin && depth <= half * 2 + margin;
  });
}

function midGrip(edge, index, others, objects, scale, kind) {
  const [x, y, u, v] = edge;
  const size = Math.hypot(u - x, v - y) * scale;
  if (size < 60) return;
  const clearance = (gripWidth / 2 + 4) / scale;
  const crossing = others.filter(([a, b, c, d]) => Math.abs((u - x) * (d - b) - (v - y) * (c - a)) > 1e-6);
  // 中点被门窗或墙体交点占据时在本段内避让，仍无空间则不画中间手柄。
  for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) {
    if (Math.min(t, 1 - t) * size < 24) continue;
    const grip = { kind, index, x: x + (u - x) * t, y: y + (v - y) * t };
    if (!nearOpening(objects, grip, clearance) && !closest(grip, crossing, clearance)) return grip;
  }
}

export function handlesFor(selected, scale, objects = []) {
  if (!(selected?.w || selected?.type === 'wall')) return [];
  const lines = edges(selected);
  const corners = selected.w
    ? lines
    : [
        [selected.x, selected.y],
        [selected.x2, selected.y2],
      ];
  const handles = corners.map(([x, y], index) => ({ kind: 'corner', index, x, y }));
  if (selected.w && Math.min(selected.w, selected.h) * scale < 24) return handles;
  const others = objects.filter((o) => o !== selected && (o.w || o.type === 'wall')).flatMap(edges);
  lines.forEach((edge, index) => {
    const grip = midGrip(edge, index, others, objects, scale, selected.w ? 'side' : 'body');
    if (grip) handles.push(grip);
  });
  return handles;
}

function shortestSpan(o) {
  return o.w ? Math.min(o.w, o.h) : Math.hypot(o.x2 - o.x, o.y2 - o.y);
}

export function hitHandle(selected, p, scale, pointerType, objects = []) {
  let nearest = null;
  let distance = pointerType === 'touch' ? 17 : 10;
  for (const grip of handlesFor(selected, scale, objects)) {
    const d = Math.hypot(grip.x - p.x, grip.y - p.y) * scale;
    if (d > distance) continue;
    // 短墙仍留出可平移的中段。点在手柄中心时，其优先级高于贴边的门窗。
    if (grip.kind === 'corner' && d > shortestSpan(selected) * scale * 0.4) continue;
    if (d > cornerRadius && nearOpening(objects, p, 2 / scale)) continue;
    nearest = grip;
    distance = d;
  }
  return nearest;
}

export function paintHandles(c, selected, objects, scale, hover) {
  const handles = handlesFor(selected, scale, objects);
  if (!handles.length) return;
  const radius = Math.min(cornerRadius, Math.max(2, shortestSpan(selected) * scale * 0.33));
  const active = hover?.object === selected && hover.handle;
  const lines = edges(selected);
  for (const handle of handles) {
    const { kind, index, x, y } = handle;
    const hot = active?.kind === kind && active.index === index;
    c.save();
    c.translate(x, y);
    c.scale(1 / scale, 1 / scale);
    if (hot) {
      c.beginPath();
      c.arc(0, 0, 12, 0, Math.PI * 2);
      c.fillStyle = '#15856638';
      c.fill();
    }
    c.strokeStyle = hot ? '#ffffff' : '#116954';
    c.fillStyle = hot ? '#116954' : '#ffffff';
    c.lineWidth = 2;
    c.beginPath();
    if (kind === 'corner') {
      c.arc(0, 0, radius, 0, Math.PI * 2);
    } else {
      const [a, b, u, v] = lines[index];
      c.rotate(Math.atan2(v - b, u - a));
      c.roundRect(-gripWidth / 2, -gripHeight / 2, gripWidth, gripHeight, 4);
    }
    c.fill();
    c.stroke();
    if (kind !== 'corner') {
      c.fillStyle = c.strokeStyle;
      for (const offset of [-4, 0, 4]) c.fillRect(offset - 0.8, -2, 1.6, 4);
    }
    c.restore();
  }
}
