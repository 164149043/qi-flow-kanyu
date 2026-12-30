import { edges, freeEnds, templateScale } from '../../plan/schema.js';
import { wallCutsOpening } from './constraints.js';

// 仅提示沿原墙方向可以延长的短缺口，保留原有门窗的绝对位置。
const eps = 1e-5;
export function wallGap(objects, wall, units, ends = freeEnds(objects)) {
  if (wall?.type !== 'wall' || wall.virtual || !objects.includes(wall)) return;
  const free = (x, y) => ends.some((p) => Math.hypot(p.x - x, p.y - y) < eps);
  const max = (units || templateScale) * 0.25;
  const size = Math.hypot(wall.x2 - wall.x, wall.y2 - wall.y);
  if (size < eps) return;
  const hosts = objects.flatMap((o) =>
    o.w
      ? edges(o).map(([x, y, x2, y2]) => ({ x, y, x2, y2, rect: true }))
      : o.type === 'wall' && !o.virtual && o !== wall
        ? [o]
        : [],
  );
  let best;
  for (const key of ['', '2']) {
    const x = wall['x' + key],
      y = wall['y' + key];
    if (!free(x, y)) continue;
    const ux = ((wall.x2 - wall.x) * (key ? 1 : -1)) / size;
    const uy = ((wall.y2 - wall.y) * (key ? 1 : -1)) / size;
    for (const other of hosts) {
      const vx = other.x2 - other.x,
        vy = other.y2 - other.y;
      const dx = other.x - x,
        dy = other.y - y;
      const den = ux * vy - uy * vx;
      let gap,
        extension = 0,
        side;
      if (Math.abs(den) < eps) {
        if (Math.abs(dx * uy - dy * ux) > eps) continue;
        gap = Math.min(dx * ux + dy * uy, (dx + vx) * ux + (dy + vy) * uy);
      } else {
        gap = (dx * vy - dy * vx) / den;
        const t = (dx * uy - dy * ux) / den;
        if (t < -eps || t > 1 + eps) {
          if (other.rect) continue;
          side = t < 0 ? '' : '2';
          if (!free(other['x' + side], other['y' + side])) continue;
          extension = Math.abs(t - (t < 0 ? 0 : 1)) * Math.hypot(vx, vy);
        }
      }
      const total = gap + extension;
      if (gap <= eps || total > max + eps || (best && total >= best.total)) continue;
      const b = { x: x + gap * ux, y: y + gap * uy };
      const patches = [{ wall, key, from: { x, y } }];
      if (extension > eps)
        patches.push({ wall: other, key: side, from: { x: other['x' + side], y: other['y' + side] } });
      best = { b, patches, total };
    }
  }
  if (!best) return;
  for (const { from } of best.patches) {
    if (wallCutsOpening(objects, { type: 'wall', ...from, x2: best.b.x, y2: best.b.y })) return;
  }
  return best;
}
