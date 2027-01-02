import { floorView } from './floors.js';
import { ROOM_TYPES } from '../kanyu/core/fengshui/geju.js';
import { roomRings } from '../kanyu/editor/model.js';
import { layerSize } from '../kanyu/editor/plans.js';
import {
  edges,
  freeEnds,
  openingSpan,
  isOpening,
  isItem,
  normalize,
  doorSwingSide,
  templateScale,
} from './schema.js';
import { traceCells } from './grid.js';
import { roomRegions } from './rooms.js';

// 已校尺图纸沿用堪舆的厘米精度，未校尺的估算值只显示一位小数。
export function formatPlanSize({ width, depth, estimated }) {
  const digits = estimated ? 1 : 2;
  return width.toFixed(digits) + ' × ' + depth.toFixed(digits);
}

export function convertPlan(record, { W, H, cell }) {
  const state = floorView(record?.building ?? record?.state, record?.floorId);
  const objects = state?.objects;
  if (!Array.isArray(objects)) throw Error('这份方案还没有图纸。');
  const walls = objects
    .filter((o) => (o.type === 'wall' && !o.virtual) || (o.type !== 'pen' && o.w > 0))
    .flatMap((o) => edges(o).map((line) => ({ line, thickness: o.thickness || 5 })));
  if (!walls.length) throw Error('请先在堪舆中画出房间或墙体。底图和手绘笔迹不能直接生成墙。');
  const units = state.unitsPerMeter ?? templateScale;
  if (!Number.isFinite(units) || units <= 0) throw Error('请重新校准比例尺。');
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  for (const { line } of walls) {
    if (!line.every(Number.isFinite)) throw Error('存在无效墙体坐标。');
    left = Math.min(left, line[0], line[2]);
    right = Math.max(right, line[0], line[2]);
    top = Math.min(top, line[1], line[3]);
    bottom = Math.max(bottom, line[1], line[3]);
  }
  const width = (right - left) / units,
    depth = (bottom - top) / units;
  const maxW = (W - 10) * cell,
    maxH = (H - 10) * cell;
  if (width > maxW || depth > maxH)
    throw Error(
      '户型约 ' +
        formatPlanSize({ width, depth, estimated: !state.unitsPerMeter }) +
        ' 米，超过可用范围 ' +
        maxW +
        ' × ' +
        maxH +
        ' 米。请核对堪舆比例尺。',
    );
  const scale = units * cell;
  const warnings = [];
  const midX = (left + right) / 2,
    midY = (top + bottom) / 2;
  let cx = midX,
    cy = midY;
  if (Number.isFinite(state.center?.x) && Number.isFinite(state.center?.y)) {
    const { x, y } = state.center;
    if (
      width + (2 * Math.abs(x - midX)) / units <= maxW &&
      depth + (2 * Math.abs(y - midY)) / units <= maxH
    ) {
      cx = x;
      cy = y;
    } else warnings.push('按原中心定位会超出网格，模拟副本将改用户型外框中心。');
  }
  const point = (x, y) => [(x - cx) / scale + (W + 1) / 2, (y - cy) / scale + (H + 1) / 2];
  const grid = (x, y) => point(x, y).map(Math.round);
  const solid = new Uint8Array((W + 2) * (H + 2));
  const openings = [],
    rooms = [],
    items = [];
  let wide = false;
  for (const {
    line: [x, y, x2, y2],
    thickness,
  } of walls) {
    const [i, j] = grid(x, y),
      [u, v] = grid(x2, y2);
    const a = (Math.atan2(v - j, u - i) * 180) / Math.PI + 90;
    const radius = Math.min(2, Math.max(0, Math.round((thickness / scale - 1) / 2)));
    if (thickness / scale > 5) wide = true;
    const cells = traceCells(i, j, a, Math.hypot(u - i, v - j), W, H);
    for (const c of cells)
      for (let dz = -radius; dz <= radius; dz++)
        for (let dx = -radius; dx <= radius; dx++) solid[c + dx + dz * (W + 2)] = 1;
  }
  if (wide) warnings.push('超厚墙按 5 格近似。');
  const skipped = [];
  function skip(o, reason) {
    const [i, j] = Number.isFinite(o.x) && Number.isFinite(o.y) ? point(o.x, o.y) : [null, null];
    skipped.push({ type: o.type, uid: o.uid, reason, i, j });
  }
  const occupied = new Set();

  for (const o of objects) {
    if (!Number.isFinite(o.x) || !Number.isFinite(o.y)) {
      if (isOpening(o)) skip(o, 'invalid');
      continue;
    }
    const [i, j] = point(o.x, o.y);
    const angle = Number.isFinite(o.angle) ? normalize(o.angle) : 0;
    if (isOpening(o)) {
      const len = Math.round(openingSpan(o) / scale);
      if (o.detached) {
        skip(o, 'detached');
        continue;
      }
      if (!Number.isFinite(len) || len < 2 || len > Math.hypot(W, H)) {
        skip(o, len < 2 ? 'narrow' : 'invalid');
        continue;
      }
      const a = (angle * Math.PI) / 180;
      const first = Math.round(i - (Math.cos(a) * len) / 2),
        second = Math.round(j - (Math.sin(a) * len) / 2);
      const bearing = normalize(angle + 90);
      const cells = traceCells(first, second, bearing, len, W, H);
      // 像素取整可能把斜窗移到相邻格。必须有同向墙段覆盖开口，避免在空地凿洞。
      const fits = walls.some(({ line: [x, y, u, v] }) => {
        const d = Math.hypot(u - x, v - y);
        if (!d) return false;
        const along = ((o.x - x) * (u - x) + (o.y - y) * (v - y)) / d;
        const off = Math.abs((o.x - x) * (v - y) - (o.y - y) * (u - x)) / d;
        const half = openingSpan(o) / 2;
        return (
          off <= scale * 0.55 &&
          along >= half - scale * 0.55 &&
          along <= d - half + scale * 0.55 &&
          Math.abs(((v - y) * Math.cos(a) - (u - x) * Math.sin(a)) / d) < 0.02
        );
      });
      if (!fits || !cells.some((c) => solid[c])) {
        skip(o, 'offWall');
        continue;
      }
      if (cells.some((c) => occupied.has(c))) {
        skip(o, 'overlap');
        continue;
      }
      cells.forEach((c) => occupied.add(c));
      const reverseSwing = o.type !== 'window' && doorSwingSide(o, objects);
      openings.push({
        reverseSwing,
        _drawn: true,
        type: o.type === 'window' ? 'window' : 'door',
        entry: o.type === 'entry',
        i: first,
        j: second,
        len,
        bearing,
        open: o.type !== 'window',
      });
    } else if (i >= 1 && j >= 1 && i <= W && j <= H) {
      if (isItem(o) && o.width > 0 && o.depth > 0)
        items.push({ type: o.type, i, j, width: o.width / units, depth: o.depth / units, angle });
      if ((o.w || o.rings) && (Object.hasOwn(ROOM_TYPES, o.type) || o.type === 'unassigned')) {
        // 保留相对模拟中心的米制轮廓（含内孔），调整图上朝向时可重新计算各宫面积。
        const rings = roomRings(o).map((ring) =>
          ring.map(([x, y]) => [(x - cx) / units, (y - cy) / units]),
        );
        rooms.push({ type: o.type, name: ROOM_TYPES[o.type]?.name || '待定', i, j, rings });
      }
    }
  }
  if (skipped.length) warnings.push(skipped.length + ' 处门窗已跳过。');
  // 同一房间可以包含多个虚拟分区。按模拟网格的实际连通域判断围合，不靠房间标注推断。
  const entry = objects.find(o => o.type === 'entry');
  const enclosedCount = roomRegions(solid, W, H).length;
  const looseEnds = freeEnds(objects).map(({ x, y, uid }) => {
    const [i, j] = point(x, y);
    return { i, j, uid };
  });
  if (!enclosedCount) warnings.push('模拟网格中没有围合区域，无法统计室内分区。请检查外围墙线。');
  const azimuth = (value) => (Number.isFinite(value) ? normalize(Math.round(value)) : 0);
  return {
    solid,
    openings,
    previewCenter: point(midX, midY),
    planOffset: azimuth(state.rotation),
    doorFacing: azimuth(state.doorDir ?? 180),
    year: state.flowYear || new Date().getFullYear(),
    warnings,
    skipped,
    looseEnds,
    source: {
      id: record.id,
      name: record.name,
      estimated: !state.unitsPerMeter,
      units,
      width,
      depth,
      enclosedCount,
      looseEndCount: looseEnds.length,
      skippedCount: skipped.length,
      bazhaiEntry: entry ? [(entry.x - cx) / units, (entry.y - cy) / units] : null,
      bazhaiRadius: (layerSize * 0.16 * (state.size || 1)) / units,
      rooms,
      items,
      dragEnabled: items.length > 0,
      extentX: width + (2 * Math.abs(cx - midX)) / units,
      extentY: depth + (2 * Math.abs(cy - midY)) / units,
    },
  };
}
