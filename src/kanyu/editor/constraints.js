import { edges, closest, isOpening, openingSpan, syncRooms } from './model.js';
const eps = 1e-5;
const angle = ([x, y, u, v]) => (Math.atan2(v - y, u - x) * 180) / Math.PI;
const length = ([x, y, u, v]) => Math.hypot(u - x, v - y);
const clamp = (n, l, r) => Math.min(r, Math.max(l, n));
function offset([x, y, u, v], p) {
  const t = ((p.x - x) * (u - x) + (p.y - y) * (v - y)) / ((u - x) ** 2 + (v - y) ** 2 || 1);
  if (t < -eps || t > 1 + eps || Math.hypot(p.x - x - t * (u - x), p.y - y - t * (v - y)) > eps) return null;
  return clamp(t, 0, 1);
}
function hosts(objects) {
  return objects
    .filter((o) => o.w || o.type === 'wall')
    .flatMap((o) => edges(o).map((line, i) => ({ o, i, line })));
}
// 从实际共线关系重建绑定，旧图纸、撤销、复制均不依赖临时对象 ID。
export function binding(objects, opening) {
  if (opening.detached) return null;
  for (const h of hosts(objects)) {
    if (h.o.virtual) continue;
    const t = offset(h.line, opening);
    const diff = ((opening.angle - angle(h.line)) * Math.PI) / 180;
    if (t !== null && Math.abs(Math.sin(diff)) < eps) return { ...h, t, flip: Math.cos(diff) < 0 };
  }
  return null;
}
function follow(openings, changed) {
  for (const { item, links, span } of openings) {
    const host = links.find((h) => changed.has(h.o));
    if (!host) continue;
    const line = edges(host.o)[host.i];
    const [x, y, u, v] = line;
    if (span == null) delete item.span;
    else item.span = span;
    const limit = Math.min(0.5, openingSpan(item) / (2 * length(line) || 1));
    const t = clamp(host.t, limit, 1 - limit);
    if (length(line) >= 1 && openingSpan(item) > length(line)) item.span = length(line);
    Object.assign(item, {
      x: x + (u - x) * t,
      y: y + (v - y) * t,
      angle: (angle(line) + (host.flip ? 180 : 0) + 360) % 360,
    });
  }
}
export function slideOnHost(host, item, p) {
  const [x, y, u, v] = host.line;
  const margin = Math.min(0.5, openingSpan(item) / (2 * length(host.line) || 1));
  const t = clamp(
    ((p.x - x) * (u - x) + (p.y - y) * (v - y)) / ((u - x) ** 2 + (v - y) ** 2 || 1),
    margin,
    1 - margin,
  );
  item.x = x + (u - x) * t;
  item.y = y + (v - y) * t;
}
export function fitOpening(objects, item) {
  const host = binding(objects, item);
  if (host) slideOnHost(host, item, item);
}
// 同一条墙线可来自两个相邻房间，按投影判断门窗是否相交。
export function overlapsOpening(objects, item, original = item) {
  if (item.detached) return false;
  const a = (item.angle * Math.PI) / 180;
  const c = Math.cos(a),
    s = Math.sin(a);
  return objects.some((o) => {
    if (o === original || !isOpening(o) || o.detached) return false;
    if (item.type === 'entry' && o.type === 'entry') return false;
    const x = o.x - item.x,
      y = o.y - item.y;
    return (
      Math.abs(Math.sin(((o.angle - item.angle) * Math.PI) / 180)) < eps &&
      Math.abs(x * s - y * c) < eps &&
      Math.abs(x * c + y * s) < (openingSpan(item) + openingSpan(o)) / 2 - eps
    );
  });
}
export function sideAt(o, p, tolerance) {
  return edges(o).findIndex((edge) => closest(p, [edge], tolerance));
}
const vertical = (i) => i === 1 || i === 3;
const coord = (h) => h.line[vertical(h.i) ? 0 : 1];
const span = (h) =>
  vertical(h.i) ? [h.line[1], h.line[3]].sort((a, b) => a - b) : [h.line[0], h.line[2]].sort((a, b) => a - b);
function linkedSides(sides, root) {
  const matches = [root];
  for (const a of matches) {
    const [l, r] = span(a);
    for (const b of sides) {
      if (matches.includes(b) || vertical(b.i) !== vertical(a.i) || Math.abs(coord(a) - coord(b)) > eps)
        continue;
      const [s, t] = span(b);
      if (Math.min(r, t) - Math.max(l, s) > eps) matches.push(b);
    }
  }
  return matches;
}
// 每次指针移动都以按下时的几何关系计算，避免累计拖动误差。
export function beginEdit(objects, target, detach = false) {
  const all = hosts(objects);
  const openings = objects
    .filter((o) => isOpening(o) && !o.detached)
    .map((item) => {
      const links = [];
      for (const h of all) {
        if (h.o.virtual) continue;
        const t = offset(h.line, item),
          diff = ((item.angle - angle(h.line)) * Math.PI) / 180;
        if (t !== null && Math.abs(Math.sin(diff)) < eps) links.push({ ...h, t, flip: Math.cos(diff) < 0 });
      }
      return { item, links, span: item.span };
    });
  const original = new Map(all.map(({ o }) => [o, { ...o }]));
  const start = original.get(target);
  const changed = new Set([target]);
  const update = () => follow(openings, changed);
  const sides = all.filter((h) => h.o.w);
  const walls = all.filter((h) => h.o.type === 'wall');
  function resize(i, value) {
    const root = sides.find((h) => h.o === target && h.i === i);
    const group = detach ? [root] : linkedSides(sides, root);
    const axis = vertical(i) ? 'x' : 'y',
      size = vertical(i) ? 'w' : 'h';
    let delta = value - coord(root);
    for (const h of group) {
      const min = 15 - original.get(h.o)[size];
      delta = h.i === 1 || h.i === 2 ? Math.max(delta, min) : Math.min(delta, -min);
    }
    for (const h of group) {
      const old = original.get(h.o);
      h.o[axis] = old[axis] + delta / 2;
      h.o[size] = old[size] + (h.i === 1 || h.i === 2 ? delta : -delta);
      changed.add(h.o);
    }
    update();
  }
  function wall(next) {
    const line = edges(start)[0];
    Object.assign(target, next);
    if (!detach)
      for (const h of walls) {
        if (h.o === target) continue;
        const old = original.get(h.o);
        for (const suffix of ['', '2']) {
          const t = offset(line, { x: old['x' + suffix], y: old['y' + suffix] });
          if (t === null) continue;
          h.o['x' + suffix] = target.x + t * (target.x2 - target.x);
          h.o['y' + suffix] = target.y + t * (target.y2 - target.y);
          changed.add(h.o);
        }
      }
    update();
  }
  return { resize, wall, update };
}
export function setLength(ed, o, n) {
  if (!Number.isFinite(n) || n < 4 || o.type !== 'wall') return;
  const oldLength = Math.hypot(o.x2 - o.x, o.y2 - o.y);
  if (!oldLength) return;
  const k = n / oldLength;
  ed.change(() => {
    beginEdit(ed.objects, o).wall({ x2: o.x + (o.x2 - o.x) * k, y2: o.y + (o.y2 - o.y) * k });
    syncRooms(ed);
  });
}
export function paintDimensions(c, o, scale, rotation, units) {
  if (!o || (!o.w && o.type !== 'wall')) return;
  const lines = edges(o).slice(0, 2);
  for (const line of lines) {
    const size = length(line);
    if (size < 1) continue;
    const [x, y, u, v] = line,
      a = (angle(line) * Math.PI) / 180;
    const label = units ? (size / units).toFixed(2) + ' m' : +size.toFixed(1) + ' 单位';
    c.save();
    c.translate((x + u) / 2, (y + v) / 2);
    c.rotate(a);
    c.scale(1 / scale, 1 / scale);
    const half = (scale * size) / 2;
    c.strokeStyle = '#226556';
    c.lineWidth = 1.25;
    c.beginPath();
    c.moveTo(-half, -20);
    c.lineTo(half, -20);
    for (const side of [-half, half]) {
      c.moveTo(side, -9);
      c.lineTo(side, -26);
    }
    c.stroke();
    c.translate(0, -20);
    if (Math.cos(a + rotation) < -1e-6) c.rotate(Math.PI);
    c.font = '600 12px "Microsoft YaHei", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const width = c.measureText(label).width + 14;
    c.fillStyle = '#20594e';
    c.beginPath();
    c.roundRect(-width / 2, -10, width, 20, 5);
    c.fill();
    c.fillStyle = 'white';
    c.fillText(label, 0, 1);
    c.restore();
  }
}
