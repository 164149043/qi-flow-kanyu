// 两个工作台共用图纸坐标。X 向右，Y 向下，角度按顺时针计。
// 新图按米绘制的初始比例，也用于旧图未校尺时估算家具、门洞和模拟范围。
export const templateScale = 40;
export const furniture = {
  bed: {
    name: '床',
    axis: '床头',
    width: 64,
    depth: 80,
    icon: 'M4 3v18M20 3v18M4 5h16M4 13h16v6H4M7 9h3m4 0h3',
  },
  stove: {
    name: '灶台',
    axis: '操作面朝向',
    width: 48,
    depth: 24,
    icon: 'M2 5h20v14H2zM5 11a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0m9 0a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M9 16h6',
  },
  sofa: {
    name: '沙发',
    axis: '落座视线',
    width: 100,
    depth: 36,
    icon: 'M5 11V6h14v5M2 10h4v5h12v-5h4v9H2zM5 19v2m14-2v2',
  },
  desk: {
    name: '书桌',
    axis: '就座视线',
    width: 54,
    depth: 30,
    icon: 'M3 5h18v10H3zM5 15v5m14-5v5M9 19h6M7 9h10',
  },
};
export const isItem = (o) => !!o && Object.hasOwn(furniture, o.type);
export const normalize = (deg) => ((deg % 360) + 360) % 360;
export function makeItem(type, x, y, angle = 0) {
  const { width, depth } = furniture[type];
  return { type, x, y, width, depth, angle };
}
export function sample() {
  const rooms = [
    ['master', -220, -170, 160, 170],
    ['bathroom', -60, -170, 110, 100],
    ['kitchen', 50, -170, 170, 100],
    ['bedroom', -220, 0, 160, 170],
    ['living', -60, -70, 280, 190],
    ['balcony', -60, 120, 280, 50],
  ].map(([type, x, y, w, h]) => ({ type, x: x + w / 2, y: y + h / 2, w, h }));
  const openings = [
    ['entry', 220, 64, 90],
    ['door', -60, -36, 90],
    ['door', -60, 46, 90],
    ['door', -6, -70, 0],
    ['door', 97, -70, 0],
    ['window', -140, -170, 0],
    ['window', -140, 170, 0],
    ['window', 143, -170, 0],
    ['window', 220, -10, 90],
    ['window', 80, 170, 0],
    ['window', 80, 120, 0],
  ].map(([type, x, y, angle]) => ({ type, x, y, angle }));
  return [
    ...rooms,
    ...openings,
    makeItem('bed', -169, -118, 270),
    makeItem('bed', -169, 54, 270),
    makeItem('stove', 165, -151, 180),
    makeItem('sofa', -26, 22, 90),
    makeItem('desk', -99, 100, 0),
  ];
}
export function edges(o) {
  if (o.type === 'wall') return [[o.x, o.y, o.x2, o.y2]];
  if (o.type === 'pen') return o.points.slice(1).map(([x, y], i) => [...o.points[i], x, y]);
  if (!o.w) return [];
  const l = o.x - o.w / 2,
    r = l + o.w,
    t = o.y - o.h / 2,
    b = t + o.h;
  return [
    [l, t, r, t],
    [r, t, r, b],
    [r, b, l, b],
    [l, b, l, t],
  ];
}
export function closest(p, segments, range, endsOnly = false) {
  let match;
  for (const [x, y, x2, y2] of segments) {
    const a = x2 - x,
      b = y2 - y;
    const t = Math.min(1, Math.max(0, ((p.x - x) * a + (p.y - y) * b) / (a * a + b * b || 1)));
    const f = endsOnly ? Math.round(t) : t;
    const q = { x: x + a * f, y: y + b * f };
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d <= range) {
      range = d;
      match = { ...q, angle: (Math.atan2(b, a) * 180) / Math.PI };
    }
  }
  return match;
}

// 独立隔墙可以有自由端点，仅作提示，不强制补墙。虚拟边界不能封住实体墙缺口。
export function freeEnds(objects) {
  const segments = objects
    .filter((o) => !o.virtual && (o.type === 'wall' || (o.type !== 'pen' && o.w)))
    .flatMap((o) => edges(o).map((edge) => ({ edge, uid: o.uid })));
  const ends = [];
  for (const segment of segments) {
    const [a, b, c, d] = segment.edge;
    for (const [x, y] of [[a, b], [c, d]]) {
      if (!segments.some((other) => segment !== other && closest({ x, y }, [other.edge], 1e-5)))
        ends.push({ x, y, uid: segment.uid });
    }
  }
  return ends;
}

export const isOpening = (o) => ['door', 'entry', 'window'].includes(o.type);
export const openingSpan = (o) => o.span ?? (o.type === 'window' ? 62 : 34);

export function local(o, x, y) {
  const a = (o.angle * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return [(x - o.x) * c + (y - o.y) * s, (y - o.y) * c - (x - o.x) * s];
}

// 将线段裁到家具内部，检测穿墙、凹形边界或孔洞，单纯贴墙不报错。
export function crosses(o, p, q) {
  const a = local(o, ...p),
    b = local(o, ...q);
  let lo = 0,
    hi = 1;
  for (const [k, len] of [o.width, o.depth].entries()) {
    const d = b[k] - a[k],
      r = len / 2 - 1e-6;
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(a[k]) >= r) return false;
      continue;
    }
    const t = (-r - a[k]) / d,
      u = (r - a[k]) / d;
    lo = Math.max(lo, Math.min(t, u));
    hi = Math.min(hi, Math.max(t, u));
  }
  return hi > lo;
}

// 顺时针打开为 true。旧图纸按家具避让推断，两端共用图纸坐标，避免网格取整改变开向。
export function doorSwingSide(o, objects) {
  if (typeof o.reverseSwing === 'boolean') return o.reverseSwing;
  const a = (o.angle * Math.PI) / 180;
  const dx = Math.cos(a) * openingSpan(o),
    dy = Math.sin(a) * openingSpan(o);
  const x = o.x - dx / 2,
    y = o.y - dy / 2;
  const blocked = (side) =>
    objects.some((item) => isItem(item) && crosses(item, [x, y], [x + side * dy, y - side * dx]));
  return blocked(1) && !blocked(-1);
}
