import { paintPlan } from './paint.js';
import { cutWalls, opening } from './layout.js';
import { isOpening } from './model.js';

// 墙段局部坐标，沿 AB 为距离轴，垂直于 AB 为凹凸深度。预览保持主画布的朝向。
export function wallFrame(wall, rotation) {
  const dx = wall.x2 - wall.x,
    dy = wall.y2 - wall.y;
  const length = Math.hypot(dx, dy);
  const ux = dx / length,
    uy = dy / length;
  const cos = Math.cos(rotation),
    sin = Math.sin(rotation);
  const tx = ux * cos - uy * sin,
    ty = ux * sin + uy * cos;
  const direction =
    Math.abs(ty) > Math.abs(tx)
      ? ty > 0
        ? ['向左', '向右']
        : ['向右', '向左']
      : tx > 0
        ? ['向下', '向上']
        : ['向上', '向下'];
  return {
    rotation,
    length,
    direction,
    at: (along, depth = 0) => [wall.x + ux * along - uy * depth, wall.y + uy * along + ux * depth],
    screen: (x, y) => [(x - wall.x) * cos - (y - wall.y) * sin, (x - wall.x) * sin + (y - wall.y) * cos],
    local: (x, y) => ({ along: tx * x + ty * y, depth: ty * -x + tx * y }),
  };
}

export function previewFrame(frame, canvas, others) {
  const { length, screen, at } = frame;
  const points = [screen(...at(0)), screen(...at(length))];
  for (const o of others) points.push(screen(o.x, o.y), screen(o.x2, o.y2));
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const l = Math.min(...xs),
    r = Math.max(...xs),
    t = Math.min(...ys),
    b = Math.max(...ys);
  const scale = Math.min((canvas.width - 148) / (r - l || 1), (canvas.height - 128) / (b - t || 1));
  const ox = (canvas.width - (r + l) * scale) / 2,
    oy = (canvas.height - (b + t) * scale) / 2;
  return {
    ox,
    oy,
    scale,
    locate(x, y) {
      return frame.local((x - ox) / scale, (y - oy) / scale);
    },
  };
}

export function drawReshape(canvas, view, frame, objects, wall, command, plan) {
  const c = canvas.getContext('2d');
  const { at, length, rotation } = frame;
  const { scale, ox, oy } = view;
  const green = '#0d7960',
    gold = '#ac6b1f',
    red = '#b7462b';
  const ink = plan.error ? red : green;
  const { start, width, depth, kind, end } = command;
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.save();
  c.translate(ox, oy);
  c.scale(scale, scale);
  c.rotate(rotation);
  c.translate(-wall.x, -wall.y);
  c.save();
  c.globalAlpha = 0.72;
  paintPlan(c, plan.objects || objects, null, rotation, true, 0.82, scale / 2, null, { interactive: false });
  c.restore();
  const holes = objects.filter((o) => isOpening(o) && !o.detached).map(opening);
  function stroke(lines, color, dash = false) {
    c.strokeStyle = color;
    c.lineWidth = (dash ? 4 : 7) / scale;
    c.setLineDash(dash ? [12 / scale, 9 / scale] : []);
    c.beginPath();
    for (const [a, b] of cutWalls(lines, holes)) {
      c.moveTo(...a);
      c.lineTo(...b);
    }
    c.stroke();
    c.setLineDash([]);
  }
  function mark(p, text, color) {
    c.save();
    c.translate(...p);
    c.rotate(-rotation);
    c.scale(1 / scale, 1 / scale);
    c.fillStyle = text ? color : '#fff';
    c.strokeStyle = text ? '#fff' : color;
    c.lineWidth = 4;
    c.beginPath();
    c.arc(0, 0, text ? 21 : 12, 0, 2 * Math.PI);
    c.fill();
    c.stroke();
    if (text) {
      c.fillStyle = '#fff';
      c.font = '600 24px sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(text, 0, 1);
    }
    c.restore();
  }
  const lines = (walls) =>
    walls.map((w) => [
      [w.x, w.y],
      [w.x2, w.y2],
    ]);
  if (kind === 'join' && !plan.error) stroke(lines(plan.removed), gold, true);
  if (!plan.error) stroke(lines(plan.added), green);
  else stroke(lines([wall]), red, true);
  if (kind === 'point' && start > 0 && start < length) mark(at(start), null, ink);
  if (kind === 'offset' && start >= 0 && width > 0 && start + width <= length && Number.isFinite(depth)) {
    const a = at(start),
      b = at(start + width),
      u = at(start, depth),
      v = at(start + width, depth);
    if (plan.error)
      stroke(
        [
          [a, u],
          [u, v],
          [v, b],
        ],
        red,
        true,
      );
    else stroke([[a, b]], gold, true);
    mark(u, null, ink);
    mark(v, null, ink);
  }
  mark(at(0), 'A', kind === 'join' && !end ? gold : '#294d46');
  mark(at(length), 'B', kind === 'join' && end ? gold : '#294d46');
  c.restore();
}
