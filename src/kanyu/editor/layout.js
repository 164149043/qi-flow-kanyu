import { edges, roomRings, title, openingSpan } from './model.js';
import { corners } from './furniture.js';
import { inside } from './geometry.js';

const EPS = 1e-6;
const parallelLimit = Math.sin((5 * Math.PI) / 180);
const sub = ([x, y], [u, v]) => [x - u, y - v];
const dot = ([x, y], [u, v]) => x * u + y * v;
const cross = ([x, y], [u, v]) => x * v - y * u;
const at = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const len = (a, b) => Math.hypot(...sub(a, b));
const segments = (poly) => poly.map((p, i) => [p, poly[(i + 1) % poly.length]]);
const center = (o) => [o.x, o.y];
const distance = (n, units) => (units ? (n / units).toFixed(2) + ' 米' : +n.toFixed(1) + ' 图纸单位');
function frame([a, b]) {
  const size = len(a, b),
    u = sub(b, a).map((v) => v / size),
    v = [-u[1], u[0]];
  return {
    size,
    local: (p) => [dot(sub(p, a), u), dot(sub(p, a), v)],
    world: (x, y) => [a[0] + x * u[0] + y * v[0], a[1] + x * u[1] + y * v[1]],
  };
}
export function opening(o) {
  const a = (o.angle * Math.PI) / 180,
    r = openingSpan(o) / 2;
  return [-r, r].map((t) => [o.x + t * Math.cos(a), o.y + t * Math.sin(a)]);
}
function parallel([[x, y], [u, v]]) {
  return Math.abs(y - v) <= parallelLimit * Math.hypot(x - u, y - v) + EPS;
}
function merge(intervals) {
  const out = [];
  for (const [a, b] of intervals.sort((a, b) => a[0] - b[0])) {
    if (b - a < EPS) continue;
    if (out.length && a <= out.at(-1)[1] + EPS) out.at(-1)[1] = Math.max(out.at(-1)[1], b);
    else out.push([a, b]);
  }
  return out;
}
// 把贴合墙线的门窗投影到墙上，切出开口。共用墙的两条重合边都必须切开。
export function cutWalls(walls, openings) {
  return walls.flatMap((line) => {
    const { size, local, world } = frame(line);
    const cuts = [];
    for (const hole of openings) {
      const pair = hole.map(local);
      if (!parallel(pair) || pair.some((p) => Math.abs(p[1]) > 3)) continue;
      const [l, r] = pair.map((p) => p[0]).sort((a, b) => a - b);
      cuts.push([Math.max(0, l), Math.min(size, r)]);
    }
    let start = 0;
    const pieces = [];
    for (const [l, r] of merge(cuts)) {
      if (l > start + EPS) pieces.push([world(start, 0), world(l, 0)]);
      start = r;
    }
    if (size > start + EPS) pieces.push([world(start, 0), world(size, 0)]);
    return pieces;
  });
}
// 沿门洞法线检查视线。以墙和目标端点分段，逐段检查第一处交点，保留未被遮挡的宽度。
function sight(source, target, solid, isBed) {
  const { size, local, world } = frame(source);
  const points = target.map(local);
  if (!isBed && !parallel(points)) return null;
  const sign = Math.sign(points.reduce((n, p) => n + p[1], 0));
  if (points.some((p) => p[1] * sign <= EPS)) return null;
  const x = points.map((p) => p[0]),
    lo = Math.max(0, Math.min(...x)),
    hi = Math.min(size, Math.max(...x));
  if (hi - lo <= EPS) return null;
  const goal = isBed ? segments(points) : [points];
  const walls = solid
    .map((seg) => seg.map(local))
    .filter(([a, b]) => Math.max(a[0], b[0]) > lo && Math.min(a[0], b[0]) < hi);
  const cuts = [lo, hi, ...points.map((p) => p[0]), ...walls.flat().map((p) => p[0])]
    .filter((t) => t >= lo && t <= hi)
    .sort((a, b) => a - b);
  function first(lines, t) {
    let nearest = Infinity;
    for (const [[a, b], [c, d]] of lines) {
      if (t < Math.min(a, c) || t > Math.max(a, c) || Math.abs(c - a) < EPS) continue;
      const z = sign * (b + ((d - b) * (t - a)) / (c - a));
      if (z > EPS) nearest = Math.min(nearest, z);
    }
    return nearest;
  }
  const clear = [];
  for (let i = 1; i < cuts.length; i++) {
    const t = (cuts[i] + cuts[i - 1]) / 2;
    if (first(goal, t) < first(walls, t) - EPS) clear.push([cuts[i - 1], cuts[i]]);
  }
  const ranges = merge(clear);
  if (!ranges.length) return null;
  const [left, right] = ranges.sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
  const mid = (left + right) / 2;
  const width = ranges.reduce((sum, [l, r]) => sum + r - l, 0);
  const bands = clear
    .filter(([l, r]) => r - l > EPS)
    .map(([l, r]) => {
      const inset = Math.min(EPS, (r - l) / 4);
      return [
        world(l, 0),
        world(r, 0),
        world(r, sign * first(goal, r - inset)),
        world(l, sign * first(goal, l + inset)),
      ];
    });
  return { width, bands, path: [world(mid, 0), world(mid, sign * first(goal, mid))] };
}
function support(bed, solid) {
  const head = corners(bed).slice(0, 2);
  const { size, local, world } = frame(head),
    spans = [];
  const limit = bed.depth * 0.2;
  for (const segment of solid) {
    const pair = segment.map(local);
    if (!parallel(pair)) continue;
    const [[x, y], [u, v]] = pair.sort((a, b) => a[0] - b[0]);
    let l = Math.max(0, x),
      r = Math.min(size, u);
    if (r - l < EPS) continue;
    // 屏幕局部 -Y 是床头外侧，0 对应床头边。
    if (Math.abs(v - y) < EPS) {
      if (y > EPS || y < -limit - EPS) continue;
    } else {
      const cuts = [-limit, 0].map((d) => x + ((d - y) * (u - x)) / (v - y)).sort((a, b) => a - b);
      l = Math.max(l, cuts[0]);
      r = Math.min(r, cuts[1]);
    }
    spans.push([l, r]);
  }
  const coverage = merge(spans);
  return {
    ratio: coverage.reduce((a, [l, r]) => a + r - l, 0) / size,
    head,
    lines: coverage.map(([l, r]) => [world(l, 0), world(r, 0)]),
  };
}
function nearestPoint(p, [a, b]) {
  const ab = sub(b, a);
  return at(a, b, Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1))));
}
function gap(a, b) {
  const u = sub(a[1], a[0]),
    v = sub(b[1], b[0]),
    w = sub(b[0], a[0]);
  const det = cross(u, v);
  if (Math.abs(det) > EPS) {
    const s = cross(w, v) / det,
      t = cross(w, u) / det;
    if (s >= 0 && s <= 1 && t >= 0 && t <= 1) {
      const p = at(...a, s);
      return [p, p];
    }
  }
  return [...a.map((p) => [p, nearestPoint(p, b)]), ...b.map((p) => [nearestPoint(p, a), p])].sort(
    (p, q) => len(...p) - len(...q),
  )[0];
}

export const method =
  '门洞沿垂线检查，另一开口与其夹角不超过 5°，扣除实墙遮挡，门按打开处理。床头后方 20% 床深内，平行实墙覆盖至少 80% 算靠墙。灶台边缘到卫生间边界不超过一个灶深算邻近。均为图纸筛查规则，不计入总分。';
export function checkLayout(objects, units = null) {
  const of = (type) => objects.filter((o) => o.type === type);
  const doors = objects.filter((o) => o.type === 'door' || o.type === 'entry');
  const windows = of('window'),
    beds = of('bed'),
    stoves = of('stove');
  const bathrooms = of('bathroom').filter((o) => roomRings(o).length);
  const walls = objects
    .filter((o) => (o.type === 'wall' && !o.virtual) || o.w)
    .flatMap(edges)
    .map(([a, b, c, d]) => [
      [a, b],
      [c, d],
    ])
    .filter((s) => len(...s) > EPS);
  const solid = cutWalls(walls, doors.filter((o) => !o.detached).map(opening));
  const backing = cutWalls(solid, windows.filter((o) => !o.detached).map(opening));
  const groups = [];
  function group(name, missing) {
    const g = { name, missing: missing || '', rows: [] };
    groups.push(g);
    return g;
  }
  const doorPair = group('门对门', doors.length < 2 ? '需标注两扇门' : '');
  const entryWindow = group(
    '入户门对窗',
    !of('entry').length ? '需标注入户门' : !windows.length ? '需标注窗户' : '',
  );
  const bedWall = group('床头靠墙', !beds.length ? '需摆放床' : !walls.length ? '需绘制墙体或房间' : '');
  const doorBed = group('床门相冲', !beds.length ? '需摆放床' : !doors.length ? '需标注门' : '');
  const stoveBath = group(
    '灶台邻卫',
    !stoves.length ? '需摆放灶台' : !bathrooms.length ? '需画出卫生间边界' : '',
  );
  const label = (o) => {
    const name = title(o) + (of(o.type).length > 1 ? ' ' + (of(o.type).indexOf(o) + 1) : '');
    if (o.type !== 'bed' && o.type !== 'stove') return name;
    const matches = objects.filter((r) => (r.w || r.rings) && inside(roomRings(r), o));
    return matches.length === 1 ? title(matches[0]) + ' · ' + name : name;
  };
  function checkSight(g, a, b, advice) {
    const bed = b.type === 'bed';
    const source = opening(a),
      target = bed ? corners(b) : opening(b);
    const result = sight(source, target, solid, bed);
    if (!result) return;
    g.rows.push({
      flag: true,
      refs: [a.uid, b.uid],
      label: label(a) + ' → ' + label(b),
      detail: '扣除实墙后，正对宽度约 ' + distance(result.width, units) + '。' + advice,
      path: result.path,
      bands: result.bands,
      lines: [source, ...(bed ? segments(target) : [target])],
    });
  }
  doors.forEach((door, i) => {
    for (const other of doors.slice(i + 1))
      checkSight(doorPair, door, other, '可核对两个空间之间的视线和私密性。');
    if (door.type === 'entry')
      for (const win of windows) checkSight(entryWindow, door, win, '可核对入户视线，考虑用透光帘调节遮挡。');
    for (const bed of beds) checkSight(doorBed, door, bed, '可尝试侧移床位，再看门口视线是否避开床面。');
  });
  if (!bedWall.missing)
    for (const bed of beds) {
      const { ratio, head, lines } = support(bed, backing);
      const flag = ratio < 0.8 - EPS;
      bedWall.rows.push({
        flag,
        refs: [bed.uid],
        label: label(bed) + ' · ' + (flag ? '靠墙不足' : '已靠墙'),
        detail:
          '床头后方 ' +
          distance(bed.depth * 0.2, units) +
          '内，实墙覆盖 ' +
          (ratio * 100).toFixed(1) +
          '%。' +
          (flag ? '请核对床头方向，避开门窗或靠近实墙。' : '已扣除门窗开口。'),
        lines: [head, ...lines],
        path: [center(bed), at(...head, 0.5)],
      });
    }
  for (const stove of stoves)
    for (const bath of bathrooms) {
      const rings = roomRings(bath),
        footprint = segments(corners(stove));
      let best = Infinity,
        path,
        edge;
      for (const line of rings.flatMap(segments))
        for (const side of footprint) {
          const pair = gap(side, line),
            distance = len(...pair);
          if (distance < best) {
            best = distance;
            path = pair;
            edge = line;
          }
        }
      if (!edge) continue;
      const within = inside(rings, stove);
      if (!within && best > stove.depth + EPS) continue;
      stoveBath.rows.push({
        flag: true,
        refs: [stove.uid, bath.uid],
        label: label(stove) + ' · ' + label(bath),
        detail:
          (within
            ? '灶台中心落在卫生间内。'
            : '最近边距约 ' + distance(best, units) + '，灶深 ' + distance(stove.depth, units) + '。') +
          '请核对灶位和卫生间边界。',
        path,
        lines: [...footprint, edge],
      });
    }
  for (const g of groups) {
    g.count = g.rows.filter((r) => r.flag).length;
    g.status = g.missing ? '待补充' : g.count ? g.count + ' 处关注' : g.rows.length ? '已靠墙' : '未发现';
  }
  return groups;
}
