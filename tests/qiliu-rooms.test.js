import { describe, it, expect } from 'vitest';
import { roomRegions, measure } from '../src/plan/rooms.js';
import { benchmark } from '../src/core/benchmark.js';
import { sample } from '../src/plan/schema.js';
import { convertPlan } from '../src/plan/convert.js';
import { traceCells } from '../src/plan/grid.js';
import layout from '../src/scene/default-layout.json';

describe('分室划分', () => {
  it('默认户型补上门窗后分成六区，不引入室外或屏风', () => {
    const mask = new Uint8Array(Buffer.from(layout.solid, 'base64'));
    for (const f of layout.fixtures)
      if (f.type !== 'screen') {
        for (const c of traceCells(f.i, f.j, f.bearing, f.len, 150, 100)) mask[c] = 1;
      }
    const areas = roomRegions(mask, 150, 100);
    expect(areas).toHaveLength(6);
    expect(areas.flatMap((a) => a.cells)).not.toContain(153);
  });
  it('按照中心点映射房间名并排除外部区域', () => {
    const { source, solid } = convertPlan({ state: { objects: sample() } }, { W: 150, H: 100, cell: 0.2 });
    const result = roomRegions(solid, 150, 100, source.rooms);
    expect(result.map((r) => r.name).sort()).toEqual(source.rooms.map((r) => r.name).sort());
    expect(new Set(result.flatMap((r) => r.cells)).size).toBe(result.reduce((n, r) => n + r.cells.length, 0));
  });
  it('非方形封闭区域和边界开口', () => {
    const mask = new Uint8Array(49);
    for (const k of [9, 10, 11, 15, 19, 22, 25, 29, 31, 37]) mask[k] = 1;
    expect(roomRegions(mask, 5, 5)[0].cells.sort()).toEqual([16, 17, 18, 23, 24, 30]);
    mask[10] = 0;
    expect(roomRegions(mask, 5, 5)).toEqual([]);
  });
});

describe('房间统计与等时对照', () => {
  it('按有效格数计算速度大小和低速占比，排除墙体、屏风和无效值', () => {
    const f = { solid: [0, 0, 1, 0], u: [3, 0, 9, NaN], v: [4, 0, 9, 10], dye: [1, 2, 5, 3] };
    expect(measure([0, 1, 2, 3], 'speed', f)).toEqual({ mean: 2.5, low: 50 });
    expect(measure([0, 1, 2, 3], 'light', f)).toEqual({ mean: 2, low: null });
    expect(measure([2], 'energy', f)).toBeNull();
  });
  it('相同光源和边界重复计算一致，不共享不同模式的场', () => {
    const W = 17,
      H = 13,
      solid = new Uint8Array(19 * 15),
      glass = solid.slice();
    const rooms = [{ cells: [100, 101, 102, 103, 119, 120, 121, 122] }];
    const settings = {
      windDirection: 90,
      windSpeed: 3,
      lightPts: [{ i: 6, j: 5, strength: 1 }],
      qiPorts: [],
      structs: [],
    };
    const job = { W, H, solid, glass, rooms, settings };
    const [first] = benchmark(job);
    expect(first.light).toBeGreaterThan(0);
    expect(first.speed).toBeGreaterThan(0);
    expect(first.energy).toBe(0);
    expect(benchmark(job)[0]).toEqual(first);
    const [second] = benchmark({
      ...job,
      settings: { ...settings, windSpeed: 0, qiPorts: [{ i: 6, j: 5, bearing: 90, amount: 2, r: 4 }] },
    });
    expect(second.speed).toBe(0);
    expect(second.energy).toBeGreaterThan(0);
    expect(second.low).toBe(100);
    expect(second.light).toBe(first.light);
  });
});

it('切换模式不会把风迹、光强当成炁浓度，切回时保持原场，重置清空各场', async () => {
  const old = globalThis.self;
  let frame;
  globalThis.self = { postMessage: (message) => { frame = message; } };
  try {
    await import('../src/core/fluid.worker.js');
    const send = (type, options = {}) => self.onmessage({ data: { type, ...options } });
    const step = () => send('step', { dt: 0.05, revision: 7 });
    send('init', { W: 16, H: 12, mode: 'speed' });
    send('setWind', { windSpeed: 4, windDirection: 90 });
    step();
    expect(frame.dye.some(Boolean)).toBe(true);
    expect(frame.revision).toBe(7);
    send('setMode', { mode: 'energy' });
    step();
    expect(frame.dye.some(Boolean)).toBe(false);
    send('injectDye', { i: 5, j: 5, r: 3, amount: 2 });
    step();
    expect(frame.dye.some(Boolean)).toBe(true);
    send('setMode', { mode: 'light' });
    step();
    expect(frame.dye.some(Boolean)).toBe(false);
    send('setMode', { mode: 'energy' });
    step();
    expect(frame.dye.some(Boolean)).toBe(true);
    send('setMode', { mode: 'speed' });
    send('resetField');
    send('setMode', { mode: 'energy' });
    step();
    expect(frame.dye.some(Boolean)).toBe(false);
  } finally {
    if (old === undefined) delete globalThis.self;
    else globalThis.self = old;
  }
});
