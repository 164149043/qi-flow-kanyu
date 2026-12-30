import { expect, it } from 'vitest';
import { areaOf, closedRooms, inside } from '../src/kanyu/editor/geometry.js';
import { syncRooms } from '../src/kanyu/editor/model.js';
import { convertPlan } from '../src/plan/convert.js';
import { roomRegions } from '../src/plan/rooms.js';

const wall = (x, y, x2, y2) => ({ type: 'wall', x, y, x2, y2 });
const loop = (pts) => pts.map(([x, y], i) => wall(x, y, ...pts[(i + 1) % pts.length]));
const box = (x, y, r, b) =>
  loop([
    [x, y],
    [r, y],
    [r, b],
    [x, b],
  ]);
const rooms = (ed) => ed.objects.filter((o) => o.rings).sort((a, b) => a.x - b.x);

function pair(objects) {
  const ed = { objects };
  syncRooms(ed);
  const [left, right] = rooms(ed);
  Object.assign(left, { type: 'master', uid: 'left' });
  Object.assign(right, { type: 'kitchen', uid: 'right' });
  ed.selected = right;
  return ed;
}

it('共墙大幅移动越过原标注点，左右用途、标识和选中房间保持对应', () => {
  const partition = wall(100, 0, 100, 100);
  const ed = pair([...box(0, 0, 200, 100), partition]);
  for (const x of [180, 20, 100]) {
    partition.x = partition.x2 = x;
    syncRooms(ed);
    expect(rooms(ed)).toMatchObject([
      { type: 'master', uid: 'left' },
      { type: 'kitchen', uid: 'right' },
    ]);
    expect(ed.selected).toBe(rooms(ed)[1]);
    expect(rooms(ed).map((o) => areaOf(o.rings))).toEqual([x * 100, (200 - x) * 100]);
  }
});

it('凹形户型移动隔墙后，面积排序互换也不会把主卧用途分给厨房', () => {
  const outer = loop([
    [0, 0],
    [240, 0],
    [240, 80],
    [160, 80],
    [160, 180],
    [0, 180],
  ]);
  const partition = wall(25, 0, 25, 180);
  const ed = pair([...outer, partition]);
  partition.x = partition.x2 = 140;
  syncRooms(ed);
  const [left, right] = rooms(ed);
  expect(left).toMatchObject({ uid: 'left', type: 'master' });
  expect(right).toMatchObject({ uid: 'right', type: 'kitchen' });
  expect(inside(right.rings, right)).toBe(true);
  expect(areaOf(right.rings)).toBe(10000);
});

it('分割和重新合并只清除受影响房间的用途，贴边的相邻房间保持原标识', () => {
  const ed = pair([...box(0, 0, 200, 100), wall(100, 0, 100, 100)]);
  const partition = wall(0, 40, 100, 40);
  ed.objects.push(partition);
  syncRooms(ed);
  const [a, b, c] = rooms(ed);
  expect([a.type, b.type]).toEqual(['unassigned', 'unassigned']);
  expect(c).toMatchObject({ type: 'kitchen', uid: 'right' });
  a.type = 'master';
  b.type = 'living';
  ed.objects = ed.objects.filter((o) => o !== partition);
  syncRooms(ed);
  expect(rooms(ed)).toMatchObject([{ type: 'unassigned' }, { type: 'kitchen', uid: 'right' }]);
  expect(ed.selected).toBe(rooms(ed)[1]);
});

it('区域数量相同但纵向改横向、关系交叉时不猜测房间用途', () => {
  const partition = wall(100, 0, 100, 100);
  const ed = pair([...box(0, 0, 200, 100), partition]);
  Object.assign(partition, wall(0, 50, 200, 50));
  syncRooms(ed);
  expect(rooms(ed).every((o) => o.type === 'unassigned' && !o.uid)).toBe(true);
  expect(ed.selected).toBeNull();
});

it('未封闭的折线隔墙不计入轮廓，也不改变房间的标注点', () => {
  const outer = box(0, 0, 200, 100);
  const [room] = closedRooms([...outer, wall(80, 0, 80, 60), wall(80, 60, 150, 60)]);
  expect(room).toMatchObject({ x: 100, y: 50 });
  expect(room.rings[0]).toHaveLength(4);
  expect(areaOf(room.rings)).toBe(20000);
});

it('内院单侧接墙不重复计面积，第二条连接墙才分割外围空间', () => {
  const walls = [...box(0, 0, 200, 200), ...box(50, 50, 150, 150), wall(0, 100, 50, 100)];
  const [inner, outer] = closedRooms(walls);
  expect(outer.rings).toHaveLength(2);
  expect(inside(outer.rings, inner)).toBe(false);
  expect(areaOf(outer.rings)).toBe(30000);
  expect(closedRooms([...walls, wall(200, 100, 150, 100)]).map((o) => areaOf(o.rings))).toEqual([
    10000, 15000, 15000,
  ]);
});

it('炁流中标注点落在独立隔墙上仍保留名称，落在共墙上不跨房间指派', () => {
  const outer = box(0, 0, 200, 100);
  const partition = wall(100, 0, 100, 80);
  const state = { objects: [...outer, partition] };
  syncRooms(state);
  rooms(state)[0].type = 'master';
  const grid = { W: 150, H: 100, cell: 0.2 };
  const { source, solid } = convertPlan({ state }, grid);
  expect(roomRegions(solid, grid.W, grid.H, source.rooms).map((r) => r.name)).toEqual(['主卧']);
  partition.y2 = 100;
  const divided = convertPlan({ state }, grid);
  expect(roomRegions(divided.solid, grid.W, grid.H, source.rooms).map((r) => r.name)).toEqual([
    '区域 1',
    '区域 2',
  ]);
});
