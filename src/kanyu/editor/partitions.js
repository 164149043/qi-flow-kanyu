import { crosses, isItem } from '../../plan/schema.js';
import { areaOf, closedRooms, inside, sharedWalls } from './geometry.js';
import { edges, isOpening, openingSpan, roomRings, syncRooms } from './model.js';
import { binding, wallCutsOpening } from './constraints.js';

const eps = 1e-5;
export function supportsOpening(hosts, item) {
  return hosts.some((host) => {
    if (!host.w && host.type !== 'wall') return false;
    const link = binding([host], item);
    if (!link) return false;
    const [x, y, u, v] = link.line;
    return Math.min(link.t, 1 - link.t) * Math.hypot(u - x, v - y) >= openingSpan(item) / 2 - eps;
  });
}

export const wallLines = (objects) =>
  objects
    .filter((o) => o.w || o.type === 'wall')
    .flatMap(edges)
    .map(([x, y, x2, y2]) => ({ type: 'wall', x, y, x2, y2 }));

// 仅转换相连的矩形房间。避免一处新增隔墙改变另一处独立图形的编辑方式。
function connectedRooms(objects, roots) {
  const result = new Set(roots);
  const rects = objects.filter((o) => o.w);
  for (const a of result)
    for (const b of rects) {
      if (result.has(b)) continue;
      const w = (a.w + b.w) / 2 - Math.abs(a.x - b.x);
      const h = (a.h + b.h) / 2 - Math.abs(a.y - b.y);
      if ((Math.abs(w) < eps && h > eps) || (Math.abs(h) < eps && w > eps)) result.add(b);
    }
  return result;
}

export function asWalls(objects, roots = objects.filter((o) => o.w)) {
  const rects = connectedRooms(objects, roots);
  const solid = (o) => o.type === 'wall' && !o.virtual;
  const touches = (wall) =>
    [...rects].some((r) =>
      crosses(
        { x: r.x, y: r.y, width: r.w + 4 * eps, depth: r.h + 4 * eps, angle: 0 },
        [wall.x, wall.y],
        [wall.x2, wall.y2],
      ),
    );
  const active = new Set(objects.filter((o) => solid(o) && touches(o)));
  const walls = sharedWalls([...active, ...wallLines([...rects])]);
  const retained = objects.filter((o) => !rects.has(o) && !active.has(o));
  const hosts = [...retained, ...walls];
  if (objects.some((o) => isOpening(o) && supportsOpening(objects, o) && !supportsOpening(hosts, o)))
    return { error: '有门窗跨过墙体交点，请移动后再转换' };
  const prior = [...rects].map((o) => ({ x: o.x, y: o.y, type: o.type, uid: o.uid, rings: roomRings(o) }));
  return { objects: [...hosts, ...prior], converted: rects.size };
}

// 开放的短墙不改变矩形。只有实际形成多个围合区域后才转换，同一次撤销恢复整间房。
export function partitionedRooms(objects, wall) {
  const walls = objects.filter((o) => o.type === 'wall');
  return objects.filter((room) => {
    if (
      !room.w ||
      !crosses(
        { x: room.x, y: room.y, angle: 0, width: room.w, depth: room.h },
        [wall.x, wall.y],
        [wall.x2, wall.y2],
      )
    )
      return false;
    const rings = roomRings(room);
    const regions = closedRooms([...walls, ...wallLines([room])]);
    return regions.filter((face) => inside(rings, face)).length > 1;
  });
}

export function splitRange(room, axis) {
  const coords = roomRings(room)[0].map((p) => p[axis]);
  return { min: Math.min(...coords), size: Math.max(...coords) - Math.min(...coords) };
}

// 扫描所有轮廓。凹形房间可能有多段，按从上到下或从左到右的顺序让用户选择。
function chords(rings, axis, value) {
  const other = 1 - axis;
  const cuts = [];
  for (const ring of rings)
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length];
      if (Math.abs(a[axis] - value) < eps) cuts.push(a[other]);
      if (a[axis] > value !== b[axis] > value)
        cuts.push(a[other] + ((value - a[axis]) * (b[other] - a[other])) / (b[axis] - a[axis]));
    }
  const pos = (t) => (axis === 0 ? { x: value, y: t } : { x: t, y: value });
  const spans = [];
  cuts.sort((a, b) => a - b);
  for (let i = 1; i < cuts.length; i++) {
    const a = cuts[i - 1],
      b = cuts[i];
    if (b - a < eps) continue;
    const mid = pos((a + b) / 2),
      key = axis === 0 ? 'x' : 'y';
    if (![-eps, eps].every((delta) => inside(rings, { ...mid, [key]: value + delta }))) continue;
    if (spans.length && Math.abs(spans.at(-1)[1] - a) < eps) spans.at(-1)[1] = b;
    else spans.push([a, b]);
  }
  return spans.map(([a, b]) => ({ a: pos(a), b: pos(b) }));
}

export function previewSplit(objects, room, { axis, offset, part = 0, virtual = false, keep = -1 }) {
  if (!objects.includes(room) || !(room.w || room.rings) || ![0, 1].includes(axis))
    return { error: '请重新选择房间' };
  const { min, size } = splitRange(room, axis);
  if (!Number.isFinite(offset) || offset < 15 - eps || size - offset < 15 - eps)
    return { error: '分割线离边界太近，请调整距离' };
  const rings = roomRings(room);
  const options = chords(rings, axis, min + offset);
  const chord = options[part] || options[0];
  if (!chord) return { error: '这里没有可分割的室内空间' };
  const { a, b } = chord;
  const line = { type: 'wall', x: a.x, y: a.y, x2: b.x, y2: b.y };
  if (virtual) line.virtual = true;
  const fail = (error) => ({ ...chord, options, error });
  if (Math.hypot(a.x - b.x, a.y - b.y) < 4) return fail('这一段太短，请调整距离');
  if (wallCutsOpening(objects, line)) return fail('隔墙穿过门窗，请调整距离');
  if (!virtual && objects.some((o) => isItem(o) && crosses(o, [a.x, a.y], [b.x, b.y])))
    return fail('隔墙穿过家具，请先移开家具或调整距离');
  const plan = room.w ? asWalls(objects, [room]) : { objects: [...objects] };
  if (plan.error) return fail(plan.error);
  plan.objects.push(line);
  syncRooms(plan);
  const children = plan.objects.filter((o) => o.rings && inside(rings, o));
  const area = areaOf(rings);
  if (
    children.length !== 2 ||
    Math.abs(children.reduce((s, c) => s + areaOf(c.rings), 0) - area) > eps * Math.max(1, area)
  )
    return fail('无法单独分成两个区域，请换一段或调整方向');
  // 用分割线两侧的局部点判定左右，凹形房间的标签可能落在同一侧。
  const key = axis === 0 ? 'x' : 'y';
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const sides = [-eps, eps].map((d) =>
    children.find((o) => inside(o.rings, { ...middle, [key]: middle[key] + d })),
  );
  if (!sides[0] || !sides[1] || sides[0] === sides[1]) return fail('分割位置经过其他交点，请调整距离');
  for (const [i, c] of sides.entries()) {
    c.type = i === keep ? room.type : 'unassigned';
    if (i === keep && room.uid) c.uid = room.uid;
    else delete c.uid;
  }
  return {
    ...chord,
    options,
    objects: plan.objects,
    converted: plan.converted,
    sides,
    selected: sides[keep === 0 ? 1 : 0],
  };
}
