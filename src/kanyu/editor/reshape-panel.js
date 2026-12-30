import { title } from './model.js';
import { areaOf } from './geometry.js';
import { reshapeWall } from './wall-reshape.js';
import { wallFrame, previewFrame, drawReshape } from './reshape-view.js';
import { lengthLabel, positionValue } from './drafting.js';
import './reshape.css';

const modes = [
  ['point', '加折点', 'M2 10h7m6 0h7M12 7a3 3 0 1 0 0 6a3 3 0 1 0 0-6'],
  ['offset', '局部凹凸', 'M1 15h5V5h12v10h5'],
  ['join', '移除折角', 'M2 14h20M2 10l10-7 10 7'],
];
function areaChange(before, after, units) {
  if (!units || !after) return '';
  const rooms = new Map(before.filter((o) => o.rings && o.uid).map((o) => [o.uid, o]));
  const changes = [];
  for (const o of after) {
    if (!o.rings || !rooms.has(o.uid)) continue;
    const diff = (areaOf(o.rings) - areaOf(rooms.get(o.uid).rings)) / units ** 2;
    if (Math.abs(diff) >= 0.005)
      changes.push(title(o) + ' ' + (diff > 0 ? '+' : '') + diff.toFixed(2) + ' ㎡');
  }
  return changes.join('　');
}

export function installReshapePanel(ed, getUnits, getRotation, onApply) {
  const dialog = document.createElement('dialog');
  dialog.id = 'reshapeDialog';
  dialog.setAttribute('aria-labelledby', 'reshapeTitle');
  dialog.innerHTML = `
  <header><h2 id="reshapeTitle">局部改墙</h2><small></small><button id="cancelReshape" aria-label="关闭">×</button></header>
  <form>
    <div role="group" aria-label="改墙方式" class="reshapeModes">
      ${modes.map(([key, label, icon]) => `<button type="button" data-reshape="${key}"><svg viewBox="0 0 24 20" aria-hidden="true"><path d="${icon}"/></svg>${label}</button>`).join('')}
    </div>
    <div class="splitLayout">
      <div>
        <canvas width="800" height="544" aria-label="墙体改动预览，可点击或拖动定位"></canvas>
        <p class="splitCaption"></p>
        <div id="reshapeAreas"></div>
      </div>
      <div class="splitInputs">
        <label>距 A 端<span class="unit"></span><input id="reshapeStart" type="number" step="any" inputmode="decimal"></label>
        <label>凹凸宽度<span class="unit"></span><input id="reshapeWidth" type="number" step="any" inputmode="decimal"></label>
        <label>凹凸深度<span class="unit"></span><input id="reshapeDepth" type="number" step="any" inputmode="decimal"></label>
        <label><span id="reshapeSideLabel"></span><select id="reshapeSide"></select></label>
        <button id="centerReshape" type="button">居中</button>
        <p id="reshapeHelp"></p>
      </div>
    </div>
    <footer><p role="status" id="reshapeStatus"></p><button type="submit" class="primary" id="applyReshape">确认修改</button></footer>
  </form>`;
  document.body.append(dialog);
  const find = (id) => dialog.querySelector('#' + id);
  const canvas = dialog.querySelector('canvas'),
    caption = dialog.querySelector('.splitCaption');
  const start = find('reshapeStart'),
    width = find('reshapeWidth'),
    depth = find('reshapeDepth'),
    side = find('reshapeSide');
  const apply = find('applyReshape'),
    status = find('reshapeStatus'),
    center = find('centerReshape');
  const buttons = [...dialog.querySelectorAll('[data-reshape]')];
  let wall, frame, view, kind, units, command;
  const paper = (input) => input.valueAsNumber * (units || 1);
  const value = (n) => positionValue(n, units);
  function update(keepView = false) {
    const offset = kind === 'offset';
    command = kind === 'join' ? { kind, end: side.value === '1' } : { kind, start: paper(start) };
    if (offset)
      Object.assign(command, { width: paper(width), depth: (side.value === '0' ? 1 : -1) * paper(depth) });
    const valid = !offset || (paper(depth) > 0 && paper(depth) <= 10000);
    const plan = valid ? reshapeWall(ed.objects, wall, command) : { error: '请输入有效的凹凸深度' };
    if (!valid) command.depth = NaN;
    apply.disabled = !!plan.error;
    status.classList.toggle('error', !!plan.error);
    status.textContent =
      plan.error || (kind === 'point' ? '添加后拖动新圆点，调整墙角。' : '确认后可一次撤销，房间用途不变。');
    find('reshapeAreas').textContent = areaChange(ed.objects, plan.objects, units);
    if (!keepView) view = previewFrame(frame, canvas, [...(plan.removed || []), ...(plan.added || [])]);
    drawReshape(canvas, view, frame, ed.objects, wall, command, plan);
  }
  function middle() {
    start.value = value((frame.length - (kind === 'offset' ? paper(width) || 0 : 0)) / 2);
    update();
  }
  function setMode(next) {
    kind = next;
    const offset = kind === 'offset',
      join = kind === 'join';
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.reshape === kind)));
    start.parentElement.hidden = center.hidden = join;
    width.parentElement.hidden = depth.parentElement.hidden = !offset;
    side.parentElement.hidden = !offset && !join;
    find('reshapeSideLabel').textContent = join ? '移除哪一端' : '偏移方向';
    const labels = join ? ['A 端', 'B 端'] : frame.direction;
    side.replaceChildren(...labels.map((s, i) => new Option(s, i)));
    if (join) {
      // 两端都能移除时，优先拉直改动面积较小的一端，包括刚添加的共线点。
      const change = (end) => {
        const plan = reshapeWall(ed.objects, wall, { kind, end });
        if (plan.error) return Infinity;
        const w = plan.selected;
        const [x, y] = frame.at(end ? frame.length : 0);
        return Math.abs((w.x - x) * (w.y2 - y) - (w.y - y) * (w.x2 - x));
      };
      if (change(true) <= change(false)) side.value = '1';
    }
    caption.textContent = join
      ? '点击 A 或 B 选择墙角，金色虚线表示原墙。'
      : offset
        ? '拖圆点调宽度，拖墙段调位置和深度。'
        : '在预览中点击或拖动，定位新折点。';
    find('reshapeHelp').textContent = join
      ? '移除折角后，两端相邻墙段将连成一条直墙。'
      : offset
        ? '宽度沿原墙量取。金色虚线标出改动前的位置。'
        : '在墙上增加一个可拖动的连接点，保留现有墙线。';
    width.value = value(frame.length / 3);
    depth.value = value(Math.max(4, Math.min(frame.length / 6, 0.6 * (units || 40))));
    middle();
  }
  let handle;
  function locate(e, down = false) {
    const r = canvas.getBoundingClientRect();
    const { along, depth: perpendicular } = view.locate(
      ((e.clientX - r.left) * canvas.width) / r.width,
      ((e.clientY - r.top) * canvas.height) / r.height,
    );
    const round = (n) => (units ? +(n / units).toFixed(2) : Math.round(n));
    if (down && kind === 'offset') {
      const lo = command.start,
        hi = lo + command.width;
      const first = along < (lo + hi) / 2,
        near = first ? lo : hi;
      const radius = ((e.pointerType === 'touch' ? 18 : 12) * canvas.width) / r.width / view.scale;
      if (Math.hypot(along - near, perpendicular - command.depth) < radius) {
        handle = { first, fixed: first ? hi : lo, grab: near - along };
        return;
      }
    }
    if (handle) {
      const { first, fixed, grab } = handle;
      const x = first
        ? Math.max(4, Math.min(fixed - 4, along + grab))
        : Math.max(fixed + 4, Math.min(frame.length - 4, along + grab));
      if (first) start.value = round(x);
      width.value = first ? value(fixed - paper(start)) : round(x - fixed);
    } else if (kind === 'join') side.value = along < frame.length / 2 ? '0' : '1';
    else {
      const span = kind === 'offset' ? paper(width) || 0 : 0;
      const pos = Math.max(4, Math.min(frame.length - span - 4, along - span / 2));
      start.value = round(pos);
      if (kind === 'offset' && Math.abs(perpendicular) * view.scale > 14) {
        depth.value = round(Math.max(4, Math.abs(perpendicular)));
        side.value = perpendicular > 0 ? '0' : '1';
      }
    }
    update(true);
  }
  canvas.onpointerdown = (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    handle = null;
    canvas.setPointerCapture(e.pointerId);
    locate(e, true);
  };
  canvas.onpointermove = (e) => {
    if (canvas.hasPointerCapture(e.pointerId)) locate(e);
  };
  canvas.onlostpointercapture = () => {
    handle = null;
    update();
  };
  buttons.forEach(
    (b) =>
      (b.onclick = () => {
        if (kind !== b.dataset.reshape) setMode(b.dataset.reshape);
      }),
  );
  center.onclick = middle;
  dialog.querySelector('form').oninput = () => update();
  find('cancelReshape').onclick = () => dialog.close();
  dialog.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    if (ed.selected !== wall || apply.disabled) return;
    if (ed.reshapeWall(command)) {
      dialog.close();
      onApply(command.kind);
    } else update();
  };
  return () => {
    wall = ed.selected;
    if (ed.busy() || wall?.type !== 'wall' || wall.virtual) return;
    units = getUnits();
    frame = wallFrame(wall, getRotation());
    dialog.querySelector('small').textContent = '原墙长 ' + lengthLabel(frame.length, units);
    dialog.querySelectorAll('.unit').forEach((el) => (el.textContent = units ? '（米）' : '（图纸单位）'));
    setMode('point');
    dialog.showModal();
  };
}
