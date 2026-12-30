import { expect, it, vi } from 'vitest';
import { inside } from '../src/kanyu/editor/geometry.js';
import { wallShapes, fillWalls } from '../src/kanyu/editor/wall-junctions.js';
import { paintPlan } from '../src/kanyu/editor/paint.js';

const wall = (a, b, thickness = 6) => ({ a, b, thickness });
const solid = ({ faces, gaps }, x, y) =>
  faces.some((f) => inside([f], { x, y })) && !gaps.some((f) => inside([f], { x, y }));

it('正交转角沿各自墙厚闭合，墙段反向及重合时不重复补角', () => {
  const horizontal = wall([0, 0], [80, 0], 16);
  const vertical = wall([0, 50], [0, 0], 4);
  const shapes = wallShapes([horizontal, vertical, wall([80, 0], [0, 0], 5)], []);
  expect(shapes.faces).toHaveLength(4);
  expect(solid(shapes, -1.9, -7.9)).toBe(true);
  expect(solid(shapes, -2.1, -2)).toBe(false);
  expect(solid(shapes, -1, -8.1)).toBe(false);
  expect(solid(shapes, 80.1, 0)).toBe(false);
});

it('斜接角沿外边线延长，锐角不生成长刺，单独端点与零长线不补墙', () => {
  const first = wall([0, 0], [40, 40]);
  const right = wallShapes([first, wall([40, -40], [0, 0])], []);
  expect(solid(right, -4, 0)).toBe(true);
  expect(solid(right, -4.3, 0)).toBe(false);
  const acute = wallShapes([first, wall([40, 41], [0, 0])], []);
  expect(acute.faces.at(-1)).toHaveLength(3);
  const free = wallShapes([first, wall([0, 0], [0, 0]), wall([0, -0.5], [40, -40])], []);
  expect(free.faces).toHaveLength(2);
});

it('丁字接头和反向共墙统一绕向并一次填色，部分重合不改变局部宽度', () => {
  const walls = [wall([0, 0], [100, 0], 8), wall([100, 0], [50, 0], 14), wall([50, 0], [50, 90], 12)];
  const shapes = wallShapes(walls, []);
  expect(solid(shapes, 10, 6)).toBe(false);
  expect(solid(shapes, 49, -6)).toBe(false);
  expect(solid(shapes, 60, 6)).toBe(true);
  expect(solid(shapes, 50, 10)).toBe(true);
  for (const face of shapes.faces) {
    const signed = face.reduce((area, [x, y], i) => {
      const [u, v] = face[(i + 1) % face.length];
      return area + x * v - y * u;
    }, 0);
    expect(signed).toBeGreaterThan(0);
  }
  const fill = vi.fn();
  fillWalls(new Proxy({}, { get: (_, k) => (k === 'fill' ? fill : () => {}) }), walls, [], 'black');
  expect(fill).toHaveBeenCalledTimes(1);
});

it('共墙反向开口保留最大净空，贴框横墙止于洞口，正常墙面和洞旁角点保留', () => {
  const walls = [
    wall([0, 0], [80, 0], 8),
    wall([80, 0], [0, 0], 16),
    wall([20, 0], [20, 30], 12),
    wall([0, 0], [0, 30], 8),
  ];
  const shapes = wallShapes(walls, [
    [
      [60, 0],
      [20, 0],
    ],
  ]);
  expect(shapes.gaps).toHaveLength(1);
  expect(solid(shapes, 24, 7.9)).toBe(false);
  expect(solid(shapes, 24, 8.1)).toBe(true);
  expect(solid(shapes, 19.9, 0)).toBe(true);
  expect(solid(shapes, 59.9, 0)).toBe(false);
  expect(solid(shapes, 60.1, 0)).toBe(true);
  expect(solid(shapes, -3, -7)).toBe(true);
});

it('分区线仍是虚线，悬停轮廓只在交互编辑时出现，独立门不裁墙', () => {
  const sofa = { type: 'sofa', x: 0, y: 20, width: 80, depth: 30, angle: 90 };
  const door = { type: 'entry', x: 40, y: 0, span: 30, angle: 0, detached: true };
  const solid = { type: 'wall', x: 0, y: 0, x2: 90, y2: 0 };
  const divider = { ...solid, y: 10, y2: 10, virtual: true };
  const log = { strokeRect: vi.fn(), setLineDash: vi.fn(), clip: vi.fn() };
  const c = new Proxy(log, { get: (o, k) => o[k] || (() => {}) });
  const draw = (object, interactive = true) => {
    log.strokeRect.mockClear();
    paintPlan(c, [sofa, solid, door, divider], null, 0, true, 1, 2, null, { interactive, hover: { object } });
  };
  draw(sofa);
  expect(log.strokeRect).toHaveBeenCalledWith(-41, -16, 82, 32);
  expect(log.setLineDash).toHaveBeenCalledWith([3, 2]);
  expect(log.clip).not.toHaveBeenCalled();
  draw(door);
  expect(log.strokeRect).toHaveBeenCalledWith(-16.5, -4.5, 33, 9);
  draw(door, false);
  expect(log.strokeRect).not.toHaveBeenCalled();
});
