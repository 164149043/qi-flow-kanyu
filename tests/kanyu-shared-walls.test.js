import { freeEnds } from '../src/kanyu/editor/model.js';
import { binding } from '../src/kanyu/editor/constraints.js';
import { expect, it } from 'vitest';
import { createEditor } from '../src/kanyu/editor/editor.js';
import { areaOf } from '../src/kanyu/editor/geometry.js';
import { convertPlan } from '../src/plan/convert.js';
import { sample } from '../src/plan/schema.js';
import { roomRegions } from '../src/plan/rooms.js';

const rooms = () => [
  { type: 'living', x: 50, y: 50, w: 100, h: 100, uid: 'left' },
  { type: 'kitchen', x: 150, y: 50, w: 100, h: 100, uid: 'right' },
];
function setup(objects) {
  const stage = { scale: 1, screenToRotateLayer: (x, y) => ({ x, y }), render() {} };
  const ed = createEditor(
    stage,
    () => {},
    () => 'living',
  );
  ed.objects = objects;
  ed.tool = 'erase';
  const point = (y) => ({ clientX: 100, clientY: y });
  return {
    ed,
    drag: (y, v, x = 100) => {
      stage.onDraw.down(point(y));
      if (v != null) stage.onDraw.move({ ...point(v), clientX: x });
      stage.onDraw.up();
    },
  };
}
const grid = { W: 150, H: 100, cell: 0.2 };
const plan = (ed) => convertPlan({ state: { objects: ed.objects } }, grid);
const faces = (ed) => ed.objects.filter((o) => o.rings);
it('示例转墙保留所有用途、面积及门窗', () => {
  const { ed } = setup(sample());
  const before = plan(ed);
  expect(ed.convertRooms()).toBe(true);
  expect(
    faces(ed)
      .map((o) => o.type)
      .sort(),
  ).toEqual(
    sample()
      .filter((o) => o.w)
      .map((o) => o.type)
      .sort(),
  );
  expect(faces(ed).reduce((a, o) => a + areaOf(o.rings), 0)).toBe(440 * 340);
  expect(plan(ed).openings).toEqual(before.openings);
});
it('共墙只保留一份，沿墙拖动局部打通，撤销恢复原图', () => {
  const { ed, drag } = setup(rooms());
  ed.convertRooms();
  expect(ed.objects.filter((o) => o.type === 'wall')).toHaveLength(7);
  expect(
    faces(ed)
      .map((o) => o.uid)
      .sort(),
  ).toEqual(['left', 'right']);
  const count = () => roomRegions(plan(ed).solid, grid.W, grid.H).length;
  expect(count()).toBe(2);
  drag(25, 75);
  expect(count()).toBe(1);
  expect(faces(ed)).toHaveLength(1);
  expect(faces(ed)[0].type).toBe('unassigned');
  expect(areaOf(faces(ed)[0].rings)).toBe(20000);
  expect(ed.objects.filter((o) => o.x === 100 && o.x2 === 100)).toHaveLength(2);
  ed.undo();
  expect(faces(ed)).toHaveLength(2);
  ed.undo();
  expect(ed.objects).toEqual(rooms());
});
it('点擦整段共墙，保留外框', () => {
  const { ed, drag } = setup(rooms());
  ed.convertRooms();
  drag(30);
  expect(ed.objects.filter((o) => o.type === 'wall')).toHaveLength(6);
  expect(faces(ed)).toHaveLength(1);
});
it('局部拆除不能截断门洞', () => {
  const { ed, drag } = setup([...rooms(), { type: 'door', x: 100, y: 50, angle: 90 }]);
  ed.convertRooms();
  const before = structuredClone(ed.objects);
  drag(10, 80);
  expect(ed.objects).toEqual(before);
});

it('与墙垂直的拖动不拆墙，拖出交点也只影响当前段', () => {
  const { ed, drag } = setup([
    { type: 'wall', x: 100, y: 0, x2: 100, y2: 200 },
    { type: 'wall', x: 0, y: 100, x2: 100, y2: 100 },
  ]);
  const before = structuredClone(ed.objects);
  drag(30, 30, 140);
  expect(ed.objects).toEqual(before);
  drag(30, 160);
  expect(ed.objects.some((o) => o.y === 100 && o.y2 === 200)).toBe(true);
});
it('交点穿过门窗时转换失败且保留图纸', () => {
  const objects = [
    ...rooms(),
    { type: 'wall', x: 0, y: 50, x2: 100, y2: 50 },
    { type: 'door', x: 100, y: 50, angle: 90 },
  ];
  const { ed } = setup(objects);
  expect(ed.convertRooms()).toBe(false);
  expect(ed.objects).toEqual(objects);
});

it('拆墙保留用途，虚线不分隔炁流、不绑定门窗，可撤销', () => {
  const { ed } = setup(rooms());
  ed.convertRooms();
  const wall = ed.objects.find((o) => o.x === 100 && o.x2 === 100);
  ed.selected = wall;
  ed.toggleDivider();
  expect(wall.virtual).toBe(true);
  expect(
    faces(ed)
      .map((o) => o.type)
      .sort(),
  ).toEqual(['kitchen', 'living']);
  expect(roomRegions(plan(ed).solid, grid.W, grid.H)).toHaveLength(1);
  expect(binding(ed.objects, { type: 'door', x: 100, y: 50, angle: 90 })).toBeNull();
  expect(freeEnds(ed.objects)).toHaveLength(0);
  ed.undo();
  expect(roomRegions(plan(ed).solid, grid.W, grid.H)).toHaveLength(2);
});
it('自由墙端检查排除虚线和已连接的 T 形端点', () => {
  const objects = [
    { type: 'wall', x: 0, y: 0, x2: 0, y2: 100 },
    { type: 'wall', x: 0, y: 20, x2: 60, y2: 20 },
    { type: 'wall', virtual: true, x: 60, y: 0, x2: 60, y2: 30 },
  ];
  expect(freeEnds(objects)).toHaveLength(3);
});
