import { inside } from './geometry.js';
import { degToGua } from '../core/fengshui/bazhai.js';
import { posToGong } from '../core/fengshui/geju.js';

import { furniture, isItem, normalize, local, crosses } from '../../plan/schema.js';
export { furniture, isItem, normalize, makeItem } from '../../plan/schema.js';
// 局部坐标的 -Y 为箭头方向。家具角度相对于图纸，判向时叠加户型旋转。
export function hitItem(o, p) {
  const [x, y] = local(o, p.x, p.y);
  return Math.abs(x) <= o.width / 2 + 1e-7 && Math.abs(y) <= o.depth / 2 + 1e-7;
}
export function corners(o) {
  const a = (o.angle * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => {
    const x = (i * o.width) / 2,
      y = (j * o.depth) / 2;
    return [o.x + x * c - y * s, o.y + x * s + y * c];
  });
}
// 分离轴检验，允许两件家具边界相贴。
export function overlaps(a, b) {
  for (const [u, v] of [
    [a, b],
    [b, a],
  ]) {
    const points = corners(v).map(([x, y]) => local(u, x, y));
    for (const [k, len] of [u.width, u.depth].entries()) {
      if (points.every((p) => p[k] >= len / 2 - 1e-7) || points.every((p) => p[k] <= -len / 2 + 1e-7))
        return false;
    }
  }
  return true;
}
export function analyzeItems(objects, regions, project, rotation, bazhai, yearFx, innerR) {
  const items = objects.filter(isItem);
  const walls = objects.filter((o) => o.type === 'wall' && !o.virtual);
  return items.map((o) => {
    const { name, axis } = furniture[o.type],
      warnings = [];
    const matches = regions.filter((r) => inside(r.rings, o));
    const room = matches.length === 1 ? matches[0].name : matches.length ? '多区域重叠' : '未归属';
    if (!matches.length) warnings.push('中心未落入房间，请检查位置或补画房间边界');
    if (matches.length > 1) warnings.push('中心落在重叠区域，请核对房间边界');
    if (
      matches.some(
        (r) =>
          !r.derived &&
          r.rings.some((ring) => ring.some((p, i) => crosses(o, p, ring[(i + 1) % ring.length]))),
      ) ||
      walls.some((w) => crosses(o, [w.x, w.y], [w.x2, w.y2]))
    )
      warnings.push('家具跨越墙体或房间边界');
    const conflicts = items.filter((t) => t !== o && overlaps(o, t));
    if (conflicts.length)
      warnings.push('与' + conflicts.map((t) => furniture[t.type].name).join('、') + '重叠');
    const { x, y } = project(o),
      gong = posToGong(x, y, innerR);
    const degrees = normalize(Math.round(o.angle + (rotation * 180) / Math.PI));
    const facing = degToGua(degrees);
    const palace = (g) => bazhai.palaces.find((p) => p.gong === g);
    const dir = palace(facing);
    const annual = (gong === '中' ? yearFx.centerInfo : yearFx.palaces.find((p) => p.gong === gong)?.info)
      ?.star;
    return {
      name,
      axis,
      room,
      warnings,
      gong,
      degrees,
      facing,
      position: gong + '宫 · ' + (palace(gong)?.info.name || '中央'),
      direction: dir.dir + ' ' + degrees + '° · ' + facing + '宫 ' + dir.info.name,
      annual,
    };
  });
}
