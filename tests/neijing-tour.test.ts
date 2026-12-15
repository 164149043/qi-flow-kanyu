/**
 * 内景·经络循行的排线：每条经走哪几条线路、在哪儿停、相邻的站怎么换。
 * 直接读真实的经线数据（每段是一串约 4 毫米一个的采样点），核对排出来的线路贴着数据里的线走、一个穴都不漏。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test, expect } from 'vitest';
import { INNER, TOUR_SPEEDS, pointAt, routeOf, stepOf, stepSpeed, tourPlan, type TourPlan, type TourRoute } from '../src/neijing/core/tour';
import { ZANGFU } from '../src/neijing/core/tables';
import type { Point, Segment } from '../src/neijing/types';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = path.join(root, 'src/neijing/assets/data');
const meridians = JSON.parse(fs.readFileSync(path.join(data, 'meridians.json'), 'utf8')).meridians as Record<string, { lines: Record<string, Segment[]> }>;
const points: Point[] = JSON.parse(fs.readFileSync(path.join(data, 'points.json'), 'utf8')).points;

const planOf = (code: string, side: string): TourPlan | null => {
  const segs = meridians[code]?.lines[side] ?? [];
  return tourPlan(code, segs, (i) => points.find((p) => p.code === `${code}${i}` && p.side === side)?.pos ?? null);
};
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** 一条线路上相邻两个采样点离得多远，最大是多少 */
const maxStep = (r: TourRoute) => { let m = 0; for (let k = 1; k < r.pts.length; k++) m = Math.max(m, dist(r.pts[k - 1], r.pts[k])); return m; };

const SIDES = ['LU', 'LI', 'ST', 'SP', 'HT', 'SI', 'BL', 'KI', 'PC', 'TE', 'GB', 'LR'];
const ALL = [...SIDES, 'GV', 'CV'];

describe('循行的排线', () => {
  test('十四条经都排得出来，每条经的每一个穴都是一站，不多不少', () => {
    for (const code of ALL) {
      for (const side of code === 'GV' || code === 'CV' ? ['M'] : ['L', 'R']) {
        const plan = planOf(code, side);
        expect(plan, `${code}${side}`).not.toBeNull();
        const want = points.filter((p) => p.meridian === code && p.side === side).map((p) => p.index).sort((a, b) => a - b);
        expect([...plan!.order].sort((a, b) => a - b), `${code}${side} 的站`).toEqual(want);
      }
    }
  });

  test('一条线到底的经只有一条线路，按 1 到 N 走', () => {
    for (const code of ['LU', 'SP', 'HT', 'PC', 'LR', 'GV', 'CV', 'SI', 'KI', 'TE', 'GB']) {
      const plan = planOf(code, code === 'GV' || code === 'CV' ? 'M' : 'L')!;
      expect(plan.routes.length, `${code} 的线路数`).toBe(1);
      expect(plan.order, `${code} 的站序`).toEqual(plan.order.map((_, i) => i + 1));
    }
  });

  test('胃经和膀胱经有分支：分成几条线路，回头路和支线都走到了', () => {
    const st = planOf('ST', 'L')!;
    expect(st.routes.length).toBe(3);
    // 第二条线路从大迎回到颈胸腹，丰隆去一趟再回到条口；第三条从条口接着往下
    expect(st.order).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 40, 39, 41, 42, 43, 44, 45]);
    // 第二条线路从大迎（ST5）出发，第一条线路的终点头维（ST8）在这儿只是路过
    // 线上的采样点在皮肤上方 1.2 毫米，和穴位坐标差着一点
    expect(dist(st.routes[1].pts[0], points.find((p) => p.code === 'ST5' && p.side === 'L')!.pos)).toBeLessThan(3);
    expect(st.routes[1].stops[0].index).toBe(9);

    const bl = planOf('BL', 'L')!;
    expect(bl.routes.length).toBe(2);
    expect(bl.routes[0].stops).toHaveLength(53);
    // 外侧一线从天柱（BL10）分出来，回到委中（BL40）；委林已经到过，只算路过
    expect(bl.routes[1].stops.map((s) => s.index)).toEqual(Array.from({ length: 14 }, (_, i) => 41 + i));
    expect(bl.order.slice(-1)).toEqual([54]);
  });

  test('线路贴着数据里的线走：相邻采样点不过一厘米，白环俞到上髎那一小截除外', () => {
    for (const code of ALL) {
      const plan = planOf(code, code === 'GV' || code === 'CV' ? 'M' : 'L')!;
      plan.routes.forEach((r, i) => {
        // 约 4 毫米一个采样点；白环俞到上髎数据里没画，直连了大约 79 毫米
        expect(maxStep(r), `${code} 第 ${i + 1} 条线路`).toBeLessThan(code === 'BL' && i === 0 ? 80 : 12);
      });
    }
  });

  test('每一站的位置就是那个穴在数据里的位置（线在皮肤上方 1.2 毫米，差不出 3 毫米）', () => {
    for (const code of ALL) {
      const side = code === 'GV' || code === 'CV' ? 'M' : 'L';
      const plan = planOf(code, side)!;
      for (const r of plan.routes) for (const s of r.stops) {
        const p = points.find((x) => x.code === `${code}${s.index}` && x.side === side)!;
        expect(dist(pointAt(r, s.s), p.pos), `${code}${s.index}`).toBeLessThan(3);
      }
    }
  });

  test('弧长是单调递增的，线上的点随弧长往前走', () => {
    const r = planOf('LI', 'R')!.routes[0];
    for (let k = 1; k < r.cum.length; k++) expect(r.cum[k]).toBeGreaterThanOrEqual(r.cum[k - 1]);
    expect(r.cum[r.cum.length - 1]).toBe(r.total);
    const a = pointAt(r, r.total * 0.3), b = pointAt(r, r.total * 0.6);
    expect(dist(a, b)).toBeGreaterThan(0);
    // 超出两头的弧长夹在线路的两端
    expect(pointAt(r, -5)).toEqual(r.pts[0]);
    expect(pointAt(r, r.total + 5)).toEqual(r.pts[r.pts.length - 1]);
  });

  test('站序里往前、往后，到头了就没有了', () => {
    const order = [1, 2, 3, 8, 4, 5];
    expect(stepOf(order, 3, 1)).toBe(8);
    expect(stepOf(order, 8, -1)).toBe(3);
    expect(stepOf(order, 1, -1)).toBe(-1);
    expect(stepOf(order, 5, 1)).toBe(-1);
  });

  test('代码写错、或者这一侧没有线，排不出来', () => {
    expect(planOf('XX', 'L')).toBeNull();
    expect(tourPlan('LU', [], () => null)).toBeNull();
  });
});

describe('内行支', () => {
  const codes = new Set(points.map((p) => p.code));
  const organs = new Set(ZANGFU.map((z) => z.id));

  test('十二条正经各有内行支，任督两脉没有', () => {
    expect(Object.keys(INNER).sort()).toEqual([...SIDES].sort());
    for (const code of ['GV', 'CV']) expect(INNER[code]).toBeUndefined();
  });

  test('锚点都是真的：穴位是经穴代码，脏腑是脏腑表里的编号；每条线至少两点、至少连到一个脏腑', () => {
    for (const [code, list] of Object.entries(INNER)) {
      expect(list.length, code).toBeGreaterThan(0);
      for (const { text, path } of list) {
        expect(text.trim().length, code).toBeGreaterThan(0);
        expect(path.length, code).toBeGreaterThanOrEqual(2);
        for (const a of path) {
          if ('pt' in a) expect(codes.has(a.pt), `${code} 的 ${a.pt}`).toBe(true);
          else expect(organs.has(a.organ), `${code} 的 ${a.organ}`).toBe(true);
        }
        expect(path.some((a) => 'organ' in a), `${code}：${text}`).toBe(true);
      }
    }
  });

  test('每条经的内行支连到了它属、络的那一对脏腑（心包算心脏，三焦没有实体）', () => {
    const real = (id: string) => (id === 'xinbao' ? 'xin' : id === 'sanjiao' ? '' : id);
    for (const [code, list] of Object.entries(INNER)) {
      const z = ZANGFU.find((x) => x.meridian === code)!;
      const touched = new Set(list.flatMap((p) => p.path.flatMap((a) => ('organ' in a ? [real(a.organ)] : []))));
      for (const id of [z.zangfu, z.paired].map(real).filter(Boolean)) expect(touched.has(id), `${code} 没有连到 ${id}`).toBe(true);
    }
  });

  test('把一串点做成线路：累计弧长对得上，没有站', () => {
    const r = routeOf([[0, 0, 0], [0, 3, 0], [0, 3, 4]]);
    expect(r.cum).toEqual([0, 3, 7]);
    expect(r.total).toBe(7);
    expect(r.stops).toEqual([]);
    expect(r.src).toEqual([null, null, null]);
  });
});

describe('循行的倍速', () => {
  test('四档；点按钮到头绕回去，按上下键到头停住；当前值不是档位里的数就当成一倍', () => {
    expect([...TOUR_SPEEDS]).toEqual([0.5, 1, 2, 4]);
    expect(stepSpeed(1, 1)).toBe(2);
    expect(stepSpeed(4, 1)).toBe(4);
    expect(stepSpeed(0.5, -1)).toBe(0.5);
    expect(stepSpeed(4, 1, true)).toBe(0.5);
    expect(stepSpeed(0.5, -1, true)).toBe(4);
    expect(stepSpeed(3, 1)).toBe(2);
    expect(stepSpeed(3, -1)).toBe(0.5);
  });
});
