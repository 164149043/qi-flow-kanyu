import { closest } from '../../plan/schema.js';

export const step = 10;
export const roundGrid = (v) => Math.round(v / step) * step;
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// 位置输入和画布辅助线使用同一精度，防止半墙厚等小数被显示成不同的距离。
export const positionValue = (n, units) => +(n / (units || 1)).toFixed(units ? 4 : 2);
export function positionLabel(n, units) {
  const v = positionValue(n, units);
  return units ? (+v.toFixed(2) === v ? v.toFixed(2) : v) + ' m' : v + ' 单位';
}
export const lengthLabel = (n, units) => (units ? (n / units).toFixed(2) + ' m' : +n.toFixed(1) + ' 单位');

// 沿锁定轴寻找真实交点。不能先吸附再改一个坐标，否则斜墙和非网格端点会断开。
function onAxis(p, segments, range, horizontal) {
  let best;
  for (const [x, y, u, v] of segments) {
    const d = horizontal ? v - y : u - x;
    if (Math.abs(d) < 1e-8) {
      if (Math.abs(horizontal ? y - p.y : x - p.x) > 1e-6) continue;
      const end = closest(p, [[x, y, u, v]], range, true);
      if (end) {
        best = end;
        range = distance(p, end);
      }
      continue;
    }
    const t = (horizontal ? p.y - y : p.x - x) / d;
    if (t < 0 || t > 1) continue;
    const q = { x: x + t * (u - x), y: y + t * (v - y) };
    const gap = distance(q, p);
    if (gap <= range) {
      best = q;
      range = gap;
    }
  }
  return best;
}

export function draftPoint(p, segments, { origin, range, snap, ortho, measure }) {
  const lock = !!origin && ortho;
  const horizontal = origin && Math.abs(p.x - origin.x) >= Math.abs(p.y - origin.y);
  const aligned = origin && (horizontal ? { x: p.x, y: origin.y } : { x: origin.x, y: p.y });
  if (snap) {
    const end = closest(p, segments, range, true);
    if (end && (!lock || Math.abs(horizontal ? end.y - origin.y : end.x - origin.x) < 1e-6))
      return { x: end.x, y: end.y, kind: '端点' };
    if (origin && (lock || (!measure && distance(p, aligned) < range * 0.8))) {
      const crossing = onAxis(aligned, segments, range, horizontal);
      if (crossing) return { x: crossing.x, y: crossing.y, kind: '墙线' };
    }
    if (!lock) {
      const wall = closest(p, segments, range);
      if (wall) return { x: wall.x, y: wall.y, kind: '墙线' };
    }
  }
  const q = snap && !measure ? { x: roundGrid(p.x), y: roundGrid(p.y) } : { ...p };
  if (lock || (snap && !measure && origin && distance(p, aligned) < range * 0.8)) {
    if (horizontal) q.y = origin.y;
    else q.x = origin.x;
    q.kind = horizontal ? '水平' : '垂直';
  }
  return q;
}

// 网格使用图纸坐标，平移、缩放、旋转后仍能和落笔点对齐。
export function paintGrid(c, stage, center) {
  const { w, h, scale: s, offsetX, offsetY, rotation } = stage;
  // 超长户型适应全图时继续抽稀，避免视口越小，反而绘制越多网格点。
  const pitch = step * (s < 0.55 ? 5 * Math.ceil(0.2 / s) : s < 0.95 ? 2 : 1);
  const size = 1.3 / s;
  const co = Math.cos(rotation),
    si = Math.sin(rotation);
  const dx = offsetX / s,
    dy = offsetY / s;
  const x = center.x - co * dx - si * dy,
    y = center.y + si * dx - co * dy;
  const rx = (Math.abs(w * co) + Math.abs(h * si)) / (2 * s),
    ry = (Math.abs(w * si) + Math.abs(h * co)) / (2 * s);
  c.save();
  c.fillStyle = '#cbd5cf';
  for (let i = Math.ceil((x - rx) / pitch) * pitch; i <= x + rx; i += pitch)
    for (let j = Math.ceil((y - ry) / pitch) * pitch; j <= y + ry; j += pitch)
      c.fillRect(i - size / 2, j - size / 2, size, size);
  c.restore();
}

// 固定屏幕尺寸的标尺、端点和随动提示，不写入图纸。
export function paintGuide(c, stage, ed, units) {
  const g = ed.guide || ed.measurement;
  if (!g) return;
  const { a, b, preview, measure, opening, room } = g;
  units = g.units ?? units;
  const s = stage.scale,
    len = a ? distance(a, b) : 0;
  const color = g.invalid ? '#ab472b' : measure ? '#9b5f1c' : '#126955';
  c.save();
  c.lineWidth = 2 / s;
  c.strokeStyle = color;
  c.fillStyle = '#fffefa';
  if (g.contact) {
    c.save();
    c.lineWidth = 3 / s;
    c.lineCap = 'round';
    c.strokeStyle = '#119578';
    c.beginPath();
    c.moveTo(g.contact.a.x, g.contact.a.y);
    c.lineTo(g.contact.b.x, g.contact.b.y);
    c.stroke();
    c.restore();
  }
  if ((preview || measure) && a) {
    if (!measure) c.setLineDash([6 / s, 4 / s]);
    c.beginPath();
    if (room) {
      c.rect(a.x, a.y, b.x - a.x, b.y - a.y);
      c.fillStyle = '#15786212';
      c.fill();
      c.fillStyle = '#fffefa';
    } else {
      c.moveTo(a.x, a.y);
      c.lineTo(b.x, b.y);
    }
    c.stroke();
    c.setLineDash([]);
  }
  if (opening) {
    c.save();
    c.translate(b.x, b.y);
    c.rotate((opening.angle * Math.PI) / 180);
    c.globalAlpha = 0.75;
    c.fillStyle = color;
    c.fillRect(-opening.span / 2, -4 / s, opening.span, 8 / s);
    c.restore();
  }
  for (const p of a ? [a, b] : [b]) {
    c.beginPath();
    c.arc(p.x, p.y, (p === b && b.kind ? 5 : 3.5) / s, 0, 2 * Math.PI);
    c.fill();
    c.stroke();
  }
  const parts = [g.invalid || b.kind];
  if (!g.invalid && opening) parts.push(lengthLabel(opening.span, units));
  if (len > 0 && (measure || preview))
    parts.push(
      room
        ? lengthLabel(Math.abs(a.x - b.x), units) + ' × ' + lengthLabel(Math.abs(a.y - b.y), units)
        : lengthLabel(len, units),
    );
  const label = parts.filter(Boolean).join(' · ');
  if (label) {
    c.translate(b.x, b.y);
    c.rotate(-stage.rotation);
    c.scale(1 / s, 1 / s);
    c.font = '600 12px "Microsoft YaHei",sans-serif';
    const w = c.measureText(label).width + 18;
    const x = (b.x - ed.center.x) * s,
      y = (b.y - ed.center.y) * s;
    const px = stage.w / 2 + stage.offsetX + x * Math.cos(stage.rotation) - y * Math.sin(stage.rotation);
    const py = stage.h / 2 + stage.offsetY + y * Math.cos(stage.rotation) + x * Math.sin(stage.rotation);
    const preferred = px + w + 20 > stage.w ? -w - 12 : 12;
    const left = Math.max(5 - px, Math.min(preferred, stage.w - w - 5 - px));
    const top = py < 42 ? 15 : py > stage.h - 68 ? stage.h - 99 - py : -39;
    c.translate(left, top);
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(0, 0, w, 25, 6);
    c.fill();
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillStyle = '#fff';
    c.fillText(label, 9, 13);
  }
  c.restore();
}
