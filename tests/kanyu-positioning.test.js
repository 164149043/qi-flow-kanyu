import { expect, it, vi } from 'vitest';
import { createEditor } from '../src/kanyu/editor/editor.js';
import { layoutDimensions } from '../src/kanyu/editor/dimensions.js';
import { makeItem } from '../src/plan/schema.js';
import { locationInfo, positionLines } from '../src/kanyu/editor/positioning.js';

const wall = (x, y, x2, y2) => ({ type: 'wall', x, y, x2, y2 });
const nudge = (key = 'ArrowRight', fast = false, repeat = false) => ({ kind: 'nudge', key, fast, repeat });
const clearance = (value, side = '左侧') => ({ kind: 'clearance', side, value });
const event = (clientX, clientY, altKey = false) => ({ clientX, clientY, altKey });
function setup(objects, units = 40, rotation = 0) {
  const stage = { scale: 1, rotation, screenToRotateLayer: (x, y) => ({ x, y }), render: vi.fn() };
  const warn = vi.fn();
  const ed = createEditor(
    stage,
    vi.fn(),
    () => 'living',
    () => units,
    warn,
  );
  ed.objects = objects;
  ed.selected = objects[0];
  return { ed, draw: stage.onDraw, warn };
}

it('校准后按厘米移动，按住同一方向键一次撤销，重做仍选中原对象', () => {
  const { ed } = setup([makeItem('desk', 0, 0)]);
  ed.moveSelected(nudge());
  ed.moveSelected(nudge('ArrowRight', false, true));
  ed.moveSelected(nudge('ArrowRight', false, true));
  expect(ed.selected.x).toBeCloseTo(1.2);
  ed.undo();
  expect(ed.selected.x).toBe(0);
  expect(ed.history()).toEqual({ undo: false, redo: true });
  ed.redo();
  expect(ed.selected).toBe(ed.objects[0]);
  expect(ed.selected.x).toBeCloseTo(1.2);
  ed.moveSelected(nudge('ArrowRight', true));
  expect(ed.selected.x).toBeCloseTo(5.2);
  ed.undo();
  expect(ed.selected.x).toBeCloseTo(1.2);
});

it('未校准时用图纸单位，旋转后仍沿屏幕方向微调', () => {
  const { ed } = setup([makeItem('bed', 0, 0)], null, Math.PI / 2);
  ed.moveSelected(nudge('ArrowUp'));
  ed.moveSelected(nudge('ArrowRight', true));
  expect(ed.selected).toMatchObject({ x: -1, y: -10 });
});

it('墙间净距扣除双方各半墙厚，平移隔断保持接点、房间和内门', () => {
  const selected = { ...wall(100, 0, 100, 200), thickness: 6 };
  const door = { type: 'door', angle: 90, x: 100, y: 70, span: 40 };
  const { ed } = setup([
    selected,
    { ...wall(0, 200, 0, 0), thickness: 10 },
    wall(0, 0, 240, 0),
    wall(240, 0, 240, 200),
    wall(240, 200, 0, 200),
    door,
  ]);
  expect(ed.moveSelected(clearance(112))).toBe(true);
  expect(ed.selected).toMatchObject({ x: 120, x2: 120 });
  expect(door).toMatchObject({ x: 120, y: 70 });
  expect(ed.objects.filter((o) => o.rings)).toHaveLength(2);
  const [left, right] = locationInfo(ed.objects, ed.selected).gaps;
  expect(left.clearance).toBeCloseTo(112);
  expect(right.clearance).toBeCloseTo(114.5);
  ed.undo();
  expect(ed.selected.x).toBe(100);
  expect(ed.objects.find((o) => o.type === 'door').x).toBe(100);
});

it('越过对侧墙或沿着墙身微调时不改图，不丢失选择和重做记录', () => {
  const { ed, warn } = setup([wall(100, 0, 100, 200), wall(0, 0, 0, 200), wall(200, 0, 200, 200)]);
  ed.moveSelected(nudge());
  ed.undo();
  const before = structuredClone(ed.objects);
  // 目标中线还未越过邻墙，但两面墙的厚度已重合。
  expect(ed.moveSelected(clearance(193))).toBe(false);
  expect(ed.moveSelected(clearance(250))).toBe(false);
  expect(ed.moveSelected(nudge('ArrowDown'))).toBe(false);
  expect(ed.moveSelected(clearance(NaN))).toBe(false);
  expect(warn).toHaveBeenCalledTimes(4);
  expect(ed.objects).toEqual(before);
  expect(ed.selected).toBe(ed.objects[0]);
  expect(ed.history()).toEqual({ undo: false, redo: true });
  ed.redo();
  expect(ed.selected.x).toBeCloseTo(100.4);
});

it('贴墙家具两侧的微调和大跨度改净距均不能让墙穿过家具', () => {
  const { ed, warn } = setup([wall(100, 0, 100, 200), wall(0, 0, 0, 200), makeItem('desk', 129.5, 90)]);
  expect(ed.moveSelected(nudge())).toBe(false);
  expect(ed.moveSelected(clearance(195))).toBe(false);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('家具'));
  expect(ed.selected.x).toBe(100);
  ed.selected = ed.objects[2];
  expect(ed.moveSelected(nudge('ArrowLeft'))).toBe(false);
  expect(ed.history().undo).toBe(false);
  expect(ed.moveSelected(nudge())).toBe(true);
});

it('反向墙以相邻接点定位入户门，居中、从末端输入、微调都不更改铰链和开向', () => {
  const door = { type: 'entry', x: 140, y: 0, span: 40, angle: 180, reverseSwing: true };
  const { ed } = setup([door, wall(300, 0, 0, 0), wall(60, 0, 60, 120)]);
  ed.moveSelected({ kind: 'center' });
  expect(door.x).toBe(180);
  ed.moveSelected({ kind: 'offset', fromEnd: true, value: 30 });
  expect(door.x).toBe(250);
  ed.moveSelected(nudge('ArrowLeft', true));
  expect(door).toMatchObject({ x: 246, angle: 180, reverseSwing: true });
  expect(ed.moveSelected(nudge('ArrowUp'))).toBe(false);
  expect(ed.moveSelected({ kind: 'offset', value: 201 })).toBe(false);
  expect(door.x).toBe(246);
});

it('已绑定窗户不越过交点，也不覆盖其他门窗，旋转后上下按键沿墙走', () => {
  const window = { type: 'window', x: 80, y: 0, angle: 0, span: 40 };
  const { ed } = setup(
    [window, wall(0, 0, 220, 0), wall(60, 0, 60, 130), { ...window, x: 120 }],
    40,
    Math.PI / 2,
  );
  expect(ed.moveSelected(nudge('ArrowUp'))).toBe(false);
  expect(ed.moveSelected(nudge('ArrowDown'))).toBe(false);
  expect(ed.history().undo).toBe(false);
  ed.objects.pop();
  expect(ed.moveSelected(nudge('ArrowDown'))).toBe(true);
  expect(ed.selected.x).toBeCloseTo(80.4);
});

it('家具拖动临近墙面出现贴合引导，松手清除，Alt 与吸附开关可临时停用', () => {
  const { ed, draw } = setup([makeItem('desk', 90, 80), wall(0, 0, 200, 0)]);
  draw.down(event(90, 80));
  draw.move(event(90, 20));
  expect(ed.selected.y).toBeCloseTo(17.5);
  expect(ed.guide.contact.a.y).toBeCloseTo(2.5);
  expect(ed.moveSelected(nudge())).toBe(false);
  draw.move(event(90, 20, true));
  expect(ed.selected.y).toBe(20);
  expect(ed.guide).toBeNull();
  ed.snap = false;
  draw.move(event(90, 21));
  expect(ed.selected.y).toBe(21);
  ed.snap = true;
  draw.move(event(90, 21));
  draw.up();
  expect(ed.selected.y).toBeCloseTo(17.5);
  expect(ed.guide).toBeNull();
  ed.undo();
  expect(ed.objects[0].y).toBe(80);
});

it('辅助线端点落在墙面与开口边缘，净距标签保留实际半墙厚精度', () => {
  const w = wall(0, 0, 0, 240);
  const objects = [w, wall(216, 0, 216, 240)];
  const lines = positionLines(objects, w, 0);
  expect(lines[0].line[0]).toBeCloseTo(2.5);
  expect(lines[0].line[2]).toBeCloseTo(213.5);
  const layout = (o, objects, scale = 1) =>
    layoutDimensions(
      o,
      scale,
      0,
      40,
      { objects, positionLines: positionLines(objects, o, 0) },
      (s) => s.length * 6,
    );
  expect(layout(w, objects).map((d) => d.label)).toEqual(['6.00 m', '净 5.275 m']);
  const door = { type: 'door', x: 0, y: 120, span: 34, angle: 90 };
  objects.push(door);
  expect(positionLines(objects, door, 0).map((d) => d.line)).toEqual([
    [0, 0, 0, 103],
    [0, 137, 0, 240],
  ]);
  expect(layout(door, objects).map((d) => d.label)).toEqual(['2.575 m', '2.575 m']);
  expect(layout(door, objects, 0.1)).toEqual([]);
});

it('联动墙段在移动后被判过短时，墙体、门窗和撤销记录一起回退', () => {
  const wallA = wall(100, 0, 100, 200);
  const door = { type: 'door', angle: 90, x: 100, y: 120, span: 40 };
  const { ed, warn } = setup([wallA, wall(0, 0, 0, 200), wall(100, 90, 115, 90), door]);
  const before = structuredClone(ed.objects);
  expect(ed.moveSelected(clearance(108))).toBe(false);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('过短'));
  expect(ed.objects).toEqual(before);
  expect(ed.selected).toBe(ed.objects[0]);
  expect(ed.history().undo).toBe(false);
});
