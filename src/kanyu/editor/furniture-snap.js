import { doorSwingSide, edges, isItem, isOpening, openingSpan } from '../../plan/schema.js';
import { binding } from './constraints.js';
import { overlaps } from './furniture.js';
import { inside } from './geometry.js';
import { roomRings } from './model.js';

const eps = 1e-6;
const radians = Math.PI / 180;

// 墙以中心线存储，家具实际贴的是墙面。矩形房间与绘图层采用同样的默认墙厚。
function solidWalls(objects) {
  const walls = [];
  for (const o of objects) {
    if (o.virtual || !(o.w || o.type === 'wall')) continue;
    for (const [a, b, c, d] of edges(o)) {
      const width = Math.hypot(c - a, d - b);
      if (width < eps) continue;
      walls.push({
        x: (a + c) / 2,
        y: (b + d) / 2,
        width,
        depth: o.thickness || 5,
        angle: Math.atan2(d - b, c - a) / radians,
      });
    }
  }
  return walls;
}

// 在门窗两侧的墙面外各留一个图纸单位，开门侧再预留门扇活动范围。
function* obstacles(objects, item, walls, point, range = 0) {
  let maxBack = 0;
  for (const wall of walls) {
    maxBack = Math.max(maxBack, wall.depth / 2 + 1);
    yield [wall, '家具会进入墙体'];
  }
  const radius = Math.hypot(item.width, item.depth) / 2 + range;
  for (const o of objects) {
    if (o === item) continue;
    if (isItem(o)) yield [o, '与其他家具重叠'];
    if (!isOpening(o) || o.detached) continue;
    const width = openingSpan(o);
    // 远处的门窗不必在每次指针移动时都重新计算绑定关系及开向。
    if (Math.hypot(o.x - point.x, o.y - point.y) > radius + Math.hypot(width / 2, Math.max(maxBack, width)))
      continue;
    const host = binding(objects, o);
    if (!host) continue;
    const back = (host.o.thickness || 5) / 2 + 1;
    const swing = o.type === 'window' ? 0 : Math.max(0, width - back);
    const shift = swing && swing * (doorSwingSide(o, objects) ? 0.5 : -0.5);
    const a = o.angle * radians;
    yield [
      {
        x: o.x - shift * Math.sin(a),
        y: o.y + shift * Math.cos(a),
        angle: o.angle,
        width,
        depth: back * 2 + swing,
      },
      '请避开门窗和开门范围',
    ];
  }
}

function leavesRooms(objects, item, point) {
  const regions = objects.filter((o) => o.w || o.rings).map(roomRings);
  return regions.some((r) => inside(r, item)) && !regions.some((r) => inside(r, point));
}

// 沿两矩形的四条分离轴求整段移动的相交时段。已有重叠允许逐步减轻。
function blocked(item, point, obstacle) {
  let enter = 0,
    leave = 1,
    before = Infinity,
    after = Infinity;
  for (const [self, other] of [
    [item, obstacle],
    [obstacle, item],
  ]) {
    const a = self.angle * radians,
      c = Math.cos(a),
      s = Math.sin(a);
    const diff = (other.angle - self.angle) * radians;
    const u = Math.abs(Math.cos(diff)),
      v = Math.abs(Math.sin(diff));
    for (const [x, y, span] of [
      [c, s, self.width + u * other.width + v * other.depth],
      [-s, c, self.depth + v * other.width + u * other.depth],
    ]) {
      const start = (item.x - obstacle.x) * x + (item.y - obstacle.y) * y;
      const delta = (point.x - item.x) * x + (point.y - item.y) * y;
      const radius = span / 2 - eps;
      before = Math.min(before, radius - Math.abs(start));
      after = Math.min(after, radius - Math.abs(start + delta));
      if (Math.abs(delta) < eps) {
        if (Math.abs(start) >= radius) return false;
      } else {
        const l = (-radius - start) / delta,
          r = (radius - start) / delta;
        enter = Math.max(enter, Math.min(l, r));
        leave = Math.min(leave, Math.max(l, r));
        if (enter >= leave) return false;
      }
    }
  }
  return before <= 0 || after > before + eps;
}

// 移墙时同样以墙面为界。纯平移检查整段路径，伸缩的接墙则检查调整后的轮廓。
export function checkFurnitureOnWallMove(objects) {
  const items = objects.filter(isItem);
  if (!items.length) return () => false;
  const walls = objects.filter((o) => o.type === 'wall' && !o.virtual);
  const before = solidWalls(walls);
  return () =>
    solidWalls(walls).some((wall, i) => {
      const old = before[i];
      if (!old) return false;
      if (Math.abs(old.width - wall.width) < eps && Math.abs(old.angle - wall.angle) < eps) {
        if (Math.hypot(old.x - wall.x, old.y - wall.y) < eps) return false;
        return items.some((item) => blocked(old, wall, item));
      }
      return items.some((item) => overlaps(wall, item) && !overlaps(old, item));
    });
}

export function furnitureMoveIssue(objects, item, point) {
  if (!isItem(item) || !Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return '家具位置无效';
  const distance = Math.hypot(item.x - point.x, item.y - point.y);
  for (const [box, message] of obstacles(objects, item, solidWalls(objects), point, distance)) {
    if (blocked(item, point, box)) return message;
  }
  return leavesRooms(objects, item, point) ? '家具会移出房间范围' : '';
}

// 只平移与实体墙平行的家具边，绝不自动转动家具。切向坐标跟手，不吸到墙中心点。
export function snapFurniture(objects, item, point, range) {
  if (!isItem(item) || !Number.isFinite(point?.x) || !Number.isFinite(point?.y) || !(range > 0)) return null;
  const walls = solidWalls(objects);
  const candidates = [];
  for (const wall of walls) {
    const angle = wall.angle * radians,
      diff = (item.angle - wall.angle) * radians;
    const aligned = Math.abs(Math.sin(diff)) < eps;
    if (!aligned && Math.abs(Math.cos(diff)) >= eps) continue;
    const tx = Math.cos(angle),
      ty = Math.sin(angle);
    const dx = point.x - wall.x,
      dy = point.y - wall.y;
    const normal = dy * tx - dx * ty,
      along = dx * tx + dy * ty;
    if (Math.abs(normal) < eps || Math.abs(along) > wall.width / 2 + eps) continue;
    const half = (aligned ? item.depth : item.width) / 2;
    const shift = Math.sign(normal) * (half + wall.depth / 2) - normal;
    if (Math.abs(shift) > range + eps) continue;
    const offset = (Math.sign(normal) * wall.depth) / 2;
    const span = (aligned ? item.width : item.depth) / 2;
    const contact = (t) => ({ x: wall.x + t * tx - offset * ty, y: wall.y + t * ty + offset * tx });
    candidates.push({
      tx,
      ty,
      dx: -shift * ty,
      dy: shift * tx,
      gap: Math.abs(shift),
      segment(x, y) {
        const t = (x - wall.x) * tx + (y - wall.y) * ty;
        if (Math.abs(t) > wall.width / 2 + eps) return null;
        return {
          a: contact(Math.max(-wall.width / 2, t - span)),
          b: contact(Math.min(wall.width / 2, t + span)),
        };
      },
    });
  }
  if (!candidates.length) return null;
  const boxes = [...obstacles(objects, item, walls, point, range)];
  function attempt(first, second) {
    const x = point.x + first.dx + (second?.dx ?? 0),
      y = point.y + first.dy + (second?.dy ?? 0);
    const segment = first.segment(x, y);
    if (!segment || (second && !second.segment(x, y))) return null;
    const result = { ...item, x, y };
    return boxes.some(([box]) => overlaps(result, box)) || leavesRooms(objects, item, result)
      ? null
      : { x, y, ...segment };
  }
  for (const first of candidates.sort((m, n) => m.gap - n.gap)) {
    // 靠近直角时同时贴合两面墙，合并位移依然受指针的吸附半径限制。
    for (const second of candidates) {
      if (
        Math.abs(first.tx * second.tx + first.ty * second.ty) > eps ||
        Math.hypot(first.gap, second.gap) > range + eps
      )
        continue;
      const corner = attempt(first, second);
      if (corner) return corner;
    }
    const result = attempt(first);
    if (result) return result;
  }
  return null;
}
