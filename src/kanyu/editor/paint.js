import { opening, cutWalls } from './layout.js';
import { crosses, doorSwingSide, isOpening } from '../../plan/schema.js';
import { isItem, hitItem } from './furniture.js';
import { order, inside } from './geometry.js';
import { edges, title, roomRings, openingSpan } from './model.js';
import { ROOM_TYPES } from '../core/fengshui/geju.js';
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
function drawItem(c, o, selected) {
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
  if (selected) {
    c.strokeStyle = green;
    c.lineWidth = 2.5;
    c.strokeRect(-w / 2 - 2, -d / 2 - 2, w + 4, d + 4);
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
export function paintPlan(c, objects, selected, rotation, editing, opacity, scale, overlay) {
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
  for (const o of items) if (o !== selected) drawItem(c, o, false);
  if (isItem(selected)) drawItem(c, selected, true);
  const partitions = objects
    .filter((o) => o.w || o.type === 'wall')
    .flatMap((o) => edges(o).map(([x, y, u, v]) => ({ a: [x, y], b: [u, v], thickness: o.thickness || 5 })));
  c.strokeStyle = ink;
  const fixtures = objects.filter(isOpening);
  const holes = fixtures.filter((o) => !o.detached).map(opening);
  function strokeWalls(o) {
    if (o.points) {
      for (const e of edges(o)) line(c, ...e);
      return;
    }
    const walls = o.rings
      ? o.rings.flatMap((ring) => ring.map((p, i) => [p, ring[(i + 1) % ring.length]]))
      : edges(o).map(([x, y, u, v]) => [
          [x, y],
          [u, v],
        ]);
    for (const [p, q] of cutWalls(walls, holes)) line(c, ...p, ...q);
    // 平头线段不会伸入门洞，矩形角点单独补齐。
    if (o.w) {
      c.fillStyle = c.strokeStyle;
      const d = c.lineWidth;
      for (const [[x, y]] of walls) {
        if (!fixtures.some((f) => !f.detached && Math.hypot(f.x - x, f.y - y) <= openingSpan(f) / 2))
          c.fillRect(x - d / 2, y - d / 2, d, d);
      }
    }
  }
  c.lineCap = 'butt';
  for (const o of objects) {
    c.lineWidth = o.thickness || (o.type === 'pen' ? 2 : 5);
    if (o.virtual) {
      if (editing || o === selected) {
        c.save();
        c.setLineDash([6/scale,4/scale]);
        c.strokeStyle = '#177e89';
        c.lineWidth = 1.8/scale;
        line(c,o.x,o.y,o.x2,o.y2);
        c.restore();
      }
    } else if (!o.rings) strokeWalls(o);
  }
  if (selected && !isItem(selected) && !isOpening(selected)) {
    c.save();
    c.strokeStyle = green;
    c.lineWidth = 3;
    c.fillStyle = '#1e987421';
    if (selected.w)
      c.fillRect(selected.x - selected.w / 2, selected.y - selected.h / 2, selected.w, selected.h);
    if (selected.virtual) c.setLineDash([6/scale,4/scale]);
    strokeWalls(selected);
    c.setLineDash([]);
    if (!selected.rings && !edges(selected).length) c.strokeRect(selected.x - 17, selected.y - 17, 34, 34);
    if (editing && (selected.w || selected.type === 'wall')) {
      for (const [x, y] of selected.w
        ? edges(selected)
        : [
            [selected.x, selected.y],
            [selected.x2, selected.y2],
          ]) {
        c.fillStyle = '#fff';
        c.fillRect(x - 4, y - 4, 8, 8);
        c.strokeRect(x - 4, y - 4, 8, 8);
      }
    }
    c.restore();
  }
  overlay?.();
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
      const width = o.w || extent(0),
        height = o.h || extent(1);
      for (const d of [0.28, -0.28]) {
        for (const p of [
          { x: o.x, y: o.y + d * height },
          { x: o.x + d * width, y: o.y },
        ])
          if (!o.rings || inside(o.rings, p)) positions.push(p);
      }
    }
    const base = Math.max(1, Math.min(1.6, 11 / (14 * scale)));
    let label, k, fallback;
    for (k of [base, base * 0.8, base * 0.6]) {
      const clear = positions.filter(
        (p) =>
          !partitions.some(({ a, b, thickness }) =>
            crosses(
              {
                x: p.x,
                y: p.y,
                angle: (-rotation * 180) / Math.PI,
                width: w * k + thickness,
                depth: 24 * k + thickness,
              },
              a,
              b,
            ),
          ),
      );
      if (clear.length && !fallback) fallback = { label: clear[0], k };
      label = clear.find(
        (p) => !items.some((t) => hitItem({ ...t, width: t.width + 34, depth: t.depth + 28 }, p)),
      );
      if (label) break;
    }
    if (!label && fallback) ({ label, k } = fallback);
    if (!label && !o.w && !o.rings) {
      label = o;
      k = base;
    }
    if (!label) {
      c.restore();
      continue;
    }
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
    if (o === selected && editing) {
      c.strokeStyle = green;
      c.lineWidth = 1.5 / scale;
      c.setLineDash([4 / scale, 3 / scale]);
      c.strokeRect(-r - 2, -6, 2 * r + 4, 12);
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
}
export function paintRing(c, bazhai, r, analysis, scale) {
  for (let i = 0; i < 8; i++) {
    const a = ((i - 2) * Math.PI) / 4,
      p = bazhai.palaces.find((p) => p.gong === '坎艮震巽离坤兑乾'[i]);
    const color = analysis ? (p.info.ji === '吉' ? green : '#ad5742') : ink;
    c.beginPath();
    c.arc(0, 0, r, a - Math.PI / 8 + 0.006, a + Math.PI / 8 - 0.006);
    c.strokeStyle = color;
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
    text(c, analysis ? p.dir + ' · ' + p.info.name : p.dir, x, y, size, color);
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
