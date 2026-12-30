import { doorSwingSide, local } from '../../plan/schema.js';
import { isItem, furniture, corners, analyzeItems } from './furniture.js';
import { inside, coverage, closedRooms, areaOf, roomOverlap } from './geometry.js';
import { ROOM_TYPES, posToGong } from '../core/fengshui/geju.js';

export { sample } from '../../plan/schema.js';
export const labels = {
  unassigned: '待定',
  wall: '墙体',
  entry: '入户门',
  door: '内门',
  window: '窗户',
  pen: '笔迹',
};
export const title = (o) =>
  o.virtual ? '功能分区线' : ROOM_TYPES[o.type]?.name || furniture[o.type]?.name || labels[o.type];
export function project({ x, y }, center, rotation, scale = 1) {
  const a = x - center.x,
    b = y - center.y,
    c = Math.cos(rotation),
    s = Math.sin(rotation);
  return { x: (a * c - b * s) / scale, y: (a * s + b * c) / scale };
}
export function roomRings(o) {
  if (o.rings) return o.rings;
  if (o.w) return [edges(o).map(([x, y]) => [x, y])];
  return [];
}
export function furnitureReport(objects, center, rotation, scale, radius, bazhai, yearFx) {
  const regions = objects
    .filter((o) => o.w || o.rings)
    .map((o) => ({ name: title(o), rings: roomRings(o), derived: !!o.rings }));
  return analyzeItems(
    objects,
    regions,
    (o) => project(o, center, rotation, scale),
    rotation,
    bazhai,
    yearFx,
    radius,
  );
}
// 移动共墙可跨过旧标注点。按新旧区域的重叠关系分组，只有同组房间
// 一一对应且解唯一时才沿用用途。分割、合并或交叉重划只影响本组。
function matchRooms(old, fresh) {
  const previous = new Set(old);
  const links = new Map();
  const boxes = new Map();
  for (const face of [...old, ...fresh]) {
    const ring = face.rings[0] ?? [];
    const xs = ring.map(([x]) => x),
      ys = ring.map(([, y]) => y);
    boxes.set(face, { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) });
    links.set(face, new Set());
  }
  for (const prior of old) {
    const a = boxes.get(prior);
    for (const face of fresh) {
      const b = boxes.get(face);
      if (a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t || !roomOverlap(prior, face)) continue;
      links.get(prior).add(face);
      links.get(face).add(prior);
    }
  }
  const matched = new Map();
  const seen = new Set();
  for (const face of fresh) {
    if (seen.has(face)) continue;
    const group = new Set([face]);
    const pending = new Set();
    for (const f of group) {
      seen.add(f);
      if (previous.has(f)) pending.add(f);
      for (const neighbour of links.get(f)) group.add(neighbour);
    }
    if (pending.size * 2 !== group.size) continue;
    // 每次只认领唯一候选。若剩余关系构成环，不按遍历顺序猜测用途。
    const pairs = [];
    while (pending.size) {
      const prior = [...pending].find((o) => links.get(o).size === 1);
      if (!prior) break;
      const [next] = links.get(prior);
      pending.delete(prior);
      pairs.push([next, prior]);
      for (const other of links.get(next)) links.get(other).delete(next);
    }
    if (!pending.size) for (const [next, prior] of pairs) matched.set(next, prior);
  }
  return matched;
}

export function syncRooms(ed) {
  const old = ed.objects.filter((o) => o.rings);
  const objects = ed.objects.filter((o) => !o.rings);
  const fresh = closedRooms(objects.filter((o) => o.type === 'wall'));
  const matched = matchRooms(old, fresh);
  for (const face of fresh) {
    const prior = matched.get(face);
    face.type = prior?.type ?? 'unassigned';
    if (prior?.uid) face.uid = prior.uid;
    if (prior && prior === ed.selected) ed.selected = face;
  }
  ed.objects = [...objects, ...fresh];
  if (ed.selected?.rings && !fresh.includes(ed.selected)) ed.selected = null;
}
export function evaluatePlan(objects, center, rotation, scale, radius) {
  const rooms = objects
    .filter((o) => ROOM_TYPES[o.type])
    .map((o, id) => {
      const rings = roomRings(o);
      const projected = rings.map((ring) =>
        ring.map(([x, y]) => {
          const p = project({ x, y }, center, rotation, scale);
          return [p.x, p.y];
        }),
      );
      return {
        ...o,
        id,
        elem: ROOM_TYPES[o.type].elem,
        ...project(o, center, rotation, scale),
        area: areaOf(rings),
        coverage: coverage(projected, radius),
      };
    });
  const entry = objects.find((o) => o.type === 'entry');
  const p = entry && project(entry, center, rotation, scale);
  return { rooms, doorGua: p && Math.hypot(p.x, p.y) >= radius ? posToGong(p.x, p.y, radius) : null };
}
import { edges, closest, isOpening, openingSpan } from '../../plan/schema.js';
export { edges, closest, freeEnds, isOpening, openingSpan } from '../../plan/schema.js';
// 与家具相同的有向矩形（角度制），用于全图范围、房间名和尺寸标注避让。
export function openingFootprint(o, objects) {
  const width = openingSpan(o);
  if (o.type === 'window') return [{ x: o.x, y: o.y, angle: o.angle, width, depth: 6 }];
  const a = (o.angle * Math.PI) / 180;
  const side = doorSwingSide(o, objects) ? 1 : -1;
  const box = (shift, w, depth) => ({
    x: o.x - shift * Math.sin(a),
    y: o.y + shift * Math.cos(a),
    angle: o.angle,
    width: w,
    depth,
  });
  const boxes = [box((side * width) / 2, width, width)];
  if (o.type === 'entry') boxes.push(box(-side * 11.5, 12, 11));
  return boxes;
}

// 与 paintPlan 的局部坐标一致。洞口的命中区不能沿墙越过两端，否则会抢走相邻墙段。
function openingGap(o, p, reach, objects, editing) {
  const [u, v] = local(o, p.x, p.y);
  const span = openingSpan(o),
    half = span / 2;
  const insideSpan = Math.abs(u) <= half + 1e-7;
  if (o.type === 'window') {
    // 触摸容差从中心线算起，缩放到很大时仍保留最外侧窗框（3 + 1.3 / 2）。
    if (!insideSpan || Math.abs(v) > Math.max(reach, 3.65)) return Infinity;
    return Math.max(0, Math.abs(v) - 3.65);
  }
  const mouth = insideSpan ? Math.abs(v) : Infinity;
  if (mouth === 0 || Math.abs(u) > half + reach + 2.5 || Math.abs(v) > span + reach + 17) return mouth;
  const x = u + half,
    y = doorSwingSide(o, objects) ? v : -v;
  if (Math.hypot(x, y) <= 2.5) return 0;
  const leaf = y >= 0 && y <= span ? Math.abs(x) : Infinity;
  let gap = Math.min(mouth, leaf <= Math.max(reach, 1.25) ? leaf - 1.25 : Infinity);
  // 开门弧只在选取时响应，橡皮擦不额外扩大到辅助虚线和方向箭头。
  if (editing) {
    if (x >= 0 && y >= 0) {
      const arc = Math.abs(Math.hypot(x, y) - span) - 0.6;
      if (arc <= Math.min(reach / 2, span / 6)) gap = Math.min(gap, arc);
    }
    if (o.type === 'entry' && y >= -17 && y <= -6 && Math.abs(u) <= ((-y - 6) * 6) / 11) return 0;
  }
  return Math.max(0, gap);
}

// 先比图形实际距离。同一位置上，门窗画在家具之上，选中的家具画在其他家具之上。
export function pickFixture(objects, p, reach, selection) {
  let best;
  for (let i = objects.length - 1; i >= 0; i--) {
    const object = objects[i];
    const opening = isOpening(object);
    let gap;
    if (opening) {
      gap = openingGap(object, p, reach, objects, !!selection);
      if (gap > reach) continue;
    } else if (isItem(object)) {
      const [u, v] = local(object, p.x, p.y);
      gap = Math.hypot(
        Math.max(0, Math.abs(u) - object.width / 2),
        Math.max(0, Math.abs(v) - object.depth / 2),
      );
      if (gap <= 1e-7) gap = 0;
      if (gap > (selection?.touch ? reach / 2 : 0)) continue;
    } else continue;
    if (!Number.isFinite(gap)) continue;
    const above = !best || (opening !== best.opening ? opening : object === selection?.selected);
    if (!best || gap < best.gap - 1e-7 || (Math.abs(gap - best.gap) < 1e-7 && above))
      best = { object, gap, opening };
  }
  return best;
}

export function pick(objects, p, r) {
  return pickFixture(objects, p, r)?.object || pickBackground(objects, p, r);
}

export function pickBackground(objects, p, r) {
  const rev = [...objects].reverse();
  return (
    rev.find(
      (o) =>
        !isItem(o) &&
        !isOpening(o) &&
        !o.rings &&
        !o.w &&
        !edges(o).length &&
        Math.hypot(o.x - p.x, o.y - p.y) < Math.max(r, 17),
    ) ||
    rev.find((o) => !o.w && closest(p, edges(o), Math.max(r, (o.thickness || 0) / 2))) ||
    rev.find(
      (o) => o.w && Math.abs(o.x - p.x) <= o.w / 2 + r / 2 && Math.abs(o.y - p.y) <= o.h / 2 + r / 2,
    ) ||
    rev.find((o) => o.rings && inside(o.rings, p))
  );
}
export function bounds(objects) {
  const pts = objects.flatMap((o) =>
    isItem(o)
      ? corners(o)
      : o.type === 'pen'
        ? o.points
        : o.w
          ? [
              [o.x - o.w / 2, o.y - o.h / 2],
              [o.x + o.w / 2, o.y + o.h / 2],
            ]
          : [
              [o.x, o.y],
              [o.x2 ?? o.x, o.y2 ?? o.y],
            ],
  );
  if (!pts.length) return { x: 0, y: 0, w: 0, h: 0 };
  const xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1]);
  const l = Math.min(...xs),
    t = Math.min(...ys),
    w = Math.max(...xs) - l,
    h = Math.max(...ys) - t;
  return { x: l + w / 2, y: t + h / 2, w, h };
}
