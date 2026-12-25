// 症状取穴：按病名、症状找一组穴位；长按身上的某一处，找离它最近的穴。纯函数，不碰界面和 three。
// 一组穴位用 q 表示（选中项里带的那个记号）：
//   r:处方编号   讲义里的处方
//   m:症状       按各穴的主治找
//   a:x,y,z      离点中的地方最近的几个穴
import { POPULAR, RECIPES, RECIPE_SOURCE, type Recipe } from './recipes';
import { describePoint, pointCodes } from '../pointInfo';
import type { Point, Vec3 } from '../types';

// 搜索结果按穴位去重，左右配对的默认列左侧，详情中可以切换另一侧。
export function searchPoints(points: readonly Point[], input: string) {
  const normalize = (value: string) => value.toLowerCase().replace(/[\s-]/g, '');
  const key = normalize(input);
  if (!key) return [];
  const matches = points.filter(p => p.side !== 'R' && (
    p.name_zh.includes(key) || normalize(p.code).startsWith(key) || normalize(p.name_pinyin).startsWith(key)
  ));
  const exact = (p: Point) => p.name_zh === key || normalize(p.code) === key || normalize(p.name_pinyin) === key;
  return matches.sort((a,b) => Number(exact(b)) - Number(exact(a))).slice(0, 6);
}

export interface Group {
  q: string;
  title: string;
  /** 这一组是哪来的 */
  source: string;
  /** 经穴代码（不分左右），排好了序 */
  codes: string[];
  note?: string;
  /** 讲义里的分类 */
  cat?: string;
  /** 讲义里另有、但模型上没有的经外奇穴 */
  omitted?: string[];
  /** 讲义里另有几个耳穴 */
  ear?: number;
  /** “这附近的穴”离哪个点（世界坐标，毫米） */
  around?: Vec3;
}

export const CURE_SOURCE = '按各穴的主治整理，没有逐条出处；讲义处方上常用的排前面';
export const AROUND_SOURCE = '离点中的地方 9 厘米以内的穴，由近到远';
/** 按主治找，最多列几个穴 */
export const CURE_MAX = 10;
/** 找附近的穴：最远多远（毫米）、最多几个 */
export const AROUND_MM = 90;
export const AROUND_MAX = 8;

const recipeById = new Map(RECIPES.map((r) => [r.id, r]));
const has = (text: string, s: string) => text.toLowerCase().includes(s.toLowerCase());

/** 病名、别名里带着这个词的讲义处方 */
export function searchRecipes(s: string): Recipe[] {
  const t = s.trim().toLowerCase();
  return t ? RECIPES.filter((r) => has(r.symptom, t) || r.aliases.some((a) => has(a, t))) : [];
}

/**
 * 按各穴的主治找：主治里有这个词的穴。排在要点里的靠前，同一档里讲义处方上常用的靠前。
 * 说话时“疼”“痛”不分，搜“头疼”也算“头痛”。一个都没有返回 null。
 */
export function matchCure(s: string): { term: string; codes: string[] } | null {
  const term = s.trim();
  if (!term) return null;
  const ache = term.replace(/疼/g, '痛');
  const hit = (x: string) => x.includes(term) || (ache !== term && x.includes(ache));
  const rows: { code: string; key: boolean; pop: number; at: number }[] = [];
  pointCodes().forEach((code, at) => {
    const info = describePoint(code);
    if (!info) return;
    const i = info.indications.findIndex(hit);
    if (i >= 0) rows.push({ code, key: i < info.key, pop: POPULAR[code] ?? 0, at });
  });
  rows.sort((a, b) => +b.key - +a.key || b.pop - a.pop || a.at - b.at);
  const codes = rows.slice(0, CURE_MAX).map((r) => r.code);
  return codes.length ? { term, codes } : null;
}

/** 一个记号对应的那一组穴位；记号不对、或者资料还没加载，返回 null */
export function groupOf(q: string | null | undefined): Group | null {
  if (!q) return null;
  if (q.startsWith('r:')) {
    const r = recipeById.get(q.slice(2));
    return r ? { q, title: r.symptom, source: RECIPE_SOURCE, codes: r.points, note: r.note, cat: r.cat, omitted: r.omitted, ear: r.ear } : null;
  }
  if (q.startsWith('m:')) {
    const m = matchCure(q.slice(2));
    return m ? { q, title: `治${m.term}的穴`, source: CURE_SOURCE, codes: m.codes } : null;
  }
  const a = /^a:(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)$/.exec(q);
  return a ? { q, title: '这附近的穴', source: AROUND_SOURCE, codes: [], around: [Number(a[1]), Number(a[2]), Number(a[3])] } : null;
}

/** 离身上一点最近的几个穴，由近到远 */
export function nearPoints(points: Point[], at: Vec3, max = AROUND_MAX, limitMm = AROUND_MM): { point: Point; dist: number }[] {
  return points
    .map((point) => { const p = point.pos; return { point, dist: Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]) }; })
    .filter((x) => x.dist <= limitMm)
    .sort((a, b) => a.dist - b.dist)
    .slice(0, max);
}

/** 选中项是不是“一组穴位” */
export const isGroup = (sel: { kind: string } | null): sel is { kind: 'group'; q: string } => sel?.kind === 'group';
