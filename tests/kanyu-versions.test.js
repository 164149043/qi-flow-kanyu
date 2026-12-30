import { it, expect, vi } from 'vitest';
import {
  planKey,
  saveIfCurrent,
  saveManualVersion,
  removeVersion,
  clearPlanVersions,
  releaseImage,
} from '../src/plan/storage.js';
import { listVersions, autoLimit, manualLimit } from '../src/plan/versions.js';
import { asBuilding, floorView, updateFloor } from '../src/plan/floors.js';

class Store {
  data = new Map();
  get length() {
    return this.data.size;
  }
  key(i) {
    return [...this.data.keys()][i];
  }
  getItem(k) {
    return this.data.get(k) ?? null;
  }
  setItem(k, v) {
    if (this.full && k.startsWith('kanyu:version:')) throw Error('quota');
    this.data.set(k, v);
  }
  removeItem(k) {
    this.data.delete(k);
  }
}
const house = (x) => ({
  objects: [{ type: 'wall', uid: 'a', x, y: 0, x2: 100, y2: 0 }],
  rooms: [{ name: '分析' }],
});

it('拒绝旧标签保存与手动存档，不产生可误导用户的版本', () => {
  const s = new Store();
  const first = JSON.stringify(house(0));
  s.setItem(planKey('a'), first);
  const second = saveIfCurrent(s, 'a', first, house(1));
  expect(saveIfCurrent(s, 'a', first, house(3))).toBeNull();
  expect(() => saveManualVersion(s, 'a', first, '旧版')).toThrow(/已更新/);
  expect(s.getItem(planKey('a'))).toBe(second);
  expect(listVersions(s, 'a')).toHaveLength(1);
  expect(listVersions(s, 'a')[0].state).toEqual({ objects: house(0).objects });
  s.removeItem(planKey('a'));
  expect(saveIfCurrent(s, 'a', second, house(4))).toBeNull();
});

it('显示设置不写历史，普通连续编辑限频，删除和校尺保留变更前的版本', () => {
  const s = new Store();
  const original = { ...house(0), imageKey: 'kanyu:img:plan' };
  let saved = saveIfCurrent(s, 'a', null, original);
  const change = (data) => {
    saved = saveIfCurrent(s, 'a', saved, { ...original, ...data });
  };
  change({
    alpha: 0.3,
    mode: 'edit',
    unitsPerMeter: null,
    center: { x: 0, y: 0 },
    tracing: { visible: false, opacity: 0.1, x: 0, y: 0, scale: 1 },
  });
  expect(listVersions(s, 'a')).toHaveLength(0);
  change(house(1));
  change(house(2));
  expect(listVersions(s, 'a')).toHaveLength(1);
  change({ ...house(3), unitsPerMeter: 42 });
  change({ objects: [], unitsPerMeter: 42 });
  expect(listVersions(s, 'a').map((v) => v.state.objects[0].x)).toEqual([3, 2, 0]);
});

it('同毫秒连续保存仍按顺序淘汰自动版本，手动版满时不覆盖', () => {
  const s = new Store();
  const now = vi.spyOn(Date, 'now').mockReturnValue(10000);
  try {
    let saved = saveIfCurrent(s, 'a', null, house(0));
    const first = saveManualVersion(s, 'a', saved, ' 初稿 ');
    for (let i = 1; i <= autoLimit + 3; i++)
      saved = saveIfCurrent(s, 'a', saved, { ...house(i), unitsPerMeter: 40 + i });
    const rows = listVersions(s, 'a');
    expect(rows.filter((r) => r.auto).map((r) => r.state.objects[0].x)).toEqual(
      Array.from({ length: autoLimit }, (_, i) => autoLimit + 2 - i),
    );
    expect(rows.at(-1)).toMatchObject({ key: first, label: '初稿', auto: false });
    expect(rows.at(-1).state).not.toHaveProperty('revision');
    for (let i = 1; i < manualLimit; i++) saveManualVersion(s, 'a', saved, '');
    expect(() => saveManualVersion(s, 'a', saved, '多余')).toThrow(/已满/);
    removeVersion(s, 'b', first);
    expect(s.getItem(first)).toBeTruthy();
    removeVersion(s, 'a', first);
    expect(saveManualVersion(s, 'a', saved, '补存')).toBeTruthy();
  } finally {
    now.mockRestore();
  }
});

it('历史配额不足时仍能更新图纸，手动保存明确失败，损坏条目可跳过', () => {
  const s = new Store();
  const first = saveIfCurrent(s, 'a', null, house(1));
  s.setItem('kanyu:version:a:broken', '{');
  s.full = true;
  const backupFailed = vi.fn();
  const next = saveIfCurrent(s, 'a', first, house(2), backupFailed);
  expect(backupFailed).toHaveBeenCalledOnce();
  expect(JSON.parse(s.getItem(planKey('a'))).objects).toEqual(house(2).objects);
  expect(() => saveManualVersion(s, 'a', next, '手动')).toThrow(/quota/);
  expect(listVersions(s, 'a')).toEqual([]);
});

it('移除底图后历史仍引用图片，恢复副本与原方案分别管理图片寿命', () => {
  const s = new Store();
  const image = 'kanyu:img:q';
  s.setItem(image, 'data');
  const original = saveIfCurrent(s, 'a', null, { ...house(0), imageKey: image, tracing: { x: 23 } });
  saveIfCurrent(s, 'a', original, { ...house(0), imageKey: null });
  releaseImage(s, image);
  expect(s.getItem(image)).toBe('data');
  const row = listVersions(s, 'a')[0];
  expect(row.state.tracing.x).toBe(23);
  saveIfCurrent(s, 'copy', null, row.state);
  clearPlanVersions(s, 'a');
  expect(listVersions(s, 'a')).toEqual([]);
  expect(s.getItem(image)).toBe('data');
  s.removeItem(planKey('copy'));
  releaseImage(s, image);
  expect(s.getItem(image)).toBeNull();
});

it('各层分别保存描图设置，并保留历史内其他层的图片', () => {
  const s = new Store();
  const image = 'kanyu:img:floor2';
  s.setItem(image, 'floor2');
  const source = asBuilding({ ...house(0), tracing: { x: 1 } });
  source.floors.push({ id: '2F', ...house(1), imageKey: image, tracing: { x: 2 } });
  const next = updateFloor(source, { ...floorView(source), tracing: { x: 3 } });
  expect(floorView(next).tracing.x).toBe(3);
  expect(floorView(next, '2F').tracing.x).toBe(2);
  const saved = saveIfCurrent(s, 'a', null, next);
  saveIfCurrent(s, 'a', saved, { ...next, floors: next.floors.slice(0, 1) });
  releaseImage(s, image);
  expect(s.getItem(image)).toBe('floor2');
  const row = listVersions(s, 'a')[0];
  expect(row.state.floors).toHaveLength(2);
  expect(row.state.floors[1].rooms).toBeUndefined();
  removeVersion(s, 'a', row.key);
  expect(s.getItem(image)).toBeNull();
});

it('旧版我的户型保留底图及手绘线段，不将历史写回原始图纸', () => {
  const s = new Store();
  const legacy = JSON.stringify({ sketch: [{ x1: 3, y1: 5, x2: 80, y2: 5, w: 2 }] });
  s.setItem('kanyu:image', 'data');
  s.setItem(planKey('mine'), legacy);
  saveManualVersion(s, 'mine', legacy, '原版');
  expect(listVersions(s, 'mine')[0].state).toMatchObject({
    imageKey: 'kanyu:image',
    objects: [{ type: 'wall', x: 3, thickness: 4 }],
  });
  expect(s.getItem(planKey('mine'))).toBe(legacy);
});
