/**
 * 内景·五行的旺衰门槛、传导和生克结论。都是 core/wuxing.ts 里的纯函数。
 * 这些数值没有典籍可对，测的是它们彼此配套：门槛和系数对得上，结论的规则和出处对得上。
 */
import { describe, test, expect } from 'vitest';
import { COEFFS, combine, excess, isShuai, isWang, NEUTRAL, PIAN, propagate, relations, tone, TONE_LABEL, WX, type WxState } from '../src/neijing/core/wuxing';

const N = { 木: '肝', 火: '心', 土: '脾', 金: '肺', 水: '肾' };
const set = (p: Partial<WxState>): WxState => ({ ...NEUTRAL, ...p });

describe('旺衰的门槛', () => {
  test('过了 62 是旺，不到 38 是衰，中间是平', () => {
    expect(PIAN).toBe(12);
    expect(tone(62)).toBe('ping');
    expect(tone(63)).toBe('kang');
    expect(tone(38)).toBe('ping');
    expect(tone(37)).toBe('shuai');
    expect(isWang(63)).toBe(true);
    expect(isWang(62)).toBe(false);
    expect(isShuai(37)).toBe(true);
    expect(isShuai(38)).toBe(false);
  });
  test('界面上写的是旺、衰、平', () => {
    expect(TONE_LABEL).toEqual({ kang: '旺', shuai: '衰', ping: '平' });
  });
  test('偏离的程度：没过门槛是 0，拉到头是 1，正负两边对称', () => {
    expect(excess(50)).toBe(0);
    expect(excess(62)).toBe(0);
    expect(excess(38)).toBe(0);
    expect(excess(100)).toBe(1);
    expect(excess(0)).toBe(1);
    expect(excess(81)).toBeCloseTo(0.5, 6);
    expect(excess(19)).toBeCloseTo(0.5, 6);
  });
});

describe('传导', () => {
  test('全平不动', () => {
    expect(propagate(NEUTRAL)).toEqual(NEUTRAL);
  });
  test('把木拉到头：四条路各走各的方向', () => {
    const s = propagate(set({ 木: 100 }));
    const d = 50, at = (v: number) => Math.round(v);
    expect(s.木).toBe(100);
    // 水生木：母旺，子得生
    expect(s.火).toBe(at(50 + d * COEFFS.sheng));
    // 木克土：被克的受制
    expect(s.土).toBe(at(50 - d * COEFFS.ke));
    // 金克木：木旺反过来欺金
    expect(s.金).toBe(at(50 - d * COEFFS.woKe));
    // 木生火：子盛及母，母子同向
    expect(s.水).toBe(at(50 + d * COEFFS.zi));
    expect(s).toEqual({ 木: 100, 火: 70, 土: 28, 金: 36, 水: 65 });
  });
  test('结果都是整数：界面上显示的就是参与判定的那个数', () => {
    const s = propagate(set({ 木: 37, 火: 61, 水: 22 }));
    for (const w of WX) expect(Number.isInteger(s[w]), `${w} 的值是 ${s[w]}`).toBe(true);
    // 偏 0.5 的一侧也如此：金被木带下来 14，正好是 36
    expect(propagate(set({ 木: 100 })).金).toBe(36);
  });
  test('任何一个系数乘 50 取整后都越得过门槛：拉到头时四邻都说得上话', () => {
    for (const k of Object.values(COEFFS)) expect(Math.round(k * 50)).toBeGreaterThan(PIAN);
    for (const w of WX) for (const v of [100, 0]) {
      const s = propagate(set({ [w]: v }));
      for (const o of WX) if (o !== w) {
        expect(tone(s[o]), `${w} 拉到 ${v} 时 ${o} 的值是 ${s[o]}`).not.toBe('ping');
        // 显示出来的数和判定对得上：说它旺，显示的数就确实过线
        if (tone(s[o]) === 'kang') expect(s[o]).toBeGreaterThan(50 + PIAN);
        if (tone(s[o]) === 'shuai') expect(s[o]).toBeLessThan(50 - PIAN);
      }
    }
  });
  test('克我的一方虚，我少受制；我克的一方虚，我去乘它', () => {
    expect(propagate(set({ 金: 0 })).木).toBeGreaterThan(50);
    expect(propagate(set({ 土: 0 })).木).toBeGreaterThan(50);
  });
  test('母子同向：一方虚，另一方也跟着低', () => {
    expect(propagate(set({ 水: 0 })).木).toBeLessThan(50);
    expect(propagate(set({ 火: 0 })).木).toBeLessThan(50);
  });
  test('结果不超出 0 到 100', () => {
    const s = propagate(set({ 木: 100, 火: 100, 金: 0 }));
    for (const w of WX) {
      expect(s[w]).toBeGreaterThanOrEqual(0);
      expect(s[w]).toBeLessThanOrEqual(100);
    }
  });
  test('叠加：各自的偏移量相加', () => {
    expect(combine(set({ 木: 70 }), set({ 木: 70 })).木).toBe(90);
    expect(combine(set({ 木: 70 }), null).木).toBe(70);
    expect(combine(set({ 木: 80 }), set({ 木: 80 })).木).toBe(100);
    expect(combine(set({ 木: 70.4 })).木).toBe(70);
    expect(combine(set({ 木: 70.5 })).木).toBe(71);
  });
});

describe('生克结论', () => {
  const texts = (s: WxState) => relations(s, N).map((r) => r.text);

  test('全平没有结论', () => {
    expect(relations(NEUTRAL, N)).toEqual([]);
  });
  test('一行旺：它克的被克得太过，克它的反被它欺', () => {
    expect(texts(set({ 木: 90 }))).toEqual(['肝旺，乘脾', '肝旺，侮肺']);
  });
  test('一行虚：克它的乘虚而入，它克的反过来欺它', () => {
    expect(texts(set({ 木: 10 }))).toEqual(['肝虚，肺乘之', '肝虚，脾侮之']);
  });
  /** 只留某两行之间的结论 */
  const between = (s: WxState, a: string, b: string) => relations(s, N).filter((r) => (r.from === a && r.to === b) || (r.from === b && r.to === a));

  test('一方旺一方虚：同一件事合成一句，不从两头各说一遍', () => {
    const ke = between(set({ 木: 90, 土: 10 }), '木', '土');
    expect(ke).toHaveLength(1);
    expect(ke[0].text).toBe('肝旺乘脾，脾又虚');
    const wu = between(set({ 木: 90, 金: 10 }), '木', '金');
    expect(wu).toHaveLength(1);
    expect(wu[0].text).toBe('肝旺侮肺，肺又虚');
  });
  test('两边都旺或都虚：乘和侮各说一句', () => {
    expect(between(set({ 木: 90, 土: 90 }), '木', '土').map((r) => r.text)).toEqual(['肝旺，乘脾', '脾旺，侮肝']);
    expect(between(set({ 木: 10, 土: 10 }), '木', '土').map((r) => r.text)).toEqual(['脾虚，肝乘之', '肝虚，脾侮之']);
  });
  test('别的行被带偏了，也各有各的结论', () => {
    // 木旺土虚：土虚了，它所克的水就轻慢它；木旺了，克它的金被它欺
    expect(texts(set({ 木: 90, 土: 10 }))).toEqual(['肝旺乘脾，脾又虚', '脾虚，肾侮之', '肝旺，侮肺']);
  });
  test('生的结论：母子都旺才说，以偏得更多的那一方为主语', () => {
    const a = relations(set({ 木: 90, 火: 70 }), N).filter((r) => r.kind === 'sheng');
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ from: '木', to: '火', text: '肝旺，心得生而旺' });
    expect(a[0].note).toContain('母旺及子');
    const b = relations(set({ 木: 70, 火: 90 }), N).filter((r) => r.kind === 'sheng');
    expect(b[0]).toMatchObject({ from: '火', to: '木', text: '心旺，肝随之旺' });
    expect(b[0].note).toContain('子盛及母');
  });
  test('生的结论：母子都虚', () => {
    expect(texts(set({ 水: 10, 木: 30 }))).toContain('肾虚，肝失养');
    expect(texts(set({ 水: 30, 木: 10 }))).toContain('肝虚，累及肾');
    const r = relations(set({ 水: 30, 木: 10 }), N).find((x) => x.kind === 'sheng')!;
    expect(r.note).toContain('子盗母气');
  });
  test('只有一端偏的时候，不出生的结论', () => {
    expect(relations(set({ 木: 90 }), N).some((r) => r.kind === 'sheng')).toBe(false);
    expect(relations(set({ 木: 90, 火: 55 }), N).some((r) => r.kind === 'sheng')).toBe(false);
    expect(relations(set({ 木: 90, 火: 20 }), N).some((r) => r.kind === 'sheng')).toBe(false);
  });
  test('解释里带着出处', () => {
    const all = relations(set({ 木: 100, 火: 100, 土: 0, 金: 0, 水: 0 }), N).map((r) => r.note).join('\n');
    expect(all).toContain('制己所胜');
    expect(all).toContain('侮所不胜');
    expect(all).toContain('侮而乘之');
    expect(all).toContain('轻而侮之');
    expect(all).toContain('母病及子');
  });
  test('偏得越多越靠前', () => {
    const r = relations(set({ 木: 100, 火: 70 }), N);
    expect(r[0].from).toBe('木');
    expect(r[r.length - 1].from).toBe('火');
  });
  test('拖一行到头再传导：别的行也说得上话', () => {
    const r = relations(propagate(set({ 木: 100 })), N);
    const speakers = new Set(r.map((x) => x.from));
    expect(speakers.size).toBeGreaterThanOrEqual(4);
    expect(texts(propagate(set({ 木: 100 })))).toContain('肝旺，心得生而旺');
  });
});
