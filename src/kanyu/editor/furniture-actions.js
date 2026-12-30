import { crosses, edges } from '../../plan/schema.js';
import { newId } from '../../plan/storage.js';
import { isItem, overlaps } from './furniture.js';
import { inside } from './geometry.js';
import { roomRings } from './model.js';

// 只检测最终摆放位置。虚线分区可穿过家具，不生成实体障碍。
function placementCheck(objects, source) {
  const rooms = objects.filter((o) => o.w || o.rings).map(roomRings);
  const walls = objects.filter((o) => o.w || (o.type === 'wall' && !o.virtual)).flatMap(edges);
  const items = objects.filter(isItem);
  const hasRoom = rooms.some((r) => inside(r, source));
  return (candidate, moving) => {
    if (items.some((t) => !(moving && t === source) && overlaps(candidate, t)))
      return '与其他家具重叠，请先错开位置。';
    if (walls.some(([x, y, u, v]) => crosses(candidate, [x, y], [u, v]))) return '家具会穿墙，请调整位置。';
    if (hasRoom && !rooms.some((r) => inside(r, candidate))) return '家具会移出房间范围。';
    return '';
  };
}

export function duplicateItem(ed) {
  const source = ed.selected;
  if (!isItem(source) || !ed.objects.includes(source) || ed.busy()) return '请先选中家具并结束拖动。';
  const check = placementCheck(ed.objects, source);
  const a = (source.angle * Math.PI) / 180;
  const c = Math.cos(a),
    s = Math.sin(a);
  const room = ed.objects.find((o) => (o.w || o.rings) && inside(roomRings(o), source));
  const copies = [];
  // 沿家具自身的宽、深方向尝试邻位，优先留在原房间，允许贴边。
  for (const gap of [4, 0]) {
    for (const dy of [0, 1, -1]) {
      for (const dx of [0, 1, -1]) {
        if (!dx && !dy) continue;
        const x = dx * (source.width + gap),
          y = dy * (source.depth + gap);
        const copy = { ...source, x: source.x + c * x - s * y, y: source.y + s * x + c * y };
        if (!check(copy, false)) copies.push(copy);
      }
    }
  }
  const copy = (room && copies.find((o) => inside(roomRings(room), o))) || copies[0];
  if (!copy) return '周围没有合适的空位，请先移动家具再复制。';
  ed.change(() => {
    copy.uid = newId();
    ed.objects.push(copy);
    ed.selected = copy;
  });
  return '';
}

// 按画布所见的水平、垂直方向对齐。家具与图纸的旋转都影响外接框宽高。
function halfExtent(o, rotation, vertical) {
  const a = (o.angle * Math.PI) / 180 + rotation;
  const c = Math.abs(Math.cos(a)),
    s = Math.abs(Math.sin(a));
  return ((vertical ? s : c) * o.width + (vertical ? c : s) * o.depth) / 2;
}

export function alignItem(ed, target, rotation, side) {
  const source = ed.selected;
  if (
    !isItem(source) ||
    !isItem(target) ||
    source === target ||
    ed.busy() ||
    !ed.objects.includes(source) ||
    !ed.objects.includes(target)
  )
    return '请重新选择参照家具。';
  const vertical = ['top', 'midY', 'bottom'].includes(side);
  const edge = { left: -1, midX: 0, right: 1, top: -1, midY: 0, bottom: 1 }[side];
  if (edge == null) return '请选择对齐方向。';
  const c = Math.cos(rotation),
    s = Math.sin(rotation);
  const u = vertical ? s : c,
    v = vertical ? c : -s;
  const delta =
    u * (target.x - source.x) +
    v * (target.y - source.y) +
    edge * (halfExtent(target, rotation, vertical) - halfExtent(source, rotation, vertical));
  if (Math.abs(delta) < 1e-7) return '已在同一条对齐线上。';
  const x = source.x + u * delta,
    y = source.y + v * delta;
  const warning = placementCheck(ed.objects, source)({ ...source, x, y }, true);
  if (warning) return warning;
  ed.change(() => Object.assign(source, { x, y }));
  return '';
}
