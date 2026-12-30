import { crosses, edges, isItem } from '../../plan/schema.js';
import { openingConflict, wallCutsOpening } from './constraints.js';
import { areaOf, inside, roomOverlap } from './geometry.js';
import { roomRings, syncRooms } from './model.js';
import { asWalls } from './partitions.js';

const eps = 1e-7;
const overlap = '轮廓与已有房间重叠，请沿墙边绘制';
const throughWall = '轮廓内有墙体或分区线，请沿边界分开绘制';

// 把待画边变为横轴，沿它量出相交点与共线区间。投影长度始终使用图纸单位。
function axis(a, b) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = (b.x - a.x) / length,
    uy = (b.y - a.y) / length;
  const project = (x, y) => {
    const d = (y - a.y) * ux - (x - a.x) * uy;
    return [(x - a.x) * ux + (y - a.y) * uy, Math.abs(d) < eps ? 0 : d];
  };
  function hit(x, y, u, v) {
    const [p, s] = project(x, y),
      [q, t] = project(u, v);
    if (!s && !t) {
      const lo = Math.max(0, Math.min(p, q)),
        hi = Math.min(length, Math.max(p, q));
      if (hi - lo > eps) return { span: [lo, hi] };
    } else if (s > 0 !== t > 0) {
      const cut = p + ((q - p) * s) / (s - t);
      return { cut, crosses: s * t < 0 && cut > eps && cut < length - eps };
    }
  }
  return { length, hit, point: (t) => (t === length ? [b.x, b.y] : [a.x + t * ux, a.y + t * uy]) };
}

function uncovered(lo, hi, spans) {
  const pieces = [];
  for (const [a, b] of spans.sort((p, q) => p[0] - q[0])) {
    if (a >= hi) break;
    if (a - lo > eps) pieces.push([lo, a]);
    lo = Math.max(lo, b);
  }
  if (hi - lo > eps) pieces.push([lo, hi]);
  return pieces;
}

// 奇偶扫描得到室内区间。扣掉与轮廓共线的部分，贴边或只碰一个角均合法。
function enters(line, rings) {
  const cuts = [],
    boundary = [];
  for (const ring of rings)
    for (let i = 0; i < ring.length; i++) {
      const hit = line.hit(...ring[i], ...ring[(i + 1) % ring.length]);
      if (hit?.span) boundary.push(hit.span);
      else if (hit) cuts.push(hit.cut);
    }
  cuts.sort((a, b) => a - b);
  for (let i = 1; i < cuts.length; i += 2) {
    if (uncovered(Math.max(0, cuts[i - 1]), Math.min(line.length, cuts[i]), boundary).length) return true;
  }
  return false;
}

export function outlineEdgeIssue(objects, a, b) {
  const wall = { type: 'wall', x: a.x, y: a.y, x2: b.x, y2: b.y };
  const line = axis(a, b);
  if (!Number.isFinite(line.length) || line.length < eps) return '请移动到下一个墙角';
  if (wallCutsOpening(objects, wall)) return '墙体穿过门窗，请避开开口';
  for (const o of objects) {
    if (isItem(o) && crosses(o, [a.x, a.y], [b.x, b.y])) return '墙体穿过家具，请先移动家具';
    if ((o.w || o.rings) && enters(line, roomRings(o))) return overlap;
    if (o.type === 'wall') {
      const hit = line.hit(o.x, o.y, o.x2, o.y2);
      if (hit?.crosses) return '轮廓穿过已有墙体或分区线';
      if (hit?.span && o.virtual) return '这里已有分区线，请先调整分区线';
    }
  }
  return '';
}

// 起点也可能位于一条长墙的中途。略过同向直线上的续画点，避免在门洞处人为断墙。
function corners(points) {
  return points.filter((p, i) => {
    const prev = points.at(i - 1);
    const next = points[(i + 1) % points.length];
    const dx = p.x - prev.x,
      dy = p.y - prev.y;
    const ux = next.x - p.x,
      uy = next.y - p.y;
    const straight = dx * ux + dy * uy > 0 && Math.abs(dx * uy - dy * ux) <= eps * Math.hypot(dx, dy);
    return !straight;
  });
}

export function buildOutline(objects, outline, type = 'unassigned') {
  const points = corners(outline);
  if (points.length < 3) return { error: '请至少画出三个墙角' };
  // 兼容只存有墙线、尚未生成房间的旧图纸。
  if (!objects.some((o) => o.rings) && objects.filter((o) => o.type === 'wall').length >= 3) {
    const base = { objects };
    syncRooms(base);
    objects = base.objects;
  }
  const rings = [points.map((p) => [p.x, p.y])];
  const lines = [];
  for (const [i, a] of points.entries()) {
    const b = points[(i + 1) % points.length];
    const error = outlineEdgeIssue(objects, a, b);
    if (error) return { error };
    lines.push(axis(a, b));
  }
  const roots = [];
  for (const o of objects) {
    if (o.w || o.rings) {
      if (roomOverlap({ rings }, { rings: roomRings(o) })) return { error: overlap };
      if (o.w && edges(o).some((edge) => lines.some((line) => line.hit(...edge)?.span))) roots.push(o);
    }
    if (o.type === 'wall' && enters(axis(o, { x: o.x2, y: o.y2 }), rings)) return { error: throughWall };
  }
  // 只转换共边矩形所在的相连组。复用整段旧墙，不从门洞中间截断承载墙。
  const plan = roots.length ? asWalls(objects, roots) : { objects: [...objects] };
  if (plan.error) return plan;
  const walls = plan.objects.filter((o) => o.type === 'wall' && !o.virtual);
  for (const line of lines) {
    const used = walls.map((o) => line.hit(o.x, o.y, o.x2, o.y2)?.span).filter(Boolean);
    for (const [start, end] of uncovered(0, line.length, used)) {
      const [x, y] = line.point(start),
        [x2, y2] = line.point(end);
      plan.objects.push({ type: 'wall', x, y, x2, y2 });
    }
  }
  const oldConflicts = openingConflict(objects);
  if ([...openingConflict(plan.objects)].some((item) => !oldConflicts.has(item)))
    return { error: '新墙会影响门窗，请调整墙角' };
  const count = plan.objects.filter((o) => o.rings).length;
  syncRooms(plan);
  const faces = plan.objects.filter((o) => o.rings);
  const selected = faces.find((o) => inside(rings, o));
  const area = areaOf(rings);
  if (
    !selected ||
    faces.length !== count + 1 ||
    Math.abs(areaOf(selected.rings) - area) > eps * Math.max(1, area)
  )
    return { error: '轮廓未能单独围成一间房，请检查相邻墙体' };
  selected.type = type;
  return { objects: plan.objects, selected };
}
