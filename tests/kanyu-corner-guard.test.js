import { expect, it } from 'vitest';
import { cornerGuard } from '../src/kanyu/editor/corner-guard.js';
import { beginEdit, binding } from '../src/kanyu/editor/constraints.js';
import { syncRooms } from '../src/kanyu/editor/model.js';
import { makeItem } from '../src/plan/schema.js';

const line = (x, y, x2, y2) => ({ type: 'wall', x, y, x2, y2 });
const straight = () => [line(0, 0, 100, 0), line(100, 0, 200, 0)];
const shared = () => [
  ...straight(),
  line(200, 0, 200, 100),
  line(200, 100, 0, 100),
  line(0, 100, 0, 0),
  line(0, 0, 0, -100),
  line(0, -100, 200, -100),
  line(200, -100, 200, 0),
];

function setup(objects, first = false) {
  const ed = { objects };
  syncRooms(ed);
  const rooms = ed.objects.filter((o) => o.rings);
  rooms.forEach((o, i) => Object.assign(o, { uid: 'r' + i, type: i ? 'living' : 'study' }));
  const guard = cornerGuard(ed.objects, objects[0], first);
  const edit = beginEdit(ed.objects, objects[0]);
  const move = (x, y) => {
    edit.wall(first ? { x, y } : { x2: x, y2: y });
    ed.objects = [...objects, ...rooms];
    syncRooms(ed);
    return guard(ed.objects);
  };
  return { ed, move };
}

it('共墙变为折角时两段和内门随动，保留原用途和房间身份', () => {
  const door = { type: 'door', x: 140, y: 0, angle: 0, span: 40 };
  const { ed, move } = setup([...shared(), door]);
  expect(move(100, 30)).toBe('');
  expect(ed.objects[1]).toMatchObject({ x: 100, y: 30 });
  expect(door.y).toBeCloseTo(18);
  expect(binding(ed.objects, door)?.o).toBe(ed.objects[1]);
  expect(ed.objects).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ uid: 'r0', type: 'study' }),
      expect.objectContaining({ uid: 'r1', type: 'living' }),
    ]),
  );
});

it('端点压到邻段末端、越过末端折返都被拦截，回到有效位置立即解除', () => {
  const { move } = setup(straight());
  expect(move(200, 0)).toContain('太短');
  expect(move(197, 0)).toContain('太短');
  expect(move(230, 0)).toContain('重叠');
  expect(move(196, 0)).toBe('');
  expect(move(150, 25)).toBe('');
});

it('非共线折角反向绘制时也检查邻墙，允许重新拉直', () => {
  const { move } = setup([line(100, 30, 0, 0), line(200, 0, 100, 30)], true);
  expect(move(200, 0)).toContain('太短');
  expect(move(100, 0)).toBe('');
  expect(move(80, -40)).toBe('');
});

it('碰到或穿过对侧墙会改变原房间，拖回后仍能正常修改', () => {
  const { move } = setup(shared());
  expect(move(100, 100)).toContain('房间');
  expect(move(100, 130)).toContain('房间');
  expect(move(100, 20)).toBe('');
});

it('保护邻段中部的丁字接头，同时允许所选段上的接头正常随动', () => {
  const { move } = setup([...shared(), line(150, 0, 150, 100)]);
  expect(move(100, 25)).toContain('接点');
  expect(move(100, -25)).toContain('接点');
  expect(move(80, 0)).toBe('');
  const tee = line(50, 0, 50, 100);
  expect(setup([...shared(), tee]).move(100, 20)).toBe('');
  expect(tee.y).toBeCloseTo(10);
});

it('拖折角造成任一墙段穿过家具时提示，原有其他墙段的问题不阻止修改', () => {
  const { move } = setup([...shared(), makeItem('desk', 160, 34), makeItem('desk', 0, -70)]);
  expect(move(100, 50)).toContain('家具');
  expect(move(100, 10)).toBe('');
});

it('开放墙端、丁字中点、多路接点和虚拟分区仍使用原来的绘图规则', () => {
  const a = line(0, 0, 100, 0);
  const b = line(100, 0, 200, 0);
  expect(cornerGuard([a, b], a, true)).toBeNull();
  expect(cornerGuard([a, line(100, -50, 100, 50)], a, false)).toBeNull();
  expect(cornerGuard([a, b, line(100, 0, 100, 100)], a, false)).toBeNull();
  expect(cornerGuard([a, { ...b, virtual: true }], a, false)).toBeNull();
});
