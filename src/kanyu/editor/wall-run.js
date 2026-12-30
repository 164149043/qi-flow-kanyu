// 将同一条直线上相接的墙段作为一组。仅平移墙身时联动，端点编辑仍可做斜墙。
const eps = 1e-5;
export function wallRun(all, target) {
  const [x, y, x2, y2] = all.find((h) => h.o === target).line;
  const length = Math.hypot(x2 - x, y2 - y) || 1;
  const ux = (x2 - x) / length,
    uy = (y2 - y) / length;
  const along = (px, py) => (px - x) * ux + (py - y) * uy;
  const across = (px, py) => (py - y) * ux - (px - x) * uy;
  const parts = [];
  for (const {
    o,
    line: [a, b, c, d],
  } of all) {
    if (o.type !== 'wall' || !!o.virtual !== !!target.virtual) continue;
    if (Math.abs(across(a, b)) > eps || Math.abs(across(c, d)) > eps) continue;
    const p = along(a, b),
      q = along(c, d);
    parts.push({ o, lo: Math.min(p, q), hi: Math.max(p, q) });
  }
  const group = new Set();
  let lo, hi;
  for (const part of parts.sort((a, b) => a.lo - b.lo)) {
    if (!group.size || part.lo > hi + eps) {
      if (group.has(target)) break;
      group.clear();
      lo = part.lo;
      hi = part.hi;
    }
    group.add(part.o);
    hi = Math.max(hi, part.hi);
  }
  // 拖越平行隔墙会让两个房间交换位置或消失。
  const barriers = [];
  for (const {
    o,
    line: [a, b, c, d],
  } of all) {
    if (group.has(o) || o.virtual) continue;
    const gap = across(a, b);
    if (Math.abs(gap) < eps || Math.abs(across(c, d) - gap) > eps) continue;
    const p = along(a, b),
      q = along(c, d);
    if (Math.min(hi, Math.max(p, q)) - Math.max(lo, Math.min(p, q)) > eps) barriers.push(gap);
  }
  const points = [];
  for (const { o, line } of all) {
    if (o.type !== 'wall' || (target.virtual && !o.virtual)) continue;
    for (const i of [0, 2]) {
      const px = line[i],
        py = line[i + 1],
        t = along(px, py);
      if (Math.abs(across(px, py)) > eps || t < lo - eps || t > hi + eps) continue;
      // 端点搭在一条未切开的斜墙上时，沿原墙滑动，避免平移后出现细缝。
      let rail;
      for (const h of all) {
        if (h.o === o || group.has(h.o) || (h.o.virtual && !target.virtual)) continue;
        const [a, b, c, d] = h.line,
          vx = c - a,
          vy = d - b;
        const cross = ux * vy - uy * vx;
        if (Math.abs(cross) < eps) continue;
        const position = ((px - a) * vx + (py - b) * vy) / (vx * vx + vy * vy);
        if (position <= eps || position >= 1 - eps) continue;
        if (Math.hypot(a + position * vx - px, b + position * vy - py) > eps) continue;
        rail = { vx, vy, cross, position };
        break;
      }
      points.push({ o, px, py, key: i ? '2' : '', rail });
    }
  }
  return {
    size: group.size,
    move(dx, dy, changed) {
      const distance = ux * dy - uy * dx;
      let error = barriers.some((gap) => distance * gap > 0 && Math.abs(distance) + eps >= Math.abs(gap))
        ? '不能穿过相邻平行墙'
        : '';
      for (const { o, px, py, key, rail } of points) {
        const k = rail && distance / rail.cross;
        if (rail && (rail.position + k < -eps || rail.position + k > 1 + eps)) error = '已超出相接墙段';
        o['x' + key] = px + (rail ? k * rail.vx : dx);
        o['y' + key] = py + (rail ? k * rail.vy : dy);
        changed.add(o);
      }
      for (const {
        o,
        line: [a, b, c, d],
      } of all) {
        if (!changed.has(o)) continue;
        const u = o.x2 - o.x,
          v = o.y2 - o.y;
        if (
          u * (c - a) + v * (d - b) <= 0 ||
          Math.hypot(u, v) + eps < Math.min(4, Math.hypot(c - a, d - b))
        ) {
          error = '相邻墙段过短或发生翻转';
        }
      }
      return error;
    },
  };
}
