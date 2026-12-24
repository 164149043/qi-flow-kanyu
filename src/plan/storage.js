import { sample, isItem } from './schema.js';
import { ROOM_TYPES } from '../kanyu/core/fengshui/geju.js';
const prefix = 'kanyu:plan:';
export const planKey = (id) => (id === 'demo' ? 'kanyu:demo' : id === 'mine' ? 'kanyu:state' : prefix + id);
export const defaultNames = { demo: '两室一厅 · 示例', mine: '我的户型' };
export function listPlans(storage) {
  const ids = ['demo', 'mine'];
  if (storage)
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key.startsWith(prefix)) ids.push(key.slice(prefix.length));
    }
  return ids.map((id) => {
    let state;
    try {
      state = JSON.parse(storage?.getItem(planKey(id)) || 'null');
    } catch {}
    return { id, name: state?.name || defaultNames[id] || '未命名方案', state };
  });
}
export function uniqueName(plans, name) {
  const used = new Set(plans.map((p) => p.name));
  let s = name,
    n = 2;
  while (used.has(s)) s = name + ' ' + n++;
  return s;
}
export const newId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
export function imageOf(id, state) {
  return state?.imageKey === undefined ? (id === 'mine' ? 'kanyu:image' : null) : state.imageKey;
}
export function releaseImage(storage, key) {
  if (!key || (key !== 'kanyu:image' && !key.startsWith('kanyu:img:'))) return;
  if (!listPlans(storage).some((p) => imageOf(p.id, p.state) === key)) storage.removeItem(key);
}
function legacyObjects(state) {
  return [
    ...(state.rooms || []).filter((r) => ROOM_TYPES[r.type]),
    ...(state.sketch || []).map((l) => ({
      type: 'wall',
      x: l.x1,
      y: l.y1,
      x2: l.x2,
      y2: l.y2,
      thickness: l.w * 2 || 3,
    })),
  ];
}
export function availablePlans(storage) {
  const rows = listPlans(storage);
  for (const row of rows) {
    if (row.id === 'demo' && !row.state)
      row.state = { objects: sample(), doorDir: 180, buildYear: 2010, rotation: 0, size: 1 };
    if (row.state && !row.state.objects) row.state.objects = legacyObjects(row.state);
    // 只补全未编辑的旧版示例，用户主动清空家具的方案保持原样。
    if (
      row.id === 'demo' &&
      row.state.version === 2 &&
      JSON.stringify(row.state.objects) === JSON.stringify(sample().filter((o) => !isItem(o)))
    ) {
      row.state.objects.push(...sample().filter(isItem));
    }
  }
  return rows;
}
