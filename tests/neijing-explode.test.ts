/**
 * 内景·拆解的排布：散开的方向、排墙的排版、两者之间的过渡。都是 core/explode.ts 里的纯函数。
 */
import { describe, test, expect } from 'vitest';
import { BODY_MID_Y, explodeOffset, LAYER_Z, packWall, spreadTo, type ExplodePiece } from '../src/neijing/core/explode';
import { LAYERS } from '../src/neijing/core/tables';

const piece = (id: number, layer: ExplodePiece['layer'], center: [number, number, number], size: [number, number, number] = [40, 60, 30]): ExplodePiece => ({ id, layer, center, size });

describe('散开', () => {
  test('不动进度是零', () => {
    const p = piece(1, 'organ', [10, 1200, 20]);
    expect(explodeOffset(p, undefined, 0)).toEqual([0, 0, 0]);
  });
  test('离身体中心越远挪得越多；左右对称的结构挪得也对称', () => {
    const a = spreadTo(piece(1, 'bone', [200, 865, 0]));
    const b = spreadTo(piece(2, 'bone', [-200, 865, 0]));
    expect(a[0]).toBeGreaterThan(0);
    expect(b[0]).toBeLessThan(0);
    expect(a[0]).toBeCloseTo(-b[0], 6);
    expect(a[1]).toBe(0);
    // 手比头顶近不了多少，但比身体中心的器官挪得远
    expect(Math.abs(spreadTo(piece(3, 'bone', [0, 1700, 0]))[1])).toBeGreaterThan(Math.abs(spreadTo(piece(4, 'bone', [0, 1300, 0]))[1]));
  });
  test('各层前后错开', () => {
    const at = (l: ExplodePiece['layer']) => spreadTo(piece(1, l, [0, 1000, 0]))[2];
    expect(at('vessel')).toBeGreaterThan(at('organ'));
    expect(at('organ')).toBeGreaterThan(at('ligament'));
    expect(at('ligament')).toBeGreaterThan(at('bone'));
    expect(at('bone')).toBeGreaterThan(at('muscle'));
    expect(at('muscle')).toBeGreaterThan(at('nerve'));
    expect(LAYER_Z.skin).toBe(0);
  });
});

describe('排墙', () => {
  test('每个结构都有自己的一格', () => {
    const ps = LAYERS.flatMap((l, li) => Array.from({ length: 7 }, (_, i) => piece(li * 10 + i, l.id, [i * 10, 900 + i * 30, 0])));
    const wall = packWall(ps);
    expect(wall.slots.size).toBe(ps.length);
    for (const p of ps) expect(wall.slots.get(p.id)?.width).toBeGreaterThanOrEqual(Math.max(28, p.size[0]));
  });
  test('排不满一行时：按层的顺序从左到右，同一层里高的在前，行的顶端对齐', () => {
    const ps = [
      piece(1, 'nerve', [0, 900, 0], [40, 30, 20]),
      piece(2, 'bone', [0, 900, 0], [40, 90, 20]),
      piece(3, 'muscle', [0, 900, 0], [40, 50, 20]),
      piece(4, 'bone', [0, 900, 0], [40, 200, 20]),
    ];
    const wall = packWall(ps);
    const left = (id: number) => wall.slots.get(id)!.center[0];
    // 肌肉在最左，然后是骨骼（高的那个在前），神经在最右
    expect(left(3)).toBeLessThan(left(4));
    expect(left(4)).toBeLessThan(left(2));
    expect(left(2)).toBeLessThan(left(1));
    // 同一行顶端对齐：越高的中心越靠下
    const topOf = (id: number) => { const s = wall.slots.get(id)!; return s.center[1] + s.height / 2; };
    expect(topOf(4)).toBeCloseTo(topOf(2), 6);
    expect(topOf(4)).toBeCloseTo(topOf(1), 6);
  });
  test('排满一行就换行，下一行在上一行的下面', () => {
    // 40 个一样宽的结构，总宽超过最窄的行宽，必然换行
    const ps = Array.from({ length: 40 }, (_, i) => piece(i, 'bone', [0, 900, 0], [50, 100, 20]));
    const wall = packWall(ps);
    const bottoms = [...wall.slots.values()].map((s) => s.center[1] - s.height / 2);
    expect(new Set(bottoms.map((b) => b.toFixed(3))).size).toBeGreaterThan(1);
    // 第一行（最高的那行）里的结构数乘以格宽，正好是墙的宽度
    const firstRow = [...wall.slots.values()].filter((s) => s.center[1] + s.height / 2 > Math.max(...bottoms) + 100);
    expect(wall.width).toBeCloseTo(firstRow.length * 74, 6);
  });
  test('同一行里左右不重叠，行与行上下不重叠', () => {
    const ps = Array.from({ length: 60 }, (_, i) => piece(i, 'muscle', [0, 900, 0], [30 + (i % 5) * 20, 40 + (i % 7) * 15, 20]));
    const wall = packWall(ps);
    const slots = [...wall.slots.values()];
    for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i], b = slots[j];
      const overlapX = Math.min(a.center[0] + a.width / 2, b.center[0] + b.width / 2) - Math.max(a.center[0] - a.width / 2, b.center[0] - b.width / 2);
      const overlapY = Math.min(a.center[1] + a.height / 2, b.center[1] + b.height / 2) - Math.max(a.center[1] - a.height / 2, b.center[1] - b.height / 2);
      expect(overlapX > 0.5 && overlapY > 0.5, `第 ${i} 格和第 ${j} 格叠在一起了`).toBe(false);
    }
  });
  test('墙左右居中、立在身体中心的高度，正面朝前', () => {
    const wall = packWall([piece(1, 'bone', [300, 1700, 80], [100, 400, 80]), piece(2, 'bone', [-300, 100, -80], [60, 300, 60])]);
    let lo = Infinity, hi = -Infinity;
    for (const s of wall.slots.values()) { lo = Math.min(lo, s.center[0] - s.width / 2); hi = Math.max(hi, s.center[0] + s.width / 2); }
    expect(lo).toBeLessThan(0);
    expect(hi).toBeGreaterThan(0);
    expect(Math.abs(lo + hi)).toBeLessThan(1);
    const ys = [...wall.slots.values()].map((s) => s.center[1] - s.height / 2);
    const tops = [...wall.slots.values()].map((s) => s.center[1] + s.height / 2);
    expect((Math.min(...ys) + Math.max(...tops)) / 2).toBeCloseTo(BODY_MID_Y, 6);
    expect(wall.height).toBeCloseTo(Math.max(...tops) - Math.min(...ys), 6);
    for (const s of wall.slots.values()) expect(s.center[2]).toBe(0);
  });
});

describe('从散开过渡到墙', () => {
  const p = piece(1, 'organ', [10, 1200, 20]);
  test('拉到头正好落在墙上那一格', () => {
    const slot = packWall([p]).slots.get(1)!;
    expect(explodeOffset(p, slot, 1)).toEqual([slot.center[0] - 10, slot.center[1] - 1200, slot.center[2] - 20]);
  });
  test('中途介于原位、散开的位置和墙上的位置之间', () => {
    const slot = packWall([p]).slots.get(1)!;
    const at = explodeOffset(p, slot, 0.3);
    const spread = spreadTo(p);
    // 30% 时刚开始往墙收：离散开的位置很近
    expect(Math.abs(at[0] - spread[0])).toBeLessThan(Math.abs(spread[0]));
    const mid = explodeOffset(p, slot, 0.7);
    const target = slot.center[1] - 1200;
    // 70% 时已经在往墙上走了：y 方向从散开的位置朝墙上的位置过去了一段
    const between = (v: number, a: number, b: number) => (v - a) * (v - b) < 0;
    expect(between(mid[1], spread[1], target) || Math.abs(mid[1] - target) < Math.abs(spread[1] - target)).toBe(true);
  });
  test('没有排上墙的结构停在散开的位置', () => {
    const at = explodeOffset(p, undefined, 1);
    expect(at[0]).toBeCloseTo(spreadTo(p)[0], 6);
  });
});
