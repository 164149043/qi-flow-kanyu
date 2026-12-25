import { doorSwingSide } from '../../plan/schema.js';
import { isItem, furniture, hitItem, corners, analyzeItems } from './furniture.js';
import { inside, coverage, closedRooms, areaOf } from './geometry.js';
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
export function syncRooms(ed) {
  const old = ed.objects.filter((o) => o.rings);
  const objects = ed.objects.filter((o) => !o.rings);
  const fresh = closedRooms(objects.filter((o) => o.type === 'wall'));
  for (const face of fresh) {
    const matches = old.filter((o) => inside(o.rings, face) || inside(face.rings, o));
    // 分割或合并时清除歧义用途，避免多个区域自动变成主卧。
    const prior = matches.length === 1 ? matches[0] : null;
    const unique =
      prior && fresh.filter((f) => inside(prior.rings, f) || inside(f.rings, prior)).length === 1;
    face.type = unique ? prior.type : 'unassigned';
    if (unique && prior.uid) face.uid = prior.uid;
    if (unique && prior === ed.selected) ed.selected = face;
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
export { edges, closest, isOpening, openingSpan } from '../../plan/schema.js';
function hitOpening(o, p, r, objects) {
  const a = (o.angle * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    x = p.x - o.x,
    y = p.y - o.y;
  const u = x * c + y * s,
    v = y * c - x * s,
    half = openingSpan(o) / 2;
  if (Math.abs(u) <= half && Math.abs(v) <= Math.max(r, 7)) return true;
  if (o.type === 'window') return false;
  const d = v * (doorSwingSide(o, objects) ? 1 : -1);
  return d >= 0 && d <= 2 * half && Math.abs(u + half) <= r;
}
export function pick(objects, p, r) {
  const rev = [...objects].reverse();
  return (
    rev.find((o) => isOpening(o) && hitOpening(o, p, r, objects)) ||
    rev.find((o) => isItem(o) && hitItem(o, p)) ||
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

// 独立隔墙可以有自由端点，仅作提示，不强制补墙。
export function freeEnds(objects) {
  const segments = objects.filter((o) => !o.virtual && (o.type === 'wall' || o.w)).flatMap(edges);
  const ends = [];
  segments.forEach((edge, i) => {
    for (const [x, y] of [edge.slice(0, 2), edge.slice(2)]) {
      if (!segments.some((other, j) => i !== j && closest({ x, y }, [other], 1e-5))) ends.push({ x, y });
    }
  });
  return ends;
}
