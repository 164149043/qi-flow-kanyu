import { edges, closest, isOpening, openingSpan } from './model.js';
import { wallRun } from './wall-run.js';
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
// 共用边可能同时属于多个房间，保留所有共线的实体墙供联动和冲突检查。
function linksFor(all, opening) {
  const links = [];
  for (const h of all) {
    if (h.o.virtual) continue;
    const t = offset(h.line, opening);
    if (t === null) continue;
    const diff = ((opening.angle - angle(h.line)) * Math.PI) / 180;
    if (Math.abs(Math.sin(diff)) < eps) links.push({ ...h, t, flip: Math.cos(diff) < 0 });
  }
  return links;
}
function fits({ line, t }, item) {
  return Math.min(t, 1 - t) * length(line) + eps >= openingSpan(item) / 2;
}
// 从实际共线关系重建绑定，旧图纸、撤销、复制均不依赖临时对象 ID。
export function binding(objects, opening) {
  if (opening.detached) return null;
  const links = linksFor(hosts(objects), opening);
  // 靠墙端初次放置时，优先允许沿有足够长度的墙向内滑动。
  return (
    links.find((link) => fits(link, opening)) ??
    links.find((link) => length(link.line) + eps >= openingSpan(opening)) ??
    links[0] ??
    null
  );
}
function follow(openings, changed) {
  for (const { item, links } of openings) {
    // 覆盖门窗中心却承载不了完整开口的短墙，移动时不能带走长墙上的门窗。
    const supported = links.filter((h) => fits(h, item));
    const host = (supported.length ? supported : links).find((h) => changed.has(h.o));
    if (!host) continue;
    const line = edges(host.o)[host.i];
    const [x, y, u, v] = line;
    const limit = Math.min(0.5, openingSpan(item) / (2 * length(line) || 1));
    const t = clamp(host.t, limit, 1 - limit);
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
// 在开口局部坐标中检查交点。墙端落在洞口内也算穿越，允许共线、贴门框及虚拟分区。
function cutsOpening(item, walls) {
  const a = (item.angle * Math.PI) / 180;
  const c = Math.cos(a),
    s = Math.sin(a);
  const half = openingSpan(item) / 2;
  return walls.some(({ o, line: [x, y, u, v] }) => {
    if (o.virtual) return false;
    const left = (y - item.y) * c - (x - item.x) * s;
    const right = (v - item.y) * c - (u - item.x) * s;
    if ((left > eps && right > eps) || (left < -eps && right < -eps)) return false;
    if (Math.abs(left) <= eps && Math.abs(right) <= eps) return false;
    const t = clamp(left / (left - right), 0, 1);
    const along = (x + (u - x) * t - item.x) * c + (y + (v - y) * t - item.y) * s;
    return Math.abs(along) < half - eps;
  });
}
function hostIssue(all, links, item) {
  if (!links.length) return '';
  if (!links.some((link) => fits(link, item))) return '墙长不足';
  return cutsOpening(item, all) ? '墙体穿过门窗' : '';
}
export function openingIssue(objects, item, original = item) {
  if (item.detached) return '';
  const all = hosts(objects);
  return (
    hostIssue(all, linksFor(all, item), item) || (overlapsOpening(objects, item, original) ? '门窗重叠' : '')
  );
}
// 只检查新画的边，避免历史图纸的其他冲突阻止此次落笔。
export function wallCutsOpening(objects, wallOrRect) {
  if (wallOrRect.virtual) return null;
  const candidate = hosts([wallOrRect]);
  for (const item of objects) {
    if (isOpening(item) && !item.detached && cutsOpening(item, candidate) && binding(objects, item))
      return item;
  }
  return null;
}
// 返回对象本身，便于在同一次编辑前后区分既有问题与新增冲突。
export function openingConflict(objects) {
  const all = hosts(objects);
  const bound = [];
  const conflict = new Set();
  for (const item of objects) {
    if (!isOpening(item) || item.detached) continue;
    const links = linksFor(all, item);
    if (!links.length) continue;
    bound.push(item);
    if (hostIssue(all, links, item)) conflict.add(item);
  }
  for (const item of bound) if (overlapsOpening(bound, item)) conflict.add(item);
  return conflict;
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
    .map((item) => ({ item, links: linksFor(all, item) }));
  const original = new Map(all.map(({ o }) => [o, { ...o }]));
  const start = original.get(target);
  const changed = new Set([target]);
  const update = () => follow(openings, changed);
  const sides = all.filter((h) => h.o.w);
  const walls = all.filter((h) => h.o.type === 'wall');
  let run;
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
    const dx = (next.x ?? start.x) - start.x;
    const dy = (next.y ?? start.y) - start.y;
    if (
      !detach &&
      next.x !== undefined &&
      next.x2 !== undefined &&
      Math.abs(next.x2 - start.x2 - dx) < eps &&
      Math.abs((next.y2 ?? start.y2) - start.y2 - dy) < eps
    ) {
      run ??= wallRun(all, target);
      const error = run.move(dx, dy, changed);
      update();
      return error;
    }
    Object.assign(target, next);
    if (!detach)
      for (const h of walls) {
        if (h.o === target || (target.virtual && !h.o.virtual)) continue;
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
  return {
    resize,
    wall,
    update,
    get linkedCount() {
      return run?.size ?? 1;
    },
  };
}
export function setLength(ed, o, n) {
  if (!Number.isFinite(n) || n < 4 || o.type !== 'wall') return;
  const oldLength = Math.hypot(o.x2 - o.x, o.y2 - o.y);
  if (!oldLength) return;
  const k = n / oldLength;
  ed.change(() => {
    beginEdit(ed.objects, o).wall({ x2: o.x + (o.x2 - o.x) * k, y2: o.y + (o.y2 - o.y) * k });
  }, o);
}
export { paintDimensions } from './dimensions.js';
