import { distance, lengthLabel } from './drafting.js';
import './outline.css';

export const outlineIcon = 'M4 3h16v8h-8v10H4z';
export function outlineArea(area, units) {
  return units ? (area / units ** 2).toFixed(2) + ' ㎡' : +area.toFixed(1) + ' 平方单位';
}

// 落笔前展示操作方法，绘制后按顺序逐边核对，闭合前不计入房间列表。
export function outlineProperties(panel, draft, units, name) {
  const { points } = draft;
  units ||= draft.units;
  const choice = draft.chosen();
  const count = points.length;
  const line = (a, b, i, planned = false) =>
    `<li class="${planned ? 'projected' : ''}"><span>${planned ? '补边' : '墙段'} ${i}</span><b>${lengthLabel(distance(a, b), units)}</b></li>`;
  const sides = points.slice(1).map((p, i) => line(points[i], p, i + 1));
  if (choice) {
    if (choice.via) sides.push(line(points.at(-1), choice.via, count, true));
    sides.push(line(choice.via || points.at(-1), points[0], sides.length + 1, true));
  }
  panel.innerHTML = `<h3>异形房间<small>${name}</small></h3>
    <div class="outlineSummary">${count ? `已标 ${count} 个墙角` : '逐点标记墙角'}
    ${choice ? `<strong>预计 ${outlineArea(choice.area, units)}</strong>` : ''}</div>
    ${
      count
        ? '<p>实线是已画墙段，金色虚线是闭合预览。闭合后才计入正式户型。</p>'
        : `
      <svg viewBox="0 0 200 118" class="outlineExample" aria-label="L 形房间示例">
      <path fill="#deede4" d="M26 16H174V60H110V102H26Z"/>
      <path fill="none" stroke="#236459" stroke-width="3" d="M26 16H174V60H110V102"/>
      <path fill="none" stroke="#b77b31" stroke-width="2" stroke-dasharray="5 4" d="M110 102H26V16"/>
      ${[
        [26, 16],
        [174, 16],
        [174, 60],
        [110, 60],
        [110, 102],
      ]
        .map(
          ([x, y], i) =>
            `<circle cx="${x}" cy="${y}" r="9" fill="#fff" stroke="#236459"/><text x="${x}" y="${y + 4}" fill="#236459" font-size="11" text-anchor="middle">${i + 1}</text>`,
        )
        .join('')}
      </svg>
      <p>沿房间边界依次点击。画 L 形时，标出前五个角就能预览最后一个直角。</p>`
    }
    ${sides.length ? `<ol class="outlineSides">${sides.join('')}</ol>` : ''}
    <p>可点击起点直接闭合，或选择补角方式再闭合。与已有房间贴边时会共用墙体。</p>
    <p>按退格键撤回一个角，按住 Shift 锁定方向。切换工具可保留草稿，点取消或按 Esc 会清除当前草稿。</p>`;
}

export function paintOutline(c, stage, ed, units) {
  const draft = ed.outline,
    { points } = draft;
  if (!points.length) return;
  const s = stage.scale,
    start = points[0],
    end = points.at(-1);
  const guide = ed.guide;
  const choice = draft.chosen();
  const closing = guide?.b && distance(guide.b, start) < 1e-6 && !guide.invalid;
  const showChoice = choice && !guide;
  const via = showChoice && choice.via;
  const green = '#166556',
    gold = '#af6e22';
  c.save();
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(start.x, start.y);
  for (const p of points.slice(1)) c.lineTo(p.x, p.y);
  c.strokeStyle = green;
  c.lineWidth = 3.5 / s;
  c.stroke();
  if (showChoice || closing) {
    if (via) c.lineTo(via.x, via.y);
    c.closePath();
    c.fillStyle = '#248f6918';
    c.fill();
  }
  if (showChoice) {
    c.beginPath();
    c.moveTo(end.x, end.y);
    if (via) c.lineTo(via.x, via.y);
    c.lineTo(start.x, start.y);
    c.strokeStyle = gold;
    c.lineWidth = 2 / s;
    c.setLineDash([6 / s, 5 / s]);
    c.stroke();
    c.setLineDash([]);
  }
  // 标注始终正向，短边只在属性栏显示，避免盖住可点击的墙角。
  c.font = '600 12px "Microsoft YaHei", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  function mark(a, b, planned) {
    const len = distance(a, b),
      text = lengthLabel(len, units || draft.units);
    const width = c.measureText(text).width + 12;
    if (len * s < width + 28) return;
    const x = (a.x + b.x) / 2,
      y = (a.y + b.y) / 2;
    if (points.some((p) => distance(p, { x, y }) * s < width / 2 + 8)) return;
    c.save();
    c.translate(x, y);
    c.rotate(-stage.rotation);
    c.scale(1 / s, 1 / s);
    c.beginPath();
    c.roundRect(-width / 2, -10, width, 20, 5);
    c.fillStyle = planned ? '#fff6e1' : '#f5fcf8';
    c.fill();
    c.lineWidth = 1;
    c.strokeStyle = planned ? gold : green;
    c.stroke();
    c.fillStyle = planned ? '#86531d' : green;
    c.fillText(text, 0, 1);
    c.restore();
  }
  for (let i = 1; i < points.length; i++) mark(points[i - 1], points[i], false);
  if (showChoice) {
    if (via) mark(end, via, true);
    mark(via || end, start, true);
  }
  for (const p of via ? [...points, via] : points) {
    c.beginPath();
    c.arc(p.x, p.y, (p === start ? 7 : 4.5) / s, 0, Math.PI * 2);
    c.fillStyle = p === end ? '#166556' : '#fff';
    c.fill();
    c.lineWidth = 2 / s;
    c.strokeStyle = p === via ? gold : green;
    c.stroke();
    if (p === start && points.length > 2) {
      c.beginPath();
      c.arc(p.x, p.y, 2.5 / s, 0, 2 * Math.PI);
      c.fillStyle = green;
      c.fill();
    }
  }
  c.restore();
}
