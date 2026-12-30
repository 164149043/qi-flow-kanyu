import { expect, it, vi } from 'vitest';
import { createEditor } from '../src/kanyu/editor/editor.js';
import { createOutlineDraft, clearOutlineDrafts } from '../src/kanyu/editor/outline-draft.js';
import { listPlans } from '../src/plan/storage.js';

function memory() {
  const entries = new Map();
  return {
    get length() {
      return entries.size;
    },
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => entries.delete(key),
    key: (i) => [...entries.keys()][i],
  };
}

function editor() {
  let type = 'study',
    units = null;
  const refresh = vi.fn();
  const stage = { render() {} };
  const ed = createEditor(
    stage,
    refresh,
    () => type,
    () => units,
    vi.fn(),
    (n) => (units = n),
  );
  ed.tool = 'outline';
  return { ed, refresh, setType: (t) => (type = t), getType: () => type, scale: () => units };
}

function start(ed) {
  ed.outline.accept({ x: 0, y: 0 });
  ed.drawExact(360, 0, 40);
  ed.drawExact(0, 120);
  ed.drawExact(-120, 0);
  ed.drawExact(0, 120);
  ed.outline.choose(1);
}

it('退出后恢复实测角点、用途与补角方案，恢复本身不会改变正式图纸或校尺', () => {
  const storage = memory();
  storage.setItem('kanyu:plan:home', '{"objects":[]}');
  const first = editor().ed;
  const draft = createOutlineDraft(storage, 'home');
  start(first);
  expect(draft.save(first.outline, 'kitchen', null)).toBe('');
  first.finish();
  const next = createOutlineDraft(storage, 'home', '1F');
  const { ed, setType, getType, refresh, scale } = editor();
  ed.onOutlineChange = vi.fn(() => expect(next.save(ed.outline, getType(), scale())).toBe(''));
  expect(next.restore(next.read(), ed, null, setType)).toBe('');
  expect(ed.onOutlineChange).toHaveBeenCalledTimes(1);
  expect(ed.anchor).toEqual({ x: 240, y: 240 });
  expect(ed.outline.units).toBe(40);
  expect(ed.outline.chosen().label).toBe('直线闭合');
  expect(getType()).toBe('kitchen');
  expect(scale()).toBeNull();
  expect(ed.objects).toEqual([]);
  expect(refresh).not.toHaveBeenCalled();
  expect(listPlans(storage).map((row) => row.id)).toEqual(['demo', 'mine', 'home']);
  expect(storage.getItem('kanyu:plan:home')).toBe('{"objects":[]}');
  expect(ed.outline.close()).toBe(true);
  expect(ed.selected.type).toBe('kitchen');
  expect(scale()).toBe(40);
  expect(next.clear()).toBe('');
  expect(next.read()).toBeNull();
});

it('撤销所有角点时删除自己的草稿，重做可恢复临时比例', () => {
  const storage = memory();
  const { ed } = editor(),
    store = createOutlineDraft(storage, 'demo');
  ed.onOutlineChange = () => expect(store.save(ed.outline, 'living', null)).toBe('');
  start(ed);
  for (let i = 0; i < 4; i++) ed.undo();
  expect(store.read().units).toBeNull();
  ed.undo();
  expect(store.read()).toBeNull();
  ed.redo();
  ed.redo();
  expect(store.read()).toMatchObject({
    units: 40,
    points: [
      { x: 0, y: 0 },
      { x: 360, y: 0 },
    ],
  });
});

it('只读或旧标签不能覆盖、丢弃或重新写入新标签接管的草稿', () => {
  const storage = memory();
  const a = createOutlineDraft(storage, 'demo'),
    b = createOutlineDraft(storage, 'demo');
  const old = editor().ed;
  start(old);
  a.save(old.outline, 'living', null);
  const earlier = b.read();
  const { ed, setType } = editor();
  expect(b.clear()).toBe('');
  expect(b.read()).toEqual(earlier);
  expect(b.restore(earlier, ed, null, setType)).toBe('');
  ed.outline.choose(0);
  expect(b.save(ed.outline, 'study', null)).toBe('');
  const newer = b.read();
  expect(a.save(old.outline, 'living', null)).toBeTruthy();
  expect(a.clear()).toBeTruthy();
  expect(a.clear(earlier)).toBeTruthy();
  expect(a.read()).toEqual(newer);
  expect(b.clear(newer)).toBe('');
  expect(a.save(old.outline, 'living', null)).toBeTruthy();
  expect(a.read()).toBeNull();
});

it('不同工具会话即使在同一标签页内也必须显式接续或丢弃', () => {
  const store = createOutlineDraft(memory(), 'home');
  const { ed } = editor();
  start(ed);
  store.save(ed.outline, 'living', null);
  const snapshot = store.read();
  ed.finish();
  ed.outline.accept({ x: 50, y: 40 });
  expect(store.save(ed.outline, 'kitchen', null)).toBeTruthy();
  expect(store.clear()).toBe('');
  expect(store.read()).toEqual(snapshot);
  expect(store.clear(snapshot)).toBe('');
  expect(store.save(ed.outline, 'kitchen', null)).toBe('');
});

it('户型与楼层隔离，删除整户只删除对应户型所有楼层的草稿', () => {
  const storage = memory();
  const first = createOutlineDraft(storage, 'home:ar', 'a');
  const second = createOutlineDraft(storage, 'home:ar', 'b');
  const other = createOutlineDraft(storage, 'home', 'ar:a');
  const { ed } = editor();
  start(ed);
  first.save(ed.outline, 'living', null);
  second.save(ed.outline, 'study', null);
  other.save(ed.outline, 'kitchen', null);
  expect(first.read().type).toBe('living');
  expect(second.read().type).toBe('study');
  clearOutlineDrafts(storage, 'home:ar');
  expect(first.read()).toBeNull();
  expect(second.read()).toBeNull();
  expect(other.read().type).toBe('kitchen');
});

it('图纸校尺变化或新增的墙体穿过旧轮廓时不部分恢复，不清除原草稿', () => {
  const store = createOutlineDraft(memory(), 'home');
  const first = editor().ed;
  first.outline.accept({ x: 0, y: 0 });
  first.drawExact(120, 0);
  first.drawExact(0, 90);
  store.save(first.outline, 'living', 40);
  const { ed, setType, getType } = editor();
  const snapshot = store.read();
  expect(store.restore(snapshot, ed, 50, setType)).toContain('比例尺');
  ed.objects.push({ type: 'wall', x: 60, y: -40, x2: 60, y2: 50 });
  expect(store.restore(snapshot, ed, 40, setType)).toContain('墙');
  expect(store.read()).toEqual(snapshot);
  expect(ed.anchor).toBeNull();
  expect(getType()).toBe('study');
  expect(ed.history().undo).toBe(false);
});

it('坏数据、重复终点和存储异常都不生成房间', () => {
  const storage = memory(),
    store = createOutlineDraft(storage, 'home');
  const { ed, setType } = editor();
  start(ed);
  store.save(ed.outline, 'living', null);
  const snapshot = store.read();
  ed.finish();
  snapshot.points.push(snapshot.points[0]);
  storage.setItem(store.key, JSON.stringify(snapshot));
  expect(store.restore(store.read(), ed, null, setType)).toBeTruthy();
  expect(ed.objects).toEqual([]);
  expect(ed.outline.points).toHaveLength(0);
  storage.setItem(store.key, '{');
  expect(store.read()).toBeNull();
  ed.outline.accept({ x: 0, y: 0 });
  storage.setItem = () => {
    throw Error('quota');
  };
  expect(store.save(ed.outline, 'study', null)).toContain('无法保存');
  expect(createOutlineDraft(null, 'home').read()).toBeNull();
});
