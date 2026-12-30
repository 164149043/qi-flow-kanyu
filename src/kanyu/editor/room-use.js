import { ROOM_TYPES } from '../core/fengshui/geju.js';
import './room-use.css';

// 尽量保留原视角，只在待定区域跑到视口外或被快捷栏遮盖时平移。
export function revealRoom(stage, center, room) {
  const dx = room.x - center.x,
    dy = room.y - center.y;
  const c = Math.cos(stage.rotation),
    s = Math.sin(stage.rotation);
  const x = (dx * c - dy * s) * stage.scale,
    y = (dx * s + dy * c) * stage.scale;
  const px = stage.w / 2 + stage.offsetX + x,
    py = stage.h / 2 + stage.offsetY + y;
  if (px >= 38 && px <= stage.w - 38 && py >= 26 && py <= stage.h - 82) return;
  stage.offsetX = -x;
  stage.offsetY = -y - 24;
  stage.viewAdjusted = true;
}

export function installRoomUse(ed, stage, select) {
  const nav = document.getElementById('pendingNav');
  const bar = document.getElementById('roomUse');
  const frequent = ['living', 'bedroom', 'kitchen', 'bathroom'];
  bar.innerHTML = `
    ${frequent.map((key) => `<button data-use="${key}">${ROOM_TYPES[key].name}</button>`).join('')}
    <select aria-label="更多房间用途"><option value="">更多</option>
      ${Object.entries(ROOM_TYPES)
        .filter(([k]) => !frequent.includes(k))
        .map(([k, t]) => `<option value="${k}">${t.name}</option>`)
        .join('')}
    </select>
    <button id="dismissUse" title="关闭用途栏" aria-label="关闭用途栏">×</button>`;
  const more = bar.querySelector('select');
  const dismiss = () => select(null);
  const assign = (key) => {
    if (!key || bar.hidden || ed.selected?.type !== 'unassigned' || ed.busy()) return;
    ed.assignRoom(key, true);
  };
  more.onchange = () => {
    const key = more.value;
    more.value = '';
    assign(key);
  };
  for (const b of bar.querySelectorAll('[data-use]')) b.onclick = () => assign(b.dataset.use);
  bar.querySelector('#dismissUse').onclick = dismiss;
  nav.onclick = () => {
    if (!ed.busy()) select(ed.nextPending());
  };
  return {
    dismiss,
    active: () => !bar.hidden,
    sync(editing) {
      const rooms = editing ? ed.pendingRooms() : [];
      const index = rooms.indexOf(ed.selected);
      const active = index >= 0 && ed.tool === 'select';
      bar.hidden = !active;
      nav.hidden = !rooms.length || !!ed.anchor || !!ed.measurement || (active && rooms.length === 1);
      nav.textContent = active ? '下一间 ›' : '待定 ' + rooms.length + ' ›';
      nav.title = active ? '暂时跳过，查看下一间待定房间' : '逐个定位待定房间并指定用途';
      if (!active) return;
      const label = '待定 ' + rooms.length + ' 间';
      bar.setAttribute('aria-label', label + '，当前第 ' + (index + 1) + ' 间，选择用途');
      more.querySelector('[value=master]').textContent = ed.objects.some((o) => o.type === 'master')
        ? '主卧（原主卧改为卧室）'
        : '主卧';
      return label;
    },
    reveal(room) {
      revealRoom(stage, ed.center, room);
    },
  };
}
