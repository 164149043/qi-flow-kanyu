import { describe, test, expect } from 'vitest';
import { checkLayout } from '../src/kanyu/editor/layout.js';
import { makeItem } from '../src/kanyu/editor/furniture.js';
import { sample, pick } from '../src/kanyu/editor/model.js';
const opening = (type, x, y, angle = 0, span = 30) => ({ type, x, y, angle, span });
const wall = (x, y, x2, y2) => ({ type: 'wall', x, y, x2, y2 });
const entry = opening('entry', 0, 0),
  door = opening('door', 0, 120, 180),
  win = opening('window', 0, 250);
const divider = wall(-100, 120, 100, 120);
describe('门窗与视线', () => {
  test('缺失数据不报告为通过', () => {
    expect(checkLayout([]).every((g) => g.missing && g.status === '待补充')).toBe(true);
  });
  test('方向相反的门洞、局部重合和比例尺', () => {
    const [result] = checkLayout([entry, { ...door, x: 10 }], 40);
    expect(result.count).toBe(1);
    expect(result.rows[0].detail).toContain('0.50 米');
    expect(checkLayout([entry, { ...door, x: 30 }])[0].count).toBe(0);
    expect(checkLayout([entry, { ...door, angle: 90 }])[0].count).toBe(0);
  });
  test('中间实墙阻断入户视线，门洞切开两侧重合墙', () => {
    expect(checkLayout([entry, divider, win])[1].count).toBe(0);
    const walls = [divider, wall(100, 120, -100, 120)];
    expect(checkLayout([entry, ...walls, door, win])[1].count).toBe(1);
    expect(checkLayout([entry, ...walls, { ...door, x: 45 }, win])[1].count).toBe(0);
  });
  test('斜向门窗和墙体保持相对关系', () => {
    const k = Math.SQRT1_2;
    const a = { ...entry, angle: 45 },
      b = { ...win, x: -250 * k, y: 250 * k, angle: 45 };
    expect(checkLayout([a, b])[1].count).toBe(1);
    expect(checkLayout([a, b, wall(-200, 0, 0, 200)])[1].count).toBe(0);
  });
  test('窄缝可见，开口宽度同时影响命中及分析', () => {
    const wide = { ...door, x: 40, span: 60 };
    expect(pick([wide], { x: 12, y: 120 }, 1)).toBe(wide);
    expect(checkLayout([entry, wide])[0].rows[0].detail).toContain('5 图纸单位');
    expect(checkLayout([entry, door, wall(-20, 50, 14, 50)])[0].rows[0].detail).toContain('1 图纸单位');
  });
});
describe('床与灶台', () => {
  const bed = makeItem('bed', 0, 190);
  test('床位受门洞投影、墙体和床角度影响', () => {
    expect(checkLayout([entry, bed])[3].count).toBe(1);
    expect(checkLayout([entry, bed, divider])[3].count).toBe(0);
    expect(checkLayout([entry, { ...bed, x: 50 }])[3].count).toBe(0);
    expect(checkLayout([entry, { ...bed, x: 50, angle: 90 }])[3].count).toBe(1);
  });
  test('实墙合并去重，扣除窗户，不把床尾当床头', () => {
    const w = wall(-60, 140, 60, 140);
    expect(checkLayout([bed, w])[2].count).toBe(0);
    expect(checkLayout([bed, w, w, { ...win, y: 140 }])[2].count).toBe(1);
    expect(checkLayout([{ ...bed, angle: 180 }, w])[2].count).toBe(1);
    expect(checkLayout([bed, wall(-60, 130, 60, 130)])[2].count).toBe(1);
  });
  test('相邻按灶台外沿到卫浴边界的距离判定，点位不足以判断', () => {
    const bath = { type: 'bathroom', x: 100, y: 0, w: 80, h: 90 };
    const stove = makeItem('stove', 12, 0);
    expect(checkLayout([bath, stove])[4].count).toBe(1);
    expect(checkLayout([bath, { ...stove, angle: 90 }])[4].count).toBe(0);
    expect(checkLayout([bath, { ...stove, x: 100 }])[4].rows[0].detail).toContain('中心落在');
    expect(checkLayout([{ type: 'bathroom', x: 100, y: 0 }, stove])[4].missing).toBeTruthy();
  });
  test('多边形卫生间用实际边界', () => {
    const bath = {
      type: 'bathroom',
      rings: [
        [
          [0, 0],
          [120, 0],
          [120, 30],
          [30, 30],
          [30, 130],
          [0, 130],
        ],
      ],
    };
    expect(checkLayout([bath, makeItem('stove', 90, 100)])[4].count).toBe(0);
    expect(checkLayout([bath, makeItem('stove', 66, 100)])[4].count).toBe(1);
  });
  test('示例可复现，分析不改动图纸', () => {
    const objects = sample(),
      before = structuredClone(objects);
    expect(checkLayout(objects).map((g) => g.count)).toEqual([1, 0, 0, 2, 0]);
    expect(objects).toEqual(before);
  });
});
