import { cutWalls } from './layout.js';

const eps = 1e-5;
const key = ([x, y]) => Math.round(x / eps) + ':' + Math.round(y / eps);

// 所有墙面统一绕向，一次按非零规则填充。反向共墙、部分重叠和丁字接头只着色一次。
function strip([x, y], [u, v], half) {
  const k = half / Math.hypot(u - x, v - y);
  const dx = (y - v) * k,
    dy = (u - x) * k;
  return [
    [x + dx, y + dy],
    [x - dx, y - dy],
    [u - dx, v - dy],
    [u + dx, v + dy],
  ];
}

// 从节点向外看，只有相邻射线间大于 180° 的扇区会留下缺角。
// 两条外沿按各自墙厚求交，锐角过长或墙厚突变时用斜切，避免尖刺。
function outerCorner([x, y], a, b) {
  const cross = a.dx * b.dy - a.dy * b.dx;
  if (cross >= -eps) return;
  const p = [x - a.dy * a.h, y + a.dx * a.h];
  const q = [x + b.dy * b.h, y - b.dx * b.h];
  const dot = a.dx * b.dx + a.dy * b.dy;
  const t = (b.h + a.h * dot) / cross;
  const corner = [[x, y], p];
  if (t < 0 && a.h + b.h * dot > 0 && Math.hypot(a.h, t) <= 3 * Math.max(a.h, b.h))
    corner.push([p[0] + t * a.dx, p[1] + t * a.dy]);
  corner.push(q);
  return corner;
}

// 共墙有时只重合一段。节点落在另一条长墙中间时是丁字接头，不能把较厚一侧延伸到细墙上。
function passesThrough([x, y], { a, b }) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  const u = x - a[0],
    v = y - a[1];
  return u * (x - b[0]) + v * (y - b[1]) < -eps && Math.abs(dx * v - dy * u) < eps * Math.hypot(dx, dy);
}

export function wallShapes(walls, holes) {
  const nodes = new Map(),
    faces = [],
    gaps = new Map();
  function endpoint(p, q, h) {
    const id = key(p);
    if (!nodes.has(id)) nodes.set(id, { p, rays: [] });
    const { rays } = nodes.get(id);
    const x = q[0] - p[0],
      y = q[1] - p[1],
      length = Math.hypot(x, y);
    const dx = x / length,
      dy = y / length;
    const same = rays.find((r) => Math.abs(r.dx - dx) < eps && Math.abs(r.dy - dy) < eps);
    if (same) same.h = Math.max(same.h, h);
    else rays.push({ dx, dy, h, angle: Math.atan2(dy, dx) });
  }
  // 洞口穿过共墙时保留最厚的净空，防止紧贴门框的横墙或角点伸入洞口。
  function aperture(a, b, h) {
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < eps) return;
    const id = [key(a), key(b)].sort().join('/');
    if (!gaps.has(id) || gaps.get(id).h < h) gaps.set(id, { h, points: strip(a, b, h) });
  }
  for (const { a, b, thickness } of walls) {
    const h = thickness / 2;
    let last = a;
    for (const [p, q] of cutWalls([[a, b]], holes)) {
      aperture(last, p, h);
      faces.push(strip(p, q, h));
      endpoint(p, q, h);
      endpoint(q, p, h);
      last = q;
    }
    aperture(last, b, h);
  }
  for (const { p, rays } of nodes.values()) {
    if (rays.length < 2) continue;
    rays.sort((a, b) => a.angle - b.angle);
    for (let i = 0; i < rays.length; i++) {
      const corner = outerCorner(p, rays[i], rays[(i + 1) % rays.length]);
      if (corner && !walls.some((w) => passesThrough(p, w))) faces.push(corner);
    }
  }
  return { faces, gaps: [...gaps.values()].map((g) => g.points) };
}

function path(c, points) {
  c.moveTo(...points[0]);
  for (let i = 1; i < points.length; i++) c.lineTo(...points[i]);
  c.closePath();
}

export function fillWalls(c, walls, holes, color) {
  const { faces, gaps } = wallShapes(walls, holes);
  if (!faces.length) return;
  c.save();
  if (gaps.length) {
    const points = faces.flat();
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]);
    const left = Math.min(...xs) - 1,
      top = Math.min(...ys) - 1;
    const width = Math.max(...xs) - left + 1,
      height = Math.max(...ys) - top + 1;
    for (const gap of gaps) {
      c.beginPath();
      c.rect(left, top, width, height);
      path(c, gap);
      c.clip('evenodd');
    }
  }
  c.beginPath();
  for (const face of faces) path(c, face);
  c.fillStyle = color;
  c.fill();
  c.restore();
}
