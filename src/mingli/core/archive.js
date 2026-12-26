import { parseHash } from './share.js';

const KEY = 'mingli.archive.v1';
export const HISTORY_LIMIT = 30;

function validate(entry) {
  if (!entry || typeof entry.name !== 'string' || !Number.isFinite(entry.time) ||
      typeof entry.hash !== 'string' || !parseHash(entry.hash)) {
    throw new Error('档案格式异常，已保留原数据');
  }
}

export function readArchive(storage) {
  const raw = storage.getItem(KEY);
  if (raw === null) return { enabled:false, saved:[], recent:[] };
  const data = JSON.parse(raw);
  if (typeof data.enabled !== 'boolean' || !Array.isArray(data.saved) || !Array.isArray(data.recent)) {
    throw new Error('无法读取档案');
  }
  data.saved.forEach(validate);
  data.recent.forEach(validate);
  return data;
}

// 每次写入前重新读取，以免旧窗口覆盖其他窗口刚保存的档案。
export function updateArchive(storage, action, {hash, name, enabled} = {}) {
  const data = readArchive(storage);
  switch (action) {
    case 'enable':
      data.enabled = !!enabled;
      break;
    case 'clear':
      data.recent = [];
      break;
    case 'save':
    case 'record': {
      const saved = action === 'save';
      if (!saved && !data.enabled) return data;
      const entry = {hash, name:saved ? name.trim().slice(0,40) : '', time:Date.now()};
      validate(entry);
      if (saved && !entry.name) throw new Error('请输入档案名称');
      const list = saved ? 'saved' : 'recent';
      data[list] = [entry, ...data[list].filter(e=>e.hash!==hash)];
      if (!saved) data.recent = data.recent.slice(0,HISTORY_LIMIT);
      break;
    }
    case 'remove':
      data.saved = data.saved.filter(e=>e.hash!==hash);
      break;
    case 'forget':
      data.recent = data.recent.filter(e=>e.hash!==hash);
      break;
    default: throw new Error('未知档案操作');
  }
  storage.setItem(KEY,JSON.stringify(data));
  return data;
}
