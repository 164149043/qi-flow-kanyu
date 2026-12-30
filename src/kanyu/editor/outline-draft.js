import { newId } from '../../plan/storage.js';
import { ROOM_TYPES } from '../core/fengshui/geju.js';

const prefix = (id) => 'kanyu:outline:' + encodeURIComponent(id) + ':';
const changed = '轮廓草稿已在其他页面更新，请重新查看';
const unavailable = '本机无法保存轮廓草稿';
const validScale = (n) => n === null || (Number.isFinite(n) && n > 0);

function decode(raw) {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    if (
      !data?.revision ||
      !Array.isArray(data.points) ||
      !data.points.length ||
      !Object.hasOwn(ROOM_TYPES, data.type) ||
      !validScale(data.scale) ||
      !validScale(data.units) ||
      (data.units && data.scale) ||
      !data.points.every(
        (p) =>
          Number.isFinite(p?.x) && Number.isFinite(p.y) && (p.units === undefined || p.units === data.units),
      ) ||
      (data.points.find((p) => p.units)?.units ?? null) !== data.units
    )
      return null;
    return data;
  } catch {
    return null;
  }
}

// 只存轮廓与比例，不复制户型、底图、房间和撤销记录。读取不代表接管编辑权。
export function createOutlineDraft(storage, id, floor = '1F') {
  const key = prefix(id) + encodeURIComponent(floor);
  let expected = null,
    owner = null;
  function read() {
    try {
      return decode(storage.getItem(key));
    } catch {
      return null;
    }
  }
  function clear(snapshot) {
    const target = snapshot ? JSON.stringify(snapshot) : expected;
    if (!target) return '';
    try {
      if (storage.getItem(key) !== target) return changed;
      storage.removeItem(key);
      expected = owner = null;
      return '';
    } catch {
      return '未能删除本机轮廓草稿';
    }
  }
  function save(draft, type, scale = null) {
    if (owner !== draft.session) expected = owner = null;
    if (!draft.points.length) return clear();
    try {
      const current = storage.getItem(key);
      if (current !== expected && (expected !== null || decode(current))) return changed;
      const raw = JSON.stringify({
        revision: newId(),
        type,
        scale,
        units: draft.units,
        points: draft.points,
        choice: draft.chosen()?.label,
      });
      storage.setItem(key, raw);
      expected = raw;
      owner = draft.session;
      return '';
    } catch {
      return unavailable;
    }
  }
  function restore(snapshot, ed, scale, setType) {
    const raw = JSON.stringify(snapshot);
    const saved = decode(raw);
    if (!saved) return '轮廓草稿数据不完整';
    try {
      if (storage.getItem(key) !== raw) return changed;
    } catch {
      return '未能读取本机轮廓草稿';
    }
    // 首次按米绘图可暂定比例。此后若图纸已有其他内容，不能用旧草稿悄悄改变整图的比例。
    if (saved.scale !== (scale ?? null) || (saved.units && ed.objects.length))
      return '图纸或比例尺已变化，请核对后重新绘制';
    return ed.outline.restore(saved, () => {
      expected = raw;
      owner = ed.outline.session;
      setType(saved.type);
    });
  }
  return { key, read, clear, save, restore };
}

export function clearOutlineDrafts(storage, id) {
  if (!storage) return;
  const start = prefix(id);
  for (let i = storage.length - 1; i >= 0; i--) {
    const key = storage.key(i);
    if (key?.startsWith(start)) storage.removeItem(key);
  }
}
