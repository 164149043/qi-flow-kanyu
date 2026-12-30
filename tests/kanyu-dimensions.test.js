import { it, expect } from 'vitest';
import { layoutDimensions } from '../src/kanyu/editor/dimensions.js';
import { paintPlan } from '../src/kanyu/editor/paint.js';

const wall = { type: 'wall', x: -80, y: 0, x2: 80, y2: 0 };
const dim = (o = wall, context = {}, rotation = 0, scale = 1, units = 40) =>
  layoutDimensions(o, scale, rotation, units, context, () => 42);
it('尺寸值保持厘米精度，未校尺时使用图纸单位，短墙将数值放在延长线', () => {
  const short = { ...wall, x: 0, x2: 15 };
  const [d] = dim(short, {}, 0, 1, 40);
  expect(d.label).toBe('0.38 m');
  expect(d.offset < 0 || d.offset > d.size).toBe(true);
  expect(dim(short, {}, 0, 2, null)[0].label).toBe('15 单位');
  expect(dim({ ...wall, type: 'window' })).toEqual([]);
});

it('尺寸文字可切换至空闲一侧避开真实房间标签、门扇、家具及平行墙', () => {
  const [base] = dim();
  expect(base.distance).toBe(-24);
  const label = { x: 0, y: -24, width: 75, height: 28 };
  const bed = { type: 'bed', x: 0, y: -24, width: 75, depth: 36, angle: 0 };
  const door = { type: 'door', x: 0, y: 0, span: 42, angle: 180, reverseSwing: true };
  const other = { ...wall, y: -24, y2: -24 };
  for (const context of [{ labels: [label] }, ...[bed, door, other].map((o) => ({ objects: [wall, o] }))]) {
    const [shifted] = dim(wall, context);
    expect(shifted.distance).toBe(24);
    expect(shifted.label).toBe('4.00 m');
  }
});

it('房名标签传递实际绘制位置，包含因家具而偏离中心的情况', () => {
  const room = { type: 'living', x: 0, y: 0, w: 260, h: 220 };
  const bed = { type: 'bed', x: 0, y: 0, width: 64, depth: 80, angle: 0 };
  const c = new Proxy({}, { get: () => () => {} });
  const labels = [];
  paintPlan(c, [room, bed], null, 0, true, 1, 1, null, { labels });
  expect(labels).toHaveLength(1);
  expect(labels[0]).toMatchObject({ width: 44, height: 24 });
  expect(Math.hypot(labels[0].x, labels[0].y)).toBeGreaterThan(0);
});

it('视窗边缘、旋转、缩放及非原点画布下标注都可见', () => {
  const room = { type: 'living', x: 110, y: -41, w: 152, h: 70 };
  for (const rotation of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 3]) {
    for (const scale of [0.6, 1, 1.6]) {
      const stage = { w: 360, h: 310, offsetX: 13, offsetY: -38 };
      const center = { x: 106, y: -38 };
      const dims = dim(room, { stage, center, objects: [room] }, rotation, scale);
      expect(dims).toHaveLength(2);
      expect(dims.map((d) => d.label)).toEqual(['3.80 m', '1.75 m']);
      for (const { textBox: b } of dims) {
        const x = (b.x - center.x) * scale,
          y = (b.y - center.y) * scale;
        const px = x * Math.cos(rotation) - y * Math.sin(rotation) + stage.offsetX;
        const py = x * Math.sin(rotation) + y * Math.cos(rotation) + stage.offsetY;
        const c = Math.abs(Math.cos(b.angle + rotation)),
          s = Math.abs(Math.sin(b.angle + rotation));
        expect(Math.abs(px) + ((b.width * c + b.height * s) * scale) / 2).toBeLessThan(stage.w / 2);
        expect(Math.abs(py) + ((b.width * s + b.height * c) * scale) / 2).toBeLessThan(stage.h / 2);
      }
    }
  }
});

it('两个方向都被占用时改换位置，尺寸线在交叉墙处断开', () => {
  const labels = [-24, 24].map((y) => ({ x: 0, y, width: 40, height: 22 }));
  const cross = { type: 'wall', x: -54, y: -200, x2: -54, y2: 200 };
  const [d] = dim(wall, { objects: [wall, cross], labels });
  expect(Math.abs(d.textBox.x) >= 48 || Math.abs(d.distance) > 45).toBe(true);
  expect(d.gaps.some((g) => g.lo < 26 && g.hi > 26)).toBe(true);
});
