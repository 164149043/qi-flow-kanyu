import { expect, it } from 'vitest';
import { buildOutline, outlineEdgeIssue } from '../src/kanyu/editor/outline-plan.js';
import { areaOf, inside } from '../src/kanyu/editor/geometry.js';
import { binding, openingIssue } from '../src/kanyu/editor/constraints.js';
import { convertPlan } from '../src/plan/convert.js';
import { freeEnds } from '../src/plan/schema.js';

const p = (x, y) => ({ x, y });
const points = (coords) => coords.map(([x, y]) => p(x, y));
const wall = (x, y, x2, y2) => ({ type: 'wall', x, y, x2, y2 });
const box = (x, y, w, h) =>
  points([
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ]);
const rect = (x = 100, y = 100) => ({ type: 'living', uid: 'old', x, y, w: 200, h: 200 });
const lShape = points([
  [0, 0],
  [240, 0],
  [240, 80],
  [100, 80],
  [100, 210],
  [0, 210],
]);
const count = (objects) =>
  convertPlan({ state: { objects, unitsPerMeter: 40 } }, { W: 150, H: 100, cell: 0.2 }).source.enclosedCount;
const walls = (plan) => plan.objects.filter((o) => o.type === 'wall');

it('L 形房间沿墙中心线计算面积，正逆方向都闭合，可传入炁流', () => {
  for (const outline of [lShape, [...lShape].reverse()]) {
    const plan = buildOutline([], outline, 'living');
    expect(plan.error).toBeUndefined();
    expect(plan.objects).toContain(plan.selected);
    expect(plan.selected.type).toBe('living');
    expect(walls(plan)).toHaveLength(6);
    expect(areaOf(plan.selected.rings)).toBeCloseTo(32200);
    expect(inside(plan.selected.rings, plan.selected)).toBe(true);
    expect(freeEnds(plan.objects)).toHaveLength(0);
    expect(count(plan.objects)).toBe(1);
  }
});

it('新墙忽略同向续画点，包括首尾相接处，允许跨过原点击位置居中开门', () => {
  const outline = [p(0, 0), p(60, 0), p(120, 0), p(240, 0), p(240, 180), p(0, 180)];
  for (let i = 0; i < outline.length; i++) {
    const path = [...outline.slice(i), ...outline.slice(0, i)];
    const before = structuredClone(path);
    const plan = buildOutline([], path, 'living');
    expect(path).toEqual(before);
    expect(walls(plan)).toHaveLength(4);
    const door = { type: 'entry', x: 120, y: 0, angle: 0, span: 40 };
    expect(binding(plan.objects, door).t).toBeCloseTo(0.5);
    expect(openingIssue(plan.objects, door)).toBe('');
  }
});

it('斜边合并续画点，同时保留既有墙体的分段、标识和厚度', () => {
  const a = { ...wall(0, 0, 0, 90), uid: 'a', thickness: 9 };
  const b = { ...wall(0, 90, 0, 180), uid: 'b', thickness: 6 };
  const plan = buildOutline([a, b], [p(0, 0), p(80, 40), p(160, 80), p(0, 180), p(0, 90)], 'study');
  expect(walls(plan)).toHaveLength(4);
  expect(plan.objects).toContain(a);
  expect(plan.objects).toContain(b);
  expect(walls(plan)).toContainEqual(wall(0, 0, 160, 80));
  expect(areaOf(plan.selected.rings)).toBeCloseTo(14400);
});

it('凹口接着画第二间房可复用两段旧墙，不损坏原房间与门窗', () => {
  const first = buildOutline([], lShape, 'study');
  first.selected.uid = 'study1';
  const door = { type: 'door', uid: 'door1', x: 100, y: 142, angle: 90, span: 34 };
  first.objects.push(door);
  const before = structuredClone(first.objects);
  const next = buildOutline(first.objects, box(100, 80, 140, 130), 'bedroom');
  expect(next.error).toBeUndefined();
  expect(walls(next)).toHaveLength(8);
  expect(next.objects.find((o) => o.uid === 'study1').type).toBe('study');
  expect(next.objects).toContain(door);
  expect(binding(next.objects, door).o).toBe(binding(first.objects, door).o);
  expect(first.objects).toEqual(before);
  expect(count(next.objects)).toBe(2);
});

it('部分贴合矩形边时按需转换，远处矩形与只碰角的矩形仍可独立编辑', () => {
  const old = rect(),
    far = rect(600),
    corner = rect(400, 260);
  const door = { type: 'door', x: 200, y: 80, angle: 90, span: 40 };
  const objects = [old, far, corner, door];
  const before = structuredClone(objects);
  const plan = buildOutline(objects, box(200, 30, 100, 130), 'study');
  expect(plan.error).toBeUndefined();
  expect(objects).toEqual(before);
  expect(plan.objects).toContain(far);
  expect(plan.objects).toContain(corner);
  expect(plan.objects.find((o) => o.rings && o.type === 'living').uid).toBe('old');
  expect(walls(plan)).toHaveLength(7);
  expect(binding(plan.objects, door)).not.toBeNull();
});

it('重用反向且不连续的旧墙，保留墙厚和标识，只补上真实空缺', () => {
  const a = { ...wall(70, 0, -10, 0), uid: 'a', thickness: 8 };
  const b = { ...wall(140, 0, 210, 0), uid: 'b' };
  const plan = buildOutline([a, b], box(0, 0, 200, 90), 'living');
  expect(plan.error).toBeUndefined();
  expect(walls(plan)).toHaveLength(6);
  expect(plan.objects).toContain(a);
  expect(plan.objects).toContain(b);
  expect(plan.objects).toContainEqual(wall(70, 0, 140, 0));
});

it('允许沿斜墙、凹角走边和合法 T 形接点，拒绝穿过凹形内侧', () => {
  const shape = points([
    [0, 0],
    [300, 0],
    [300, 100],
    [200, 100],
    [200, 40],
    [100, 40],
    [100, 100],
    [0, 100],
  ]);
  const plan = buildOutline([], shape, 'living');
  expect(outlineEdgeIssue(plan.objects, p(0, 100), p(300, 100))).toBe('');
  expect(outlineEdgeIssue(plan.objects, p(50, 80), p(250, 80))).not.toBe('');
  expect(outlineEdgeIssue([wall(100, 0, 100, 200)], p(0, 80), p(100, 80))).toBe('');
  expect(outlineEdgeIssue([wall(100, 0, 100, 200)], p(0, 80), p(150, 80))).toMatch(/墙/);
  const sloped = buildOutline(
    [],
    points([
      [0, 0],
      [160, 80],
      [0, 140],
    ]),
    'living',
  );
  expect(outlineEdgeIssue(sloped.objects, p(20, 10), p(100, 50))).toBe('');
  const next = buildOutline(
    sloped.objects,
    points([
      [20, 10],
      [100, 50],
      [90, -50],
    ]),
    'study',
  );
  expect(next.error).toBeUndefined();
  expect(walls(next)).toHaveLength(5);
});

it('轮廓重叠、彼此包含或房间内部有短墙都应保留原图并拒绝提交', () => {
  const objects = [rect()];
  for (const outline of [
    box(0, 0, 200, 200),
    box(30, 40, 100, 90),
    box(-10, -10, 250, 250),
    box(150, 80, 160, 80),
  ]) {
    expect(buildOutline(objects, outline, 'living').error).toMatch(/重叠/);
  }
  const line = wall(80, 30, 80, 70);
  expect(buildOutline([line], box(0, 0, 130, 130), 'study').error).toMatch(/墙体/);
  expect(buildOutline([{ ...line, virtual: true }], box(0, 0, 130, 130), 'study').error).toMatch(/分区线/);
  expect(objects).toEqual([rect()]);
});

it('预警与闭合都保护墙上开口，贴门框可落笔，旧图不变', () => {
  const door = { type: 'door', x: 200, y: 100, angle: 90, span: 40 };
  const objects = [rect(), door];
  const before = structuredClone(objects);
  expect(outlineEdgeIssue(objects, p(200, 100), p(300, 100))).toMatch(/门窗/);
  expect(buildOutline(objects, box(200, 100, 100, 80), 'study').error).toMatch(/门窗/);
  expect(buildOutline(objects, box(200, 120, 100, 80), 'study').error).toBeUndefined();
  expect(objects).toEqual(before);
});

it('新墙不能穿过家具，整体包住原有家具时保留位置和朝向', () => {
  const item = { type: 'desk', x: 60, y: 60, width: 40, depth: 30, angle: 35 };
  expect(outlineEdgeIssue([item], p(60, 0), p(60, 100))).toMatch(/家具/);
  expect(buildOutline([item], box(0, 0, 130, 130), 'study').objects).toContain(item);
});

it('未生成房间的旧墙线也可共用，不能在其内部再画一层房间', () => {
  const old = walls(buildOutline([], box(0, 0, 200, 200), 'study'));
  expect(buildOutline(old, box(20, 20, 80, 80), 'study').error).toMatch(/重叠/);
  const next = buildOutline(old, box(200, 0, 100, 200), 'living');
  expect(next.error).toBeUndefined();
  expect(walls(next)).toHaveLength(7);
  expect(next.objects.filter((o) => o.rings)).toHaveLength(2);
  expect(old).toHaveLength(4);
});
