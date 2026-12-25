import { availablePlans, planKey } from '../plan/storage.js';
import { convertPlan } from '../plan/convert.js';
import { traceCells } from '../plan/grid.js';
import './shared-plan.css';

function preview(canvas, result, grid) {
  const { W, H, cell } = grid;
  const ctx = canvas.getContext('2d');
  const { width, depth, items, rooms } = result.source;
  const size = Math.min(650 / (width / cell + 5), 362 / (depth / cell + 5));
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(360, 208);
  ctx.scale(size, size);
  ctx.translate(-result.previewCenter[0], -result.previewCenter[1]);
  const square = (i, j) => ctx.fillRect(i - 0.51, j - 0.51, 1.02, 1.02);
  ctx.fillStyle = '#36555d';
  for (let j = 1; j <= H; j++) for (let i = 1; i <= W; i++) if (result.solid[i + j * (W + 2)]) square(i, j);
  for (const o of result.openings) {
    ctx.fillStyle = o.entry ? '#ba702c' : o.type === 'window' ? '#64b5d9' : '#92c9b6';
    for (const k of traceCells(o.i, o.j, o.bearing, o.len, W, H))
      square(k % (W + 2), Math.floor(k / (W + 2)));
  }
  ctx.fillStyle = '#a0bcb672';
  for (const o of items) {
    ctx.save();
    ctx.translate(o.i, o.j);
    ctx.rotate((o.angle * Math.PI) / 180);
    ctx.fillRect(-o.width / cell / 2, -o.depth / cell / 2, o.width / cell, o.depth / cell);
    ctx.restore();
  }
  ctx.font = '600 ' + 22 / size + 'px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#20434c';
  for (const r of rooms) ctx.fillText(r.name, r.i, r.j);
  ctx.restore();
}
export function installSharedPlan({ parent, grid, load, restore, reference, onDrag }) {
  const group = document.createElement('div');
  group.className = 'shared-plan';
  group.innerHTML = `
    <button id="chooseKanyu">从堪舆载入户型</button>
    <section hidden>
      <strong></strong><p></p>
      <div class="ref-layers"><label><input type="checkbox" checked> 房间名</label><label><input type="checkbox" checked> 家具</label></div>
      <div class="drag-option"><label><input type="checkbox" id="itemDrag"> 家具阻力</label><small>按家具轮廓估算，隐藏家具仍生效。</small></div>
      <button id="refreshKanyu" hidden>原图已更新 · 重新载入</button>
    </section>
    <button id="returnScene" hidden>返回上一布置</button>`;
  parent.prepend(group);
  const section = group.querySelector('section');
  const back = group.querySelector('#returnScene'),
    refresh = group.querySelector('#refreshKanyu');
  const checks = section.querySelectorAll('.ref-layers input');
  const drag = section.querySelector('#itemDrag');
  drag.onchange = () => {
    source.dragEnabled = drag.checked;
    onDrag(source);
  };
  const dialog = document.createElement('dialog');
  dialog.id = 'sharedPicker';
  dialog.setAttribute('aria-labelledby', 'sharedTitle');
  dialog.innerHTML = `
    <header><h2 id="sharedTitle">堪舆户型</h2><button aria-label="关闭">×</button></header>
    <label>本机方案<select aria-label="选择堪舆方案"></select></label>
    <canvas width="720" height="416"></canvas>
    <div class="shared-stats"></div><p class="shared-note"></p>
    <p>以 20 厘米网格生成模拟副本。默认门开、窗关，门扇开向为推定。可辨别入户门内外时，门外预设一个可移动、可删除的炁口。家具阻力按平面轮廓估算，可单独关闭。载入后可返回上一布置，长期保留请先导出方案。</p>
    <small>前往堪舆将离开当前模拟，未保存的布置可能丢失。</small>
    <footer><a href="kanyu.html">去堪舆编辑 →</a><button>载入并模拟</button></footer>`;
  document.body.append(dialog);
  const select = dialog.querySelector('select'),
    canvas = dialog.querySelector('canvas');
  const run = dialog.querySelector('footer button'),
    note = dialog.querySelector('.shared-note');
  const stats = dialog.querySelector('.shared-stats');
  let entries = [],
    chosen,
    source;
  const summary = (s) =>
    (s.estimated ? '估算 ' : '') +
    s.width.toFixed(1) +
    ' × ' +
    s.depth.toFixed(1) +
    ' m　·　' +
    s.rooms.length +
    ' 个房间';
  function update(next) {
    source = next;
    reference.update(next);
    section.hidden = !next;
    refresh.hidden = true;
    drag.checked = !!next?.dragEnabled;
    onDrag(next);
    if (!next) return;
    drag.closest('.drag-option').hidden = !next.items?.length;
    section.querySelector('strong').textContent = next.name;
    section.querySelector('p').textContent = summary(next);
    [reference.rooms, reference.items].forEach((layer, i) => {
      const input = checks[i];
      input.disabled = !layer.children.length;
      input.checked = layer.visible = !!layer.children.length && (next.layers?.[i] ?? true);
      input.onchange = () => (layer.visible = input.checked);
    });
  }
  function render() {
    const row = entries.find((p) => p.id === select.value);
    chosen = null;
    run.disabled = true;
    canvas.hidden = true;
    stats.textContent = '';
    dialog.querySelector('a').href = row ? 'kanyu.html?plan=' + encodeURIComponent(row.id) : 'kanyu.html';
    try {
      const result = convertPlan(row, grid);
      const doors = result.openings.filter((o) => o.type === 'door').length;
      stats.textContent =
        summary(result.source) +
        '　·　' +
        doors +
        ' 门 ' +
        (result.openings.length - doors) +
        ' 窗　·　图上方 ' +
        result.planOffset +
        '°';
      note.textContent = [
        result.source.estimated ? '未校准，按 40 图纸单位约 1 米估算。' : '',
        ...result.warnings,
      ].join(' ');
      preview(canvas, result, grid);
      canvas.hidden = false;
      chosen = result;
      run.disabled = false;
    } catch (e) {
      note.textContent = e.message;
    }
  }
  function open(id, auto = false) {
    chosen = null;
    stats.textContent = '';
    try {
      entries = availablePlans(localStorage).filter((row) => row.state);
      select.replaceChildren(...entries.map((row) => new Option(row.name, row.id)));
      const target = id || source?.id || JSON.parse(localStorage.getItem('kanyu:active') || 'null');
      if (entries.some((p) => p.id === target)) select.value = target;
      render();
      if (id && select.value !== id) {
        chosen = null;
        run.disabled = true;
        canvas.hidden = true;
        stats.textContent = '';
        note.textContent = '原方案不存在，请重新选择。';
        select.selectedIndex = -1;
        dialog.querySelector('a').href = 'kanyu.html';
      }
    } catch {
      select.replaceChildren();
      run.disabled = true;
      canvas.hidden = true;
      note.textContent = '本机方案读取失败，请检查浏览器的本地存储权限。';
    }
    if (auto && chosen && !chosen.warnings.length && load(chosen)) return;
    if (!dialog.open) dialog.showModal();
  }
  function apply() {
    if (chosen && load(chosen)) {
      dialog.close();
    }
  }
  select.onchange = render;
  dialog.querySelector('header button').onclick = () => dialog.close();
  group.querySelector('#chooseKanyu').onclick = () => open();
  run.onclick = apply;
  refresh.onclick = () => open(source.id);
  back.onclick = () => restore();
  window.addEventListener('storage', (e) => {
    if (source && planKey(source.id) === e.key) refresh.hidden = false;
    if (dialog.open && select.value && planKey(select.value) === e.key) open(select.value);
  });
  return {
    update,
    open,
    back,
    snapshot: () =>
      source ? { ...source, layers: [reference.rooms.visible, reference.items.visible] } : null,
  };
}
