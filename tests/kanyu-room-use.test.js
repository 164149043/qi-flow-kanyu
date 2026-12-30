import { expect, it, vi } from 'vitest';
import { createEditor } from '../src/kanyu/editor/editor.js';
import { revealRoom } from '../src/kanyu/editor/room-use.js';

const region = (uid, x, type = 'unassigned') => ({
  uid,
  type,
  x,
  y: 50,
  rings: [
    [
      [x - 50, 0],
      [x + 50, 0],
      [x + 50, 100],
      [x - 50, 100],
    ],
  ],
});
function setup() {
  const stage = { scale: 1, render: vi.fn(), screenToRotateLayer: (x, y) => ({ x, y }) };
  const refresh = vi.fn();
  const ed = createEditor(stage, refresh, () => 'living');
  const first = region('a', 50),
    assigned = region('b', 150, 'master'),
    second = region('c', 250);
  ed.objects = [first, assigned, second];
  return { ed, stage, refresh, first, second, assigned };
}

it('逐间定位只遍历待定房间，跳过时不保存，最后一间指定后结束', () => {
  const { ed, first, second, refresh } = setup();
  expect(ed.nextPending()).toBe(first);
  ed.selected = first;
  expect(ed.nextPending()).toBe(second);
  ed.selected = second;
  expect(ed.nextPending()).toBe(first);
  expect(refresh).not.toHaveBeenCalled();
  expect(ed.history().undo).toBe(false);
  ed.assignRoom('living', true);
  expect(ed.selected).toBe(first);
  expect(ed.pendingRooms()).toEqual([first]);
  ed.assignRoom('study', true);
  expect(ed.selected.type).toBe('study');
  expect(ed.pendingRooms()).toEqual([]);
  expect(ed.nextPending()).toBeNull();
  expect(refresh).toHaveBeenCalledTimes(2);
});

it('逐次撤销重新定位到刚指定的房间，重做恢复进度，保留主卧唯一规则', () => {
  const { ed, first, second, assigned } = setup();
  ed.selected = first;
  ed.assignRoom('master', true);
  expect(assigned.type).toBe('bedroom');
  expect(ed.selected).toBe(second);
  ed.assignRoom('dining', true);
  ed.undo();
  expect(ed.selected).toMatchObject({ uid: 'c', type: 'unassigned' });
  ed.undo();
  expect(ed.selected).toMatchObject({ uid: 'a', type: 'unassigned' });
  expect(ed.objects[1].type).toBe('master');
  ed.redo();
  expect(ed.selected).toMatchObject({ uid: 'c', type: 'unassigned' });
  ed.redo();
  expect(ed.objects.map((o) => o.type)).toEqual(['master', 'bedroom', 'dining']);
  expect(ed.selected.uid).toBe('c');
});

it('属性栏修改留在原房间，非房间对象和非法类型不能指定', () => {
  const { ed, first } = setup();
  ed.selected = first;
  expect(ed.assignRoom('door')).toBe(false);
  expect(ed.assignRoom('unassigned')).toBe(false);
  expect(ed.history().undo).toBe(false);
  expect(ed.assignRoom('balcony')).toBe(true);
  expect(ed.selected).toBe(first);
  const wall = { type: 'wall', x: 0, y: 0, x2: 0, y2: 25 };
  ed.objects.push(wall);
  ed.selected = wall;
  expect(ed.assignRoom('living')).toBe(false);
  expect(wall.type).toBe('wall');
});

it('视野内的待定区域不改变视角，屏幕外和底部遮挡时考虑旋转后定位', () => {
  const stage = { scale: 2, rotation: Math.PI / 2, w: 360, h: 300, offsetX: 4, offsetY: 8 };
  const center = { x: 80, y: 20 };
  revealRoom(stage, center, { x: 80, y: 25 });
  expect(stage).toMatchObject({ offsetX: 4, offsetY: 8 });
  revealRoom(stage, center, { x: 135, y: 25 });
  expect(stage.viewAdjusted).toBe(true);
  expect(stage.offsetX).toBeCloseTo(10);
  expect(stage.offsetY).toBeCloseTo(-134);
});
