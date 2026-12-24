// 网格坐标以整数为格心。逐格检查路径，角点相接的两面墙不留对角通道。
export function clearPath(mask, stride, x, y, endX, endY) {
  const i = Math.round(x),
    j = Math.round(y),
    a = Math.round(endX),
    b = Math.round(endY);
  let c = i + j * stride;
  const end = a + b * stride;
  if (mask[c] || mask[end]) return false;
  if (c === end) return true;
  const sx = endX > x ? 1 : -1,
    sy = endY > y ? 1 : -1,
    stepY = sy * stride;
  const dx = Math.abs(endX - x),
    dy = Math.abs(endY - y);
  let crossX = (0.5 + (i - x) * sx) * dy,
    crossY = (0.5 + (j - y) * sy) * dx;
  for (let n = Math.abs(i - a) + Math.abs(j - b); n > 0; n--) {
    if (crossX === crossY) {
      if (mask[c + sx] || mask[c + stepY]) return false;
      c += sx + stepY;
      crossX += dy;
      crossY += dx;
    } else if (crossX < crossY) {
      c += sx;
      crossX += dy;
    } else {
      c += stepY;
      crossY += dx;
    }
    if (mask[c]) return false;
    if (c === end) return true;
  }
  return false;
}

// 家具在平面内提供部分阻力。系数是可选的模型近似值（每秒），不代表实测材料参数。
const rates = { desk: 0.45, bed: 1.15, sofa: 1.6, stove: 2.2 };
export function furnitureDrag(items, W, H, cell) {
  const drag = new Float32Array((W + 2) * (H + 2));
  for (const { type, i, j, width, depth, angle = 0 } of items || []) {
    if (
      !Object.hasOwn(rates, type) ||
      ![i, j, width, depth, angle].every(Number.isFinite) ||
      width <= 0 ||
      depth <= 0
    )
      continue;
    const w = width / (2 * cell),
      d = depth / (2 * cell),
      r = Math.hypot(w, d) + 0.5;
    const a = (angle * Math.PI) / 180,
      cos = Math.cos(a),
      sin = Math.sin(a);
    for (let y = Math.max(1, Math.ceil(j - r)); y <= Math.min(H, j + r); y++) {
      for (let x = Math.max(1, Math.ceil(i - r)); x <= Math.min(W, i + r); x++) {
        let covered = 0;
        for (const u of [-0.25, 0.25])
          for (const v of [-0.25, 0.25]) {
            const dx = x + u - i,
              dy = y + v - j;
            if (Math.abs(dx * cos + dy * sin) <= w && Math.abs(dy * cos - dx * sin) <= d) covered++;
          }
        const k = x + y * (W + 2);
        drag[k] = Math.max(drag[k], (covered * rates[type]) / 4);
      }
    }
  }
  return drag;
}

// 墙面通量为零，压力只在相邻流体格间传递。外边界仍然开放。
export function project({ W, H, SW, u, v, p, div, solid }, iters) {
  p.fill(0);
  for (let j = 1; j <= H; j++)
    for (let c = j * SW + 1; c <= j * SW + W; c++) {
      if (solid[c]) {
        u[c] = v[c] = div[c] = 0;
        continue;
      }
      const left = solid[c - 1] ? 0 : u[c] + u[c - 1],
        right = solid[c + 1] ? 0 : u[c] + u[c + 1];
      const top = solid[c - SW] ? 0 : v[c] + v[c - SW],
        bottom = solid[c + SW] ? 0 : v[c] + v[c + SW];
      div[c] = 0.5 * (left - right + top - bottom);
    }
  // 固体格压力始终为零，分母只计可交换的面数。
  for (let k = 0; k < iters; k++) {
    for (let j = 1; j <= H; j++)
      for (let c = j * SW + 1; c <= j * SW + W; c++) {
        if (solid[c]) continue;
        const faces = 4 - solid[c - 1] - solid[c + 1] - solid[c - SW] - solid[c + SW];
        p[c] = faces ? (div[c] + p[c - 1] + p[c + 1] + p[c - SW] + p[c + SW]) / faces : 0;
      }
  }
  for (let j = 1; j <= H; j++)
    for (let c = j * SW + 1; c <= j * SW + W; c++) {
      if (solid[c]) continue;
      const left = solid[c - 1] ? p[c] : p[c - 1],
        right = solid[c + 1] ? p[c] : p[c + 1];
      const top = solid[c - SW] ? p[c] : p[c - SW],
        bottom = solid[c + SW] ? p[c] : p[c + SW];
      u[c] -= 0.5 * (right - left);
      v[c] -= 0.5 * (bottom - top);
      if (solid[c + (u[c] > 0 ? 1 : -1)]) u[c] = 0;
      if (solid[c + (v[c] > 0 ? SW : -SW)]) v[c] = 0;
    }
}

export function applyDrag({ drag, u, v }, dt) {
  for (let c = 0; c < drag.length; c++) {
    if (!drag[c]) continue;
    const factor = Math.exp(-dt * drag[c]);
    u[c] *= factor;
    v[c] *= factor;
  }
}

// 开口先在基础墙上凿洞，再叠加关闭的门窗与屏风，避免开窗抹掉同格的屏风。
export function stampOpenings(solid, glass, doors, windows, screens, stride) {
  for (const group of [doors, windows]) {
    for (const fixture of group)
      for (const c of fixture._carve.cells) {
        solid[c] = 0;
        glass[c] = group === windows ? 1 : 0;
      }
  }
  for (const door of doors)
    if (!door.open)
      for (const c of door._carve.cells) {
        solid[c] = 1;
        glass[c] = 0;
      }
  // 双扇推拉窗开启后仍有一半被玻璃挡住。沿窗框方向投影，厚墙的每层开口一致。
  for (const win of windows) {
    const angle = (win.bearing * Math.PI) / 180;
    for (const c of win._carve.cells) {
      const along =
        ((c % stride) - win.i) * Math.sin(angle) - (Math.floor(c / stride) - win.j) * Math.cos(angle);
      if (!win.open || along <= win.len / 2 + 1e-6) solid[c] = 1;
    }
  }
  for (const line of screens)
    for (const c of line) {
      solid[c] = 1;
      glass[c] = 0;
    }
}
