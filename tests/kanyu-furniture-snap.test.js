import { expect, it } from 'vitest';
import { makeItem } from '../src/plan/schema.js';
import { furnitureMoveIssue, snapFurniture } from '../src/kanyu/editor/furniture-snap.js';

const wall = (x, y, x2, y2, thickness = 5) => ({ type: 'wall', x, y, x2, y2, thickness });
const p = (x, y) => ({ x, y });

it('家具吸附到实体墙的可见面，返回实际接触区间，不修改原始家具', () => {
  const item = makeItem('desk', 100, 95);
  const objects = [item, wall(0, 0, 200, 0, 12)];
  const original = structuredClone(objects);
  const result = snapFurniture(objects, item, p(72, 27), 6);
  expect(result).toEqual({ x: 72, y: 21, a: p(45, 6), b: p(99, 6) });
  expect(snapFurniture(objects, item, p(72, 28), 6)).toBeNull();
  expect(snapFurniture(objects, item, p(72, -19), 6).y).toBe(-21);
  expect(snapFurniture(objects, item, p(250, 21), 6)).toBeNull();
  expect(objects).toEqual(original);
});

it('共用矩形墙的两个方向均可吸附，旋转家具保持宽深和方向', () => {
  const item = makeItem('desk', 50, 80, 90);
  const objects = [
    item,
    { type: 'study', x: 50, y: 80, w: 100, h: 160 },
    { type: 'living', x: 150, y: 80, w: 100, h: 160 },
  ];
  expect(snapFurniture(objects, item, p(85, 72), 5).x).toBeCloseTo(82.5);
  expect(snapFurniture(objects, item, p(120, 72), 5).x).toBeCloseTo(117.5);
  expect(item).toMatchObject({ width: 54, depth: 30, angle: 90 });
  expect(snapFurniture(objects, item, p(-17.5, 72), 5)).toBeNull();
});

it('斜墙可吸附平行的家具边，非平行仅靠近一个角时不吸附', () => {
  const item = makeItem('bed', 50, 110, 45);
  const objects = [item, wall(0, 0, 200, 200, 10)];
  const raw = p(70, 130);
  const result = snapFurniture(objects, item, raw, 4);
  expect((result.y - result.x) / Math.SQRT2).toBeCloseTo(45);
  expect(result.x + result.y).toBeCloseTo(200);
  expect(Math.hypot(result.b.x - result.a.x, result.b.y - result.a.y)).toBeCloseTo(64);
  item.angle = 42;
  expect(snapFurniture(objects, item, raw, 4)).toBeNull();
});

it('墙角两边同时靠近时双向贴合，不超过吸附半径', () => {
  const item = makeItem('desk', 100, 80);
  const objects = [item, wall(0, 0, 200, 0), wall(0, 0, 0, 160)];
  const result = snapFurniture(objects, item, p(28, 16.1), 5);
  expect(result.x).toBeCloseTo(29.5);
  expect(result.y).toBeCloseTo(17.5);
  expect(result.a.x).toBeCloseTo(2.5);
  expect(result.b.x).toBeCloseTo(56.5);
  expect(snapFurniture(objects, item, p(28, 16), 1.7)).toBeNull();
  expect(furnitureMoveIssue(objects, item, result)).toBe('');
});

it.each(['window', 'door', 'entry'])('吸附避开 %s，解除绑定后允许贴墙', (type) => {
  const item = makeItem('desk', 50, 90);
  const opening = { type, x: 110, y: 0, angle: 180, span: 40 };
  const objects = [item, wall(0, 0, 250, 0, 14), opening];
  expect(snapFurniture(objects, item, p(110, 26), 6)).toBeNull();
  expect(snapFurniture(objects, item, p(150, -26), 6)).toBeNull();
  expect(snapFurniture(objects, item, p(195, 26), 6).y).toBe(22);
  opening.detached = true;
  expect(snapFurniture(objects, item, p(110, 26), 6).y).toBe(22);
});

it('不吸附虚墙、笔迹或零长度线，也不吸附到会叠放家具的位置', () => {
  const item = makeItem('desk', 100, 80);
  const objects = [
    item,
    { ...wall(0, 0, 200, 0), virtual: true },
    {
      type: 'pen',
      points: [
        [0, 0],
        [200, 0],
      ],
    },
    wall(100, 0, 100, 0),
  ];
  expect(snapFurniture(objects, item, p(100, 18), 6)).toBeNull();
  objects.push(wall(0, 0, 200, 0), makeItem('stove', 95, 28));
  expect(snapFurniture(objects, item, p(100, 18), 6)).toBeNull();
});

it('键盘微调允许恰好贴边，不能穿过整道墙或其他家具', () => {
  const item = makeItem('desk', 100, 60);
  const objects = [item, wall(0, 0, 250, 0, 12), makeItem('desk', 185, 60)];
  expect(furnitureMoveIssue(objects, item, p(100, 21))).toBe('');
  expect(furnitureMoveIssue(objects, item, p(100, 20))).toContain('墙');
  expect(furnitureMoveIssue(objects, item, p(100, -80))).toContain('墙');
  expect(furnitureMoveIssue(objects, item, p(131, 60))).toBe('');
  expect(furnitureMoveIssue(objects, item, p(132, 60))).toContain('重叠');
  expect(furnitureMoveIssue(objects, item, p(300, 60))).toContain('重叠');
  objects[1].virtual = true;
  expect(furnitureMoveIssue(objects, item, p(100, -80))).toBe('');
});

it('已有冲突时允许逐步移出，新增或加重冲突仍拦截', () => {
  const item = makeItem('desk', 100, 12);
  const objects = [item, wall(0, 0, 250, 0, 12), makeItem('desk', 155, 22)];
  expect(furnitureMoveIssue(objects, item, p(100, 13))).toBe('');
  expect(furnitureMoveIssue(objects, item, p(100, 11))).toContain('墙');
  expect(furnitureMoveIssue(objects, item, p(102, 13))).toContain('重叠');
});

it('键盘位置检查区分两侧开门范围及虚线分区', () => {
  const item = makeItem('desk', 100, 80);
  const door = { type: 'door', x: 100, y: 0, span: 40, angle: 0, reverseSwing: true };
  const objects = [item, wall(0, 0, 200, 0), door, { ...wall(0, 65, 200, 65), virtual: true }];
  expect(furnitureMoveIssue(objects, item, p(100, 54))).toContain('开门');
  expect(furnitureMoveIssue(objects, item, p(100, 55))).toBe('');
  door.reverseSwing = false;
  expect(furnitureMoveIssue(objects, item, p(100, 54))).toBe('');
});
