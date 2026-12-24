import { describe, expect, it } from 'vitest';
import { templates } from '../src/kanyu/editor/plans.js';
import { convertPlan } from '../src/plan/convert.js';
import { traceCells } from '../src/plan/grid.js';
import { makeItem, sample, isOpening } from '../src/plan/schema.js';
import { availablePlans } from '../src/plan/storage.js';

const grid = { W: 150, H: 100, cell: 0.2 },
  stride = grid.W + 2;
const convert = (objects, params = {}) =>
  convertPlan({ id: 'test', name: '测试', state: { objects, ...params } }, grid);

// 门窗全部封闭时，每个房间都应是独立连通域。边界外还有一个连通域。
function countRooms(mask) {
  const seen = mask.slice();
  let areas = 0;
  for (let i = 0; i < seen.length; i++) {
    if (seen[i]) continue;
    areas++;
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const k = stack.pop();
      for (const n of [k - 1, k + 1, k - stride, k + stride]) {
        if (seen[n] === 0) {
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
  }
  return areas - 1;
}
describe('堪舆图纸转炁流网格', () => {
  it.each(templates)('$name 保留封闭区域和每个开口，且不改写图纸', ({ build }) => {
    const objects = build(),
      before = structuredClone(objects);
    const { solid, source, openings, warnings } = convert(objects);
    expect(objects).toEqual(before);
    expect(warnings).toEqual([]);
    expect(countRooms(solid)).toBe(source.rooms.length);
    expect(openings.length).toBe(objects.filter(isOpening).length);
    expect(openings.filter((f) => f.entry)).toHaveLength(1);
    for (const f of openings) {
      const line = traceCells(f.i, f.j, f.bearing, f.len, grid.W, grid.H);
      expect(line.every((c) => solid[c] === 1)).toBe(true);
      expect(f.open).toBe(f.type === 'door');
    }
  });
  it('已校准的比例、任意角度和流年独立于盘面缩放', () => {
    const { source, doorFacing, planOffset, year } = convert(sample(), {
      unitsPerMeter: 50,
      size: 2.1,
      rotation: 37,
      doorDir: 135,
      flowYear: 2031,
    });
    expect(source).toMatchObject({ width: 8.8, depth: 6.8, estimated: false });
    expect(source.items[0]).toMatchObject({ width: 1.28, depth: 1.6, angle: 270 });
    expect([doorFacing, planOffset, year]).toEqual([135, 37, 2031]);
  });
  it('保留手定中心，超界时明确告知改用外框中心', () => {
    const off = convert(sample(), { center: { x: 40, y: 24 } });
    expect(off.previewCenter).toEqual([70.5, 47.5]);
    expect(off.source.rooms[0].i).toBe(53);
    expect(off.warnings).toEqual([]);
    const far = convert(sample(), { center: { x: -1200, y: 0 } });
    expect(far.warnings[0]).toMatch(/外框中心/);
    expect(far.solid).toEqual(convert(sample()).solid);
  });
  it('未校准时标为估算，家具不改变墙场，门扇避开沙发', () => {
    const plan = convert(sample());
    expect(plan.source).toMatchObject({ width: 11, depth: 8.5, estimated: true });
    expect(plan.source.items).toHaveLength(5);
    const empty = convert(sample().filter((o) => !o.width));
    expect(plan.solid).toEqual(empty.solid);
    expect(plan.openings.some((o) => o.reverseSwing)).toBe(true);
    expect(empty.openings.some((o) => o.reverseSwing)).toBe(false);
  });
  it('门从中心转换成轴点，拒绝重复、悬空和太窄的开口', () => {
    const door = { x: 0, y: 0, angle: 0, type: 'entry', span: 40 };
    const result = convert([
      { type: 'wall', x: -100, y: 0, x2: 100, y2: 0 },
      door,
      door,
      { ...door, y: 45 },
      { ...door, span: 3 },
      { ...door, x: 50, detached: true },
    ]);
    expect(result.openings).toMatchObject([{ i: 73, j: 51, len: 5, bearing: 90 }]);
    expect(result.warnings[0]).toMatch(/^4 处/);
  });
  it('斜墙连续，墙端不会越过网格边界', () => {
    const corners = [
      [0, -106],
      [143, 0],
      [0, 106],
      [-143, 0],
    ];
    const { solid } = convert(
      corners.map(([x, y], i) => {
        const [x2, y2] = corners[(i + 1) % 4];
        return { type: 'wall', x, y, x2, y2 };
      }),
    );
    expect(countRooms(solid)).toBe(1);
    expect(traceCells(1, 1, 270, 5, 150, 100)).toEqual([stride + 1]);
  });
  it('空图、家具、笔迹和超出范围的图纸不会生成错误的墙', () => {
    expect(() =>
      convert([
        makeItem('bed', 0, 0),
        {
          type: 'pen',
          w: 10,
          points: [
            [0, 0],
            [10, 10],
          ],
        },
      ]),
    ).toThrow(/墙体/);
    expect(() => convert(sample(), { unitsPerMeter: 10 })).toThrow(/超过可用范围/);
    expect(() => convert(sample(), { unitsPerMeter: 0 })).toThrow(/校准/);
  });
  it('直接读取本机自建与旧版线稿，没有保存示例时提供默认户型', () => {
    const rows = availablePlans({
      length: 1,
      key: () => 'kanyu:plan:abc',
      getItem: (key) =>
        key === 'kanyu:plan:abc'
          ? JSON.stringify({ name: '旧图', sketch: [{ x1: 0, y1: 0, x2: 200, y2: 0 }] })
          : null,
    });
    expect(convertPlan(rows[0], grid).source.rooms).toHaveLength(6);
    expect(
      convertPlan(
        rows.find((r) => r.id === 'abc'),
        grid,
      ).source,
    ).toMatchObject({ name: '旧图', width: 5 });
  });
});
