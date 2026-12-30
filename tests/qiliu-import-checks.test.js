import { describe, expect, it } from 'vitest';
import { convertPlan, formatPlanSize } from '../src/plan/convert.js';
import { freeEnds } from '../src/plan/schema.js';
import { freeEnds as editorEnds } from '../src/kanyu/editor/model.js';

const grid = { W: 150, H: 100, cell: 0.2 };
const wall = (uid, x, y, x2, y2) => ({ type: 'wall', uid, x, y, x2, y2 });
const box = [
  wall('north', 0, 0, 200, 0),
  wall('east', 200, 0, 200, 120),
  wall('south', 200, 120, 0, 120),
  wall('west', 0, 120, 0, 0),
];
const convert = (objects, unitsPerMeter) =>
  convertPlan({ id: 'test', state: { objects, unitsPerMeter } }, grid);

describe('炁流导入检查', () => {
  it('开放墙端仅作提示，保留室内独立隔断和 T 形交点', () => {
    const objects = [...box, wall('partition', 0, 60, 80, 60)];
    expect(editorEnds).toBe(freeEnds);
    expect(freeEnds(objects)).toEqual([{ x: 80, y: 60, uid: 'partition' }]);
    const result = convert(objects);
    expect(result.looseEnds).toHaveLength(1);
    expect(result.looseEnds[0]).toMatchObject({ uid: 'partition' });
    expect(result.source).toMatchObject({ enclosedCount: 1, looseEndCount: 1, estimated: true });
    expect(result.warnings).toEqual([]);
  });

  it('缺少外墙时标出墙端，提示无法统计室内分区，仍保留可模拟的网格', () => {
    const objects = [...box.slice(0, 3), { ...box[3], virtual: true }];
    const result = convert(objects, 40);
    expect(result.source).toMatchObject({ enclosedCount: 0, looseEndCount: 2, estimated: false });
    expect(result.warnings.join('')).toContain('没有围合区域');
    expect(result.looseEnds.map((end) => end.uid)).toEqual(['north', 'south']);
    expect(result.solid.some(Boolean)).toBe(true);
  });

  it('虚拟分区保留两个用途标注，但只计算一个围合区', () => {
    const objects = [
      ...box,
      { ...wall('divider', 100, 0, 100, 120), virtual: true },
      { type: 'living', x: 50, y: 60, rings: [] },
      { type: 'kitchen', x: 150, y: 60, rings: [] },
    ];
    const result = convert(objects);
    expect(result.source.enclosedCount).toBe(1);
    expect(result.source.rooms).toHaveLength(2);
    expect(result.looseEnds).toHaveLength(0);
    expect(result.warnings).toEqual([]);
    expect(result.solid).toEqual(convert(box).solid);
  });

  it('分别定位宽度、脱离墙线、重叠等问题，不改动原始门窗', () => {
    const door = { type: 'door', uid: 'ok', angle: 0, x: 60, y: 0, span: 32 };
    const objects = [
      ...box,
      door,
      { ...door, type: 'window', uid: 'collision' },
      { ...door, x: 130, uid: 'tiny', span: 5 },
      { ...door, x: 130, uid: 'loose', detached: true },
      { ...door, x: 130, uid: 'moved', y: 40 },
      { ...door, x: NaN, uid: 'malformed' },
    ];
    const before = structuredClone(objects);
    const result = convert(objects);
    expect(objects).toEqual(before);
    expect(result.openings).toHaveLength(1);
    expect(result.skipped.map(({ uid, reason }) => [uid, reason])).toEqual([
      ['collision', 'overlap'],
      ['tiny', 'narrow'],
      ['loose', 'detached'],
      ['moved', 'offWall'],
      ['malformed', 'invalid'],
    ]);
    expect(result.source.skippedCount).toBe(5);
    expect(result.warnings[0]).toMatch(/^5 处/);
  });
});

it('载入有明确尺寸的房间时保留厘米精度，未校尺时仍显示估算', () => {
  const objects = [{ type: 'living', x: 0, y: 0, w: 350, h: 254 }];
  const measured = convert(objects, 40).source;
  expect(measured.estimated).toBe(false);
  expect(formatPlanSize(measured)).toBe('8.75 × 6.35');
  expect(convert(objects).source.estimated).toBe(true);
  expect(formatPlanSize(convert(box).source)).toBe('5.0 × 3.0');
});
