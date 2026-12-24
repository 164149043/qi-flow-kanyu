import { measure, roomRegions, lowSpeed } from '../plan/rooms.js';
import './room-analysis.css';

const names = { speed: '平均流速', low: '低速占比', light: '相对光强', energy: '炁浓度' };
const digits = { speed: 3, low: 1, light: 3, energy: 4 };
const method =
  '各模式从零模拟 8 秒，取末 1 秒均值。低速指模拟流速低于 0.1，占比变化以百分点计。光强与炁浓度为相对值。';
function fmt(v, key) {
  if (!Number.isFinite(v)) return '—';
  const t = v.toFixed(digits[key]);
  return t + (key === 'low' ? '%' : '');
}
function element(tag, text, cls) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function results(rooms, after, before) {
  const block = element('div', null, 'room-results');
  const title = before ? '调整前后对比' : '分房间模拟结果';
  block.append(element('h2', title));
  if (before) block.append(element('p', '调整前　' + before.note));
  block.append(element('p', (before ? '调整后　' : '当前　') + after.note));
  if (before) {
    const changes = after.rows
      .map((r, i) => ({ room: rooms[i].name, delta: +r.low?.toFixed(1) - +before.rows[i].low?.toFixed(1) }))
      .filter((item) => Number.isFinite(item.delta))
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    const top = changes[0];
    if (top?.delta)
      block.append(
        element(
          'p',
          top.room +
            '的低速占比变化最大，' +
            (top.delta > 0 ? '增加' : '减少') +
            Math.abs(top.delta).toFixed(1) +
            ' 个百分点。',
          'room-finding',
        ),
      );
  }
  const wrap = element('div', null, 'room-scroll'),
    table = element('table', null, 'rp-src');
  const tr = table.insertRow();
  for (const name of ['房间', ...Object.values(names)]) tr.append(element('th', name));
  rooms.forEach((room, i) => {
    const row = table.insertRow();
    row.insertCell().textContent = room.name;
    for (const key of Object.keys(names)) {
      const cell = row.insertCell(),
        a = before?.rows[i][key],
        b = after.rows[i][key];
      if (before) cell.append(element('span', fmt(a, key) + ' → ', 'room-old'));
      cell.append(element('b', fmt(b, key)));
      if (!before || a == null || b == null) continue;
      const change = +(Number(b.toFixed(digits[key])) - Number(a.toFixed(digits[key]))).toFixed(digits[key]);
      const delta = change === 0 ? '持平' : (change > 0 ? '+' : '') + change.toFixed(digits[key]);
      cell.append(element('small', delta, change > 0 ? 'rise' : change < 0 ? 'fall' : ''));
    }
  });
  wrap.append(table);
  block.append(wrap, element('p', method + ' 仅统计房间内可用网格，升降不代表优劣。'));
  return block;
}

export function installRoomAnalysis({ panel, W, H, cell, highlight, read, createWorker }) {
  const section = element('details', null, 'dp-sec room-study');
  section.open = true;
  section.innerHTML = `<summary>房间分析</summary>
  <div class="room-head"><span>房间</span><span></span><span></span></div>
  <div class="room-list"></div>
  <p class="room-tip"></p>
  <div class="room-actions"><button id="recordRooms">记录调整前</button><button id="clearRooms" hidden>清除</button></div>
  <p class="room-progress" role="status"></p>`;
  panel.querySelector('.sun-graph').before(section);
  const $ = (sel) => section.querySelector(sel);
  const list = $('.room-list'),
    record = $('#recordRooms'),
    clear = $('#clearRooms'),
    note = $('.room-tip'),
    progress = $('.room-progress');
  const modal = element('dialog');
  modal.id = 'roomComparison';
  modal.setAttribute('aria-label', '房间对比');
  document.body.append(modal);
  const close = element('button', '×');
  close.setAttribute('aria-label', '关闭');
  close.onclick = () => modal.close();
  let rooms = [],
    mode,
    selected = null,
    baseline = null,
    version = 0,
    busy = false;
  function select(room) {
    selected = room === selected ? null : room;
    highlight.select(selected);
    for (const [index, b] of [...list.children].entries())
      b.setAttribute('aria-pressed', String(rooms[index] === selected));
    describe();
  }
  section.ontoggle = () => {
    if (!section.open && selected) select(selected);
  };
  function describe() {
    if (!rooms.length) {
      note.textContent = '未识别到封闭区域。请补齐墙体或载入堪舆户型。';
      return;
    }
    const hint = {
      speed: '低速占比按流速 < ' + lowSpeed + ' 统计。',
      light: '光强为相对值，包含室内光源。',
      energy: '炁浓度为相对值，可添加炁口。',
    }[mode];
    note.textContent = selected
      ? selected.name +
        ' · 网格面积约 ' +
        (selected.cells.length * cell * cell).toFixed(1) +
        ' m²' +
        (mode === 'speed' ? ' · 蓝点标记低速格。' : ' · 再点取消定位。')
      : hint + ' 点房间定位。';
  }
  function changeMode(next) {
    mode = next;
    highlight.mark(null);
    const spans = $('.room-head').children;
    spans[1].textContent = names[next];
    spans[2].textContent = next === 'speed' ? '低速占比' : '网格 m²';
    for (const b of list.children) {
      b.children[1].textContent = '—';
      b.children[2].textContent = '—';
      b.style.setProperty('--level', '0%');
    }
    describe();
  }
  function buttons() {
    clear.hidden = !baseline;
    record.disabled = busy;
    clear.disabled = busy;
    record.textContent = busy ? '模拟计算中…' : baseline ? '对比当前布置' : '记录调整前';
  }
  function reset(base, labels, current) {
    version++;
    rooms = roomRegions(base, W, H, labels);
    baseline = null;
    busy = false;
    if (modal.open) modal.close();
    progress.textContent = '';
    buttons();
    $('.room-actions').hidden = $('.room-head').hidden = !rooms.length;
    list.replaceChildren(
      ...rooms.map((room) => {
        const b = element('button');
        b.append(element('span', room.name), element('b'), element('span'));
        b.onclick = () => select(room);
        b.title = room.name + ' · 点击在图上定位';
        return b;
      }),
    );
    selected = null;
    select(null);
    changeMode(current);
  }
  function update(data) {
    if (!section.open || !rooms.length) return;
    highlight.mark(selected, mode === 'speed' ? data : null);
    const rows = rooms.map((r) => measure(r.cells, mode, data));
    const max = Math.max(1e-8, ...rows.map((r) => r?.mean ?? 0));
    rows.forEach((values, i) => {
      const b = list.children[i];
      b.children[1].textContent = fmt(values?.mean, mode);
      b.children[2].textContent =
        mode === 'speed' ? fmt(values?.low, 'low') : (rooms[i].cells.length * cell * cell).toFixed(1);
      b.style.setProperty('--level', Math.round(((values?.mean ?? 0) * 100) / max) + '%');
    });
  }
  async function run() {
    const generation = version;
    const job = read();
    const worker = createWorker();
    try {
      const rows = await new Promise((resolve, reject) => {
        worker.onmessage = (e) => resolve(e.data);
        worker.onerror = reject;
        worker.postMessage({ ...job, type: 'benchmark', rooms });
      });
      if (generation !== version) throw Error('plan changed');
      return { rows, note: job.note };
    } finally {
      worker.terminate();
    }
  }
  record.onclick = async () => {
    const generation = version;
    busy = true;
    buttons();
    progress.textContent = '正在分别计算风场、采光和炁流…';
    try {
      const captured = await run();
      if (baseline) {
        modal.replaceChildren(close, results(rooms, captured, baseline));
        modal.scrollTop = 0;
        modal.showModal();
        progress.textContent = '已保留调整前记录，可继续修改并对比。';
      } else {
        baseline = captured;
        progress.textContent = '已记录。调整门窗或风口后点击对比，切换户型将清除记录。';
      }
    } catch {
      if (generation === version) progress.textContent = '计算未完成，请重试。';
    } finally {
      if (generation === version) {
        busy = false;
        buttons();
      }
    }
  };
  clear.onclick = () => {
    baseline = null;
    buttons();
    progress.textContent = '';
  };
  async function report() {
    if (!rooms.length) return null;
    const snapshot = await run();
    const section = element('section', null, 'sec');
    section.append(results(rooms, snapshot, baseline));
    return section;
  }
  return { update, changeMode, reset, report };
}
