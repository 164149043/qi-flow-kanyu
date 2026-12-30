import { areaOf } from './geometry.js';

const eps = 1e-7;
const minLength = 4 - eps;
const valid = (p) => Number.isFinite(p?.x) && Number.isFinite(p?.y);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function validPath(points) {
  if (!Array.isArray(points)) return false;
  for (const point of points) if (!valid(point)) return false;
  return true;
}

// 点到有向直线的带符号距离，避免长短边使用不同的共线容差。
function side(a, b, p) {
  const d = ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / distance(a, b);
  return Math.abs(d) <= eps ? 0 : Math.sign(d);
}

function intersects(a, b, c, d) {
  for (const k of ['x', 'y']) {
    if (Math.max(a[k], b[k]) < Math.min(c[k], d[k]) - eps) return false;
    if (Math.max(c[k], d[k]) < Math.min(a[k], b[k]) - eps) return false;
  }
  return side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0;
}

function doublesBack(a, b, c) {
  return side(a, b, c) === 0 && (a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y) > 0;
}

function edgeIssue(points, i, next, closing = false) {
  const last = points[i];
  const length = distance(last, next);
  if (!Number.isFinite(length)) return '轮廓坐标无效';
  if (length < minLength) return '墙段太短，请拉开两个墙角';
  if (i && doublesBack(points[i - 1], last, next)) return '不能沿原边折返';
  if (closing && doublesBack(last, next, points[1])) return '闭合边与起始边重叠';
  // 相邻边允许共端点，其余边连擦过顶点也会产生多个围合区。
  for (let j = closing ? 1 : 0; j < i - 1; j++)
    if (intersects(last, next, points[j], points[j + 1])) return '轮廓相交，请换一个墙角';
  return '';
}

function area(points) {
  const origin = points[0];
  return areaOf([points.map((p) => [p.x - origin.x, p.y - origin.y])]);
}

// 悬停只检查新增边，最终闭合时再校验整个轮廓。数组中不重复存储起点。
export function outlineIssue(points, next) {
  if (!validPath(points) || !valid(next)) return '轮廓坐标无效';
  if (!points.length) return '';
  const last = points.length - 1;
  if (distance(points[0], next) >= 1e-6) return edgeIssue(points, last, next);
  if (points.length < 3) return '至少需要三个墙角才能闭合';
  for (let i = 0; i <= last; i++) {
    const issue = edgeIssue(points, i, points[(i + 1) % points.length], i === last);
    if (issue) return issue;
  }
  const size = area(points);
  if (!Number.isFinite(size)) return '轮廓面积无效';
  return size < 225 - eps ? '房间面积太小，请扩大轮廓' : '';
}

export function outlineClosures(points) {
  if (!validPath(points) || points.length < 2) return [];
  const first = points[0],
    last = points.at(-1),
    prev = points.at(-2);
  const options = [];
  const add = (via, label) => {
    const path = via ? [...points, via] : points;
    if (!outlineIssue(path, first)) options.push({ via, label, area: area(path) });
  };
  if (Math.abs(first.x - last.x) >= minLength && Math.abs(first.y - last.y) >= minLength) {
    // 先尝试与刚画完的边垂直的补角方向。
    const corners = [
      [{ x: first.x, y: last.y }, '先横后竖'],
      [{ x: last.x, y: first.y }, '先竖后横'],
    ];
    if (Math.abs(last.x - prev.x) > Math.abs(last.y - prev.y)) corners.reverse();
    for (const [via, label] of corners) add(via, label);
  }
  add(null, '直线闭合');
  return options;
}
