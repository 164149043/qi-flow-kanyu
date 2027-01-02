import './bazhai-panel.css';
import { BAGUA_BY_NAME } from '../kanyu/core/index.js';
import { DAYOUNIAN_SONG, getBazhaiDetail } from '../kanyu/core/fengshui/bazhai-detail.js';

const grid = [...'乾坎艮兑中震坤离巽'];
// 从上爻到初爻，用实线与断线绘卦，避免依赖系统卦符字体。
const trigrams = { 坎: '010', 艮: '100', 震: '001', 巽: '110', 离: '101', 坤: '000', 兑: '011', 乾: '111' };
const escapeText = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
function direction(gong) {
  const { dir } = BAGUA_BY_NAME[gong];
  return dir.length === 1 ? '正' + dir : dir;
}
function tone(palace) {
  if (!palace) return 'bz-center';
  return palace.info.ji === '吉' ? 'bz-good' : 'bz-bad';
}

// 占比的分母始终是各自的房间面积。排序后仍用原索引联动图纸。
export function roomsInPalace(rooms, gong) {
  return rooms
    .flatMap((room, index) => {
      const part = room.coverage?.find((p) => p.gong === gong);
      return part ? [{ index, room, part }] : [];
    })
    .sort((a, b) => b.part.share - a.part.share);
}

function shareRow(target, name, part, palette) {
  return `<button type="button" class="bz-row ${palette}" ${target}>
    <span>${escapeText(name)}</span>
    <span class="bz-track"><i style="width:${part.share * 100}%"></i></span>
    <span>${escapeText(part.percent)}</span>
  </button>`;
}

// 与面积条分组展示。模拟读数只改文本，避免每帧替换按钮、丢失焦点。
function averages(entries) {
  if (!entries.length) return '';
  return `<div class="bz-averages" hidden><div class="bz-note"></div>
    ${entries.map(({ index, room }) => `<span>${escapeText(room.name)} <b data-average="${index}">—</b></span>`).join('')}
  </div>`;
}
function roomView(room, palaces, index) {
  const rows = (room.coverage || [])
    .map((part) => {
      const p = palaces[part.gong];
      const label = p ? direction(p.gong) + ' · ' + p.info.name : '中宫 · 宅心';
      return shareRow(`data-jump="${part.gong}"`, label, part, tone(p));
    })
    .join('');
  return `<div class="bz-section">
    <div class="bz-line"><strong>${escapeText(room.name)}</strong><button type="button" data-clear-room>返回总览</button></div>
    ${rows ? `<div class="bz-note">各宫占房间面积 · 点击定位</div>${rows}` : '此处为点位，无房间面积数据。'}
    ${averages([{ index, room }])}
    </div>`;
}

function starView(p) {
  const { gong, info } = p;
  const detail = getBazhaiDetail(info.name);
  const lines = [...trigrams[gong]].map((bit) => `<i class="bz-bit-${bit}"></i>`).join('');
  return `<div class="bz-star ${tone(p)}">
    <div class="bz-trigram" aria-hidden="true">${lines}</div>
    <div><strong>${info.name}</strong><span class="bz-badge">${info.ji}</span>
      <div class="bz-note">${direction(gong)} · ${gong}宫　${info.beidou} · ${info.wuxing}</div>
    </div>
    <div class="bz-angle">${BAGUA_BY_NAME[gong].deg}°<div class="bz-note">方位角</div></div>
    </div>
    <details class="bz-reading">
      <summary>传统释义 · ${info.meaning}</summary>
      <div>${detail.nature} · ${detail.desc}</div>
      <div>宜　${detail.suit}</div><div>忌　${detail.avoid}</div>
      <div>解　${detail.resolve}</div><div>「${detail.classic}」</div>
    </details>`;
}

function palaceView(selected, palaces, rooms) {
  const entries = roomsInPalace(rooms, selected);
  const rows = entries
    .map(({ index, room, part }) =>
      shareRow(`data-room="${index}"`, room.name, part, tone(palaces[selected])),
    )
    .join('');
  const info =
    selected === '中'
      ? `<div class="bz-line"><strong>中宫 · 宅心</strong><span>不布八星</span></div>
      <details class="bz-reading"><summary>大游年歌诀</summary>以坐山为伏位，顺时针布八星。<div>${DAYOUNIAN_SONG}</div></details>`
      : starView(palaces[selected]);
  return `<div class="bz-section">${info}</div>
    ${
      rooms.some((r) => r.coverage?.length)
        ? `<div class="bz-section">
    <div class="bz-line"><strong>涉及房间</strong><span>占各房间面积</span></div>
    ${rows || '<div class="bz-note">此宫未覆盖已绘制的房间。</div>'}${averages(entries)}</div>`
        : ''
    }`;
}

function markup({ pan, rooms: source = [], selected, selectedRoom, layerVisible }) {
  const seen = new Map();
  const rooms = source.map((room) => {
    const n = (seen.get(room.name) || 0) + 1;
    seen.set(room.name, n);
    return n > 1 ? { ...room, name: room.name + ' ' + n } : room;
  });
  const palaces = Object.fromEntries(pan.palaces.map((p) => [p.gong, p]));
  const room = rooms[selectedRoom];
  const cells = grid
    .map((gong) => {
      const p = palaces[gong];
      const dir = p ? direction(gong) + ' · ' + gong : '中宫';
      const name = p ? p.info.name : '宅心';
      const label = p ? dir + '宫 ' + name + ' ' + p.info.ji : '中宫 宅心';
      return `<button type="button" class="bz-cell ${tone(p)}" data-gong="${gong}" aria-label="${label}" aria-pressed="${gong === selected}">
      <span>${dir}</span><strong>${name}</strong></button>`;
    })
    .join('');
  const { zuoGua, xiangGua, doorGua } = pan;
  const orientation = `${zuoGua}宅 · 坐${palaces[zuoGua].dir}朝${palaces[xiangGua].dir}`;
  const heading =
    layerVisible == null
      ? '<strong>八方总览</strong>'
      : `<button type="button" data-toggle-layer>${layerVisible ? '隐藏八宅' : '显示八宅'}</button>`;
  return `<div class="bz-line">${heading}<span>${orientation}</span></div>
    <div class="bz-grid">${cells}</div>
    <div class="bz-key"><span class="bz-good">吉方</span><span class="bz-bad">凶方</span>
    <span>${palaces[doorGua] ? '门位' + direction(doorGua) + ' · ' : ''}上北下南</span></div>
    ${room ? roomView(room, palaces, selectedRoom) : selected ? palaceView(selected, palaces, rooms) : `<div class="bz-note">点选方位查看${rooms.some((r) => r.coverage?.length) ? '对应房间' : '传统释义'}，点中宫查看歌诀。</div>`}
    <div class="bz-note">吉凶仅作传统文化参考。</div>`;
}

// 两页共用同一套北向布局，外部刷新不会触发选择回调。
export function installBazhaiPanel(root, { onSelect, onRoom, onToggle } = {}) {
  root.classList.add('bz-panel');
  let state, previous;
  function update(next) {
    const html = next.pan ? markup(next) : '';
    const keepOpen = state?.selected === next.selected && root.querySelector('.bz-reading[open]');
    state = next;
    if (html === previous) return;
    previous = html;
    const focus = root.contains(document.activeElement) ? document.activeElement.dataset.gong : null;
    root.innerHTML = html;
    if (keepOpen) root.querySelector('.bz-reading')?.setAttribute('open', '');
    if (focus) root.querySelector(`[data-gong="${focus}"]`)?.focus({ preventScroll: true });
  }
  function select(gong) {
    if (!state?.pan || (gong != null && !grid.includes(gong))) return;
    const selected = state.selected === gong ? null : gong;
    update({ ...state, selected, selectedRoom: null });
    onSelect?.(selected);
  }
  root.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || !root.contains(button)) return;
    if ('toggleLayer' in button.dataset) {
      onToggle?.();
      root.querySelector('[data-toggle-layer]')?.focus({ preventScroll: true });
      return;
    }
    const { gong, jump, room } = button.dataset;
    if (gong || jump) return select(gong || jump);
    const selectedRoom = room == null ? null : Number(room);
    update({ ...state, selected: null, selectedRoom });
    onRoom?.(selectedRoom);
  });
  function updateMetrics(label, read) {
    const block = root.querySelector('.bz-averages');
    if (!block) return;
    block.hidden = !label;
    if (!label) return;
    const heading = block.querySelector('.bz-note');
    if (heading.textContent !== label) heading.textContent = label;
    for (const el of block.querySelectorAll('[data-average]')) {
      const value = read(Number(el.dataset.average));
      if (el.textContent !== value) el.textContent = value;
    }
  }
  return { update, select, updateMetrics };
}
