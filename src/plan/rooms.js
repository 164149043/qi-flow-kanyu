// 用原始墙场划分区域，门窗开启后房间编号仍然稳定。边界连通的格子视为室外。
export function roomRegions(base, W, H, labels = []) {
  const stride = W + 2,
    seen = base.slice(),
    rooms = [];
  const owner = labels.length ? new Int32Array(base.length) : null;
  for (let j = 1; j <= H; j++)
    for (let i = 1; i <= W; i++) {
      const start = i + j * stride;
      if (seen[start]) continue;
      const cells = [start];
      seen[start] = 1;
      let outside = false;
      for (let k = 0; k < cells.length; k++) {
        const c = cells[k],
          x = c % stride,
          y = Math.floor(c / stride);
        if (x === 1 || x === W || y === 1 || y === H) outside = true;
        for (const n of [c - 1, c + 1, c - stride, c + stride]) {
          if (n < stride + 1 || n > H * stride + W || n % stride === 0 || n % stride === W + 1 || seen[n])
            continue;
          cells.push(n);
          seen[n] = 1;
        }
      }
      if (outside) continue;
      rooms.push({ name: '', cells });
      if (owner) for (const c of cells) owner[c] = rooms.length;
    }
  const fallback = new Map();
  for (const p of labels) {
    const i = Math.round(p.i),
      j = Math.round(p.j);
    if (i < 1 || i > W || j < 1 || j > H || !p.name) continue;
    const c = i + j * stride;
    if (owner[c]) {
      rooms[owner[c] - 1].name ||= p.name;
    } else if (base[c]) {
      // 标注点可能正好落在未封闭的隔墙上。相邻空格必须全属同一室，
      // 跨越房间或室外边界时不猜测。实际落在室内的名称始终优先。
      const adjacent = [c - 1, c + 1, c - stride, c + stride].filter((n) => !base[n]);
      const id = owner[adjacent[0]];
      if (id && adjacent.every((n) => owner[n] === id) && !fallback.has(id)) fallback.set(id, p.name);
    }
  }
  const used = new Map();
  for (const [index, room] of rooms.entries()) {
    room.name ||= fallback.get(index + 1) || '区域 ' + (index + 1);
    const n = (used.get(room.name) || 0) + 1;
    used.set(room.name, n);
    if (n > 1) room.name += ' ' + n;
  }
  return rooms;
}

export const lowSpeed = 0.1;
export function measure(cells, mode, { solid, u, v, dye }) {
  let n = 0,
    sum = 0,
    low = 0;
  for (const c of cells) {
    if (solid[c]) continue;
    const value = mode === 'speed' ? Math.hypot(u[c], v[c]) : Math.abs(dye[c]);
    if (!Number.isFinite(value)) continue;
    n++;
    sum += value;
    if (mode === 'speed' && value < lowSpeed) low++;
  }
  if (!n) return null;
  return { mean: sum / n, low: mode === 'speed' ? (low * 100) / n : null };
}

// 仅在入户门两侧能明确区分室内外时生成默认炁口。沿墙法线朝室内发射，
// 位置在门外，关门时由同一墙场阻断；不使用图纸的地理朝向来猜测内外。
export function entryQiPorts(base, openings, W, H) {
  const entries = openings.filter((o) => o.entry && o.open);
  if (entries.length !== 1) return [];
  const door = entries[0],
    stride = W + 2;
  const inside = new Uint8Array(base.length);
  for (const room of roomRegions(base, W, H)) for (const c of room.cells) inside[c] = 1;
  const a = (door.bearing * Math.PI) / 180;
  const x = door.i + (Math.sin(a) * door.len) / 2,
    y = door.j - (Math.cos(a) * door.len) / 2;
  function side(sign) {
    for (let distance = 1; distance <= 5; distance++) {
      const i = Math.round(x + sign * Math.cos(a) * distance),
        j = Math.round(y + sign * Math.sin(a) * distance);
      if (i < 1 || i > W || j < 1 || j > H) return null;
      const k = i + j * stride;
      if (!base[k]) return { i, j, inside: inside[k] };
    }
    return null;
  }
  const plus = side(1),
    minus = side(-1);
  if (!plus || !minus || plus.inside === minus.inside) return [];
  const { i, j } = plus.inside ? minus : plus;
  const bearing = (door.bearing + (plus.inside ? 90 : 270)) % 360;
  return [{ i, j, bearing, amount: 2 }];
}
