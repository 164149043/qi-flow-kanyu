/**
 * 内景·穴位的资料（定位、主治、常用配伍）：文件自身守不守规范，和模型数据对不对得上。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test, expect } from 'vitest';
import { ZH_EXTRA } from '../src/neijing/core/zh';
import { shuXue } from '../src/neijing/core/tables';
import { catalogKey } from '../src/neijing/palette';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => JSON.parse(fs.readFileSync(path.join(root, 'src/neijing/assets/data', p), 'utf8'));
interface Pair { with: string[]; for: string }
interface Entry { locate: string; find?: string; key: number; indications: string[]; pairs?: Pair[]; note?: string }
const info: Record<string, Entry> = read('points-info.json');
const points: { code: string; meridian: string; name_zh: string; nearest_bone: string }[] = read('points.json').points;
const catalog: Record<string, { zh: string }> = read('catalog.json');

const codes = new Set(points.map((p) => p.code));
const zhOf = (name: string) => catalog[catalogKey(name)]?.zh ?? ZH_EXTRA[catalogKey(name)] ?? null;

describe('五输穴归谁', () => {
  test('阴经的输穴兼原穴，阳经第 4 个穴是原穴', () => {
    expect(shuXue('LU', 3)).toEqual({ name: '输', wx: '土', yuan: true });
    expect(shuXue('LI', 4)).toEqual({ name: '原', wx: null, yuan: true });
    expect(shuXue('LI', 1)).toEqual({ name: '井', wx: '金', yuan: false });
  });

  test('任督两脉任何一个穴都没有五输穴', () => {
    for (const m of ['CV', 'GV']) for (let i = 1; i <= 67; i++) expect(shuXue(m, i), `${m}${i}`).toBeNull();
  });
});

describe('穴位的资料', () => {
  test('每一条都是一个经穴，代码没有拼错', () => {
    expect(Object.keys(info).length).toBeGreaterThan(0);
    expect(Object.keys(info).filter((k) => !codes.has(k)), '不是经穴代码的键').toEqual([]);
  });

  test('定位是一句完整的话，主治不空、不重复；写了配伍的，配伍也得规整', () => {
    for (const [code, v] of Object.entries(info)) {
      expect(v.locate.trim(), `${code} 的定位`).toMatch(/。$/);
      expect(v.indications.length, `${code} 的主治`).toBeGreaterThan(0);
      expect(new Set(v.indications).size, `${code} 的主治有重复`).toBe(v.indications.length);
      expect(v.indications.every((x) => x && x.trim() === x), `${code} 的主治有空项`).toBe(true);
      for (const pr of v.pairs ?? []) {
        expect(pr.with.length, `${code} 的配伍没有穴`).toBeGreaterThan(0);
        expect(pr.for.trim(), `${code} 的配伍没写治什么`).not.toBe('');
        expect(pr.with.includes(code), `${code} 配了自己`).toBe(false);
        expect(pr.with.filter((w) => !codes.has(w)), `${code} 的配伍里有不是经穴的代码`).toEqual([]);
      }
    }
  });

  test('主治分主次：每个穴都写明前几条是要点，一到四条，不多于主治；取法和禁忌写就不是空的', () => {
    for (const [code, v] of Object.entries(info)) {
      expect(Number.isInteger(v.key) && v.key >= 1 && v.key <= Math.min(4, v.indications.length), `${code} 的要点 ${v.key} 条`).toBe(true);
      if (v.find !== undefined) expect(v.find, `${code} 的取法`).toMatch(/.+。$/);
      if (v.note !== undefined) expect(v.note.trim().length, `${code} 的禁忌`).toBeGreaterThan(0);
    }
  });

  test('常用配伍只有头一批四条经有，没有往后补：它是整理出来的，没有逐条出处', () => {
    const withPairs = Object.entries(info).filter(([, v]) => v.pairs?.length);
    expect(withPairs.length).toBeGreaterThan(0);
    for (const [code] of withPairs) expect(['LU', 'LI', 'CV', 'GV'], `${code} 不该有配伍`).toContain(code.replace(/\d+$/, ''));
  });

  test('361 个经穴都有资料', () => {
    expect(Object.keys(info).length).toBe(codes.size);
  });

  test('按整条经收录：一条经要么都有资料，要么都没有', () => {
    const partial = [...new Set(points.map((p) => p.meridian))].filter((m) => {
      const all = points.filter((p) => p.meridian === m).map((p) => p.code);
      const has = all.filter((c) => info[c]).length;
      return has > 0 && has < all.length;
    });
    expect(partial, '只收录了一部分的经').toEqual([]);
  });

  test('穴位卡上的最近骨都有中文名', () => {
    expect([...new Set(points.map((p) => p.nearest_bone))].filter((n) => !zhOf(n))).toEqual([]);
  });
});
