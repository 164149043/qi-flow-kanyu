import { edges } from '../../plan/schema.js';
import { wallCutsOpening } from './constraints.js';

const eps = 1e-5;

// 沿候选墙的中心线合并覆盖区间。两段共用一个端点时，不算重叠。
function overlapIssue(objects, wall) {
  const { x, y, x2, y2 } = wall;
  const length = Math.hypot(x2 - x, y2 - y);
  if (!Number.isFinite(length)) return '墙体坐标无效';
  if (length <= eps) return '';
  const ux = (x2 - x) / length;
  const uy = (y2 - y) / length;
  const along = (a, b) => (a - x) * ux + (b - y) * uy;
  const onLine = (a, b) => Math.abs((b - y) * ux - (a - x) * uy) <= eps;
  const spans = [];
  for (const o of objects) {
    if (o === wall || !(o.type === 'wall' || o.w)) continue;
    for (const [a, b, c, d] of edges(o)) {
      if (!onLine(a, b) || !onLine(c, d)) continue;
      const p = along(a, b);
      const q = along(c, d);
      const lo = Math.max(0, Math.min(p, q));
      const hi = Math.min(length, Math.max(p, q));
      if (hi - lo > eps) spans.push([lo, hi]);
    }
  }
  if (!spans.length) return '';
  let covered = 0;
  for (const [lo, hi] of spans.sort((a, b) => a[0] - b[0])) {
    if (lo > covered + eps) break;
    covered = Math.max(covered, hi);
  }
  return covered >= length - eps ? '这条边已存在，无需重复绘制' : '与已有墙线重叠，请从墙端续画';
}

export function wallDraftIssue(objects, wall) {
  // 矩形房间允许共墙，只有直接画墙和分区线才拦截重描。
  if (wall.type === 'wall') {
    const issue = overlapIssue(objects, wall);
    if (issue) return issue;
  }
  return wallCutsOpening(objects, wall) ? '墙体穿过门窗，请避开开口' : '';
}
