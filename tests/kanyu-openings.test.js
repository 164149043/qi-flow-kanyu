import { expect, it } from 'vitest';
import { createEditor } from '../src/kanyu/editor/editor.js';
import { pick } from '../src/kanyu/editor/model.js';
import { cutWalls, opening } from '../src/kanyu/editor/layout.js';
import { convertPlan } from '../src/plan/convert.js';

const wall = (x, y, x2, y2) => ({ type: 'wall', x, y, x2, y2 });
function setup(objects, units = 40) {
  const stage = { scale: 1, screenToRotateLayer: (x, y) => ({ x, y }), render() {} };
  const ed = createEditor(
    stage,
    () => {},
    () => 'living',
    () => units,
  );
  ed.objects = objects;
  function click(tool, clientX, clientY) {
    ed.tool = tool;
    stage.onDraw.down({ clientX, clientY });
    stage.onDraw.up();
  }
  return { ed, click };
}

it('橡皮保留矩形和房间用途，仅删除相交点之间的独立墙段', () => {
  const room = { type: 'master', x: 100, y: 50, w: 200, h: 100 };
  const { ed, click } = setup([
    room,
    { ...wall(0, 50, 200, 50), thickness: 18, uid: 'a' },
    wall(50, 0, 50, 50),
    wall(150, 0, 150, 100),
  ]);
  click('erase', 80, 20);
  expect(ed.objects).toContain(room);
  click('erase', 100, 58);
  const kept = ed.objects.filter((o) => o.thickness);
  expect(kept.map((o) => [o.x, o.x2])).toEqual([
    [0, 50],
    [150, 200],
  ]);
  expect(kept[1].uid).toBeUndefined();
  ed.undo();
  expect(ed.objects[1].x2).toBe(200);
});

it('厚墙边缘吸附，按校尺区分门宽，保护入户门及其宿主墙', () => {
  const { ed, click } = setup([{ ...wall(0, 0, 220, 0), thickness: 24 }], 60);
  click('entry', 5, 11);
  expect(ed.selected).toMatchObject({ y: 0, span: 60 });
  click('door', 150, 0);
  expect(ed.selected.span).toBe(51);
  click('entry', 150, 0);
  click('entry', 150, 60);
  click('erase', 90, 0);
  expect(ed.objects).toHaveLength(3);
  expect(ed.objects[1].x).toBeCloseTo(30);
  click('erase', 30, 0);
  click('erase', 150, 0);
  click('erase', 90, 0);
  expect(ed.objects).toHaveLength(0);
});

it('选中共用墙时两侧墙线均切出相同的洞口', () => {
  const hole = opening({ x: 50, y: 0, angle: 0, span: 40 });
  const pieces = cutWalls(
    [
      [
        [0, 0],
        [100, 0],
      ],
      [
        [100, 0],
        [0, 0],
      ],
    ],
    [hole],
  );
  expect(pieces.map(([a, b]) => [a[0], b[0]])).toEqual([
    [0, 30],
    [70, 100],
    [100, 70],
    [30, 0],
  ]);
});

it.each([
  [0, true, 30, 35],
  [0, false, 30, -35],
  [180, false, 70, 35],
  [180, true, 70, -35],
])('门轴 %i、开向 %s 时门扇可选且传入炁流', (angle, reverseSwing, x, y) => {
  const door = { type: 'entry', x: 50, y: 0, span: 40, angle, reverseSwing };
  const objects = [wall(0, 0, 100, 0), wall(0, 0, 0, 100), door];
  expect(pick(objects, { x, y }, 3)).toBe(door);
  const plan = convertPlan({ state: { objects } }, { W: 150, H: 100, cell: 0.2 });
  expect(plan.openings[0]).toMatchObject({ entry: true, reverseSwing, bearing: angle + 90, len: 5 });
});
