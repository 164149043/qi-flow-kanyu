import { method } from './layout.js';

export function renderLayout(box, groups, active, choose) {
  const flags = groups.reduce((n, g) => n + g.count, 0);
  const checked = groups.filter((g) => !g.missing).length;
  const open = box.querySelector('details')?.open;
  box.innerHTML = `<h3>形势检查 <small>已检查 ${checked} / 5</small></h3>
    <p>${flags ? '有 ' + flags + ' 组关系值得核对，点击查看位置。' : checked ? '已检查项目未见明显冲突。' : '绘制房间、门窗并放置家具后检查。'}</p>
    ${groups
      .map((g, i) => {
        const current = g.rows.includes(active);
        const state = g.missing ? 'pending' : g.count ? 'notice' : 'clear';
        const summary = `<span>${g.name}</span><b>${g.status}</b>`;
        if (!g.rows.length)
          return `<div class="rule ${state}">${summary}</div>${g.missing ? '<p class="missing">' + g.missing + '</p>' : ''}`;
        return `<button class="rule ${state}" data-rule="${i}" aria-expanded="${current}">${summary}</button>
      ${
        current
          ? `<div class="findings">${g.rows
              .map(
                (row, j) => `
      <button data-row="${j}" data-group="${i}" aria-pressed="${row === active}">${row.label}</button>
      ${row === active ? '<p>' + row.detail + '</p>' : ''}`,
              )
              .join('')}</div>`
          : ''
      }`;
      })
      .join('')}
    ${active?.bands ? '<p class="pathNote">色带表示正对范围，虚线标出最宽一段的中心。按门打开计算，不含家具遮挡。</p>' : ''}
    <details ${open ? 'open' : ''}><summary>判断依据</summary><p>${method}只检查已画出的墙体和开口，未模拟家具遮挡。</p></details>`;
  box.querySelectorAll('[data-rule]').forEach(
    (b) =>
      (b.onclick = () => {
        const rows = groups[+b.dataset.rule].rows;
        choose(rows.includes(active) ? null : rows.find((r) => r.flag) || rows[0]);
      }),
  );
  box
    .querySelectorAll('[data-row]')
    .forEach((b) => (b.onclick = () => choose(groups[+b.dataset.group].rows[+b.dataset.row])));
}

export function drawFinding(c, row, stage, center) {
  const color = row.flag ? '#b44823' : '#13745c';
  c.save();
  c.translate(stage.w / 2 + stage.offsetX, stage.h / 2 + stage.offsetY);
  c.scale(stage.scale, stage.scale);
  c.rotate(stage.rotation);
  c.translate(-center.x, -center.y);
  const pixel = 1 / stage.scale;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  function stroke(lines, width, ink) {
    c.beginPath();
    for (const [a, b] of lines) {
      c.moveTo(...a);
      c.lineTo(...b);
    }
    c.strokeStyle = ink;
    c.lineWidth = pixel * width;
    c.stroke();
  }
  for (const band of row.bands || []) {
    c.beginPath();
    band.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p)));
    c.closePath();
    c.fillStyle = '#be54252e';
    c.fill();
  }
  stroke(row.lines, 6, '#fffcf3df');
  stroke(row.lines, 3, color);
  stroke([row.path], 5, '#fffaf0dc');
  c.setLineDash([6 * pixel, 4 * pixel]);
  stroke([row.path], 2.5, color);
  c.setLineDash([]);
  for (const [x, y] of row.path) {
    c.beginPath();
    c.arc(x, y, pixel * 5, 0, Math.PI * 2);
    c.fillStyle = color;
    c.fill();
    c.strokeStyle = '#fff';
    c.lineWidth = 1.8 * pixel;
    c.stroke();
  }
  c.restore();
}
