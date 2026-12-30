import { isOpening, isItem } from '../../plan/schema.js';
import { beginEdit, binding } from './constraints.js';
import { openingPosition, moveOpening } from './opening-position.js';
import { wallSpacing } from './wall-spacing.js';
import { checkFurnitureOnWallMove, furnitureMoveIssue } from './furniture-snap.js';

export const directions = {
  ArrowLeft: [-1, 0, '左'],
  ArrowRight: [1, 0, '右'],
  ArrowUp: [0, -1, '上'],
  ArrowDown: [0, 1, '下'],
};
export const movable = (o) => !!o && (o.type === 'wall' || isItem(o) || isOpening(o));
const eps = 1e-6;
const zero = (v) => (Math.abs(v) < 1e-10 ? 0 : v);

export function locationInfo(objects, o, rotation = 0) {
  if (!movable(o)) return null;
  if (o.type === 'wall') {
    const dx = o.x2 - o.x,
      dy = o.y2 - o.y;
    const length = Math.hypot(dx, dy);
    if (length < eps) return null;
    return { axis: { ux: -dy / length, uy: dx / length }, gaps: wallSpacing(objects, o, rotation) };
  }
  if (isOpening(o)) {
    const position = openingPosition(objects, o, rotation);
    return { axis: position, position };
  }
  return {};
}

// 只生成当前选中对象的辅助标注，不向户型对象附加测量数据。
export function positionLines(objects, o, rotation) {
  const info = locationInfo(objects, o, rotation);
  if (info?.gaps)
    return info.gaps.map(({ a, b, ux, uy, insetB, clearance }) => {
      const insetA = (o.thickness || 5) / 2;
      return {
        line: [a.x + insetA * ux, a.y + insetA * uy, b.x - insetB * ux, b.y - insetB * uy],
        value: clearance,
        kind: 'gap',
      };
    });
  if (!info?.position) return [];
  const { a, b, start, end, ux, uy } = info.position;
  return [
    { line: [a.x, a.y, a.x + ux * start, a.y + uy * start], value: start, kind: 'offset' },
    { line: [b.x - ux * end, b.y - uy * end, b.x, b.y], value: end, kind: 'offset' },
  ];
}

// 箭头对应屏幕方向。墙体垂直平移，已绑定门窗沿墙移动，斜向投影不缩短实际步长。
export function arrowVector(axis, key, rotation = 0) {
  const arrow = directions[key];
  if (!Array.isArray(arrow)) return null;
  const [x, y] = arrow,
    c = Math.cos(rotation),
    s = Math.sin(rotation);
  const dx = zero(x * c + y * s),
    dy = zero(y * c - x * s);
  if (!axis) return { dx, dy };
  const dot = dx * axis.ux + dy * axis.uy;
  if (Math.abs(dot) < Math.SQRT1_2 - eps) return null;
  return { dx: axis.ux * Math.sign(dot), dy: axis.uy * Math.sign(dot) };
}

function shiftWall(objects, o, gaps, dx, dy) {
  if (gaps.some((g) => g.ux * dx + g.uy * dy > g.clearance + eps)) return { error: '墙间净距不足' };
  const edit = beginEdit(objects, o);
  const blockedByFurniture = checkFurnitureOnWallMove(objects);
  return {
    apply() {
      const error = edit.wall({ x: o.x + dx, y: o.y + dy, x2: o.x2 + dx, y2: o.y2 + dy });
      if (error) return error;
      if (blockedByFurniture()) return '墙体会穿过家具，请先移动家具';
    },
  };
}
function shiftObject(o, point) {
  if (point.error) return point;
  if (Math.hypot(o.x - point.x, o.y - point.y) < eps) return { unchanged: true };
  return {
    apply() {
      o.x = point.x;
      o.y = point.y;
    },
  };
}

export function positionChange(objects, o, rotation, units, command) {
  const info = locationInfo(objects, o, rotation);
  if (!info || !objects.includes(o)) return { error: '请先选中墙体、门窗或家具' };
  const { axis, position, gaps } = info;
  if (command.kind === 'clearance') {
    const gap = gaps?.find((g) => g.label === command.side);
    const n = command.value;
    if (!gap || !Number.isFinite(n) || n <= 0) return { error: '请输入大于零的净距' };
    const delta = gap.distance - (o.thickness || 5) / 2 - gap.insetB - n;
    if (Math.abs(delta) < eps) return { unchanged: true };
    const step = shiftWall(objects, o, gaps, delta * gap.ux, delta * gap.uy);
    if (step.error) return step;
    return {
      apply() {
        const error = step.apply();
        if (error) return error;
        const result = wallSpacing(objects, o, rotation).find((g) => g.label === command.side);
        if (!result || Math.abs(result.clearance - n) > eps) return '参照墙已改变，请减小调整距离';
      },
    };
  }
  if (command.kind === 'offset' || command.kind === 'center') {
    if (!position) return { error: '请先把门窗吸附到实体墙上' };
    const n = command.kind === 'center' ? (position.length - position.span) / 2 : command.value;
    return shiftObject(o, moveOpening(objects, o, rotation, command.fromEnd, n));
  }
  const vector = arrowVector(axis, command.key, rotation);
  if (!vector) return { error: o.type === 'wall' ? '请沿垂直于墙身的方向微调' : '请沿墙的方向微调门窗' };
  const step = (units ? units / 100 : 1) * (command.fast ? 10 : 1);
  if (position) {
    const sign = vector.dx * axis.ux + vector.dy * axis.uy;
    return shiftObject(o, moveOpening(objects, o, rotation, false, position.start + sign * step));
  }
  const dx = vector.dx * step,
    dy = vector.dy * step;
  if (o.type === 'wall') return shiftWall(objects, o, gaps, dx, dy);
  const point = { x: o.x + dx, y: o.y + dy };
  if (isItem(o)) {
    const error = furnitureMoveIssue(objects, o, point);
    if (error) return { error };
  } else if (!o.detached && binding(objects, o)) {
    return { error: '门窗所在墙段无效，请重新放置' };
  }
  return shiftObject(o, point);
}
