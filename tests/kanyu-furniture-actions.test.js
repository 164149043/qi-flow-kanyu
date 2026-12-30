import { expect, it } from 'vitest';
import { createEditor } from '../src/kanyu/editor/editor.js';
import { alignItem, duplicateItem } from '../src/kanyu/editor/furniture-actions.js';
import { corners, isItem, makeItem, overlaps } from '../src/kanyu/editor/furniture.js';
import { sample } from '../src/plan/schema.js';

function editor(item, ...others) {
  const ed = createEditor(
    {},
    () => {},
    () => 'living',
  );
  ed.objects = [item, ...others];
  ed.selected = item;
  return ed;
}

it('复制选中独立家具，保留尺寸与角度，撤销与重做不影响原件', () => {
  const item = { ...makeItem('desk', 10, 30, 37), uid: 'old', width: 83, depth: 45 };
  const ed = editor(item);
  expect(duplicateItem(ed)).toBe('');
  const copy = ed.selected;
  expect(copy).toMatchObject({ type: 'desk', width: 83, depth: 45, angle: 37 });
  expect(copy.uid).toBeTruthy();
  expect(copy.uid).not.toBe(item.uid);
  expect(overlaps(copy, item)).toBe(false);
  ed.undo();
  expect(ed.objects).toEqual([item]);
  ed.redo();
  expect(ed.objects).toEqual([item, copy]);
});

it('示例户型的每件家具都能就近复制且不会叠放', () => {
  for (const item of sample().filter(isItem)) {
    const objects = sample();
    const source = objects.find((o) => o.type === item.type && o.x === item.x && o.y === item.y);
    const ed = editor(source, ...objects.filter((o) => o !== source));
    expect(duplicateItem(ed), item.type).toBe('');
    expect(objects.filter(isItem).some((t) => overlaps(t, ed.selected))).toBe(false);
  }
});

it('空间不足不把副本放到户外，贴边可用时仍可复制', () => {
  const room = { type: 'study', x: 0, y: 0, w: 54, h: 30 };
  const ed = editor(makeItem('desk', 0, 0), room);
  expect(duplicateItem(ed)).toContain('空位');
  expect(ed.history().undo).toBe(false);
  room.h = 60;
  room.y = 15;
  expect(duplicateItem(ed)).toBe('');
  expect(ed.selected).toMatchObject({ x: 0, y: 30 });
});

// 直接从旋转后的四个顶点取画布边界，独立校验对齐结果。
function edge(item, rotation, vertical, index) {
  const pts = corners(item).map(([x, y]) =>
    vertical
      ? x * Math.sin(rotation) + y * Math.cos(rotation)
      : x * Math.cos(rotation) - y * Math.sin(rotation),
  );
  const min = Math.min(...pts),
    max = Math.max(...pts);
  return [min, (max + min) / 2, max][index];
}

it.each(['left', 'midX', 'right', 'top', 'midY', 'bottom'])(
  '家具与画布同时旋转时按可见边缘对齐 %s',
  (side) => {
    const angle = Math.PI / 6;
    const vertical = ['top', 'midY', 'bottom'].includes(side);
    const index = (vertical ? ['top', 'midY', 'bottom'] : ['left', 'midX', 'right']).indexOf(side);
    const item = makeItem('desk', 0, 0, 55);
    const target = makeItem('bed', 300, 0, 23);
    const original = structuredClone([item, target]);
    const ed = editor(item, target);
    expect(alignItem(ed, target, angle, side)).toBe('');
    expect(edge(item, angle, vertical, index)).toBeCloseTo(edge(target, angle, vertical, index), 9);
    expect(edge(item, angle, !vertical, 1)).toBeCloseTo(edge(original[0], angle, !vertical, 1), 9);
    expect(target).toEqual(original[1]);
    const moved = structuredClone(item);
    ed.undo();
    expect(ed.objects).toEqual(original);
    ed.redo();
    expect(ed.objects[0]).toEqual(moved);
  },
);

it('防止对齐导致家具重叠或穿过实体墙，允许穿过功能分区线', () => {
  const item = makeItem('desk', 0, 0);
  const target = makeItem('desk', 100, 0);
  const wall = { type: 'wall', x: 100, y: -50, x2: 100, y2: 50 };
  const ed = editor(item, target, wall);
  expect(alignItem(ed, target, 0, 'midX')).toContain('重叠');
  target.y = 100;
  expect(alignItem(ed, target, 0, 'midX')).toContain('穿墙');
  expect(ed.history().undo).toBe(false);
  wall.virtual = true;
  expect(alignItem(ed, target, 0, 'midX')).toBe('');
  expect(item.x).toBe(100);
});
