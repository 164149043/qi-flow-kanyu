// 房间以墙中心线为边界。每个 rings 的首环为外边界，后续环为孔洞。
const EPS = 1e-7;
const cross = ([x, y], [u, v]) => x * v - y * u;
const dot = ([x, y], [u, v]) => x * u + y * v;
const sub = ([x, y], [u, v]) => [x - u, y - v];
const at = ([x, y], [u, v], t) => [x + t * u, y + t * v];
const signed = (poly) => poly.reduce((sum, p, i) => sum + cross(p, poly[(i + 1) % poly.length]), 0) / 2;
export const areaOf = (rings) => rings.reduce((sum, p, i) => sum + (i ? -1 : 1) * Math.abs(signed(p)), 0);
export function inside(rings, { x, y }) {
  let hit = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [a, b] = ring[i],
        [c, d] = ring[j];
      if (b > y !== d > y && x < a + ((y - b) * (c - a)) / (d - b)) hit = !hit;
    }
  return hit;
}

// 相邻顶点高度之间，每条边的横坐标随高度线性变化。用带内中线排序，
// 取上下两端的横坐标，便可比较斜墙、凹形、内院的实际重叠，不把贴边算进去。
function section(rings, low, high) {
  const y = (low + high) / 2;
  const cuts = [];
  for (const ring of rings)
    ring.forEach(([a, b], i) => {
      const [c, d] = ring[(i + 1) % ring.length];
      if (b > y === d > y) return;
      const x = (v) => a + ((v - b) * (c - a)) / (d - b);
      cuts.push([x(low), x(high)]);
    });
  return cuts.sort(([a, b], [c, d]) => a + b - (c + d));
}

export function roomOverlap(a, b) {
  const ys = [...new Set([...a.rings, ...b.rings].flat().map((p) => p[1]))].sort((x, y) => x - y);
  // 两个有宽度的区间若全程不相交，必有一个始终位于另一个左侧。
  const before = (right, left) => right[0] <= left[0] + EPS && right[1] <= left[1] + EPS;
  for (let k = 1; k < ys.length; k++) {
    if (ys[k] - ys[k - 1] <= EPS) continue;
    const left = section(a.rings, ys[k - 1], ys[k]);
    const right = section(b.rings, ys[k - 1], ys[k]);
    for (let i = 1, j = 1; i < left.length && j < right.length; ) {
      if (before(left[i], right[j - 1])) i += 2;
      else if (before(right[j], left[i - 1])) j += 2;
      else return true;
    }
  }
  return false;
}

// 使用水平截线找内部标注点，避免凹形房间的质心落在房外。
function label(rings) {
  const ys = [...new Set(rings.flat().map((p) => p[1]))].sort((a, b) => a - b);
  let best = -1,
    point;
  for (let i = 1; i < ys.length; i++) {
    const y = (ys[i] + ys[i - 1]) / 2;
    const xs = section(rings, y, y).map(([x]) => x);
    for (let j = 1; j < xs.length; j += 2) {
      const score = (xs[j] - xs[j - 1]) * (ys[i] - ys[i - 1]);
      if (score > best) {
        point = { x: (xs[j] + xs[j - 1]) / 2, y };
        best = score;
      }
    }
  }
  return point;
}

// 先在交叉点、T 形接点和共线重叠处切段，再沿每条有向边遍历紧邻的面。
function splitWalls(walls, firstOnly = false) {
  const lines = walls
    .map(({ x, y, x2, y2 }, index) => ({ index, a: [x, y], v: [x2 - x, y2 - y], cuts: [0, 1] }))
    .filter((l) => dot(l.v, l.v) > EPS);
  const split = (l, t) => {
    if (t > EPS && t < 1 - EPS) l.cuts.push(t);
  };
  for (let i = 0; i < lines.length; i++)
    for (let j = 0; j < (firstOnly ? 1 : i); j++) {
      const p = lines[i],
        q = lines[j],
        d = sub(q.a, p.a),
        den = cross(p.v, q.v);
      if (Math.abs(den) < EPS) {
        if (Math.abs(cross(d, p.v)) > EPS) continue;
        for (const [l, m] of [
          [p, q],
          [q, p],
        ])
          for (const t of [0, 1]) split(l, dot(sub(at(m.a, m.v, t), l.a), l.v) / dot(l.v, l.v));
      } else {
        const u = cross(d, q.v) / den,
          v = cross(d, p.v) / den;
        if (Math.min(u, v) >= -EPS && Math.max(u, v) <= 1 + EPS) {
          split(p, u);
          split(q, v);
        }
      }
    }
  return lines;
}

// 按交点拆分后，用无向端点对合并相邻房间的共边。
export function sharedWalls(walls) {
  const unique = new Map();
  const key = (p) => p.map((n) => Math.round(n * 1e6)).join(',');
  for (const { index, a, v, cuts } of splitWalls(walls)) {
    const source = walls[index];
    let first = true;
    const sorted = cuts.sort((x, y) => x - y);
    for (let i = 1; i < sorted.length; i++) {
      const p = at(a, v, sorted[i - 1]),
        q = at(a, v, sorted[i]);
      if (key(p) === key(q)) continue;
      const id = [key(p), key(q)].sort().join('|');
      if (unique.has(id)) continue;
      const piece = { ...source, x: p[0], y: p[1], x2: q[0], y2: q[1] };
      if (!first) delete piece.uid;
      first = false;
      unique.set(id, piece);
    }
  }
  return [...unique.values()];
}

// 橡皮仅移除两交点之间的墙身，保留原墙属性和一个稳定的标识。
export function eraseWallSection(wall, others, point, end) {
  const [line] = splitWalls([wall, ...others], true);
  if (!line) return [];
  const { a, v, cuts } = line;
  const t = dot(sub([point.x, point.y], a), v) / dot(v, v);
  let lo = Math.max(0, ...cuts.filter((k) => k <= t && k < 1));
  let hi = Math.min(1, ...cuts.filter((k) => k > t && k > 0));
  if (end) {
    const target = dot(sub([end.x, end.y], a), v) / dot(v, v);
    const size = Math.hypot(...v);
    const left = Math.max(lo, Math.min(t, target));
    const right = Math.min(hi, Math.max(t, target));
    if ((right - left) * size < 4) return [wall];
    if ((left - lo) * size >= 4) lo = left;
    if ((hi - right) * size >= 4) hi = right;
  }
  const parts = [];
  if (lo > EPS) {
    const [x2, y2] = at(a, v, lo);
    parts.push({ ...wall, x2, y2 });
  }
  if (hi < 1 - EPS) {
    const [x, y] = at(a, v, hi);
    const part = { ...wall, x, y };
    if (parts.length) delete part.uid;
    parts.push(part);
  }
  return parts;
}

export function closedRooms(walls) {
  const lines = splitWalls(walls);
  const nodes = new Map();
  function node(p) {
    const key = p.map((n) => Math.round(n * 1e6)).join(',');
    if (!nodes.has(key)) nodes.set(key, { p, links: new Set(), seen: new Set() });
    return nodes.get(key);
  }
  for (const { a, v, cuts } of lines) {
    let prev;
    for (const t of cuts.sort((x, y) => x - y)) {
      const next = node(at(a, v, t));
      if (prev && next !== prev) {
        prev.links.add(next);
        next.links.add(prev);
      }
      prev = next;
    }
  }
  for (const n of nodes.values()) {
    const angle = (m) => Math.atan2(m.p[1] - n.p[1], m.p[0] - n.p[0]);
    n.links = [...n.links].sort((a, b) => angle(a) - angle(b));
  }
  const faces = [];
  for (const start of nodes.values())
    for (const first of start.links) {
      let a = start,
        b = first;
      if (a.seen.has(b)) continue;
      // 游走可能沿悬空墙或连接内外环的墙原路折返。重复到达顶点时
      // 单独取出闭环，舍弃往返段，避免房间标签和归宫被未封闭的隔断改变。
      const path = [];
      const indices = new Map();
      const visit = (n) => {
        if (indices.has(n)) {
          const loop = path.splice(indices.get(n));
          for (const vertex of loop) indices.delete(vertex);
          const poly = loop.map((v) => v.p);
          if (poly.length > 2) {
            const corners = poly.filter((p, i) => {
              const prev = poly[(i + poly.length - 1) % poly.length];
              const next = poly[(i + 1) % poly.length];
              return Math.abs(cross(sub(p, prev), sub(next, p))) > EPS;
            });
            if (signed(corners) > EPS) faces.push(corners);
          }
        }
        indices.set(n, path.length);
        path.push(n);
      };
      while (!a.seen.has(b)) {
        a.seen.add(b);
        visit(a);
        const next = b.links[(b.links.indexOf(a) + b.links.length - 1) % b.links.length];
        a = b;
        b = next;
      }
      visit(a);
    }
  // 嵌套闭环从最近外层中扣除。相邻面内部不相交。
  faces.sort((a, b) => signed(a) - signed(b));
  const groups = faces.map((f) => [f]);
  faces.forEach((f, i) => {
    const p = label([f]);
    const parent = faces.findIndex((outer, k) => k > i && inside([outer], p));
    if (parent >= 0) groups[parent].push(f);
  });
  return groups.filter((g) => areaOf(g) > EPS).map((rings) => ({ rings, ...label(rings) }));
}

// 两条过原点的半平面裁出 45° 扇区。
function clip(poly, ray, side) {
  const out = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length],
      a = side * cross(ray, p),
      b = side * cross(ray, q);
    if (a >= 0) out.push(p);
    if (a >= 0 !== b >= 0) out.push(at(p, sub(q, p), a / (a - b)));
  });
  return out;
}
// 有向三角形 OAB 与中宫圆的交面积。圆内取三角形，圆外取弧段对应的扇形。
function disk(poly, r) {
  if (r <= 0) return 0;
  let area = 0;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length],
      v = sub(q, p),
      a = dot(v, v),
      b = dot(p, v);
    if (a < EPS * EPS) return;
    const disc = b * b - a * (dot(p, p) - r * r),
      cuts = [0];
    if (disc > 0)
      for (const t of [(-b - Math.sqrt(disc)) / a, (-b + Math.sqrt(disc)) / a])
        if (t > 0 && t < 1) cuts.push(t);
    cuts.push(1);
    for (let j = 1; j < cuts.length; j++) {
      const u = at(p, v, cuts[j - 1]),
        w = at(p, v, cuts[j]),
        mid = at(p, v, (cuts[j - 1] + cuts[j]) / 2);
      area += (dot(mid, mid) < r * r ? cross(u, w) : r * r * Math.atan2(cross(u, w), dot(u, w))) / 2;
    }
  });
  return Math.abs(area);
}
export const order = '坎艮震巽离坤兑乾中';
export function coverage(rings, r) {
  const total = areaOf(rings);
  if (total <= EPS) return [];
  const ray = (i) => [Math.sin(((i - 0.5) * Math.PI) / 4), -Math.cos(((i - 0.5) * Math.PI) / 4)];
  const parts = [...order]
    .map((gong, i) => {
      const area = rings.reduce((sum, poly, k) => {
        const wedge = clip(clip(poly, ray(i), 1), ray(i + 1), -1);
        const value = i === 8 ? disk(poly, r) : Math.abs(signed(wedge)) - disk(wedge, r);
        return sum + (k ? -1 : 1) * value;
      }, 0);
      return { gong, share: area / total };
    })
    .filter((p) => p.share > 1e-9)
    .sort((a, b) => b.share - a.share);
  const sum = parts.reduce((n, p) => n + p.share, 0);
  // 评分保留原精度。仅显示值用最大余数法分配 1000 个千分点。
  for (const p of parts) {
    p.share /= sum;
    p.tenths = Math.floor(p.share * 1000);
  }
  const left = 1000 - parts.reduce((n, p) => n + p.tenths, 0);
  const fraction = (p) => p.share * 1000 - p.tenths;
  for (const p of [...parts].sort((a, b) => fraction(b) - fraction(a)).slice(0, left)) p.tenths++;
  for (const p of parts) p.percent = p.tenths ? p.tenths / 10 + '%' : '不足 0.1%';
  return parts;
}
