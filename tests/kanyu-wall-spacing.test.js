import { expect, it } from 'vitest';
import { wallSpacing } from '../src/kanyu/editor/wall-spacing.js';

const wall = (x, y, x2, y2, thickness = 5) => ({ type: 'wall', x, y, x2, y2, thickness });
const base = wall(0, 0, 200, 0, 8);

it('分别取最近的上下平行墙，净距扣除两墙半厚，反向绘制不改变方位', () => {
  const above = wall(-10, -80, 210, -80, 4);
  const below = wall(180, 40, 40, 40, 12);
  const objects = [base, wall(0, 60, 200, 60), above, below, { ...below }];
  const before = structuredClone(objects);
  const [top, bottom] = wallSpacing(objects, base);
  expect([top.insetB, bottom.insetB]).toEqual([2, 6]);
  expect(top).toMatchObject({
    label: '上方',
    distance: 80,
    clearance: 74,
    a: { x: 100, y: 0 },
    b: { x: 100, y: -80 },
  });
  expect(bottom).toMatchObject({
    label: '下方',
    distance: 40,
    clearance: 30,
    a: { x: 110, y: 0 },
    b: { x: 110, y: 40 },
  });
  const reverse = wall(200, 0, 0, 0, 8);
  expect(wallSpacing(objects, reverse).map((o) => o.label)).toEqual(['上方', '下方']);
  expect(objects).toEqual(before);
});

it('旋转后左右方向对应视图，斜墙连线保持垂直，端点仍为图纸坐标', () => {
  const side = wall(-40, 0, -40, 180);
  const centre = wall(0, 200, 0, 0);
  const [left] = wallSpacing([side, centre], centre);
  expect(left.label).toBe('左侧');
  expect(wallSpacing([side, centre], centre, Math.PI / 2)[0].label).toBe('上方');
  const a = wall(10, 10, 90, 70);
  const b = wall(96, 62, 16, 2);
  const [measure] = wallSpacing([a, b], a);
  expect(measure.ux).toBeCloseTo(0.6);
  expect(measure.uy).toBeCloseTo(-0.8);
  expect(measure.distance).toBeCloseTo(10);
  expect(measure.clearance).toBeCloseTo(5);
  expect(measure.a.x).toBeCloseTo(50);
  expect(measure.a.y).toBeCloseTo(40);
  expect(measure.b.x).toBeCloseTo(56);
  expect(measure.b.y).toBeCloseTo(32);
});

it('虚墙、共线段、点接触、笔迹和零长度墙均不产生测量', () => {
  const virtual = { ...wall(0, 10, 200, 10), virtual: true };
  const degenerate = wall(100, 30, 100, 30);
  const objects = [
    base,
    virtual,
    degenerate,
    wall(40, 0, 50, 0),
    wall(200, 30, 260, 30),
    {
      type: 'pen',
      points: [
        [0, 50],
        [200, 50],
      ],
    },
  ];
  expect(wallSpacing(objects, base)).toEqual([]);
  expect(wallSpacing(objects, virtual)).toEqual([]);
  expect(wallSpacing(objects, degenerate)).toEqual([]);
  expect(wallSpacing(objects, null)).toEqual([]);
});

it('矩形房间也能作为参照墙，测量点避让共用边、交叉墙和墙端', () => {
  const room = { type: 'master', x: 100, y: 60, w: 200, h: 120 };
  const [d] = wallSpacing([base, room, wall(100, 0, 100, 120, 10)], base);
  expect(d.distance).toBe(120);
  expect(Math.abs(d.a.x - 100)).toBeGreaterThan(5);
  expect(d.a.x).toBeGreaterThan(0);
  expect(d.a.x).toBeLessThan(200);
});

it('斜墙完全遮住近端目标时，选另一段可见墙；投影裁切后允许局部直连', () => {
  const near = wall(0, 60, 80, 60);
  const far = wall(100, 100, 200, 100);
  const blocker = wall(-20, 5, 90, 45);
  expect(wallSpacing([base, near, blocker], base)).toEqual([]);
  expect(wallSpacing([base, near, blocker, far], base)[0].distance).toBe(100);
  const [partial] = wallSpacing([base, far, wall(80, 50, 240, 250)], base);
  expect(partial.a.x).toBeGreaterThan(120);
  expect(partial.distance).toBe(100);
});

it('两侧门洞和窗洞均不作为测量落点，解除绑定的门窗与分区线不影响读数', () => {
  const target = wall(0, 100, 200, 100);
  const door = { type: 'door', x: 60, y: 0, angle: 180, span: 120 };
  const win = { type: 'window', x: 175, y: 100, angle: 0, span: 50 };
  const virtual = { ...wall(135, 0, 135, 100), virtual: true };
  const [d] = wallSpacing([base, target, door, win, virtual], base);
  expect(d.a.x).toBeCloseTo(135);
  expect(d.b.x).toBeCloseTo(135);
  expect(wallSpacing([base, target, { ...door, detached: true }], base)[0].a.x).toBe(100);
  expect(wallSpacing([base, target, { ...door, x: 100, span: 200 }], base)).toEqual([]);
});

it('重复共墙只返回一次，重叠墙厚的净距不为负数', () => {
  const other = wall(0, 3, 200, 3, 6);
  const result = wallSpacing([base, other, { ...other }], base);
  expect(result).toHaveLength(1);
  expect(result[0].clearance).toBe(0);
});
