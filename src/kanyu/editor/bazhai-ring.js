import { posToGong } from '../core/fengshui/geju.js';
import { order } from './geometry.js';

// 以半径 320 的盘为设计坐标系。绘制与点选共用同一份标签布局，缩放不改变判宫。
const R = 320,
  INNER = R * 0.32,
  OUTER = 327;
const STEP = Math.PI / 4,
  HALF = STEP / 2;
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
const angle = (i) => (i - 2) * STEP;

function labelBox(i, scale) {
  // 窄屏保留双行文字和足够的点击宽度。对角标签向外让开弧线。
  const radius = i % 2 ? (scale < 0.4 ? 400 : 389) : 377;
  const dir = clamp(11 / scale, 15, 38);
  const star = clamp(14 / scale, 22, 48);
  return {
    x: Math.cos(angle(i)) * radius,
    y: Math.sin(angle(i)) * radius,
    w: Math.max(88, 2 * star + 16),
    h: dir + star + (scale < 0.35 ? 12 : 16),
    dir,
    star,
  };
}

/** 输入为 screenToDisk 的盘式坐标，盘外仅方位标签可点。 */
export function ringHit(x, y, r, scale) {
  const ratio = r / R;
  if (Math.hypot(x, y) <= OUTER * ratio) return posToGong(x, y, r * 0.32);
  for (let i = 0; i < 8; i++) {
    const box = labelBox(i, scale * ratio);
    if (Math.abs(x / ratio - box.x) <= box.w / 2 && Math.abs(y / ratio - box.y) <= box.h / 2) return order[i];
  }
  return null;
}

function arc(c, r, color, width, start = 0, end = Math.PI * 2) {
  c.beginPath();
  c.arc(0, 0, r, start, end);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}

function ray(c, a, from, to) {
  const x = Math.cos(a),
    y = Math.sin(a);
  c.moveTo(x * from, y * from);
  c.lineTo(x * to, y * to);
}

function guides(c, unit, center) {
  c.save();
  c.strokeStyle = '#73877e80';
  c.lineWidth = unit;
  c.setLineDash([4 * unit, 5 * unit]);
  c.beginPath();
  for (let i = 0; i < 8; i++) ray(c, angle(i) - HALF, INNER, 298);
  c.stroke();
  c.setLineDash([3 * unit, 4 * unit]);
  arc(c, INNER, center ? '#86704d' : '#728a7d8c', center ? 1.8 * unit : unit);
  c.restore();

  arc(c, 303, '#a5aa9877', unit);
  arc(c, OUTER, '#9b946c88', unit);
  // 缩小时减少次刻度，两组刻度分别一次描边。
  for (const major of [false, true]) {
    c.beginPath();
    for (let d = 0; d < 360; d += unit > 1 ? 5 : 2) {
      if ((d % 10 === 0) !== major || d % 45 === 0) continue;
      ray(c, (d * Math.PI) / 180, major ? 314 : 320, 325);
    }
    c.strokeStyle = major ? '#8c896fc7' : '#9da397c7';
    c.lineWidth = (major ? 1.5 : 1) * unit;
    c.stroke();
  }
}

function selection(c, i, tone, unit) {
  c.save();
  c.beginPath();
  if (i === 8) {
    c.arc(0, 0, INNER, 0, Math.PI * 2);
  } else {
    const a = angle(i) - HALF,
      b = a + STEP;
    ray(c, a, 302, INNER);
    c.arc(0, 0, INNER, a, b);
    c.lineTo(302 * Math.cos(b), 302 * Math.sin(b));
    c.strokeStyle = tone;
    c.lineWidth = 1.8 * unit;
    c.setLineDash([3 * unit, 3 * unit]);
    c.stroke();
    c.arc(0, 0, 302, b, a, true);
  }
  c.fillStyle = tone;
  c.globalAlpha *= i === 8 ? 0.18 : 0.14;
  c.fill();
  c.restore();
}

function sector(c, i, tone, good, active, unit) {
  c.save();
  c.rotate(angle(i));
  const edge = HALF - 0.016;
  if (active) arc(c, 317, tone + '22', 20, -edge, edge);
  arc(c, 307, active ? tone : tone + 'cc', active ? 7 : 3.3, -edge, edge);
  // 圆点和菱形同时编码吉凶，避免只靠红绿辨认。
  c.translate(314, 0);
  c.beginPath();
  if (good) c.arc(0, 0, 3.5 * unit, 0, Math.PI * 2);
  else {
    c.moveTo(5 * unit, 0);
    c.lineTo(0, 4 * unit);
    c.lineTo(-5 * unit, 0);
    c.lineTo(0, -4 * unit);
  }
  c.fillStyle = tone;
  c.fill();
  c.restore();
}

function label(c, box, palace, tone, chosen) {
  const { x, y, w, h, dir, star } = box;
  if (chosen) {
    c.fillStyle = tone;
    c.beginPath();
    c.roundRect(x - w / 2, y - h / 2, w, h, 11);
    c.fill();
  }
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  // 独立缩小盘式后，文字可能落在墙线或家具上。
  c.lineJoin = 'round';
  c.lineWidth = dir * 0.24;
  c.strokeStyle = '#fffdf7ed';
  const row = (text, baseline, font, color) => {
    c.font = font;
    c.fillStyle = chosen ? '#fff' : color;
    if (!chosen) c.strokeText(text, x, baseline);
    c.fillText(text, x, baseline);
  };
  const direction = palace.dir.length === 1 ? '正' + palace.dir : palace.dir;
  row(direction, y - star / 2 - 2, '500 ' + dir + 'px "Microsoft YaHei", sans-serif', '#52655e');
  row(palace.info.name, y + dir / 2 + 2, '700 ' + star + 'px "Songti SC", SimSun, serif', tone);
}

export function paintBazhaiRing(c, bazhai, r, scale, { selected, coverage, alpha = 0.65 }) {
  const ratio = r / R;
  const zoom = scale * ratio;
  const unit = clamp(0.65 / zoom, 1, 1.6);
  const related = (gong) => coverage?.some((part) => part.gong === gong);
  const opacity = c.globalAlpha;
  c.save();
  c.scale(ratio, ratio);
  // 低透明度时保留刻度的辨识度，方位文字始终清晰。
  c.globalAlpha = opacity * Math.sqrt(clamp(alpha, 0, 1));
  guides(c, unit, selected === '中' || related('中'));
  if (selected === '中') selection(c, 8, '#86704d', unit);
  for (let i = 0; i < 8; i++) {
    const palace = bazhai.palaces.find((p) => p.gong === order[i]);
    const good = palace.info.ji === '吉';
    const tone = good ? '#146453' : '#a3553c';
    const chosen = selected === palace.gong;
    if (chosen) selection(c, i, tone, unit);
    sector(c, i, tone, good, chosen || related(palace.gong), unit);
    c.save();
    c.globalAlpha = opacity;
    label(c, labelBox(i, zoom), palace, tone, chosen);
    c.restore();
  }
  arc(c, 7, '#ab824a', unit);
  c.fillStyle = '#fffdf7';
  c.fill();
  c.beginPath();
  ray(c, 0, -13, 13);
  ray(c, Math.PI / 2, -13, 13);
  c.strokeStyle = '#a87a3d';
  c.lineWidth = 1.2 * unit;
  c.stroke();
  c.restore();
}
