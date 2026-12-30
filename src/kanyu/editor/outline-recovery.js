import { createOutlineDraft, clearOutlineDrafts } from './outline-draft.js';
import { ROOM_TYPES } from '../core/fengshui/geju.js';

export function installOutlineRecovery(ed, getUnits, start, stop, warn) {
  const by = (id) => document.getElementById(id);
  const type = by('type'),
    bar = by('outlineRecovery'),
    resume = by('resumeOutline');
  let drafts,
    snapshot,
    storage,
    lastError = '';
  try {
    storage = window.localStorage;
  } catch {
    storage = null;
  }
  function sync() {
    snapshot = drafts?.read();
    bar.hidden = !snapshot || ed.tool === 'outline';
    if (!bar.hidden)
      resume.textContent = '恢复' + ROOM_TYPES[snapshot.type].name + ' · ' + snapshot.points.length + ' 个角';
  }
  function save() {
    const issue = drafts.save(ed.outline, type.value, getUnits());
    lastError = issue;
    by('outlineStatus').textContent = issue ? '草稿未保存' : '草稿已暂存 · 待闭合';
    if (issue) warn(issue);
  }
  function clear() {
    const issue = drafts.clear();
    sync();
    if (issue) warn(issue);
  }
  function open() {
    if (ed.busy() || ed.tool === 'outline') return;
    const saved = snapshot;
    start();
    if (!saved) return;
    const issue = drafts.restore(saved, ed, getUnits(), (value) => {
      type.value = value;
    });
    if (issue) {
      stop();
      warn(issue);
    }
  }
  resume.onclick = open;
  by('discardOutline').onclick = () => {
    if (!snapshot || !confirm('丢弃这份未闭合的轮廓草稿？已保存的房间不会改变。')) return;
    const issue = drafts.clear(snapshot);
    sync();
    if (issue) warn(issue);
  };
  window.addEventListener('storage', (e) => {
    if (!drafts || (e.key !== drafts.key && e.key !== null)) return;
    if (ed.outline.points.length) {
      lastError = '其他页面已更新草稿，本页不会覆盖它';
      by('outlineStatus').textContent = '草稿已在其他页面更新';
      warn(lastError);
    }
    sync();
  });
  return {
    sync,
    open,
    save,
    clear,
    error: () => lastError,
    attach(id, building) {
      drafts = createOutlineDraft(storage, id, building?.activeFloorId ?? building?.floors?.[0]?.id);
      lastError = '';
      sync();
    },
    remove(id) {
      if (storage) clearOutlineDrafts(storage, id);
    },
  };
}
