import { floorView } from './floors.js';
import { appendVersion, imageKeys, listVersions } from './versions.js';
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
    let state, snapshot;
    try {
      snapshot = storage?.getItem(planKey(id));
      state = JSON.parse(snapshot || 'null');
    } catch {}
    return { id, name: state?.name || defaultNames[id] || '未命名方案', state, snapshot };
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
  if (
    !listPlans(storage).some(
      (p) => imageOf(p.id, p.state) === key || p.state?.floors?.some((f) => f.imageKey === key),
    ) &&
    !listVersions(storage).some((row) => imageKeys(row.state).includes(key))
  )
    storage.removeItem(key);
}

function removeVersions(storage, rows, building) {
  const images = new Set(imageKeys(building));
  for (const row of rows) {
    storage.removeItem(row.key);
    for (const key of imageKeys(row.state)) images.add(key);
  }
  for (const key of images) releaseImage(storage, key);
}

export function clearPlanVersions(storage, id, building) {
  removeVersions(storage, listVersions(storage, id), building);
}

export function removeVersion(storage, id, key) {
  removeVersions(
    storage,
    listVersions(storage, id).filter((row) => row.key === key),
  );
}

function recordVersion(storage, id, before, options) {
  const state = { ...before };
  if (!state.floors && !state.objects) state.objects = legacyObjects(state);
  if (id === 'mine' && state.imageKey === undefined && storage.getItem('kanyu:image')) {
    state.imageKey = 'kanyu:image';
  }
  const written = appendVersion(storage, id, newId(), state, options);
  if (written?.expired.length) removeVersions(storage, written.expired);
  return written?.key;
}

export function saveManualVersion(storage, id, snapshot, name) {
  if (!snapshot || storage.getItem(planKey(id)) !== snapshot)
    throw Error('图纸已更新，请载入最新数据再保存版本。');
  return recordVersion(storage, id, JSON.parse(snapshot), { name: name.trim() });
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
    if (row.state?.floors) {
      row.building = row.state;
      try {
        row.state = floorView(row.building);
      } catch {
        // 单份异常楼层资料不能影响其他图纸，也不允许用空白图将其覆盖。
        row.state = null;
        row.snapshot = undefined;
        row.building = undefined;
        continue;
      }
    }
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

// 比较打开时读取的原文，兼容尚未携带修订号的旧标签和删除操作。
export function saveIfCurrent(storage, id, snapshot, state, onBackupError) {
  const key = planKey(id);
  const previous = snapshot && JSON.parse(snapshot);
  const next = JSON.stringify({ ...state, revision: newId() });
  if (storage.getItem(key) !== snapshot) return null;
  if (previous?.revision && JSON.stringify({ ...state, revision: previous.revision }) === snapshot)
    return snapshot;
  storage.setItem(key, next);
  // 当前方案写入成功且通过旧标签检测后，再尝试保存变更前的版本。
  if (previous) {
    try {
      recordVersion(storage, id, previous, { after: state });
    } catch (error) {
      // 浏览器配额不足时优先保留当前方案，单独告知备份失败。
      onBackupError?.(error);
    }
  }
  return next;
}
