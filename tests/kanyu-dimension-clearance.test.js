import { expect, it } from 'vitest';
import { paintPlan } from '../src/kanyu/editor/paint.js';
import { overlaps } from '../src/kanyu/editor/furniture.js';
import { openingFootprint } from '../src/kanyu/editor/model.js';
import { layoutDimensions, paintDimensions } from '../src/kanyu/editor/dimensions.js';

const wall = { type: 'wall', x: -80, y: 0, x2: 80, y2: 0 };
const positionLines = [{ line: [0, 2.5, 0, 180], value: 177.5, kind: 'gap' }];
const layout = (context) => layoutDimensions(wall, 1, 0, 40, { objects: [wall], ...context }, () => 42);

it('近处挤满时主尺寸放到更远的空位，画布放不下时保护房名和控件', () => {
  const labels = [{ x: 0, y: 0, width: 320, height: 160 }];
  const [primary] = layout({ labels, stage: { w: 380, h: 260 } });
  expect(primary.label).toBe('4.00 m');
  expect(Math.abs(primary.textBox.y) - primary.textBox.height / 2).toBeGreaterThan(80);
  expect(Math.abs(primary.textBox.y) + primary.textBox.height / 2).toBeLessThan(130);
  expect(layout({ labels, positionLines, stage: { w: 150, h: 150 } })).toEqual([]);
});

it('优先保留主尺寸，净距线被家具挡住时不在相邻区域孤立地显示数字', () => {
  const bed = { type: 'bed', x: 0, y: 92, width: 207, depth: 165, angle: 0 };
  const dims = layout({ objects: [wall, bed], stage: { w: 240, h: 200 }, positionLines });
  expect(dims.map((d) => d.label)).toEqual(['4.00 m']);
});

it('辅助线从墙面延伸时绕开中间手柄，并避开主尺寸文字', () => {
  const [main, gap] = layout({ positionLines });
  expect(gap.secondary).toBe(true);
  expect(gap.gaps.some(({ lo, hi }) => lo < 0 && hi >= 5.5)).toBe(true);
  const y = main.textBox.y - positionLines[0].line[1];
  expect(gap.gaps.some(({ lo, hi }) => lo < y && hi > y)).toBe(true);
});

it('门扇和反侧的入户箭头都要留出空间，反转开向后仍然有效', () => {
  for (const reverseSwing of [true, false]) {
    const entry = { type: 'entry', x: 0, y: 0, span: 42, angle: 0, reverseSwing };
    const [{ textBox }] = layout({ objects: [wall, entry] });
    const towardSwing = textBox.y * (reverseSwing ? 1 : -1) > 0;
    const dx = Math.abs(textBox.x) - textBox.width / 2;
    const dy = Math.abs(textBox.y) - textBox.height / 2;
    expect(dx >= (towardSwing ? 21 : 6) || dy >= (towardSwing ? 42 : 17)).toBe(true);
  }
});

it('渲染两端引线时，遇到旋转的家具和房名都在边缘断开', () => {
  const desk = { type: 'desk', x: -80, y: -15, width: 12, depth: 6, angle: 45 };
  const labels = [{ x: 80, y: -15, width: 14, height: 6 }];
  const segments = [];
  let last;
  const c = new Proxy(
    {
      moveTo: (x, y) => (last = [x, y]),
      lineTo: (x, y) => segments.push([...last, x, y]),
      measureText: () => ({ width: 42 }),
    },
    { get: (target, key) => target[key] ?? (() => {}) },
  );
  paintDimensions(c, wall, 1, 0, 40, { objects: [wall, desk], labels });
  const leaders = segments.filter(([a, , b]) => a === b);
  expect(leaders.map(([x]) => x)).toEqual([0, 160]);
  for (const [, a, , b] of leaders) expect(Math.max(a, b)).toBeLessThanOrEqual(-20);
});

it('房间名整块避让沙发边沿、门扇和已选家具的方向标，旋转后仍能读到房名', () => {
  const room = { type: 'living', x: 90, y: 40, w: 200, h: 160 };
  const sofa = { type: 'sofa', x: 77, y: 60, width: 100, depth: 36, angle: 0 };
  const door = { type: 'door', x: 84, y: -40, span: 34, angle: 0, reverseSwing: true };
  const objects = [room, sofa, door];
  const arrow = { x: 77, y: 36, width: 20, depth: 20, angle: 0 };
  for (const rotation of [0, Math.PI / 5, -Math.PI / 3]) {
    for (const scale of [0.6, 1.5]) {
      const c = new Proxy({}, { get: () => () => {} });
      const labels = [];
      paintPlan(c, objects, sofa, rotation, true, 1, scale, null, { labels });
      expect(labels).toHaveLength(1);
      const text = { ...labels[0], depth: labels[0].height, angle: (-rotation * 180) / Math.PI };
      for (const box of [sofa, arrow, ...openingFootprint(door, objects)])
        expect(overlaps(box, text)).toBe(false);
    }
  }
});
