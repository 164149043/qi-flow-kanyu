import { previewSplit, splitRange } from './partitions.js';
import { areaOf } from './geometry.js';
import { paintPlan } from './paint.js';
import { title } from './model.js';
import './split-panel.css';

export function installSplitPanel(ed, getUnits, onApply) {
  const dialog = document.createElement('dialog');
  dialog.id = 'splitDialog';
  dialog.setAttribute('aria-labelledby', 'splitTitle');
  dialog.innerHTML = `
    <header><h2 id="splitTitle"></h2><button id="cancelSplit" aria-label="关闭">×</button></header>
    <form>
      <div class="splitLayout">
        <div>
          <canvas width="760" height="560" aria-label="分割预览，点击或拖动可调整位置"></canvas>
          <p class="splitCaption">按图纸原方向显示 · 点击或拖动调整位置</p>
          <div id="splitAreas"></div>
        </div>
        <div class="splitInputs">
          <div role="group" aria-label="分割方向">
            <button type="button" data-axis="0"><svg viewBox="0 0 24 20" aria-hidden="true"><rect x="2" y="2" width="20" height="16" rx="2"/><path d="M12 2v16"/></svg>左右</button>
            <button type="button" data-axis="1"><svg viewBox="0 0 24 20" aria-hidden="true"><rect x="2" y="2" width="20" height="16" rx="2"/><path d="M2 10h20"/></svg>上下</button>
          </div>
          <label><span id="distanceLabel"></span><input id="splitOffset" type="number" inputmode="decimal" required step="any"></label>
          <label hidden>选择线段<select id="splitPart"></select></label>
          <label>分隔方式<select id="splitKind"><option value="wall">实体隔墙</option><option value="divider">功能分区线</option></select></label>
          <label>房间用途<select id="splitKeep"></select></label>
          <p id="splitEffect"></p>
        </div>
      </div>
      <footer><p role="status" id="splitStatus"></p><button type="submit" class="primary" id="applySplit">确认分割</button></footer>
    </form>`;
  document.body.append(dialog);
  const by = (id) => dialog.querySelector('#' + id);
  const canvas = dialog.querySelector('canvas'),
    c = canvas.getContext('2d');
  const offset = by('splitOffset'),
    kind = by('splitKind'),
    part = by('splitPart'),
    keep = by('splitKeep');
  const axisButtons = [...dialog.querySelectorAll('[data-axis]')];
  let room, axis, units, range, scale, left, top, options;
  const names = () => (axis === 0 ? ['左侧', '右侧'] : ['上方', '下方']);
  const format = (value) => +(value / (units || 1)).toFixed(4);
  function draw(plan) {
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.save();
    c.scale(scale, scale);
    c.translate(-left, -top);
    paintPlan(c, plan.objects || ed.objects, null, 0, false, 1, scale);
    for (const [i, face] of (plan.sides || []).entries()) {
      c.beginPath();
      for (const ring of face.rings) {
        c.moveTo(...ring[0]);
        for (const point of ring.slice(1)) c.lineTo(...point);
        c.closePath();
      }
      c.fillStyle = i ? '#db962738' : '#15846938';
      c.fill('evenodd');
    }
    if (plan.a) {
      const { a, b } = plan;
      c.lineWidth = 6 / scale;
      c.strokeStyle = plan.error ? '#b23c29' : '#126654';
      if (options.virtual) c.setLineDash([13 / scale, 9 / scale]);
      c.beginPath();
      c.moveTo(a.x, a.y);
      c.lineTo(b.x, b.y);
      c.stroke();
      c.setLineDash([]);
      c.fillStyle = '#fff';
      for (const p of [a, b]) {
        c.beginPath();
        c.arc(p.x, p.y, 9 / scale, 0, Math.PI * 2);
        c.fill();
        c.stroke();
      }
    }
    c.restore();
  }
  function update() {
    options = {
      axis,
      offset: offset.valueAsNumber * (units || 1),
      virtual: kind.value === 'divider',
      part: +part.value,
      keep: +keep.value,
    };
    const plan = previewSplit(ed.objects, room, options);
    const spans = plan.options || [];
    part.parentElement.hidden = spans.length < 2;
    if (part.options.length !== spans.length)
      part.replaceChildren(
        ...spans.map((_, i) => new Option((axis ? '从左' : '从上') + '第 ' + (i + 1) + ' 段', i)),
      );
    part.value = String(spans[options.part] ? options.part : 0);
    by('applySplit').disabled = !!plan.error;
    by('splitEffect').textContent = options.virtual ? '仅划分用途，炁流可穿过。' : '分割后可在隔墙上添加门。';
    by('splitAreas').replaceChildren(
      ...(plan.sides || []).map((face, i) => {
        const el = document.createElement('span');
        el.textContent =
          names()[i] + ' · ' + (units ? (areaOf(face.rings) / units ** 2).toFixed(2) + ' ㎡' : title(face));
        return el;
      }),
    );
    const status = by('splitStatus');
    status.classList.toggle('error', !!plan.error);
    status.textContent =
      plan.error ||
      (plan.converted
        ? '将 ' + plan.converted + ' 个矩形房间转为共用墙，可撤销。'
        : '分割后可撤销，原有家具位置不变。');
    draw(plan);
  }
  function setAxis(i) {
    axis = i;
    range = splitRange(room, axis);
    axisButtons.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)));
    canvas.style.cursor = axis ? 'ns-resize' : 'ew-resize';
    by('distanceLabel').textContent = (axis ? '距上边界' : '距左边界') + (units ? '（米）' : '（图纸单位）');
    offset.value = format(range.size / 2);
    part.value = '0';
    const entries = [new Option('两侧重新指定', -1)];
    if (room.type !== 'unassigned')
      names().forEach((s, j) => entries.push(new Option(s + '保留' + title(room), j)));
    keep.replaceChildren(...entries);
    keep.parentElement.hidden = entries.length === 1;
    update();
  }
  function locate(e) {
    const rect = canvas.getBoundingClientRect();
    const pos = axis
      ? top + ((e.clientY - rect.top) * canvas.height) / rect.height / scale
      : left + ((e.clientX - rect.left) * canvas.width) / rect.width / scale;
    const value = Math.max(0, Math.min(range.size, pos - range.min));
    offset.value = units ? +(value / units).toFixed(2) : Math.round(value);
    update();
  }
  canvas.onpointerdown = (e) => {
    if (e.isPrimary) {
      canvas.setPointerCapture(e.pointerId);
      locate(e);
    }
  };
  canvas.onpointermove = (e) => {
    if (canvas.hasPointerCapture(e.pointerId)) locate(e);
  };
  axisButtons.forEach((b, i) => (b.onclick = () => setAxis(i)));
  offset.oninput = kind.onchange = part.onchange = keep.onchange = update;
  by('cancelSplit').onclick = () => dialog.close();
  dialog.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    if (room !== ed.selected || by('applySplit').disabled) return;
    if (ed.splitRoom(options)) {
      dialog.close();
      onApply();
    }
  };
  return () => {
    room = ed.selected;
    if (ed.busy() || !(room?.w || room?.rings)) return;
    units = getUnits();
    const x = splitRange(room, 0),
      y = splitRange(room, 1);
    scale = Math.min((canvas.width - 96) / x.size, (canvas.height - 96) / y.size);
    left = x.min + (x.size - canvas.width / scale) / 2;
    top = y.min + (y.size - canvas.height / scale) / 2;
    by('splitTitle').textContent = '分割房间 · ' + title(room);
    kind.value = 'wall';
    setAxis(x.size >= y.size ? 0 : 1);
    dialog.showModal();
  };
}
