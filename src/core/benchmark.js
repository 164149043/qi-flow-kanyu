import { FluidField } from './FluidField.js';
import { FluidSolver } from './FluidSolver.js';
import { measure } from '../plan/rooms.js';

// 各模式从独立零场出发，固定 8 秒，取末 1 秒均值。相同设置应得到相同结果。
export function benchmark({ W, H, solid, glass, drag, settings, rooms }) {
  const result = rooms.map(() => ({}));
  for (const mode of ['speed', 'light', 'energy']) {
    if (mode === 'energy' && !settings.structs?.length && !settings.qiPorts?.length) {
      rooms.forEach(({ cells }, i) => {
        if (cells.some((c) => !solid[c])) result[i].energy = 0;
      });
      continue;
    }
    const field = new FluidField(W, H);
    field.solid.set(solid);
    field.glass.set(glass);
    if(drag)field.drag.set(drag);
    const solver = new FluidSolver(field);
    Object.assign(solver, settings, { mode });
    solver.setStructs(settings.structs);
    let seed = 23;
    solver.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const sample = { solid, u: field.u, v: field.v, dye: mode === 'light' ? field.light : field.dye };
    for (let frame = 0; frame < 160; frame++) {
      solver.step(0.05);
      if (frame < 140) continue;
      rooms.forEach(({ cells }, index) => {
        const values = measure(cells, mode, sample);
        if (!values) return;
        const row = result[index];
        row[mode] = (row[mode] ?? 0) + values.mean / 20;
        if (mode === 'speed') row.low = (row.low ?? 0) + values.low / 20;
      });
    }
  }
  return result;
}
