import { expect, it } from 'vitest';
import { reshapeWall } from '../src/kanyu/editor/wall-reshape.js';
import { areaOf } from '../src/kanyu/editor/geometry.js';
import { binding } from '../src/kanyu/editor/constraints.js';
import { freeEnds, syncRooms } from '../src/kanyu/editor/model.js';
import { makeItem } from '../src/plan/schema.js';
import { convertPlan } from '../src/plan/convert.js';

const wall = (x, y, x2, y2) => ({ type: 'wall', x, y, x2, y2 });
const box = () => [wall(0, 0, 240, 0), wall(240, 0, 240, 180), wall(240, 180, 0, 180), wall(0, 180, 0, 0)];
const point = (start) => ({ kind: 'point', start });
const offset = (depth, start = 50, width = 80) => ({ kind: 'offset', start, width, depth });
const join = (end) => ({ kind: 'join', end });
function rooms(list) {
  return list.filter((o) => o.rings).sort((a, b) => a.x - b.x);
}
function prepare(list) {
  const state = { objects: list };
  syncRooms(state);
  rooms(state.objects).forEach((o, i) => Object.assign(o, { uid: 'r' + i, type: i ? 'study' : 'living' }));
  return state.objects;
}

it('指定距离插点，只保留一个墙体标识，可以双向合并恢复原墙', () => {
  const objects = prepare(box());
  const w = objects[0];
  Object.assign(w, { thickness: 9, uid: 'boundary' });
  const before = structuredClone(objects);
  const result = reshapeWall(objects, w, point(102.75));
  expect(objects).toEqual(before);
  expect(result.removed).toEqual([w]);
  expect(result.added).toEqual([
    { ...w, x2: 102.75 },
    { ...wall(102.75, 0, 240, 0), thickness: 9 },
  ]);
  expect(result.selected).toBe(result.added[0]);
  expect(rooms(result.objects)[0]).toMatchObject({ type: 'living', uid: 'r0' });
  for (const [i, end] of [
    [0, true],
    [1, false],
  ]) {
    const next = reshapeWall(result.objects, result.added[i], join(end));
    expect(next.added).toHaveLength(1);
    expect(next.selected).toMatchObject({ ...wall(0, 0, 240, 0), thickness: 9 });
    expect(freeEnds(next.objects)).toHaveLength(0);
  }
});

it('反向斜墙沿自身法线凹凸，预览保留厚度与中段 uid', () => {
  const source = { ...wall(160, 120, 0, 0), uid: 'W', thickness: 8 };
  const { added, selected } = reshapeWall([source], source, offset(30, 50, 100));
  expect(added).toHaveLength(5);
  expect(added.every((o) => o.thickness === 8)).toBe(true);
  expect(added.filter((o) => o.uid)).toEqual([selected]);
  expect(selected).toMatchObject({ ...wall(138, 66, 58, 6), uid: 'W' });
  expect(freeEnds(added)).toHaveLength(2);
});

it('共墙凹凸后面积一增一减，排序变化不丢失原用途和 uid', () => {
  const partition = wall(120, 0, 120, 180);
  const objects = prepare([...box(), partition]);
  const before = structuredClone(objects);
  for (const d of [50, -50]) {
    const plan = reshapeWall(objects, partition, offset(d));
    const [left, right] = rooms(plan.objects);
    expect(plan.selected).toMatchObject(wall(120 - d, 50, 120 - d, 130));
    expect(left).toMatchObject({ uid: 'r0', type: 'living' });
    expect(right).toMatchObject({ uid: 'r1', type: 'study' });
    expect(areaOf(left.rings)).toBe(21600 - 80 * d);
    expect(areaOf(right.rings)).toBe(21600 + 80 * d);
    expect(freeEnds(plan.objects)).toHaveLength(0);
    const { source } = convertPlan(
      { state: { objects: plan.objects, unitsPerMeter: 40 } },
      { W: 180, H: 120, cell: 0.2 },
    );
    expect(source.enclosedCount).toBe(2);
  }
  expect(objects).toEqual(before);
});

it('移除直角后形成斜边，保留原房间，原始只有墙线时也可处理', () => {
  for (const objects of [box(), prepare(box())]) {
    const plan = reshapeWall(objects, objects[0], join(true));
    expect(plan.removed).toHaveLength(2);
    expect(plan.selected).toMatchObject(wall(0, 0, 240, 180));
    const [room] = rooms(plan.objects);
    expect(room.type).toBe(objects.length > 4 ? 'living' : 'unassigned');
    expect(areaOf(room.rings)).toBe(21600);
  }
});

it('拐角两段必须是同厚实体墙，开放端、丁字接点和分区线不允许拉直', () => {
  const w = wall(0, 0, 100, 0),
    leg = wall(100, 0, 100, 90);
  for (const more of [
    [],
    [wall(100, -60, 100, 60)],
    [leg, wall(100, 0, 250, 0)],
    [{ ...leg, virtual: true }],
    [{ ...leg, thickness: 11 }],
    [wall(100, 0, 30, 0)],
  ]) {
    expect(reshapeWall([w, ...more], w, join(true)).error).toBeTruthy();
  }
});

it('拦截新旧墙之间的短隔墙、跨墙、丁字接点、重描与嵌套矩形', () => {
  const w = wall(0, 0, 240, 0);
  for (const obstacle of [
    wall(61, 0, 61, -50),
    wall(70, 30, 90, 30),
    wall(45, 50, 190, 50),
    wall(50, 60, 130, 60),
    { ...wall(75, 10, 75, 30), virtual: true },
    { type: 'study', x: 90, y: 30, w: 25, h: 25 },
  ]) {
    expect(reshapeWall([w, obstacle], w, offset(60)).error).toBeTruthy();
  }
  expect(reshapeWall([w, wall(50, 0, 50, 100)], w, point(50)).error).toMatch(/交点/);
  expect(reshapeWall([w, wall(0, 0, 60, 0)], w, point(100)).error).toMatch(/重叠|重复/);
  expect(reshapeWall([w, wall(0, 20, 0, 100)], w, offset(60)).error).toBeUndefined();
});

it('拉直时避开斜边上的墙、悬空接点和中途会扫过的家具', () => {
  const [a, b] = box();
  for (const obstacle of [
    wall(120, 0, 120, -60),
    wall(120, 90, 120, 130),
    wall(110, 110, 155, 40),
    makeItem('desk', 170, 70),
  ]) {
    expect(reshapeWall([a, b, obstacle], a, join(true)).error).toBeTruthy();
  }
  const desk = makeItem('desk', 90, 40);
  expect(reshapeWall([a, desk], a, offset(80)).error).toContain('家具');
  expect(reshapeWall([a, desk], a, offset(23)).error).toContain('家具');
  expect(reshapeWall([a, desk], a, offset(-40)).error).toBeUndefined();
});

it('校验墙厚，平移后中心线分离但墙面相交也要拦截', () => {
  const a = { ...wall(0, 0, 240, 0), thickness: 6 };
  const b = { ...wall(0, 60, 240, 60), thickness: 10 };
  expect(reshapeWall([a, b], a, offset(53)).error).toContain('净距');
  expect(reshapeWall([a, b], a, offset(52)).error).toBeUndefined();
});

it('插点、偏移、拉直均不会留下无主门窗，未受影响的门窗保持原尺寸与方向', () => {
  const [a, b] = box();
  for (const type of ['window', 'door', 'entry']) {
    const opening = { type, x: 90, y: 0, angle: 180, span: 40, uid: 'D', reverseSwing: true };
    const objects = [a, b, opening];
    for (const command of [point(90), point(71), offset(30), offset(-30), join(true)]) {
      expect(reshapeWall(objects, a, command).error).toContain('门窗');
    }
    for (const command of [point(110), offset(20, 110, 60)]) {
      const plan = reshapeWall(objects, a, command);
      expect(plan.objects).toContain(opening);
      expect(binding(plan.objects, opening).o).toBe(plan.added[0]);
    }
  }
});

it('拒绝错误参数、过短新墙和过时的选中对象', () => {
  const w = wall(0, 0, 200, 0);
  for (const command of [
    null,
    {},
    point(NaN),
    point(0),
    point(197),
    offset(0),
    offset(-2),
    offset(Infinity),
    offset(30, 90, 109),
    offset(20, 20, 2),
  ]) {
    expect(reshapeWall([w], w, command).error).toBeTruthy();
  }
  expect(reshapeWall([w], { ...w }, point(40)).error).toBeTruthy();
  w.virtual = true;
  expect(reshapeWall([w], w, point(40)).error).toBeTruthy();
});
