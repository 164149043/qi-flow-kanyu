import { closest, edges, isItem, isOpening } from '../../plan/schema.js';
import { binding, openingConflict } from './constraints.js';
import { distance } from './drafting.js';
import { corners, overlaps } from './furniture.js';
import { closedRooms, roomOverlap } from './geometry.js';
import { roomRings, syncRooms } from './model.js';
import { supportsOpening } from './partitions.js';
import { wallDraftIssue } from './wall-draft.js';

const eps = 1e-6;
const min = 4 - eps;
const endOf = (w) => ({ x: w.x2, y: w.y2 });
const structure = (o) => o.type === 'wall' || o.w;
const same = (a, b) => distance(a, b) <= eps;
const side = (a, b, p) => ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / distance(a, b);
const ring = (pts) => ({ rings: [pts.map((p) => [p.x, p.y])] });

function join(objects, wall, end) {
  if (typeof end !== 'boolean') return { error: '请选择要移除的墙角' };
  const tip = endOf(wall);
  const corner = end ? tip : wall;
  const links = objects.filter((o) => o !== wall && structure(o) && closest(corner, edges(o), eps));
  if (links.length !== 1)
    return { error: links.length ? '此处连接多段墙，不能移除墙角' : '此端没有相连的墙体' };
  const other = links[0];
  if (other.type !== 'wall' || other.virtual) return { error: '只能合并两段实体墙' };
  if ((wall.thickness || 5) !== (other.thickness || 5)) return { error: '相邻墙体厚度不同，请先统一墙厚' };
  const far = same(corner, other) ? endOf(other) : same(corner, endOf(other)) ? other : null;
  if (!far) return { error: '不能移除丁字墙接点' };
  const a = end ? wall : far,
    b = end ? far : tip;
  if (distance(a, b) < min) return { error: '合并后墙段太短' };
  const straight = Math.abs(side(a, b, corner)) < eps;
  if (straight && !closest(corner, [[a.x, a.y, b.x, b.y]], eps)) return { error: '相邻墙体重叠，不能合并' };
  return { path: [a, b], removed: [wall, other], sweep: straight ? null : [a, corner, b] };
}

function cut(objects, wall, { kind, start, width, depth }) {
  const b = endOf(wall);
  const length = distance(wall, b);
  if (!Number.isFinite(start) || start < min || length - start < min)
    return { error: '起点距离无效，请在墙体两端留出空间' };
  const ux = (b.x - wall.x) / length,
    uy = (b.y - wall.y) / length;
  const at = (along, offset = 0) => ({
    x: wall.x + ux * along - uy * offset,
    y: wall.y + uy * along + ux * offset,
  });
  const p = at(start);
  if (kind === 'point') {
    if (objects.some((o) => o !== wall && structure(o) && closest(p, edges(o), eps)))
      return { error: '此处已有墙体交点，请换个位置' };
    return { path: [wall, p, b], removed: [wall] };
  }
  if (kind !== 'offset') return { error: '请选择改墙方式' };
  if (!Number.isFinite(width) || width < min || length - start - width < min)
    return { error: '宽度无效，请在墙体两端留出空间' };
  if (!Number.isFinite(depth) || Math.abs(depth) < min) return { error: '请增大凹凸深度' };
  const sweep = [p, at(start, depth), at(start + width, depth), at(start + width)];
  return { path: [wall, ...sweep, b], removed: [wall], sweep };
}

// 把其他墙段裁剪到改墙扫过的凸区域。拉直墙角时保留外侧两个接点，但不切断中途的丁字接点。
function intersectsSweep(polygon, [x, y, x2, y2], terminals) {
  const sign = Math.sign(side(polygon[0], polygon[1], polygon[2]));
  let lo = 0,
    hi = 1;
  for (const [i, p] of polygon.entries()) {
    const q = polygon[(i + 1) % polygon.length];
    const signed = (point) => {
      const d = sign * side(p, q, point);
      return Math.abs(d) < eps ? 0 : d;
    };
    const a = signed({ x, y }),
      b = signed({ x: x2, y: y2 });
    if (a < 0 && b < 0) return false;
    if (a < 0) lo = Math.max(lo, a / (a - b));
    if (b < 0) hi = Math.min(hi, a / (a - b));
    if (lo > hi + 1e-10) return false;
  }
  const at = (t) => ({ x: x + (x2 - x) * t, y: y + (y2 - y) * t });
  return !terminals.some((p) => same(p, at(lo)) && same(p, at(hi)));
}

function wallBox(w) {
  return {
    x: (w.x + w.x2) / 2,
    y: (w.y + w.y2) / 2,
    width: distance(w, endOf(w)),
    depth: w.thickness || 5,
    angle: (Math.atan2(w.y2 - w.y, w.x2 - w.x) * 180) / Math.PI,
  };
}

function conflict(objects, removed, added, sweep) {
  const others = objects.filter((o) => !removed.includes(o));
  for (const o of objects) {
    if (isOpening(o) && binding(removed, o) && !supportsOpening(added, o))
      return '此处有门窗，请先移开门窗或调整范围';
  }
  for (const w of added) {
    const issue = wallDraftIssue(others, w);
    if (issue) return issue;
  }
  if (!sweep) return '';
  const joining = removed.length === 2;
  const terminals = joining ? [sweep[0], sweep[2]] : [];
  const moved = (joining ? added : added.slice(1, -1)).map(wallBox);
  const swept = ring(sweep);
  for (const o of others) {
    if (structure(o))
      for (const line of edges(o)) {
        if (intersectsSweep(sweep, line, terminals)) return '改动范围内有墙体或接点，请调整位置';
        if (o.virtual || terminals.some((p) => closest(p, [line], eps))) continue;
        // 中心线未穿越时，墙面仍可能重叠。与保留端点相连的相邻墙允许自然接角。
        const [x, y, x2, y2] = line;
        const obstacle = wallBox({ x, y, x2, y2, thickness: o.thickness });
        if (moved.some((box) => overlaps(box, obstacle))) return '墙间净距不足，请缩小改动范围';
      }
    if (o.w && roomOverlap(swept, { rings: roomRings(o) })) return '改动范围与矩形房间重叠';
    if (isItem(o) && (roomOverlap(swept, { rings: [corners(o)] }) || moved.some((box) => overlaps(box, o))))
      return '墙体会穿过家具，请先移开家具或调整范围';
  }
  return '';
}

// 只提交完全可对应的房间。临时编号也覆盖尚未分配 uid 的房间，避免按面积排序时丢失用途。
function rebuild(objects, next) {
  let prior = objects.filter((o) => o.rings);
  if (!prior.length) prior = closedRooms(objects.filter((o) => o.type === 'wall'));
  const state = { objects: [...next, ...prior.map((o, i) => ({ ...o, uid: i + 1 }))] };
  syncRooms(state);
  const fresh = state.objects.filter((o) => o.rings);
  if (fresh.length !== prior.length || fresh.some((o) => !o.uid))
    return { error: '此次修改会改变房间数量或用途，请调整范围' };
  for (const room of fresh) {
    const old = prior[room.uid - 1];
    if (old.uid != null) room.uid = old.uid;
    else delete room.uid;
  }
  return state;
}

export function reshapeWall(objects, wall, command) {
  if (wall?.type !== 'wall' || wall.virtual || !objects.includes(wall))
    return { error: '请先选择一段实体墙' };
  if (!Number.isFinite(distance(wall, endOf(wall))) || distance(wall, endOf(wall)) < eps)
    return { error: '原墙段无效' };
  const result =
    command?.kind === 'join' ? join(objects, wall, command.end) : cut(objects, wall, command || {});
  if (result.error) return result;
  const { path, removed, sweep } = result;
  const index = command.kind === 'offset' ? 2 : 0;
  const added = path.slice(1).map((p, i) => {
    const w = { ...wall, x: path[i].x, y: path[i].y, x2: p.x, y2: p.y };
    if (i !== index) delete w.uid;
    return w;
  });
  if (added.some((w) => !Number.isFinite(distance(w, endOf(w))) || distance(w, endOf(w)) < min))
    return { error: '新墙段太短或超出范围' };
  const error = conflict(objects, removed, added, sweep);
  if (error) return { error };
  const next = objects
    .filter((o) => !o.rings)
    .flatMap((o) => (o === wall ? added : removed.includes(o) ? [] : [o]));
  const previous = openingConflict(objects);
  if ([...openingConflict(next)].some((item) => !previous.has(item)))
    return { error: '新墙段会影响门窗，请调整范围' };
  const plan = rebuild(objects, next);
  return plan.error ? plan : { objects: plan.objects, selected: added[index], added, removed };
}
