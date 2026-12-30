import { setLength } from '../src/kanyu/editor/constraints.js';
import { wallGap } from '../src/kanyu/editor/wall-gap.js';
import { it, expect } from 'vitest';
import { createEditor } from '../src/kanyu/editor/editor.js';
import { previewSplit } from '../src/kanyu/editor/partitions.js';
import { areaOf } from '../src/kanyu/editor/geometry.js';
import { beginEdit, binding } from '../src/kanyu/editor/constraints.js';
import { convertPlan } from '../src/plan/convert.js';
import { freeEnds } from '../src/plan/schema.js';

const wall = (x, y, x2, y2) => ({ type: 'wall', x, y, x2, y2 });
const rect = (uid, x = 100, y = 100, w = 200, h = 200, type = 'living') => ({ type, uid, x, y, w, h });
const polygon = (points) => points.map(([x, y], i) => wall(x, y, ...points[(i + 1) % points.length]));
const count = (ed) =>
  convertPlan({ state: { objects: ed.objects, unitsPerMeter: 40 } }, { W: 150, H: 100, cell: 0.2 }).source
    .enclosedCount;
function setup(objects) {
  const stage = { scale: 1, screenToRotateLayer: (x, y) => ({ x, y }), render() {} };
  const warnings = [];
  const ed = createEditor(
    stage,
    () => {},
    () => 'living',
    () => 40,
    (m) => warnings.push(m),
  );
  ed.load({ objects, center: { x: 0, y: 0 } });
  const point = (x, y, altKey) => ({ clientX: x, clientY: y, altKey });
  const drag = (x, y, u, v, alt = false) => {
    stage.onDraw.down(point(x, y, alt));
    stage.onDraw.move(point(u, v, alt));
    stage.onDraw.up(point(u, v, alt));
  };
  const faces = () => ed.objects.filter((o) => o.rings);
  return { ed, drag, faces, warnings };
}

it('手画隔墙贯穿矩形才转换，撤销一步还原矩形及开放短墙，堪舆与炁流数量一致', () => {
  const { ed, drag, faces } = setup([rect('a')]);
  ed.tool = 'wall';
  drag(100, 0, 100, 80);
  expect(ed.objects.some((o) => o.w)).toBe(true);
  const partial = structuredClone(ed.objects);
  drag(100, 80, 100, 200);
  expect(faces().map((o) => o.type)).toEqual(['unassigned', 'unassigned']);
  expect(count(ed)).toBe(2);
  expect(ed.objects.some((o) => o.w)).toBe(false);
  ed.undo();
  expect(ed.objects).toEqual(partial);
  ed.redo();
  expect(count(ed)).toBe(2);
});

it('分割预览不写入原图，可指定保留用途一侧，保留相邻房间和独立矩形', () => {
  const room = rect('a', 100, 100, 200, 200, 'master');
  const neighbour = rect('b', 250, 100, 100, 200, 'study');
  const distant = rect('c', 385, 50, 50, 100, 'storage');
  const { ed, faces } = setup([room, neighbour, distant]);
  ed.selected = room;
  const before = structuredClone(ed.objects);
  const options = { axis: 0, offset: 108.4, keep: 1 };
  const plan = previewSplit(ed.objects, room, options);
  expect(plan.error).toBeUndefined();
  expect(plan.converted).toBe(2);
  expect(plan.sides.map((o) => o.type)).toEqual(['unassigned', 'master']);
  expect(ed.objects).toEqual(before);
  expect(ed.splitRoom(options)).toBe(true);
  expect(faces()).toHaveLength(3);
  expect(faces().find((o) => o.type === 'study').uid).toBe('b');
  expect(faces().find((o) => o.type === 'master').uid).toBe('a');
  expect(ed.objects).toContain(distant);
  expect(ed.selected.type).toBe('unassigned');
  expect(areaOf(ed.selected.rings)).toBeCloseTo(21680);
  ed.undo();
  expect(ed.objects).toEqual(before);
});

it('U 形房间可选择上、下两段之一，分割线不跨过凹口', () => {
  const { ed, faces } = setup(
    polygon([
      [0, 0],
      [200, 0],
      [200, 60],
      [60, 60],
      [60, 120],
      [200, 120],
      [200, 200],
      [0, 200],
    ]),
  );
  const room = faces()[0];
  const plan = previewSplit(ed.objects, room, { axis: 0, offset: 140, part: 1 });
  expect(plan.options).toHaveLength(2);
  expect([plan.a.y, plan.b.y]).toEqual([120, 200]);
  expect(plan.sides.map((o) => areaOf(o.rings)).sort((a, b) => a - b)).toEqual([4800, 26800]);
  ed.selected = room;
  expect(ed.splitRoom({ axis: 0, offset: 140, part: 0 })).toBe(true);
  expect(faces()).toHaveLength(2);
  expect(count(ed)).toBe(2);
});

it('实体墙避开门窗与家具，虚拟分区不阻挡炁流', () => {
  const room = rect('a');
  const { ed, faces } = setup([
    room,
    { type: 'door', x: 100, y: 0, span: 32, angle: 0 },
    { type: 'bed', x: 55, y: 100, width: 50, depth: 75, angle: 0 },
  ]);
  ed.selected = room;
  expect(previewSplit(ed.objects, room, { axis: 0, offset: 100 }).error).toMatch(/门窗/);
  expect(previewSplit(ed.objects, room, { axis: 0, offset: 55 }).error).toMatch(/家具/);
  expect(ed.splitRoom({ axis: 0, offset: 2 })).toBe(false);
  expect(ed.history().undo).toBe(false);
  expect(ed.splitRoom({ axis: 0, offset: 100, virtual: true })).toBe(true);
  expect(faces()).toHaveLength(2);
  expect(count(ed)).toBe(1);
});

it('T 形共墙两段整体平移，横向接头和内门跟随，墙角与用途保持', () => {
  const { ed, drag, faces } = setup([
    rect('a', 50, 100, 100, 200),
    rect('b', 150, 50, 100, 100, 'kitchen'),
    rect('c', 150, 150, 100, 100, 'master'),
    { type: 'door', x: 100, y: 150, span: 34, angle: 90 },
  ]);
  expect(ed.convertRooms()).toBe(true);
  const before = structuredClone(ed.objects);
  drag(100, 50, 170, 50);
  const door = ed.objects.find((o) => o.type === 'door');
  expect(door).toMatchObject({ x: 170, y: 150, angle: 90 });
  expect(binding(ed.objects, door)).not.toBeNull();
  expect(ed.objects.filter((o) => o.type === 'wall' && o.x === 170 && o.x2 === 170)).toHaveLength(2);
  expect(freeEnds(ed.objects)).toHaveLength(0);
  expect(
    faces()
      .map((o) => o.uid)
      .sort(),
  ).toEqual(['a', 'b', 'c']);
  ed.undo();
  expect(ed.objects).toEqual(before);
});

it('斜墙上的末端沿墙滑动，移动过程不累积误差，远处同线墙不动', () => {
  const a = wall(0, 0, 200, 100),
    b = wall(60, 30, 60, 180),
    c = wall(60, 200, 60, 260);
  const edit = beginEdit([a, b, c], b);
  edit.wall({ x: 90, y: 30, x2: 90, y2: 180 });
  expect(b.y).toBeCloseTo(45);
  edit.wall({ x: 80, y: 30, x2: 80, y2: 180 });
  expect(b).toEqual(wall(80, 40, 80, 180));
  expect(c).toEqual(wall(60, 200, 60, 260));
  expect(edit.linkedCount).toBe(1);
});

it('拖越相邻墙会回退，Alt 独立拖动只移动选中墙段', () => {
  const { ed, drag, warnings } = setup([wall(0, 0, 0, 80), wall(0, 80, 0, 180), wall(60, 0, 60, 180)]);
  const before = structuredClone(ed.objects);
  drag(0, 40, 70, 40);
  expect(ed.objects).toEqual(before);
  expect(warnings.at(-1)).toMatch(/相邻/);
  expect(ed.history().undo).toBe(false);
  drag(0, 40, 25, 40, true);
  expect(ed.objects[0].x).toBe(25);
  expect(ed.objects[1].x).toBe(0);
});

it('显式补齐直角小缺口，两个墙端相接，原有门的位置不动，整步可撤销', () => {
  const door = { type: 'door', x: 45, y: 0, angle: 0, span: 34 };
  const { ed, faces } = setup([
    wall(0, 0, 96, 0),
    wall(100, 5, 100, 100),
    wall(100, 100, 0, 100),
    wall(0, 100, 0, 0),
    door,
  ]);
  const before = structuredClone(ed.objects);
  ed.selected = ed.objects[0];
  const gap = wallGap(ed.objects, ed.selected, 40);
  expect(gap.total).toBeCloseTo(9);
  expect(gap.patches).toHaveLength(2);
  expect(ed.objects).toEqual(before);
  ed.closeGap();
  expect(faces()).toHaveLength(1);
  expect(door.x).toBe(45);
  expect(freeEnds(ed.objects)).toHaveLength(0);
  ed.undo();
  expect(ed.objects).toEqual(before);
});

it('补齐仅作用于小缺口及实体墙，遇到门洞不提供修补', () => {
  const a = wall(0, 0, 90, 0),
    b = wall(100, -100, 100, 100);
  expect(wallGap([a, b], a, 40).total).toBe(10);
  expect(wallGap([a, b], a, 20)).toBeUndefined();
  expect(wallGap([a, { ...b, virtual: true }], a, 40)).toBeUndefined();
  expect(wallGap([a, b, { type: 'window', x: 100, y: 0, angle: 90, span: 48 }], a, 40)).toBeUndefined();
  const c = wall(100, 0, 150, 0);
  expect(wallGap([a, c], a, null).b).toEqual({ x: 100, y: 0 });
});

it('端点拖到墙边或输入墙长补完隔墙，都能识别分割并一步撤销', () => {
  for (const method of ['drag', 'resize', 'gap']) {
    const { ed, drag, faces } = setup([rect('a'), wall(100, 0, 100, method === 'gap' ? 192 : 150)]);
    const before = structuredClone(ed.objects);
    ed.selected = ed.objects[1];
    if (method === 'drag') drag(100, 150, 100, 198);
    if (method === 'resize') setLength(ed, ed.selected, 200);
    if (method === 'gap') ed.closeGap();
    expect(faces()).toHaveLength(2);
    ed.undo();
    expect(ed.objects).toEqual(before);
  }
});
