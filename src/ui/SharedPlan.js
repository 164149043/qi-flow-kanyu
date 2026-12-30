import { availablePlans, planKey } from '../plan/storage.js';
import { convertPlan, formatPlanSize } from '../plan/convert.js';
import { traceCells } from '../plan/grid.js';
import './shared-plan.css';

const fixtureNames = { door: '内门', entry: '入户门', window: '窗户' };
const skipReasons = {
  detached: '已解除绑定，请重新吸附到墙上',
  narrow: '开口不足两格，请检查宽度或比例尺',
  overlap: '与另一处门窗在网格中重叠，请移开',
  offWall: '偏离墙线或越过墙端，请沿墙调整',
  invalid: '坐标或尺寸异常，请重新放置',
};

function editLink(id, uid) {
  if (!id) return 'kanyu.html';
  const params = new URLSearchParams({ plan: id, edit: '1' });
  if (uid) params.set('focus', uid);
  return 'kanyu.html?' + params;
}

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
  ctx.lineWidth = 4 / size;
  ctx.strokeStyle = '#c86a19';
  for (const { i, j } of result.looseEnds) {
    ctx.beginPath();
    ctx.arc(i, j, 10 / size, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#a53527';
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2 / size;
  ctx.font = '600 ' + 18 / size + 'px sans-serif';
  result.skipped.forEach(({ i, j }, n) => {
    if (!Number.isFinite(i) || !Number.isFinite(j)) return;
    ctx.beginPath();
    ctx.arc(i, j, 15 / size, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.save();
    ctx.fillStyle = '#fff';
    ctx.fillText(String(n + 1), i, j);
    ctx.restore();
  });
  ctx.restore();
}
export function installSharedPlan({ parent, grid, load, restore, reference, onDrag }) {
  const group = document.createElement('div');
  group.className = 'shared-plan';
  group.innerHTML = `
    <button id="chooseKanyu">从堪舆载入户型</button>
    <section hidden>
      <strong></strong><p></p>
      <button class="shared-check" hidden></button>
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
    <canvas width="720" height="416" role="img" aria-label="户型模拟预览"></canvas>
    <div class="shared-stats"></div>
    <div class="shared-note" aria-live="polite" hidden></div>
    <details class="shared-help"><summary>模拟设置与比例尺</summary>
      <p>网格边长 ${Math.round(grid.cell * 100)} 厘米。默认门开、窗关，未指定的门扇开向按家具位置推算。能辨别入户门内外时，会在门外放置可移动的炁口。家具阻力按平面轮廓估算，可单独关闭。</p>
      <p>在堪舆中用测距工具标出一段已知距离，输入实际长度即可校准全图。载入后可返回上一布置，长期保留请先导出方案。</p>
    </details>
    <footer><small>返回堪舆前请导出想保留的模拟布置。</small>
      <a href="kanyu.html">去堪舆编辑 →</a><button>载入并模拟</button></footer>`;
  document.body.append(dialog);
  const select = dialog.querySelector('select'),
    canvas = dialog.querySelector('canvas');
  const run = dialog.querySelector('footer button'),
    note = dialog.querySelector('.shared-note');
  const stats = dialog.querySelector('.shared-stats'),
    edit = dialog.querySelector('footer a'),
    review = section.querySelector('.shared-check');
  let entries = [],
    chosen,
    source;
  const summary = (s) =>
    (s.estimated ? '估算 ' : '') +
    formatPlanSize(s) +
    ' m　·　' +
    (s.enclosedCount == null ? s.rooms.length + ' 个房间' : s.enclosedCount + ' 个围合区');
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
    const attention = [
      next.skippedCount && '跳过 ' + next.skippedCount + ' 处门窗',
      next.looseEndCount && next.looseEndCount + ' 个开放墙端',
      next.estimated && '未校尺',
    ].filter(Boolean);
    review.hidden = !attention.length;
    review.textContent = attention.join(' · ') + '　查看 ›';
    [reference.rooms, reference.items].forEach((layer, i) => {
      const input = checks[i];
      input.disabled = !layer.children.length;
      input.checked = layer.visible = !!layer.children.length && (next.layers?.[i] ?? true);
      input.onchange = () => (layer.visible = input.checked);
    });
  }

  function showChecks(result) {
    note.textContent = '';
    const hint = (message, href, action) => {
      const line = document.createElement('div');
      line.textContent = message;
      if (href) {
        const link = document.createElement('a');
        link.href = href;
        link.textContent = action;
        line.append(link);
      }
      note.append(line);
    };
    const focusLink = (uid) => uid && editLink(result.source.id, uid);
    if (result.source.estimated)
      hint(
        '未校尺，暂按 ' + result.source.units + ' 图纸单位约 1 米估算。',
        editLink(result.source.id) + '&calibrate=1',
        '测距校准',
      );
    for (const warning of result.warnings) hint(warning);
    if (result.looseEnds.length)
      hint(
        '橙圈标出 ' + result.looseEnds.length + ' 个开放墙端。若为独立隔墙，可保留。',
        focusLink(result.looseEnds.find((end) => end.uid)?.uid),
        '查看墙体',
      );
    result.skipped.forEach(({ type, reason, uid }, index) =>
      hint(index + 1 + ' · ' + fixtureNames[type] + '　' + skipReasons[reason], focusLink(uid), '定位修正'),
    );
    note.hidden = !note.childElementCount;
  }
  function render() {
    const row = entries.find((p) => p.id === select.value);
    chosen = null;
    run.disabled = true;
    canvas.hidden = true;
    stats.textContent = '';
    note.hidden = false;
    edit.href = editLink(row?.id);
    run.textContent = '载入并模拟';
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
      showChecks(result);
      if (result.warnings.length) run.textContent = '仍然载入';
      preview(canvas, result, grid);
      canvas.hidden = false;
      chosen = result;
      run.disabled = false;
    } catch (e) {
      note.hidden = false;
      note.textContent = e.message;
    }
  }
  function open(id, auto = false) {
    chosen = null;
    stats.textContent = '';
    note.hidden = false;
    edit.href = editLink();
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
        note.hidden = false;
        note.textContent = '原方案不存在，请重新选择。';
        select.selectedIndex = -1;
        edit.href = editLink();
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
  review.onclick = () => open(source.id);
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
