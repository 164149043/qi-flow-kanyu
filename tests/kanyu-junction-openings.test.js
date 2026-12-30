import { expect, it } from 'vitest';
import { createEditor } from '../src/kanyu/editor/editor.js';
import {
  beginEdit,
  binding,
  fitOpening,
  openingConflict,
  openingIssue,
  wallCutsOpening,
} from '../src/kanyu/editor/constraints.js';

const wall = (x, y, x2, y2) => ({ type: 'wall', x, y, x2, y2 });
const door = (x = 50, y = 0, angle = 0) => ({ type: 'door', x, y, angle, span: 34 });
function editor(objects, tool) {
  const stage = { scale: 1, screenToRotateLayer: (x, y) => ({ x, y }), render() {} };
  const warnings = [];
  const ed = createEditor(
    stage,
    () => {},
    () => 'living',
    () => 40,
    (message) => warnings.push(message),
  );
  ed.load({ objects });
  ed.tool = tool;
  return { ed, draw: stage.onDraw, warnings };
}

it.each([
  ['门中线上的丁字接头', wall(50, 0, 50, 90)],
  ['门边内侧的十字交点', wall(34, -50, 34, 50)],
  ['斜墙与门洞相交', wall(-20, 30, 120, -30)],
  ['矩形房间边与窗相接', { type: 'living', x: 95, y: 50, w: 90, h: 100 }],
])('%s，放置门窗和新增墙体采用相同判定', (_, candidate) => {
  const home = wall(0, 0, 120, 0);
  for (const type of ['door', 'entry', 'window']) {
    const hole = { ...door(50, 0, 180), type };
    expect(wallCutsOpening([home, hole], candidate)).toBe(hole);
    expect(wallCutsOpening([home, hole, candidate], candidate)).toBe(hole);
    expect(openingIssue([home, candidate], hole)).toBe('墙体穿过门窗');
    expect(openingConflict([home, hole, candidate])).toEqual(new Set([hole]));
  }
});

it('允许墙贴合门框、共线、虚拟分区和不延伸至开口的线段', () => {
  const hole = door();
  const home = wall(0, 0, 120, 0);
  const candidates = [
    wall(33, 0, 33, 90),
    wall(67, -50, 67, 50),
    wall(85, 0, 12, 0),
    { ...wall(50, 0, 50, 100), virtual: true },
    wall(48, 1, 48, 22),
  ];
  for (const candidate of candidates) expect(wallCutsOpening([home, hole], candidate)).toBeNull();
  expect(openingIssue([home, ...candidates], hole)).toBe('');
});

it('斜墙上的反向开口也能判断内外交点，不影响其他已绑定门窗', () => {
  const hole = door(50, 50, 225);
  const objects = [wall(0, 0, 100, 100), hole, wall(40, 60, 80, 20)];
  expect(openingConflict(objects).has(hole)).toBe(true);
  expect(wallCutsOpening(objects, wall(80, 80, 100, 20))).toBeNull();
  hole.detached = true;
  expect(openingConflict(objects).size).toBe(0);
  expect(openingIssue(objects, hole)).toBe('');
  expect(wallCutsOpening(objects, wall(50, 50, 50, 100))).toBeNull();
});

it('拖动隔墙压入原有窗洞时报告冲突，拉回原位置冲突解除', () => {
  const partition = wall(100, 0, 100, 100);
  const win = { type: 'window', x: 50, y: 0, angle: 0 };
  const objects = [wall(0, 0, 180, 0), win, partition];
  const edit = beginEdit(objects, partition);
  edit.wall({ x: 65, x2: 65 });
  expect(openingConflict(objects).has(win)).toBe(true);
  edit.wall({ x: 100, x2: 100 });
  expect(openingConflict(objects).size).toBe(0);
  expect(win).not.toHaveProperty('span');
});

it('改宽排除原对象，保留相邻开口与隔墙两种不同的冲突反馈', () => {
  const item = door();
  const objects = [wall(0, 0, 180, 0), item, door(95)];
  expect(openingIssue(objects, { ...item, span: 44 }, item)).toBe('');
  expect(openingIssue(objects, { ...item, span: 60 }, item)).toBe('门窗重叠');
  objects.push(wall(29, 0, 29, 60));
  expect(openingIssue(objects, { ...item, span: 44 }, item)).toBe('墙体穿过门窗');
});

it('同轴短墙不足以承载门洞时，门继续沿长墙放置，移动短墙不带走门', () => {
  const short = wall(0, 0, 20, 0);
  const full = wall(0, 0, 120, 0);
  const item = door(4);
  const objects = [short, full, item];
  expect(openingIssue([short], item)).toBe('墙长不足');
  expect(binding(objects, item).o).toBe(full);
  fitOpening(objects, item);
  expect(item.x).toBe(17);
  beginEdit(objects, short, true).wall({ y: 40, y2: 40 });
  expect(item).toEqual(door(17));
  expect(openingConflict(objects).size).toBe(0);
});

it('新入户门跨过隔墙时预览和落点都提示冲突，保留原门且不占撤销记录', () => {
  const entry = { ...door(120), type: 'entry' };
  const { ed, draw, warnings } = editor([wall(0, 0, 180, 0), wall(50, 0, 50, 60), entry], 'entry');
  const cursor = { clientX: 60, clientY: 1 };
  draw.hover(cursor);
  expect(ed.guide.invalid).toMatch(/穿过/);
  draw.down(cursor);
  draw.up(cursor);
  expect(warnings.at(-1)).toMatch(/穿过/);
  expect(ed.objects.filter((o) => o.type === 'entry')).toEqual([entry]);
  expect(ed.history().undo).toBe(false);
});

it('精确画墙遇到已有门窗时保留连画起点，换个方向即可继续', () => {
  const { ed, draw, warnings } = editor([wall(0, 0, 140, 0), door()], 'wall');
  const cursor = { clientX: 50, clientY: 80 };
  draw.down(cursor);
  draw.up(cursor);
  expect(ed.drawExact(0, -80)).toBe(false);
  expect(warnings.at(-1)).toMatch(/门窗/);
  expect(ed.anchor).toMatchObject({ x: 50, y: 80 });
  expect(ed.objects).toHaveLength(2);
  expect(ed.drawExact(60, 0)).toBe(true);
  expect(ed.objects.at(-1)).toMatchObject(wall(50, 80, 110, 80));
});

it('过短的墙不能将窗户悄悄缩窄，按 Alt 仍能自由放置', () => {
  const { ed, draw, warnings } = editor([wall(0, 0, 40, 0)], 'window');
  const cursor = { clientX: 20, clientY: 0 };
  draw.hover(cursor);
  expect(ed.guide.invalid).toMatch(/墙长不足/);
  draw.down(cursor);
  draw.up(cursor);
  expect(warnings.at(-1)).toMatch(/墙长不足/);
  expect(ed.objects).toHaveLength(1);
  draw.down({ ...cursor, altKey: true });
  draw.up(cursor);
  expect(ed.objects.at(-1)).toMatchObject({ type: 'window', span: 62, detached: true });
});
