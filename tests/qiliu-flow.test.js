import { describe, expect, it } from 'vitest';
import { FluidField } from '../src/core/FluidField.js';
import { FluidSolver } from '../src/core/FluidSolver.js';
import { clearPath, furnitureDrag, stampOpenings } from '../src/core/obstacles.js';
import { entryQiPorts, roomRegions } from '../src/plan/rooms.js';
import { convertPlan } from '../src/plan/convert.js';
import { sample } from '../src/plan/schema.js';
import { benchmark } from '../src/core/benchmark.js';
import { traceCells } from '../src/plan/grid.js';
import { templates } from '../src/kanyu/editor/plans.js';

function enclosed() {
  const f = new FluidField(44, 30);
  for (let i = 5; i <= 42; i++)
    for (let j = 3; j <= 28; j++) {
      if (i === 5 || i === 42 || j === 3 || j === 28) f.markSolid(i, j);
    }
  return f;
}

describe('炁流热图长期稳定性', () => {
  it('持续注入 20 秒后仍有成片浓度，速度有界且数值有限', () => {
    const f = enclosed(),
      s = new FluidSolver(f);
    s.qiPorts = [{ i: 9, j: 14, amount: 4, bearing: 90 }];
    for (let k = 1; k <= 1200; k++) {
      s.step(1 / 60);
      if (k % 240) continue;
      const peak = Math.max(...f.dye);
      expect(peak).toBeGreaterThan(0.1);
      expect(f.dye.filter((v) => v > peak * 0.05).length).toBeGreaterThan(100);
      expect(f.u.every((v) => Math.abs(v) < 60) && f.v.every((v) => Math.abs(v) < 60)).toBe(true);
    }
  });
  it('九星聚散按秒计算，与步长无关', () => {
    for (const hz of [20, 60]) {
      const f = new FluidField(8, 8),
        s = new FluidSolver(f);
      const c = f.IX(4, 4);
      f.dye[c] = 1;
      s.palaceDrain = new Float32Array(f.N).fill(0.925);
      for (let i = 0; i < hz; i++) s.step(1 / hz);
      expect(f.dye[c]).toBeCloseTo(0.925 * Math.pow(0.5, 1 / s.dyeDecayT), 5);
    }
  });
  it.each(templates)('$name 只在入户门外布置一个朝向室内的炁口', ({ build }) => {
    const { solid, openings } = convertPlan({ state: { objects: build() } }, { W: 150, H: 100, cell: 0.2 });
    const ports = entryQiPorts(solid, openings, 150, 100);
    expect(ports).toHaveLength(1);
    const p = ports[0],
      a = (p.bearing * Math.PI) / 180;
    const rooms = roomRegions(solid, 150, 100);
    expect(rooms.some((r) => r.cells.includes(p.i + 152 * p.j))).toBe(false);
    const interior = Math.round(p.i + 3 * Math.sin(a)) + 152 * Math.round(p.j - 3 * Math.cos(a));
    expect(rooms.some((r) => r.cells.includes(interior))).toBe(true);
  });
  it('无明确入户门时不猜测，关门可以阻断门外炁口', () => {
    const W = 150,
      H = 100;
    const { solid, openings } = convertPlan({ state: { objects: sample() } }, { W, H, cell: 0.2 });
    expect(entryQiPorts(solid, [], W, H)).toEqual([]);
    expect(entryQiPorts(new Uint8Array(solid.length), openings, W, H)).toEqual([]);
    const ports = entryQiPorts(solid, openings, W, H);
    const f = new FluidField(W, H),
      s = new FluidSolver(f);
    f.solid.set(solid);
    s.qiPorts = ports;
    const rooms = roomRegions(solid, W, H);
    const active = () => rooms.some((r) => r.cells.some((c) => f.dye[c] > 0.01));
    for (let i = 0; i < 15; i++) s.step(0.05);
    expect(active()).toBe(false);
    const entry = openings.find((o) => o.entry);
    for (const c of traceCells(entry.i, entry.j, entry.bearing, entry.len, W, H)) f.solid[c] = 0;
    for (let i = 0; i < 15; i++) s.step(0.05);
    expect(active()).toBe(true);
  });
});

describe('墙、门窗和家具阻力', () => {
  it.each(['wind', 'energy', 'environment'])('墙外 %s 不能直接向封闭室内注入', (kind) => {
    const f = enclosed(),
      s = new FluidSolver(f);
    s.mode = kind === 'energy' ? 'energy' : 'speed';
    const src = { i: 3, j: 15, bearing: 90, strength: 5, amount: 3 };
    if (kind === 'environment') {
      s.windSpeed = 5;
      s.windDirection = 270;
    } else if (kind === 'wind') s.windSrcs = [src];
    else s.qiPorts = [src];
    const room = roomRegions(f.solid, f.W, f.H)[0];
    for (let i = 0; i < 40; i++) s.step(0.05);
    expect(room.cells.every((c) => !f.u[c] && !f.v[c] && !f.dye[c])).toBe(true);
    for (let j = 13; j <= 17; j++) f.solid[f.IX(5, j)] = 0;
    for (let i = 0; i < 40; i++) s.step(0.05);
    expect(room.cells.some((c) => Math.abs(f.u[c]) > 0.05)).toBe(true);
  });
  it('斜角和跨多格回溯均不能穿墙', () => {
    const f = new FluidField(9, 9),
      s = new FluidSolver(f);
    f.markSolid(4, 5);
    f.markSolid(5, 4);
    expect(clearPath(f.solid, f.SW, 4, 4, 6, 6)).toBe(false);
    const dest = f.IX(6, 5);
    f.dye0[f.IX(3, 5)] = 1;
    f.u[dest] = 60;
    s.advect(f.dye, f.dye0, f.u, f.v, 0.05);
    expect(f.dye[dest]).toBe(0);
  });
  it('推拉窗开启约半幅，屏风覆盖处保持阻挡，关窗仍透光', () => {
    const f = new FluidField(12, 12);
    const cells = traceCells(2, 5, 90, 8, 12, 12);
    const w = { i: 2, j: 5, bearing: 90, len: 8, open: true, _carve: { cells } };
    stampOpenings(f.solid, f.glass, [], [w], [], f.SW);
    expect(cells.filter((c) => !f.solid[c])).toHaveLength(4);
    stampOpenings(f.solid, f.glass, [], [w], [[cells[7]]], f.SW);
    expect(f.solid[cells[7]]).toBe(1);
    w.open = false;
    stampOpenings(f.solid, f.glass, [], [w], [], f.SW);
    expect(cells.every((c) => f.solid[c] && f.glass[c])).toBe(true);
  });
  it('旋转的沙发影响流速但不成为墙体，对照计算使用相同阻力', () => {
    const W = 20,
      H = 14,
      f = new FluidField(W, H);
    const drag = furnitureDrag([{ type: 'sofa', i: 10, j: 7, width: 2, depth: 1, angle: 90 }], W, H, 0.2);
    const c = f.IX(10, 7);
    expect(drag[f.IX(10, 11)]).toBeGreaterThan(0);
    expect(drag[f.IX(14, 7)]).toBe(0);
    const job = {
      W,
      H,
      solid: f.solid,
      glass: f.glass,
      settings: { windDirection: 270, windSpeed: 4 },
      rooms: [{ cells: [c] }],
    };
    const [base] = benchmark(job),
      [after] = benchmark({ ...job, drag });
    expect(after.speed).toBeGreaterThan(0);
    expect(after.speed).toBeLessThan(base.speed);
    expect(f.solid.some(Boolean)).toBe(false);
  });
});
