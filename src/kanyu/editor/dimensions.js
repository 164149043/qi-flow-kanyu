import { edges, isItem, isOpening } from '../../plan/schema.js';
import { openingFootprint } from './model.js';
import { lengthLabel, positionLabel } from './drafting.js';
import { handlesFor } from './handles.js';

const halfHeight = 10;
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));

// 障碍物使用图纸坐标，宽高包含完整的门扇活动范围。
function obstacles(objects, labels, rotation, selected, scale) {
  const boxes = labels.map((o) => ({ ...o, angle: -rotation }));
  const lines = edges(selected);
  for (const handle of handlesFor(selected, scale, objects)) {
    const corner = handle.kind === 'corner';
    const [x, y, u, v] = lines[corner ? 0 : handle.index];
    boxes.push({
      x: handle.x,
      y: handle.y,
      width: (corner ? 12 : 20) / scale,
      height: 12 / scale,
      angle: Math.atan2(v - y, u - x),
    });
  }
  for (const o of objects) {
    const angle = ((o.angle || 0) * Math.PI) / 180;
    if (isItem(o)) {
      boxes.push({ x: o.x, y: o.y, width: o.width, height: o.depth, angle });
    } else if (isOpening(o)) {
      // 给轮廓和选中框留出余量，入户门反侧的箭头另算。
      for (const [i, box] of openingFootprint(o, objects).entries()) {
        const margin = o === selected ? 6 : 4;
        boxes.push({
          x: box.x,
          y: box.y,
          angle,
          width: box.width + (i ? 0 : o === selected ? 6 : 3),
          height: i ? box.depth : (o.type === 'window' ? 0 : box.depth) + 2 * margin,
        });
      }
    } else if (o.w || o.type === 'wall') {
      for (const [x, y, u, v] of edges(o)) {
        boxes.push({
          x: (x + u) / 2,
          y: (y + v) / 2,
          width: Math.hypot(u - x, v - y),
          height: o.thickness || 5,
          angle: Math.atan2(v - y, u - x),
        });
      }
    }
  }
  return boxes;
}

// 在单条尺寸线的局部像素坐标中裁出可放文字的区间。
function clip(range, origin, rate, radius) {
  if (radius < 0) return false;
  if (Math.abs(rate) < 1e-8) return Math.abs(origin) <= radius;
  const a = (-radius - origin) / rate,
    b = (radius - origin) / rate;
  range.lo = Math.max(range.lo, Math.min(a, b));
  range.hi = Math.min(range.hi, Math.max(a, b));
  return range.lo <= range.hi;
}

// 投影到矩形的四条分离轴，避免把斜墙包围框里的空白也算成遮挡。
function blocked(box, distance, hw, hh) {
  const { x, y, c, s, w, h } = box;
  const u = Math.abs(c),
    v = Math.abs(s),
    dy = distance - y;
  if (Math.abs(dy) > v * w + u * h + hh) return;
  const r = u * w + v * h + hw;
  const span = { lo: x - r, hi: x + r };
  if (
    clip(span, dy * s - x * c, c, w + hw * u + hh * v) &&
    clip(span, dy * c + x * s, -s, h + hw * v + hh * u)
  )
    return span;
}

function lineGaps(boxes, distance) {
  const gaps = [];
  for (const box of boxes) {
    const gap = blocked(box, distance, 2, 2);
    if (gap) gaps.push(gap);
  }
  return gaps.sort((a, b) => a.lo - b.lo);
}

function place(
  line,
  scale,
  rotation,
  center,
  stage,
  boxes,
  width,
  thickness,
  { room, alternate, secondary },
) {
  const [x, y, u, v] = line;
  const angle = Math.atan2(v - y, u - x),
    c = Math.cos(angle),
    s = Math.sin(angle);
  const size = Math.hypot(u - x, v - y) * scale,
    half = width / 2;
  const local = boxes.map((b) => ({
    x: ((b.x - x) * c + (b.y - y) * s) * scale,
    y: ((b.y - y) * c - (b.x - x) * s) * scale,
    w: (b.width * scale) / 2,
    h: (b.height * scale) / 2,
    c: Math.cos(b.angle - angle),
    s: Math.sin(b.angle - angle),
  }));
  const cx = Math.cos(angle + rotation),
    cy = Math.sin(angle + rotation);
  const px =
    ((x - center.x) * Math.cos(rotation) - (y - center.y) * Math.sin(rotation)) * scale +
    (stage?.offsetX || 0);
  const py =
    ((y - center.y) * Math.cos(rotation) + (x - center.x) * Math.sin(rotation)) * scale +
    (stage?.offsetY || 0);
  const clearance = thickness === 0 ? 0 : Math.max(24, (thickness * scale) / 2 + 17);
  const short = size < width + 12;
  let best;
  // 主尺寸可以延长或移到更远的空白处。辅助尺寸只在附近有空位时出现。
  const extension = half + (secondary ? 12 : 60);
  for (const extra of secondary ? [0, 24, 48] : [0, 24, 48, 72, 96])
    for (const sign of [-1, 1]) {
      const distance = sign * (clearance + extra);
      if (!distance && sign > 0) continue;
      const base = extra * 0.45 + (alternate ? 3 : 0) + (room && sign > 0 ? 8 : 0);
      if (best && best.score <= base) continue;
      const range = { lo: -extension, hi: size + extension };
      if (stage?.w && stage?.h) {
        const padX = Math.abs(cx) * half + Math.abs(cy) * halfHeight + 5;
        const padY = Math.abs(cy) * half + Math.abs(cx) * halfHeight + 5;
        if (
          !clip(range, px - distance * cy, cx, stage.w / 2 - padX) ||
          !clip(range, py + distance * cx, cy, stage.h / 2 - padY)
        )
          continue;
      }
      const spans = [];
      const positions = [size / 2, -half - 8, size + half + 8];
      for (const box of local) {
        const span = blocked(box, distance, half + 3, halfHeight + 3);
        if (!span || span.hi < range.lo || span.lo > range.hi) continue;
        spans.push(span);
        positions.push(span.lo, span.hi);
      }
      const gaps = lineGaps(local, distance);
      if (secondary) {
        let visible = 0;
        visibleSegments(0, size, gaps, (a, b) => (visible += b - a));
        // 净距线几乎全被挡住时，孤立的数字会让人误认它属于另一面墙。
        if (visible < Math.min(16, size / 2)) continue;
      }
      const crossings = gaps.filter((gap) => gap.hi > 0 && gap.lo < size).length;
      for (const p of positions) {
        const offset = clamp(p, range.lo, range.hi);
        if (spans.some(({ lo, hi }) => offset > lo && offset < hi)) continue;
        const outside = offset < -half || offset > size + half;
        let score = base + crossings * 4 + (Math.abs(offset - size / 2) / Math.max(size, 50)) * 14;
        score += Math.max(0, -offset - half - 12, offset - half - size - 12) * 0.65;
        if (short && !outside) score += 30;
        if (!short && (offset < half || offset > size - half)) score += 25;
        if (!best || score < best.score) {
          best = {
            x,
            y,
            angle,
            size,
            offset,
            distance,
            width,
            score,
            gaps,
            textBox: {
              x: x + (offset * c - distance * s) / scale,
              y: y + (offset * s + distance * c) / scale,
              width: width / scale,
              height: (2 * halfHeight) / scale,
              angle,
            },
          };
        }
      }
    }
  if (!best) return;
  // 引线垂直于尺寸线，交换局部坐标轴后复用相同的裁切算法。
  const transposed = local.map(({ x, y, w, h, c, s }) => ({ x: y, y: x, w, h, c: s, s: c }));
  best.leaderGaps = [0, size].map((t) => lineGaps(transposed, t));
  return best;
}

export function layoutDimensions(
  o,
  scale,
  rotation,
  units,
  { objects = [], labels = [], positionLines = [], stage, center = { x: 0, y: 0 } } = {},
  measure,
) {
  if (!o || (o.w != null && !(o.w > 0 && o.h > 0))) return [];
  if (!o.w && o.type !== 'wall' && !positionLines.length) return [];
  const lines = edges(o);
  const boxes = obstacles(objects, labels, rotation, o, scale);
  const result = [];
  // 矩形优先在上、右外侧标注。靠近视口边缘时允许换到对边。
  for (const [i, [x, y, u, v]] of lines.slice(0, 2).entries()) {
    const size = Math.hypot(u - x, v - y);
    if (size < 1) continue;
    const label = lengthLabel(size, units);
    const width = measure(label) + 14;
    const choices = [lines[i], lines[i + 2]].filter(Boolean).map((line, j) =>
      place(line, scale, rotation, center, stage, boxes, width, o.thickness || 5, {
        room: !!o.w,
        alternate: j,
      }),
    );
    const best = choices.filter(Boolean).sort((a, b) => a.score - b.score)[0];
    if (!best) continue;
    result.push({ ...best, label });
    boxes.push(best.textBox);
  }
  if (result.length < Math.min(lines.length, 2)) return result;
  for (const { line, value, kind } of positionLines) {
    if (value * scale < 12) continue;
    const label = (kind === 'gap' ? '净 ' : '') + positionLabel(value, units);
    const d = place(
      line,
      scale,
      rotation,
      center,
      stage,
      boxes,
      measure(label) + 14,
      kind === 'gap' ? 0 : 5,
      {
        secondary: true,
      },
    );
    // 缩小或拥挤时宁可只在属性栏显示，也不覆盖房间名、门扇和主尺寸。
    if (!d || d.score >= 95) continue;
    result.push({ ...d, label, secondary: true });
    boxes.push(d.textBox);
  }
  return result;
}

function visibleSegments(start, end, gaps, draw) {
  let from = Math.min(start, end);
  const to = Math.max(start, end);
  for (const { lo, hi } of gaps) {
    if (lo >= to) break;
    if (lo > from) draw(from, lo);
    from = Math.max(from, hi);
    if (from >= to) return;
  }
  if (from < to) draw(from, to);
}

export function paintDimensions(c, o, scale, rotation, units, context) {
  if (!o || (!o.w && o.type !== 'wall' && !context?.positionLines?.length)) return;
  c.save();
  c.font = '600 12px "Microsoft YaHei", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (const d of layoutDimensions(o, scale, rotation, units, context, (s) => c.measureText(s).width)) {
    const { x, y, angle, size, offset, distance, width, gaps, label } = d;
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.scale(1 / scale, 1 / scale);
    const side = Math.sign(distance);
    c.strokeStyle = d.secondary ? '#9a661e' : '#226556';
    if (d.secondary) c.setLineDash([4, 3]);
    c.lineWidth = 1.25;
    c.beginPath();
    visibleSegments(Math.min(0, offset), Math.max(size, offset), gaps, (a, b) => {
      c.moveTo(a, distance);
      c.lineTo(b, distance);
    });
    if (d.secondary) {
      c.stroke();
      c.setLineDash([]);
      c.beginPath();
    }
    for (const [i, t] of [0, size].entries()) {
      visibleSegments(side ? side * 10 : -5, side ? distance + side * 5 : 5, d.leaderGaps[i], (a, b) => {
        c.moveTo(t, a);
        c.lineTo(t, b);
      });
    }
    c.stroke();
    c.translate(offset, distance);
    const screenAngle = angle + rotation;
    if (
      Math.cos(screenAngle) < -1e-6 ||
      (Math.abs(Math.cos(screenAngle)) <= 1e-6 && Math.sin(screenAngle) > 0)
    )
      c.rotate(Math.PI);
    c.fillStyle = d.secondary ? '#fff6e1' : '#20594e';
    c.beginPath();
    c.roundRect(-width / 2, -halfHeight, width, 2 * halfHeight, 5);
    c.fill();
    if (d.secondary) c.stroke();
    c.fillStyle = d.secondary ? '#744916' : 'white';
    c.fillText(label, 0, 1);
    c.restore();
  }
  c.restore();
}
