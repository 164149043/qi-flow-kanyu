import { it, expect } from 'vitest';
import { availablePlans, saveIfCurrent, planKey } from '../src/plan/storage.js';
import { asBuilding, floorView, updateFloor } from '../src/plan/floors.js';
import { convertPlan } from '../src/plan/convert.js';
import { sample } from '../src/plan/schema.js';

function store(initial) {
  const data = new Map([[planKey('demo'), JSON.stringify(initial)]]);
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
}
it('旧标签调整透明度不能覆盖新标签添加的家具', () => {
  const db = store({ version: 4, objects: sample() });
  const [a] = availablePlans(db),
    [b] = availablePlans(db);
  b.state.objects.push({ type: 'bed', x: 0, y: 0 });
  const next = saveIfCurrent(db, b.id, b.snapshot, b.state);
  expect(next).toBeTruthy();
  expect(saveIfCurrent(db, a.id, a.snapshot, { ...a.state, alpha: 0.3 })).toBeNull();
  expect(availablePlans(db)[0].state.objects).toEqual(b.state.objects);
  expect(saveIfCurrent(db, b.id, next, b.state)).toBeTruthy();
});
it('已删除的图纸不会被旧页面复活', () => {
  const db = store({ objects: sample() });
  const [a] = availablePlans(db);
  db.removeItem(planKey(a.id));
  expect(saveIfCurrent(db, a.id, a.snapshot, a.state)).toBeNull();
  expect(db.getItem(planKey(a.id))).toBeNull();
});
it('单层升级可选，修改活动层不影响其余楼层或层间连接', () => {
  const original = { version: 4, objects: sample(), center: { x: 0, y: 0 }, unitsPerMeter: 40 };
  const building = asBuilding(original);
  building.floors.push({ id: '2F', objects: [], imageKey: 'up' });
  building.connections.push({ from: '1F', to: '2F' });
  const row = availablePlans(store(building))[0];
  const grid = { W: 150, H: 100, cell: 0.2 };
  expect(convertPlan(row, grid).solid).toEqual(convertPlan({ state: original }, grid).solid);
  const changed = updateFloor(row.building, { ...row.state, objects: [] });
  expect(changed.floors[1]).toEqual(building.floors[1]);
  expect(changed.connections).toEqual(building.connections);
  expect(floorView(changed).objects).toHaveLength(0);
  expect(original.version).toBe(4);
});
