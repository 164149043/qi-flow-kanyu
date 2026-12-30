import { expect, it } from 'vitest';
import { createEditor } from '../src/kanyu/editor/editor.js';
import { makeItem } from '../src/kanyu/editor/furniture.js';
import { pick } from '../src/kanyu/editor/model.js';
import { selectionAt, selectionHint } from '../src/kanyu/editor/selection.js';

const wall = { type: 'wall', x: 0, y: 0, x2: 200, y2: 0 };
const win = { type: 'window', x: 100, y: 0, angle: 0, span: 50 };
const door = { type: 'door', x: 100, y: 0, angle: 0, span: 40, reverseSwing: true };
const hit = (objects, x, y, selected = null, scale = 1, pointer = 'touch') =>
  selectionAt(objects, selected, { x, y }, scale, pointer)?.object;

it('平行窗和墙体按实际位置命中，不被另一个窗口的触摸范围抢走', () => {
  const other = { ...win, y: 10 };
  const partition = { ...wall, y: 10, y2: 10 };
  for (const pair of [
    [win, other],
    [other, win],
  ]) {
    expect(hit(pair, 100, 4)).toBe(win);
    expect(hit(pair, 100, 6)).toBe(other);
  }
  expect(hit([win, wall, partition], 100, 10)).toBe(partition);
  expect(hit([win, wall], 100, 10)).toBe(win);
  expect(hit([win, wall], 125, 0)).toBe(win);
  expect(hit([win, wall], 126, 0)).toBe(wall);
  expect(hit([win, wall], 100, 6, null, 6)).toBeUndefined();
  expect(hit([win, wall], 100, 3, null, 6)).toBe(win);
  expect(pick([win], { x: 100, y: 10 }, 8)).toBeUndefined();
  expect(pick([door], { x: 80, y: -6 }, 8)).toBe(door);
  expect(pick([door], { x: 77, y: -6 }, 8)).toBeUndefined();
});

it.each([
  [0, true],
  [90, false],
  [225, true],
  [315, false],
])('门角度 %i、开向 %s 时可点门扇、开门弧和入户箭头，不占据整个扇形', (angle, reverseSwing) => {
  const entry = { ...door, type: 'entry', angle, reverseSwing };
  const a = (angle * Math.PI) / 180;
  const point = (u, d) => {
    const v = reverseSwing ? d : -d;
    return { x: entry.x + u * Math.cos(a) - v * Math.sin(a), y: entry.y + u * Math.sin(a) + v * Math.cos(a) };
  };
  const choose = (p) => selectionAt([entry], null, p, 1, 'mouse')?.object;
  const arc = point(4, 32);
  expect(choose(arc)).toBe(entry);
  expect(choose(point(-20, 28))).toBe(entry);
  expect(choose(point(0, -15))).toBe(entry);
  expect(choose(point(0, 15))).toBeUndefined();
  expect(choose(point(-20, -28))).toBeUndefined();
  expect(pick([entry], arc, 8)).toBeUndefined();
  expect(pick([entry], point(0, -15), 8)).toBeUndefined();
});

it('直接点中家具时优先于门窗热区，点中可见的门扇线仍选门', () => {
  const desk = makeItem('desk', 100, 20);
  const objects = [wall, desk, door];
  expect(hit(objects, 100, 7)).toBe(desk);
  expect(hit(objects, 87, 22)).toBe(desk);
  expect(hit(objects, 80, 22)).toBe(door);
  expect(hit(objects, 100, 0)).toBe(door);
  expect(hit([desk, win], 100, 7)).toBe(desk);
  expect(pick(objects, { x: 87, y: 22 }, 8)).toBe(desk);
  expect(selectionHint({ object: desk })).toContain('书桌');
  expect(selectionHint({ object: door })).toContain('内门');
});

it('重叠时按可见层级选择，触摸可够到旋转家具边缘，但不会覆盖隔壁物件', () => {
  const desk = makeItem('desk', 100, 80, 90);
  const bed = makeItem('bed', 130, 80);
  expect(hit([desk, bed], 112, 80)).toBe(bed);
  expect(hit([desk, bed], 112, 80, desk)).toBe(desk);
  expect(hit([desk, bed], 118, 80, desk)).toBe(bed);
  for (const scale of [0.5, 1, 4]) {
    const x = 115 + 5 / scale;
    expect(hit([desk], x, 80, null, scale)).toBe(desk);
    expect(hit([desk], x, 80, null, scale, 'mouse')).toBeUndefined();
  }
});

it('贴角家具可直接点中，墙角和墙身手柄的可见部分仍可拖动', () => {
  const desk = makeItem('desk', 29, 17);
  const middle = makeItem('desk', 100, 17);
  const objects = [wall, desk, middle];
  expect(selectionAt(objects, wall, { x: 3, y: 3 }, 1, 'touch').handle.kind).toBe('corner');
  expect(hit(objects, 10, 8, wall)).toBe(desk);
  expect(selectionAt(objects, wall, { x: 100, y: 4 }, 1, 'touch').handle.kind).toBe('body');
  expect(hit(objects, 100, 9, wall)).toBe(middle);
  expect(hit(objects, 115, 3, wall)).toBe(middle);
  const thick = { ...wall, thickness: 24 };
  const flush = makeItem('desk', 100, 27);
  expect(hit([thick, flush], 100, 10)).toBe(thick);
  expect(hit([thick, flush], 100, 13)).toBe(flush);
});

it('门边悬停、按下与实际拖动命中同一家具，撤销不改变门的位置', () => {
  const stage = { scale: 1, screenToRotateLayer: (x, y) => ({ x, y }), render() {} };
  const ed = createEditor(
    stage,
    () => {},
    () => 'living',
  );
  const desk = makeItem('desk', 100, 20);
  const opening = { ...door };
  ed.objects = [{ ...wall }, desk, opening];
  ed.snap = false;
  const a = { clientX: 100, clientY: 7, pointerType: 'mouse' };
  const b = { ...a, clientX: 165, clientY: 68 };
  stage.onDraw.hover(a);
  expect(ed.hover.object).toBe(desk);
  stage.onDraw.down(a);
  expect(ed.selected).toBe(desk);
  stage.onDraw.move(b);
  stage.onDraw.up(b);
  expect(desk).toMatchObject({ x: 165, y: 81 });
  expect(opening).toMatchObject(door);
  ed.undo();
  expect(ed.objects[1]).toMatchObject({ x: 100, y: 20 });
  expect(ed.objects[2]).toMatchObject(door);
});
