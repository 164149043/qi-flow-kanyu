import { expect, it } from 'vitest';
import { outlineClosures, outlineIssue } from '../src/kanyu/editor/outline-geometry.js';
import { areaOf, closedRooms } from '../src/kanyu/editor/geometry.js';

const p = (x, y) => ({ x, y });
const start = p(0, 0);

it('可从空白起笔，允许继续向前，拒绝极短边和沿斜线原路折返', () => {
  expect(outlineIssue([], start)).toBe('');
  expect(outlineIssue([start], p(4, 0))).toBe('');
  expect(outlineIssue([start], p(2, 3))).toContain('太短');
  const line = [start, p(30, 40)];
  expect(outlineIssue(line, p(60, 80))).toBe('');
  expect(outlineIssue(line, p(15, 20))).toContain('折返');
  expect(outlineIssue(line, p(-15, -20))).toContain('折返');
  expect(outlineIssue(line, start)).toContain('三个墙角');
});

it('不允许穿越、触碰原轮廓或越过起点再继续延伸', () => {
  const path = [start, p(100, 0), p(100, 100), p(40, 100), p(40, 40)];
  for (const next of [p(50, -10), p(40, 0), p(100, 0), p(-30, -30)])
    expect(outlineIssue(path, next)).toContain('相交');
  expect(outlineIssue(path, start)).toBe('');
  expect(outlineIssue(path, p(-5e-7, 0))).toBe('');
});

it('首尾相接可同向共线但不能覆盖起始边', () => {
  const path = [start, p(100, 0), p(100, 80)];
  expect(outlineIssue([...path, p(160, 80), p(160, 0)], start)).toContain('重叠');
  expect(outlineClosures([...path, p(-30, 80), p(-30, 0)])).toEqual([
    { via: null, label: '直线闭合', area: 10400 },
  ]);
});

it('L 形优先补成直角，U 形和斜边候选面积与实际围合一致', () => {
  const l = [start, p(160, 0), p(160, 60), p(80, 60), p(80, 140)];
  const u = [start, p(200, 0), p(200, 200), p(140, 200), p(140, 60), p(60, 60), p(60, 200)];
  expect(outlineClosures(l)).toEqual([
    { via: p(0, 140), label: '先横后竖', area: 16000 },
    { via: null, label: '直线闭合', area: 10400 },
  ]);
  expect(outlineClosures(u)[0].area).toBe(28800);
  for (const path of [l, u, [...u].reverse()]) {
    const original = structuredClone(path);
    for (const { via, area } of outlineClosures(path)) {
      const corners = via ? [...path, via] : path;
      const walls = corners.map(({ x, y }, i) => {
        const next = corners[(i + 1) % corners.length];
        return { type: 'wall', x, y, x2: next.x, y2: next.y };
      });
      const rooms = closedRooms(walls);
      expect(rooms).toHaveLength(1);
      expect(areaOf(rooms[0].rings)).toBeCloseTo(area);
    }
    expect(path).toEqual(original);
  }
});

it('一条斜边可选两个三角形；同轴终点不提供重复补角', () => {
  expect(outlineClosures([start, p(40, 20)])).toEqual([
    { via: p(40, 0), label: '先竖后横', area: 400 },
    { via: p(0, 20), label: '先横后竖', area: 400 },
  ]);
  expect(outlineClosures([start, p(40, 0)])).toEqual([]);
  expect(outlineClosures([start, p(40, 0), p(40, 30), p(0, 30)])).toEqual([
    { via: null, label: '直线闭合', area: 1200 },
  ]);
});

it('两条边优先补成矩形，并按面积门槛分别过滤斜线与直角选项', () => {
  const corners = [start, p(15, 0), p(15, 15)];
  expect(outlineClosures(corners)).toEqual([{ via: p(0, 15), label: '先横后竖', area: 225 }]);
  expect(outlineIssue(corners, start)).toContain('面积太小');
  expect(outlineClosures([start, p(100, 0), p(100, 3)])).toEqual([]);
  expect(outlineClosures([start, p(100, 0), p(100, 30)]).map((c) => c.label)).toEqual([
    '先横后竖',
    '直线闭合',
  ]);
});

it('无可行闭合路径时省略所有选项，不将自交路径补成多个围合区', () => {
  const path = [start, p(100, 0), p(100, 100), p(60, 100), p(60, 30), p(30, 30), p(30, 80), p(50, 80)];
  expect(outlineClosures(path)).toEqual([]);
  expect(outlineClosures([start, p(100, 100), p(0, 100), p(100, 0)])).toEqual([]);
});

it('拒绝非有限坐标和面积溢出，不让缺失顶点产生闭合建议', () => {
  for (const bad of [p(NaN, 0), p(Infinity, 2), null, {}]) {
    expect(outlineIssue([start], bad)).toBeTruthy();
    expect(outlineIssue([start, bad], p(20, 20))).toBeTruthy();
    expect(outlineClosures([start, bad])).toEqual([]);
  }
  expect(outlineClosures([start, p(1e250, 1e250)])).toEqual([]);
  expect(outlineClosures(new Array(3))).toEqual([]);
  expect(outlineClosures([])).toEqual([]);
  expect(outlineClosures([start])).toEqual([]);
});
