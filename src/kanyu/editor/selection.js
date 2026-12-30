import { closest, edges, isOpening, pickBackground, pickFixture, title } from './model.js';
import { isItem } from './furniture.js';
import { hitHandle } from './handles.js';

// 悬停和按下共用一次命中规则。两条墙挨得很近时，优先选中心线最近的那条。
export function selectionAt(objects, selected, p, scale, pointerType) {
  const handle = hitHandle(selected, p, scale, pointerType, objects);
  const grip = handle && { object: selected, handle, side: handle.kind === 'side' ? handle.index : -1 };
  const touch = pointerType === 'touch';
  const reach = (touch ? 12 : 8) / scale;
  const fixture = pickFixture(objects, p, reach, { selected, touch });
  const picked = fixture?.object || pickBackground(objects, p, reach);
  const target = picked ? { object: picked, side: -1 } : null;
  if (handle?.kind === 'corner') {
    // 手柄可见部分优先；外扩的触摸区域不能抢走贴角家具。
    if (fixture?.gap === 0 && Math.hypot(handle.x - p.x, handle.y - p.y) * scale > 5) return target;
    return grip;
  }
  if (!fixture && picked && !picked.w && !picked.rings && picked.type !== 'wall') return target;
  if (!grip && fixture?.gap === 0) return target;
  let closestEdge;
  for (let i = objects.length - 1; i >= 0; i--) {
    const o = objects[i];
    if (!o.w && o.type !== 'wall') continue;
    const range = o.w ? Math.min(reach, Math.min(o.w, o.h) / 3) : Math.max(reach, (o.thickness || 0) / 2);
    const lines = edges(o);
    for (let j = 0; j < lines.length; j++) {
      const q = closest(p, [lines[j]], range);
      if (!q) continue;
      const gap = Math.hypot(p.x - q.x, p.y - q.y);
      if (!closestEdge || gap < closestEdge.gap - 1e-6 || (gap === closestEdge.gap && o === selected)) {
        closestEdge = { object: o, side: o.w ? j : -1, gap };
      }
    }
  }
  if (grip) {
    // 扩大的触控范围不能盖住紧邻的另一条墙。按在可见手柄上仍优先操作当前选区。
    const [x, y, u, v] = edges(selected)[handle.index];
    const length = Math.hypot(u - x, v - y) || 1;
    const d = Math.abs((u - x) * (p.y - y) - (v - y) * (p.x - x)) / length;
    const along = Math.abs((u - x) * (p.x - handle.x) + (v - y) * (p.y - handle.y)) / length;
    if (d * scale <= 5 && along * scale <= 9) return grip;
    if (!fixture && (!closestEdge || closestEdge.gap >= d - 1e-6)) return grip;
  }
  // 家具外扩的触摸范围让位给可见墙面。门洞与宿主墙等距时仍选择门窗。
  if (!fixture || !closestEdge) return closestEdge || target;
  const wallFace = (closestEdge.object.thickness || 5) / 2;
  if (!fixture.opening && fixture.gap > 0 && closestEdge.gap <= wallFace) return closestEdge;
  return fixture.gap <= closestEdge.gap + 1e-6 ? target : closestEdge;
}

function direction(angle) {
  const i = Math.round(angle / (Math.PI / 4));
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][((i % 4) + 4) % 4];
}

export function cursorFor(hit, rotation = 0, alt = false) {
  if (!hit) return 'default';
  const { object: o, handle, side } = hit;
  if (handle?.kind === 'corner')
    return o.w ? direction(Math.atan2(handle.y - o.y, handle.x - o.x) + rotation) : 'crosshair';
  if (o.type === 'wall')
    return alt ? 'move' : direction(Math.atan2(o.y2 - o.y, o.x2 - o.x) + rotation + Math.PI / 2);
  if (o.w && side >= 0) return direction(rotation + (((side + 1) % 2) * Math.PI) / 2);
  return o.rings ? 'pointer' : 'move';
}

export function selectionHint(hit, selected) {
  if (!hit) return '';
  const { object: o, handle, side } = hit;
  if (handle?.kind === 'corner') return o.w ? '拖动角点调整宽度和进深' : '拖动端点调整墙角 · Shift 锁定方向';
  if (o.type === 'wall') {
    if (handle) return '拖动手柄平移墙体 · Alt 单独移动';
    return o === selected ? '拖动墙身平移 · Alt 单独移动' : '拖动墙身平移 · 点选后可调端点';
  }
  if (o.w && side >= 0) return '拖动边线调整房间 · Alt 单独调整';
  if (o.w) return '拖动房间内部可连同家具一起移动';
  if (o.type === 'unassigned') return '点选待定区域，指定房间用途';
  if (isOpening(o)) return title(o) + (o.detached ? ' · 拖至实体墙重新吸附' : ' · 沿墙拖动 · Alt 解除绑定');
  if (isItem(o)) return title(o) + ' · 拖动贴墙 · Alt 暂停吸附';
  return '';
}
