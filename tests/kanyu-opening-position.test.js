import { expect, it } from 'vitest';
import { openingPosition, moveOpening } from '../src/kanyu/editor/opening-position.js';

const wall = (x, y, x2, y2) => ({ type: 'wall', x, y, x2, y2 });
const opening = (x, y, angle = 0, type = 'door') => ({ type, x, y, angle, span: 40 });

it('相邻实体接点限定可移动范围，忽略虚线、笔迹、共线短墙和未接触的墙段', () => {
  const item = opening(100, 0, 180, 'entry');
  const objects = [
    wall(240, 0, 0, 0),
    wall(30, 0, 30, 50),
    wall(60, -50, 60, 50),
    wall(180, 0, 200, 20),
    wall(200, 0, 200, 50),
    wall(125, 1, 125, 20),
    wall(78, 0, 85, 0),
    { ...wall(90, -50, 90, 80), virtual: true },
    {
      type: 'pen',
      points: [
        [130, 20],
        [130, -20],
      ],
    },
    item,
  ];
  const before = structuredClone(objects);
  expect(openingPosition(objects, item)).toEqual({
    a: { x: 60, y: 0 },
    b: { x: 180, y: 0 },
    ux: 1,
    uy: 0,
    start: 20,
    end: 60,
    span: 40,
    length: 120,
    startLabel: '左端',
    endLabel: '右端',
  });
  expect(moveOpening(objects, item, 0, false, 0)).toEqual({ x: 80, y: 0 });
  expect(moveOpening(objects, item, 0, true, 0)).toEqual({ x: 160, y: 0 });
  expect(moveOpening(objects, item, 0, false, 80.1).error).toMatch(/越过/);
  expect(moveOpening(objects, item, 0, true, 105).error).toMatch(/越过/);
  expect(objects).toEqual(before);
});

it('反向画墙和换铰链侧不影响从同一边测量，旋转画布后距离跟随屏幕方向', () => {
  const item = opening(40, 0);
  const objects = [wall(0, 0, 200, 0), item];
  const pos = openingPosition(objects, item);
  expect(pos).toMatchObject({ start: 20, end: 140 });
  item.angle = 180;
  objects[0] = wall(200, 0, 0, 0);
  expect(openingPosition(objects, item)).toEqual(pos);
  expect(openingPosition(objects, item, Math.PI / 2)).toMatchObject({
    startLabel: '上端',
    endLabel: '下端',
    start: 20,
    end: 140,
  });
  expect(openingPosition(objects, item, Math.PI)).toMatchObject({
    a: { x: 200, y: 0 },
    ux: -1,
    start: 140,
    end: 20,
  });
  expect(moveOpening(objects, item, -Math.PI / 2, false, 12)).toEqual({ x: 168, y: 0 });
  expect(moveOpening(objects, item, -Math.PI / 2, true, 12)).toEqual({ x: 32, y: 0 });
});

it('共墙上的窗从相邻房间的边线起算，宿主先后顺序不影响结果', () => {
  const left = { type: 'living', x: 50, y: 100, w: 100, h: 200 };
  const top = { type: 'bedroom', x: 150, y: 50, w: 100, h: 100 };
  const bottom = { type: 'kitchen', x: 150, y: 150, w: 100, h: 100 };
  const item = opening(100, 135, 270, 'window');
  const objects = [left, top, bottom, item];
  const pos = openingPosition(objects, item);
  expect(pos).toMatchObject({
    a: { x: 100, y: 100 },
    b: { x: 100, y: 200 },
    ux: 0,
    uy: 1,
    start: 15,
    end: 45,
    startLabel: '上端',
  });
  expect(openingPosition([bottom, top, left, item], item)).toEqual(pos);
  expect(moveOpening(objects, item, 0, true, 9.25)).toEqual({ x: 100, y: 170.75 });
  expect(moveOpening(objects, item, 0, true, 90).error).toMatch(/越过/);
});

it('斜墙的长度以墙轴为准，四十五度方向优先按屏幕左右，输入小数保持精度', () => {
  const item = opening(80, 80, 225);
  const objects = [wall(200, 200, 0, 0), wall(30, 50, 50, 30), wall(150, 100, 150, 180), item];
  const pos = openingPosition(objects, item);
  expect(pos.startLabel).toBe('左端');
  expect(pos.start).toBeCloseTo(Math.SQRT2 * 40 - 20);
  expect(pos.length).toBeCloseTo(Math.SQRT2 * 110);
  const point = moveOpening(objects, item, 0, true, 12.75);
  expect(point.x).toBeCloseTo(150 - 32.75 / Math.SQRT2);
  expect(point.y).toBeCloseTo(point.x);
  expect(openingPosition(objects, { ...item, ...point }).end).toBeCloseTo(12.75);
});

it('门窗贴边允许，重叠或输入负值、非有限数时拒绝移动', () => {
  const a = opening(30, 0),
    b = opening(100, 0, 180, 'window');
  const objects = [wall(0, 0, 180, 0), a, b];
  expect(moveOpening(objects, a, 0, false, 40)).toEqual({ x: 60, y: 0 });
  expect(moveOpening(objects, a, 0, false, 40.1).error).toMatch(/重叠/);
  expect(moveOpening(objects, a, 0, false, 0)).toEqual({ x: 20, y: 0 });
  for (const invalid of [-1, NaN, Infinity, '3', undefined])
    expect(moveOpening(objects, a, 0, false, invalid).error).toBeTruthy();
  expect(a.x).toBe(30);
});

it('未绑定和主动脱离的开口不显示墙距，无效墙段不可移动，短墙拒绝压缩窗宽', () => {
  const item = opening(15, 0);
  const w = wall(0, 0, 30, 0);
  expect(openingPosition([w], { ...item, detached: true })).toBeNull();
  expect(openingPosition([{ ...w, virtual: true }], item)).toBeNull();
  expect(openingPosition([w], { ...item, y: 4 })).toBeNull();
  expect(openingPosition([wall(15, 0, 15, 0)], item)).toBeNull();
  expect(moveOpening([w, item], item, 0, false, 0).error).toMatch(/墙长不足/);
  expect(item.span).toBe(40);
});

it('原图中心压在交点时仍可移回较长的墙段，不跨越其他接点', () => {
  const item = opening(50, 0);
  const objects = [wall(0, 0, 200, 0), wall(50, -50, 50, 50), wall(130, 0, 130, 30), item];
  expect(openingPosition(objects, item)).toMatchObject({ start: -20, end: 60, length: 80 });
  expect(moveOpening(objects, item, 0, false, 0)).toEqual({ x: 70, y: 0 });
  expect(moveOpening(objects, item, 0, false, 65).error).toMatch(/越过/);
});
