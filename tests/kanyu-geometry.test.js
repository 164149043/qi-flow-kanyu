import { describe, expect, test } from 'vitest';
import { closedRooms, areaOf, inside, coverage } from '../src/kanyu/editor/geometry.js';
import { syncRooms, evaluatePlan, sample } from '../src/kanyu/editor/model.js';
import { createEditor } from '../src/kanyu/editor/editor.js';
import { judgeRoom } from '../src/kanyu/core/fengshui/geju.js';
import { bazhaiPan } from '../src/kanyu/core/fengshui/bazhai.js';
import { yearFeixingPan } from '../src/kanyu/core/fengshui/feixing-year.js';

const wall = (x, y, x2, y2) => ({ type: 'wall', x, y, x2, y2 });
const square = (r) => [
  [-r, -r],
  [r, -r],
  [r, r],
  [-r, r],
];
const loop = (pts) => pts.map(([x, y], i) => wall(x, y, ...pts[(i + 1) % pts.length]));
const box = () => loop(square(100));
const origin = { x: 0, y: 0 };
describe('墙体围合', () => {
  test('开放墙线不会产生房间，重复、共线、外伸墙线不重复计面积', () => {
    expect(closedRooms(box().slice(1))).toEqual([]);
    const rooms = closedRooms([...box(), ...box(), wall(-20, 100, 120, 100), wall(0, 0, 0, 100)]);
    expect(rooms).toHaveLength(1);
    expect(areaOf(rooms[0].rings)).toBe(40000);
  });
  test('T 接、十字和斜向分割', () => {
    const rooms = closedRooms([
      ...box(),
      wall(-100, 0, 100, 0),
      wall(0, -110, 0, 110),
      wall(-100, -100, 100, 100),
    ]);
    expect(rooms.map((o) => areaOf(o.rings))).toEqual([5000, 5000, 5000, 5000, 10000, 10000]);
  });
  test('凹形房间标签留在区域内', () => {
    const [o] = closedRooms(
      loop([
        [0, 0],
        [200, 0],
        [200, 30],
        [30, 30],
        [30, 200],
        [0, 200],
      ]),
    );
    expect(inside(o.rings, o)).toBe(true);
    expect(inside(o.rings, { x: 80, y: 80 })).toBe(false);
    expect(areaOf(o.rings)).toBe(11100);
  });
  test('嵌套区域不重复占用内圈', () => {
    const rooms = closedRooms([...box(), ...loop(square(50))]);
    expect(rooms.map((o) => areaOf(o.rings))).toEqual([10000, 30000]);
    expect(rooms.every((o) => inside(o.rings, o))).toBe(true);
    expect(coverage(rooms[1].rings, 40).some((p) => p.gong === '中')).toBe(false);
  });
  test('拆分、撤销、重做、清除用途、删除墙体', () => {
    const stage = { scale: 1, screenToRotateLayer: (x, y) => ({ x, y }), render() {} };
    const ed = createEditor(
      stage,
      () => {},
      () => 'master',
    );
    ed.load({ objects: box(), center: origin });
    const regions = () => ed.objects.filter((o) => o.rings);
    regions()[0].type = 'master';
    ed.tool = 'wall';
    stage.onDraw.down({ clientX: 0, clientY: -100 });
    stage.onDraw.move({ clientX: 0, clientY: 100 });
    stage.onDraw.up({});
    expect(regions().map((o) => o.type)).toEqual(['unassigned', 'unassigned']);
    ed.undo();
    expect(regions()[0].type).toBe('master');
    ed.redo();
    expect(regions()).toHaveLength(2);
    ed.selected = regions()[0];
    ed.selected.type = 'master';
    ed.remove();
    expect(regions()[0].type).toBe('unassigned');
    ed.selected = ed.objects[4];
    ed.remove();
    expect(regions()).toHaveLength(1);
    ed.selected = ed.objects[0];
    ed.remove();
    expect(regions()).toHaveLength(0);
  });
  test('独立添墙不改变已确认房间，待定区域不计分', () => {
    const ed = { objects: box() };
    syncRooms(ed);
    ed.objects.at(-1).type = 'kitchen';
    ed.objects.push(wall(200, 0, 300, 0));
    syncRooms(ed);
    expect(evaluatePlan(ed.objects, origin, 0, 1, 40).rooms[0].type).toBe('kitchen');
    ed.objects.push(wall(-100, 0, 100, 0));
    syncRooms(ed);
    expect(evaluatePlan(ed.objects, origin, 0, 1, 40).rooms).toEqual([]);
  });
});
describe('跨宫面积', () => {
  test('中宫圆精确取交，圆外扇区中心对称', () => {
    const parts = coverage([square(100)], 50);
    expect(parts).toHaveLength(9);
    expect(parts[0].share).toBeCloseTo(Math.PI / 16, 10);
    for (const [a, b] of [
      ['坎', '离'],
      ['乾', '巽'],
    ])
      expect(parts.find((p) => p.gong === a).share).toBeCloseTo(parts.find((p) => p.gong === b).share, 10);
    expect(coverage([square(20)], 50)).toMatchObject([{ gong: '中', share: 1 }]);
  });
  test('旋转、缩放、中心移动不改变同样的相对分布', () => {
    const room = { x: 20, y: -130, w: 100, h: 80, type: 'master' };
    const get = (o, c, a, s) => evaluatePlan([o], c, a, s, 40).rooms[0].coverage;
    const initial = get(room, origin, 0, 1);
    const rotated = get({ ...room, x: 90, y: -200, w: 200, h: 160 }, { x: 50, y: 60 }, Math.PI / 2, 2);
    expect(initial[0].gong).toBe('坎');
    expect(rotated[0].gong).toBe('震');
    expect(initial[0].share).toBeCloseTo(rotated[0].share, 10);
  });
  test('主卧按覆盖比例合计，点位沿用单宫判定', () => {
    const room = evaluatePlan(sample(), origin, 0, 1, 102.4).rooms[0];
    const b = bazhaiPan('离'),
      y = yearFeixingPan(2026);
    const j = judgeRoom(room, b, y, 102.4);
    expect(j.parts).toHaveLength(4);
    expect(j.parts.reduce((n, p) => n + p.share, 0)).toBeCloseTo(1, 12);
    expect(j.basePts).toBeCloseTo(-10.3, 1);
    expect(judgeRoom({ ...room, coverage: [] }, b, y, 102.4).basePts).toBe(-12);
  });
});
test('拖动共用端点时保持闭合，保留已指定用途', () => {
  const stage = { scale: 1, screenToRotateLayer: (x, y) => ({ x, y }), render() {} };
  const ed = createEditor(
    stage,
    () => {},
    () => 'master',
  );
  ed.load({ objects: box(), center: origin });
  ed.objects.at(-1).type = 'master';
  ed.selected = ed.objects[0];
  stage.onDraw.down({ clientX: 100, clientY: -100 });
  stage.onDraw.move({ clientX: 130, clientY: -80 });
  stage.onDraw.up({});
  expect(ed.objects[1]).toMatchObject({ x: 130, y: -80 });
  expect(ed.objects.at(-1).type).toBe('master');
  expect(areaOf(ed.objects.at(-1).rings)).toBeCloseTo(41000);
});
test('显示精度与评分精度独立，各宫展示值合计 100%', () => {
  const parts = evaluatePlan(sample(), origin, 0, 1, 102.4).rooms[0].coverage;
  expect(parts.reduce((n, p) => n + p.tenths, 0)).toBe(1000);
  expect(parts[0].share).not.toBe(parts[0].tenths / 1000);
});
