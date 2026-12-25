/**
 * 内景·按症状找穴：讲义处方的数据守不守规矩，搜病名、按主治找穴、找附近的穴这几样纯函数。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, test, expect } from 'vitest';
import { AROUND_MAX, CURE_MAX, groupOf, matchCure, nearPoints, searchPoints, searchRecipes } from '../src/neijing/core/find';
import { POPULAR, RECIPES, RECIPE_SOURCE, type Recipe } from '../src/neijing/core/recipes';
import { loadPointInfo } from '../src/neijing/pointInfo';
import type { Point } from '../src/neijing/types';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = path.join(root, 'src/neijing/assets/data');
const points: Point[] = JSON.parse(fs.readFileSync(path.join(data, 'points.json'), 'utf8')).points;
const codes = new Set(points.map((p) => p.code));

describe('移动端查穴', () => {
  test.each(['足三里', 'zu san li', 'ZuSanLi', 'ST-36', 'st 36'])('%s 定位至足三里', query => {
    expect(searchPoints(points, query).map(p => p.id)).toEqual(['ST36_L']);
  });
  test('中线、精确编号优先和空输入', () => {
    expect(searchPoints(points, 'CV12')[0].id).toBe('CV12_M');
    expect(searchPoints(points, 'ST3')[0].id).toBe('ST3_L');
    expect(searchPoints(points, ' - ')).toEqual([]);
  });
});

beforeAll(async () => {
  await loadPointInfo(async () => JSON.parse(fs.readFileSync(path.join(data, 'points-info.json'), 'utf8')));
});

describe('讲义处方', () => {
  test('一百多条，编号、病名都不重复，病名不带“治疗”', () => {
    expect(RECIPES.length).toBeGreaterThan(100);
    expect(new Set(RECIPES.map((r) => r.id)).size).toBe(RECIPES.length);
    expect(new Set(RECIPES.map((r) => r.symptom)).size).toBe(RECIPES.length);
    for (const r of RECIPES) {
      expect(r.symptom.trim().length, r.id).toBeGreaterThan(0);
      expect(r.symptom.endsWith('治疗'), r.symptom).toBe(false);
    }
  });

  test('每条至少两个穴，都是经穴，不重复；不收急救、疑难杂症、儿科', () => {
    const cats = new Set<string>();
    for (const r of RECIPES) {
      cats.add(r.cat);
      expect(r.points.length, `${r.symptom} 的穴`).toBeGreaterThanOrEqual(2);
      expect(new Set(r.points).size, `${r.symptom} 的穴有重复`).toBe(r.points.length);
      for (const c of r.points) expect(codes.has(c), `${r.symptom} 里的 ${c} 不是经穴`).toBe(true);
      // 人中就是水沟，四关是合谷加太冲：别名要对到经穴上
      for (const c of r.points) expect(c).not.toMatch(/耳穴|奇穴/);
    }
    for (const bad of ['急救', '疑难杂症', '儿科']) expect([...cats].some((c) => c.startsWith(bad)), `收了${bad}`).toBe(false);
  });

  test('备注里不带操作方法：针、灸、刺、放血、拔罐一个字都没有', () => {
    for (const r of RECIPES) if (r.note) expect(r.note, `${r.symptom} 的备注`).not.toMatch(/针|灸|刺|放血|拔罐|三棱针|留针/);
  });

  test('出处写明是谁；常用次数表里每个穴都是经穴，足三里排第一', () => {
    expect(RECIPE_SOURCE).toContain('倪海厦');
    const top = Object.entries(POPULAR).sort((a, b) => b[1] - a[1])[0];
    expect(top[0]).toBe('ST36');
    for (const [c, n] of Object.entries(POPULAR)) {
      expect(codes.has(c), c).toBe(true);
      expect(Number.isInteger(n) && n > 0, c).toBe(true);
    }
  });
});

describe('按病名搜处方', () => {
  test('病名、别名里有这个词的都出来；搜“头疼”靠别名也能搜到“头痛”“颈痛”', () => {
    const a = searchRecipes('头痛').map((r) => r.symptom);
    expect(a).toContain('头痛');
    expect(searchRecipes('颈疼').map((r) => r.symptom)).toContain('颈痛');
    expect(searchRecipes('')).toEqual([]);
    expect(searchRecipes('失眠')).toEqual([]);
  });
});

describe('按主治找穴', () => {
  test('处方里没有的症状，按主治找得到；主治要点里有这个词的排前面，同一档里讲义上常用的排前面，最多十个', async () => {
    const m = matchCure('失眠')!;
    expect(m.codes).toContain('SP6');
    expect(m.codes).toContain('HT7');
    expect(m.codes.length).toBeLessThanOrEqual(CURE_MAX);
    // 主治要点里有“失眠”的（照海、神门……）排在前面；三阴交的要点是妇科和遗精阳痿，排在它们后面
    const { describePoint } = await import('../src/neijing/pointInfo');
    const keyed = m.codes.map((c) => describePoint(c)!.indications.slice(0, describePoint(c)!.key).some((x) => x.includes('失眠')));
    expect(keyed[0]).toBe(true);
    // 一旦出现不在要点里的，后面就不该再出现要点里的
    const firstNo = keyed.indexOf(false);
    expect(firstNo).toBeGreaterThan(0);
    expect(keyed.slice(firstNo).some(Boolean)).toBe(false);
    // 同一档里，常用的在前
    for (let i = 1; i < firstNo; i++) expect(POPULAR[m.codes[i - 1]] ?? 0).toBeGreaterThanOrEqual(POPULAR[m.codes[i]] ?? 0);
  });

  test('“疼”“痛”不分；没有的词、空的返回 null', () => {
    expect(matchCure('头疼')!.codes).toEqual(matchCure('头痛')!.codes);
    expect(matchCure('胃疼')!.codes).toContain('ST36');
    expect(matchCure('量子纠缠')).toBeNull();
    expect(matchCure('  ')).toBeNull();
  });
});

describe('一 组穴位的记号', () => {
  test('处方、按主治、附近三种都对得上；记号不对返回 null', () => {
    const r: Recipe = RECIPES[0];
    const g = groupOf(`r:${r.id}`)!;
    expect(g.title).toBe(r.symptom);
    expect(g.codes).toEqual(r.points);
    expect(g.source).toBe(RECIPE_SOURCE);
    const m = groupOf('m:失眠')!;
    expect(m.title).toBe('治失眠的穴');
    expect(m.codes.length).toBeGreaterThan(0);
    const a = groupOf('a:120.5,1399,-41.2')!;
    expect(a.around).toEqual([120.5, 1399, -41.2]);
    expect(a.codes).toEqual([]);
    for (const bad of ['', null, 'r:nope', 'm:', 'a:x,y,z', 'z:1']) expect(groupOf(bad as string), String(bad)).toBeNull();
  });
});

describe('找附近的穴', () => {
  const fake = (id: string, pos: [number, number, number]): Point => ({ id, code: id, side: 'M', meridian: 'CV', index: 1, name_pinyin: '', name_zh: id, pos, nearest_bone: '', bone_distance_mm: 0 });
  test('由近到远，太远的不算，最多几个', () => {
    const list = [fake('far', [500, 0, 0]), fake('b', [30, 0, 0]), fake('a', [10, 0, 0]), fake('edge', [0, 0, 90]), fake('out', [0, 0, 91])];
    const got = nearPoints(list, [0, 0, 0]);
    expect(got.map((x) => x.point.id)).toEqual(['a', 'b', 'edge']);
    expect(got[0].dist).toBeCloseTo(10);
    expect(nearPoints(list, [0, 0, 0], 2).length).toBe(2);
    expect(AROUND_MAX).toBeLessThanOrEqual(10);
  });

  test('在真的模型上：点在左胸中府附近，最近的几个都是左边的穴，头一个是中府', () => {
    const zhongfu = points.find((p) => p.id === 'LU1_L')!;
    const near = nearPoints(points, [zhongfu.pos[0] + 20, zhongfu.pos[1], zhongfu.pos[2]]);
    expect(near[0].point.id).toBe('LU1_L');
    expect(near.length).toBeGreaterThan(2);
    expect(near.every((x) => x.point.side !== 'R')).toBe(true);
  });
});
