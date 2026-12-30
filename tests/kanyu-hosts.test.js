import { expect, it } from 'vitest';
import { beginEdit, binding, openingConflict } from '../src/kanyu/editor/constraints.js';

const wall = (x, y, x2, y2) => ({ type: 'wall', x, y, x2, y2 });
const door = (x, y, angle = 0) => ({ type: 'door', x, y, angle, span: 34 });

it('墙体缩短时保留门窗宽度，返回重叠的原对象，拉回后冲突解除', () => {
  const host = wall(0, 0, 100, 0);
  const entry = { ...door(25, 0), type: 'entry' };
  const win = { ...door(75, 0, 180), type: 'window' };
  const objects = [host, entry, win];
  const edit = beginEdit(objects, host);
  edit.wall({ x2: 50 });
  const conflicts = openingConflict(objects);
  expect(conflicts.size).toBe(2);
  expect(conflicts.has(entry)).toBe(true);
  expect(conflicts.has(win)).toBe(true);
  edit.wall({ x2: 20 });
  expect([entry.span, win.span]).toEqual([34, 34]);
  edit.wall({ x2: 100 });
  expect(openingConflict(objects).size).toBe(0);
  expect([entry.x, win.x]).toEqual([25, 75]);
});

it('缩短矩形房间墙边不会偷偷覆写旧图门宽，恰好能放下时不报冲突', () => {
  const room = { type: 'living', x: 50, y: 50, w: 100, h: 100 };
  const item = { type: 'door', x: 0, y: 50, angle: 90 };
  const objects = [room, item];
  const edit = beginEdit(objects, room);
  edit.resize(2, 20);
  expect(openingConflict(objects).has(item)).toBe(true);
  expect(item).not.toHaveProperty('span');
  edit.resize(2, 34);
  expect(openingConflict(objects).size).toBe(0);
});

it('共线多条边只需其中一条能容纳完整门洞，边缘相接的门不重叠', () => {
  const short = wall(0, 0, 25, 0);
  const full = wall(0, 0, 100, 0);
  const first = door(17, 0);
  const objects = [short, full, first, door(51, 0)];
  expect(binding(objects, first).o).toBe(full);
  expect(openingConflict(objects).size).toBe(0);
  first.x = 16;
  expect(openingConflict(objects).has(first)).toBe(true);
});

it('不统计主动解绑、仅贴分区线、中心在墙外的开口', () => {
  const host = wall(0, 0, 100, 0);
  const virtual = { ...wall(100, 0, 130, 0), virtual: true };
  const objects = [host, virtual, door(83, 0), door(101, 0), { ...door(80, 0), detached: true }];
  expect(openingConflict(objects).size).toBe(0);
  expect(openingConflict(objects.filter((o) => o !== virtual)).size).toBe(0);
});

it('拖动分区线只带动虚线，实体墙移动仍可带动相连分区', () => {
  const host = wall(0, 0, 100, 0);
  const item = door(50, 0);
  const virtual = { ...wall(0, 0, 0, 100), virtual: true };
  const other = { ...wall(0, 50, 50, 50), virtual: true };
  const objects = [host, item, virtual, other];
  beginEdit(objects, virtual).wall({ x: 20, x2: 20 });
  expect(host).toEqual(wall(0, 0, 100, 0));
  expect(item).toEqual(door(50, 0));
  expect(other.x).toBe(20);
  beginEdit(objects, host).wall({ y: 10, y2: 10 });
  expect(virtual.y).toBe(10);
  expect(item.y).toBe(10);
});
