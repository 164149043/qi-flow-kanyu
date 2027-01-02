import { opening } from './layout.js';
import { fillWalls } from './wall-junctions.js';
import { paintHandles } from './handles.js';
import { crosses, doorSwingSide, isOpening } from '../../plan/schema.js';
import { isItem, overlaps } from './furniture.js';
import { order, inside } from './geometry.js';
import { edges, title, roomRings, openingFootprint, openingSpan } from './model.js';
import { ROOM_TYPES } from '../core/fengshui/geju.js';
import { paintBazhaiRing } from './bazhai-ring.js';
export { ringHit } from './bazhai-ring.js';
const ink = '#304542',
  green = '#157862',
  gold = '#a26b33';
const fills = {
  master: '#ede4d5',
  bedroom: '#efe7dc',
  bathroom: '#dee9ea',
  living: '#f7f2e9',
  kitchen: '#e4ebe3',
  balcony: '#e4eddd',
};
function line(c, x, y, u, v) {
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(u, v);
  c.stroke();
}
function text(c, str, x, y, size, color) {
  c.font = '600 ' + size + 'px "Microsoft YaHei", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = color;
  c.fillText(str, x, y);
}
function furnishing(c, o) {
  c.save();
  c.translate(o.x - o.w / 2, o.y - o.h / 2);
  const w = o.w,
    h = o.h;
  c.strokeStyle = '#596d6766';
  c.fillStyle = '#ffffff99';
  c.lineWidth = 1;
  const box = (x, y, a, b) => {
    c.fillRect(x, y, a, b);
    c.strokeRect(x, y, a, b);
  };
  const circle = (x, y, r) => {
    c.beginPath();
    c.arc(x, y, r, 0, 2 * Math.PI);
    c.fill();
    c.stroke();
  };
  if (o.type === 'bathroom' && w > 85 && h > 65) {
    box(6, 6, 34, 34);
    line(c, 6, 6, 40, 40);
    circle(w - 22, 24, 12);
    box(w - 36, 5, 28, 9);
  } else if (o.type === 'balcony' && w > 100 && h > 32) {
    for (let i = 0; i < 3; i++) circle(18 + i * 18, h / 2, 8);
  }
  c.restore();
}
function drawItem(c, o, selected, hover, scale) {
  c.save();
  c.translate(o.x, o.y);
  c.rotate((o.angle * Math.PI) / 180);
  const w = o.width,
    d = o.depth;
  c.scale(w / 60, d / 40);
  c.lineWidth = 1.1;
  c.strokeStyle = selected ? green : '#425d56';
  function box(x, y, w, h, fill = '#fffdf7') {
    c.beginPath();
    c.roundRect(x, y, w, h, 2);
    c.fillStyle = fill;
    c.fill();
    c.stroke();
  }
  box(-30, -20, 60, 40, selected ? '#c5e4d8' : '#fcfaf4');
  if (o.type === 'bed') {
    box(-27, -18, 24, 9);
    box(3, -18, 24, 9);
    box(-29, -6, 58, 25, selected ? '#a5d6c2' : '#d5e2db');
    line(c, -28, -2, 28, -2);
  } else if (o.type === 'sofa') {
    for (let i = 0; i < 3; i++) box(-25 + i * 17, -19, 16, 30, '#e0e9de');
    box(-30, 10, 60, 10, '#bfd2c6');
    box(-30, -18, 6, 31);
    box(24, -18, 6, 31);
  } else if (o.type === 'desk') {
    box(-18, -15, 36, 5, '#8daba2');
    box(-14, 1, 28, 9, '#e0e6dd');
    box(17, 2, 6, 7);
  } else {
    for (const x of [-16, 16]) {
      c.beginPath();
      c.ellipse(x, 2, 10, 15, 0, 0, Math.PI * 2);
      c.stroke();
      c.beginPath();
      c.ellipse(x, 2, 6, 9, 0, 0, Math.PI * 2);
      c.stroke();
    }
  }
  c.scale(60 / w, 40 / d);
  if (selected || hover) {
    const pad = 2 / scale;
    c.strokeStyle = selected ? green : '#409f86';
    c.lineWidth = (selected ? 2.5 : 1.5) / scale;
    c.strokeRect(-w / 2 - pad, -d / 2 - pad, w + 2 * pad, d + 2 * pad);
  }
  const y = selected ? -d / 2 - 6 : 0;
  c.beginPath();
  c.arc(0, y, selected ? 10 : 8, 0, Math.PI * 2);
  c.fillStyle = selected ? green : '#98612d';
  c.fill();
  c.beginPath();
  c.moveTo(0, y - 5);
  c.lineTo(4, y + 4);
  c.lineTo(0, y + 2);
  c.lineTo(-4, y + 4);
  c.closePath();
  c.fillStyle = '#fff';
  c.fill();
  c.restore();
}
export const sectorColors = [
  '#447cb5',
  '#9670aa',
  '#508263',
  '#228b89',
  '#be664d',
  '#b88b48',
  '#887563',
  '#586ba4',
  '#9e8760',
];
// 沿选中房间边界裁切，再转回地理方位坐标，确保叠色和判宫用同一中心与半径。
export function paintCoverage(c, o, center, rotation, r) {
  const rings = roomRings(o);
  if (!rings.length) return;
  c.save();

  c.beginPath();
  for (const ring of rings) {
    ring.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
  }
  c.clip('evenodd');
  c.translate(center.x, center.y);
  c.rotate(-rotation);
  const reach = Math.max(r, ...rings.flat().map(([x, y]) => Math.hypot(x - center.x, y - center.y))) + 1;
  c.globalAlpha = 0.48;
  for (let i = 0; i < order.length; i++) {
    const a = ((i - 2.5) * Math.PI) / 4,
      b = a + Math.PI / 4;
    c.beginPath();
    if (i === 8) c.arc(0, 0, r, 0, Math.PI * 2);
    else {
      c.arc(0, 0, reach, a, b);
      c.arc(0, 0, r, b, a, true);
    }
    c.closePath();
    c.fillStyle = sectorColors[i];
    c.fill();
  }
  c.restore();
}
// 起笔和沿墙吸附时矩形可能暂时只有一条边。没有宽高字段的独立点标注仍需显示。
const drawable = (o) => o.w == null || (o.w > 0 && o.h > 0);

export function paintPlan(c, objects, selected, rotation, editing, opacity, scale, overlay, feedback) {
  objects = objects.filter(drawable);
  if (selected && !drawable(selected)) selected = null;
  const interactive = editing && feedback?.interactive !== false;
  const hover = interactive && feedback?.hover;
  const rooms = objects.filter((o) => ROOM_TYPES[o.type] || o.rings);
  for (const o of rooms.filter((o) => o.rings)) {
    c.save();
    c.globalAlpha = opacity;
    c.beginPath();
    for (const ring of o.rings) {
      ring.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
    }
    c.fillStyle = o === selected ? '#b8ddcd' : fills[o.type] || '#f2ebd8';
    c.fill('evenodd');
    c.restore();
  }
  for (const o of rooms)
    if (o.w) {
      c.save();
      c.globalAlpha = opacity;
      c.fillStyle = fills[o.type] || '#eeeae0';
      c.fillRect(o.x - o.w / 2, o.y - o.h / 2, o.w, o.h);
      furnishing(c, o);
      c.restore();
    }
  const items = objects.filter(isItem);
  for (const o of items) if (o !== selected) drawItem(c, o, false, o === hover?.object, scale);
  if (isItem(selected)) drawItem(c, selected, true, false, scale);
  const partitions = objects
    .filter((o) => o.w || o.type === 'wall')
    .flatMap((o) =>
      edges(o).map(([x, y, u, v]) => ({
        a: [x, y],
        b: [u, v],
        thickness: o.thickness || 5,
        virtual: o.virtual,
      })),
    );
  c.strokeStyle = ink;
  const fixtures = objects.filter(isOpening);
  const holes = fixtures.filter((o) => !o.detached).map(opening);
  function strokeWalls(o, side) {
    if (o.points || o.virtual) {
      for (const e of edges(o)) line(c, ...e);
      return;
    }
    const walls = o.rings
      ? o.rings.flatMap((ring) => ring.map((p, i) => [p, ring[(i + 1) % ring.length]]))
      : edges(o).map(([x, y, u, v]) => [
          [x, y],
          [u, v],
        ]);
    const lines = side == null ? walls : [walls[side]];
    fillWalls(
      c,
      lines.map(([a, b]) => ({ a, b, thickness: c.lineWidth })),
      holes,
      c.strokeStyle,
    );
  }
  c.lineCap = 'butt';
  fillWalls(
    c,
    partitions.filter((o) => !o.virtual),
    holes,
    ink,
  );
  for (const o of objects) {
    if (o.virtual) {
      if (editing || o === selected) {
        c.save();
        c.setLineDash([6 / scale, 4 / scale]);
        c.strokeStyle = '#177e89';
        c.lineWidth = 1.8 / scale;
        line(c, o.x, o.y, o.x2, o.y2);
        c.restore();
      }
    } else if (o.type === 'pen') {
      c.lineWidth = o.thickness || 2;
      strokeWalls(o);
    }
  }
  function emphasize(o, side, active) {
    c.save();
    if (o.virtual) c.setLineDash([6 / scale, 4 / scale]);
    c.strokeStyle = active ? '#16846338' : '#16846325';
    c.lineWidth = (o.virtual ? 1.8 / scale : o.thickness || 5) + (active ? 7 : 5) / scale;
    strokeWalls(o, side);
    c.lineWidth = (active ? 3.5 : 2.5) / scale;
    c.strokeStyle = active ? '#0b8663' : '#409f86';
    strokeWalls(o, side);
    c.restore();
  }
  if (hover?.object && hover.object !== selected) {
    const o = hover.object;
    if (o.type === 'wall') emphasize(o, undefined, false);
    else if (o.w && hover.side >= 0 && hover.side < 4) emphasize(o, hover.side, false);
  }
  if (selected && !isItem(selected) && !isOpening(selected)) {
    c.save();
    c.strokeStyle = green;
    c.lineWidth = 3;
    c.fillStyle = '#1e987421';
    if (selected.w)
      c.fillRect(selected.x - selected.w / 2, selected.y - selected.h / 2, selected.w, selected.h);
    if (interactive && (selected.w || selected.type === 'wall')) {
      emphasize(selected, undefined, true);
    } else {
      if (selected.virtual) c.setLineDash([6 / scale, 4 / scale]);
      strokeWalls(selected);
      c.setLineDash([]);
    }
    if (!selected.rings && !edges(selected).length) c.strokeRect(selected.x - 17, selected.y - 17, 34, 34);
    c.restore();
  }
  overlay?.();
  const occupied = [...items, ...fixtures.flatMap((o) => openingFootprint(o, objects))];
  if (isItem(selected)) {
    const a = (selected.angle * Math.PI) / 180,
      d = selected.depth / 2 + 6;
    occupied.push({
      x: selected.x + d * Math.sin(a),
      y: selected.y - d * Math.cos(a),
      angle: 0,
      width: 20,
      depth: 20,
    });
  }
  const labelAngle = (-rotation * 180) / Math.PI;
  for (const o of rooms) {
    c.save();
    const s = title(o),
      w = s.length * 14 + 16;
    const positions = [o];
    if (o.w || o.rings) {
      const extent = (axis) => {
        const values = o.rings[0].map((p) => p[axis]);
        return Math.max(...values) - Math.min(...values);
      };
      const width = o.rings ? extent(0) : o.w,
        height = o.rings ? extent(1) : o.h;
      for (const d of [0.14, -0.14, 0.28, -0.28]) {
        for (const p of [
          { x: o.x, y: o.y + d * height },
          { x: o.x + d * width, y: o.y },
          { x: o.x + d * width, y: o.y + d * height },
          { x: o.x + d * width, y: o.y - d * height },
        ])
          if (!o.rings || inside(o.rings, p)) positions.push(p);
      }
    }
    const base = Math.max(1, Math.min(1.6, 11 / (14 * scale)));
    let label, k;
    // 房名保持水平，校准后不能仅按中心点判断它是否压住旋转家具。
    for (k of [base, base * 0.8, base * 0.6]) {
      label = positions.find(({ x, y }) => {
        const box = { x, y, angle: labelAngle, width: w * k, depth: 24 * k };
        if (
          partitions.some(({ a, b, thickness }) =>
            crosses({ ...box, width: box.width + thickness, depth: box.depth + thickness }, a, b),
          )
        )
          return false;
        const pad = 6 / scale;
        const padded = { ...box, width: box.width + pad, depth: box.depth + pad };
        return !occupied.some((t) => overlaps(t, padded));
      });
      if (label) break;
    }
    if (!label && !o.w && !o.rings) {
      label = o;
      k = base;
    }
    if (!label) {
      c.restore();
      continue;
    }
    occupied.push({ x: label.x, y: label.y, width: w * k, depth: 24 * k, angle: labelAngle });
    feedback?.labels?.push({ x: label.x, y: label.y, width: w * k, height: 24 * k });
    c.translate(label.x, label.y);
    c.rotate(-rotation);
    c.scale(k, k);
    c.fillStyle = o === selected ? green : '#fffefaee';
    c.beginPath();
    c.roundRect(-w / 2, -12, w, 24, 5);
    c.fill();
    text(c, s, 0, 1, 14, o === selected ? 'white' : ink);
    c.restore();
  }

  for (const o of fixtures) {
    c.save();
    c.translate(o.x, o.y);
    c.rotate((o.angle * Math.PI) / 180);
    const win = o.type === 'window',
      r = openingSpan(o) / 2;
    if ((o === selected && editing) || o === hover?.object) {
      const pad = 3 / scale;
      c.strokeStyle = o === selected ? green : '#409f86';
      c.lineWidth = (o === selected ? 2 : 1.5) / scale;
      if (o === selected) c.setLineDash([4 / scale, 3 / scale]);
      c.strokeRect(-r - pad, -3 - pad, 2 * r + 2 * pad, 6 + 2 * pad);
      c.setLineDash([]);
    }
    if (!win && !doorSwingSide(o, objects)) c.scale(1, -1);
    c.strokeStyle = o.type === 'entry' ? gold : ink;
    c.lineWidth = 1.3;
    if (win) {
      for (const y of [-3, 0, 3]) line(c, -r, y, r, y);
      line(c, 0, -3, 0, 3);
    } else {
      c.lineWidth = 2.5;
      line(c, -r, 0, -r, 2 * r);
      c.fillStyle = c.strokeStyle;
      c.beginPath();
      c.arc(-r, 0, 2.5, 0, Math.PI * 2);
      c.fill();
      c.lineWidth = 1.2;
      c.setLineDash([4, 2]);
      c.beginPath();
      c.arc(-r, 0, 2 * r, 0, Math.PI / 2);
      c.stroke();
      c.setLineDash([]);
      if (o.type === 'entry') {
        c.fillStyle = gold;
        c.beginPath();
        c.moveTo(0, -6);
        c.lineTo(-6, -17);
        c.lineTo(6, -17);
        c.fill();
      }
    }
    c.restore();
  }
  if (interactive) paintHandles(c, selected, objects, scale, hover);
}
export function paintRing(c, bazhai, r, analysis, scale, options = {}) {
  if (analysis) return paintBazhaiRing(c, bazhai, r, scale, options);
  // 定向校准时只看方位，沿用原来的刻度和标签位置。
  for (let i = 0; i < 8; i++) {
    const a = ((i - 2) * Math.PI) / 4,
      p = bazhai.palaces.find((p) => p.gong === '坎艮震巽离坤兑乾'[i]);
    c.beginPath();
    c.arc(0, 0, r, a - Math.PI / 8 + 0.006, a + Math.PI / 8 - 0.006);
    c.strokeStyle = ink;
    c.lineWidth = 2;
    c.stroke();
    c.save();
    c.rotate(a - Math.PI / 8);
    c.strokeStyle = '#6e82794d';
    c.setLineDash([4, 5]);
    c.lineWidth = 1;
    line(c, r * 0.32, 0, r, 0);
    c.restore();
    const x = Math.cos(a) * r,
      y = Math.sin(a) * r;
    const size = Math.max(15, Math.min(26, 11 / scale));
    c.fillStyle = '#f6f6f1';
    c.fillRect(x - size * 2.6, y - size * 0.72, size * 5.2, size * 1.44);
    text(c, p.dir, x, y, size, ink);
  }
  c.beginPath();
  c.arc(0, 0, r * 0.32, 0, Math.PI * 2);
  c.strokeStyle = '#60746966';
  c.lineWidth = 1;
  c.stroke();
  c.strokeStyle = gold;
  line(c, -6, 0, 6, 0);
  line(c, 0, -6, 0, 6);
}
