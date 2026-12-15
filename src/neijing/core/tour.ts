// 经络循行：一条经从第一个穴走到最后一个穴，走哪条线、在哪儿停。纯函数，不碰界面和 three。
// Acu361 的经线是按段存的（一段是一串约 4 毫米一个的采样点），多数经只有一段，有分支的经分成几段。
// 循行按“线路”走：一条线路是一串要经过的穴位序号，相邻两个穴之间沿数据里的线走；线路和线路之间跳过去。
import type { Segment, Vec3 } from '../types';

/** 停靠的一站：穴位序号，和它在线上的位置（弧长，毫米） */
export interface TourStop { index: number; s: number }
/** 一条线路 */
export interface TourRoute {
  pts: Vec3[];
  /** 每个采样点从哪来：整条经里第几段、段内第几个采样点；直连出来的没有来源 */
  src: ([number, number] | null)[];
  /** 沿线的累计弧长，和 pts 一一对应 */
  cum: number[];
  total: number;
  stops: TourStop[];
}
/** 一条经怎么走：几条线路，和依次停靠的穴位序号 */
export interface TourPlan { routes: TourRoute[]; order: number[] }

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
/**
 * 有分支的经怎么走。没列出来的经（多数是一条线到底）按 1 到 N 走。
 * 写在前面的穴如果又出现，是回头路，只路过不停。
 */
const ROUTES: Record<string, number[][]> = {
  // 胃经：面部走到头维(8)，回到大迎(5)，下颈、胸腹到条口(38)；丰隆(40)是从条口分出去的络穴，去一趟再回来接着走
  ST: [range(1, 8), [5, ...range(9, 38), 40], [38, 39, ...range(41, 45)]],
  // 膀胱经：内侧一线到白环俞(30)，接八髎、腿后面到至阴(67)；外侧一线（附分 41 到秩边 54）从天柱(10)分出来，回到委中(40)
  BL: [[...range(1, 40), ...range(55, 67)], [10, ...range(41, 54), 40]],
};
/** 两个穴之间没有线连着时，离得多近就直接连过去（白环俞到上髎相距约 79 毫米，数据里没画这一小截） */
const NEAR = 90;

const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** codes 里的一项：是这条经自己的穴就返回序号；路标、别条经的穴返回 null */
function ownIndex(code: string, meridian: string): number | null {
  const m = /^([A-Z]{2})(\d+)$/.exec(code ?? '');
  return m && m[1] === meridian ? +m[2] : null;
}

/**
 * 排出一条经的循行。segs 是这条经在这一侧的全部段，posOf 给穴位序号取它的坐标。
 * 没有数据（代码写错、这一侧没有线）返回 null。
 */
export function tourPlan(meridian: string, segs: Segment[], posOf: (index: number) => Vec3 | null): TourPlan | null {
  if (!segs.length) return null;
  const own = segs.map((seg) => (seg.codes ?? []).map((c) => ownIndex(c, meridian)));
  const knots = segs.map((seg) => seg.knots ?? []);
  const count = Math.max(0, ...own.flat().filter((n): n is number => n !== null));
  if (!count) return null;
  const seen = new Set<number>();
  const routes: TourRoute[] = [], order: number[] = [];

  /** 一段走法：第 si 段里从采样点 from 到 to */
  interface Walk { si: number; from: number; to: number }
  /**
   * 从穴位 a 走到 b：在数据里的线上找，顺着走、倒着走都行，取最短的一条。
   * 中间只许路过已经到过的穴（回头路，或者被人拿来说位置的路标）；路过没到过的穴，说明那是另一条支线，不走。
   */
  const walk = (a: number, b: number): Walk | null => {
    let best: Walk | null = null, cost = Infinity;
    for (let si = 0; si < segs.length; si++) {
      const o = own[si], kn = knots[si];
      for (let p = 0; p < o.length; p++) {
        if (o[p] !== a || kn[p] === undefined) continue;
        for (const d of [1, -1]) {
          for (let q = p + d; q >= 0 && q < o.length; q += d) {
            if (o[q] === b && kn[q] !== undefined) {
              if (Math.abs(kn[q] - kn[p]) < cost) { cost = Math.abs(kn[q] - kn[p]); best = { si, from: kn[p], to: kn[q] }; }
              break;
            }
            const v = o[q];
            if (v !== null && v !== a && !seen.has(v)) break;
          }
        }
      }
    }
    return best;
  };
  const sample = (si: number, k: number): Vec3 => segs[si].points[k];
  const spots = (a: number): Walk[] => {
    const out: Walk[] = [];
    for (let si = 0; si < segs.length; si++) { const o = own[si], kn = knots[si]; for (let p = 0; p < o.length; p++) if (o[p] === a && kn[p] !== undefined) out.push({ si, from: kn[p], to: kn[p] }); }
    return out;
  };

  /** 走一条线路，中间断了就停在那里，剩下的交给下一条 */
  const build = (seq: number[]): { route: TourRoute; upto: number } | null => {
    const pts: Vec3[] = [], src: ([number, number] | null)[] = [], stops: TourStop[] = [], cum: number[] = [];
    let total = 0;
    const push = (v: Vec3, from: [number, number] | null) => {
      if (pts.length) total += dist(pts[pts.length - 1], v);
      pts.push(v); src.push(from); cum.push(total);
    };
    const checkIn = (index: number) => {
      if (seen.has(index)) return;
      seen.add(index);
      stops.push({ index, s: total });
    };
    const first = seq.length > 1 ? walk(seq[0], seq[1]) : null;
    const head = first ? { si: first.si, from: first.from } : spots(seq[0])[0];
    if (!head) return null;
    push(sample(head.si, head.from), [head.si, head.from]);
    checkIn(seq[0]);
    let k = 0;
    for (; k + 1 < seq.length; k++) {
      const a = seq[k], b = seq[k + 1];
      const w = k === 0 ? first : walk(a, b);
      if (w) {
        const d = w.to < w.from ? -1 : 1;
        for (let j = w.from + d; ; j += d) { push(sample(w.si, j), [w.si, j]); if (j === w.to) break; }
      } else {
        const pa = posOf(a), pb = posOf(b);
        // 线连不到，离得也不近：在这里断开
        if (!pa || !pb || dist(pa, pb) > NEAR) break;
        push(pb, null);
      }
      checkIn(b);
    }
    return { route: { pts, src, cum, total, stops }, upto: k + 1 };
  };

  for (const seq of ROUTES[meridian] ?? [range(1, count)]) {
    let rest = seq;
    while (rest.length) {
      const r = build(rest);
      if (!r) break;
      routes.push(r.route);
      order.push(...r.route.stops.map((s) => s.index));
      if (r.upto >= rest.length) break;
      rest = rest.slice(r.upto);
    }
  }
  return { routes, order };
}

/** 把一串已经排好的点做成一条线路（内行支用：点是从锚点连出来的曲线，没有来源，也没有站） */
export function routeOf(pts: Vec3[]): TourRoute {
  const cum: number[] = [];
  let total = 0;
  pts.forEach((p, k) => { if (k) total += dist(pts[k - 1], p); cum.push(total); });
  return { pts, src: pts.map(() => null), cum, total, stops: [] };
}

/** 循行的倍速档位。1 是默认 */
export const TOUR_SPEEDS = [0.5, 1, 2, 4] as const;
/**
 * 倍速换一档。wrap 为真（点按钮）到头绕回最慢的一档；不然（按上下键）到头就停在最慢、最快的一档。
 * cur 不是档位里的数（旧的状态、写错了）就当成 1
 */
export function stepSpeed(cur: number, dir: 1 | -1, wrap = false): number {
  const at = (TOUR_SPEEDS as readonly number[]).indexOf(cur);
  let i = (at < 0 ? 1 : at) + dir;
  if (wrap) i = (i + TOUR_SPEEDS.length) % TOUR_SPEEDS.length;
  else i = Math.max(0, Math.min(TOUR_SPEEDS.length - 1, i));
  return TOUR_SPEEDS[i];
}

/** 线上弧长为 s 的那一点 */
export function pointAt(route: TourRoute, s: number): Vec3 {
  const { pts, cum } = route;
  const x = Math.max(0, Math.min(route.total, s));
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= x) lo = mid; else hi = mid; }
  const len = cum[hi] - cum[lo];
  const t = len > 1e-9 ? (x - cum[lo]) / len : 0;
  const a = pts[lo], b = pts[hi];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** 内行支上的一个锚点：一个穴（经穴代码），或者一个脏腑（脏腑表里的编号） */
export type InnerAnchor = { pt: string } | { organ: string };
/** 一条内行支：从哪儿入体，经过哪些脏腑，一句话的概括 */
export interface InnerPath { text: string; path: InnerAnchor[] }
/**
 * 十二经脉在体内的一段：从体表上的某一处入体，连到它属、络的脏腑。按《灵枢·经脉》的说法取的点，连法是示意，
 * 不是解剖上真有这么一条线。任督两脉不属络脏腑，没有。多数经只有一条；肾经、肝经另有“其支者”，多一条。
 */
export const INNER: Record<string, InnerPath[]> = {
  LU: [{ text: '起于中焦，下络大肠，还循胃口，上膈属肺，从肺系横出腋下', path: [{ pt: 'CV12' }, { organ: 'dachang' }, { organ: 'wei' }, { organ: 'fei' }, { pt: 'LU1' }] }],
  LI: [{ text: '上肩，下入缺盆，络肺，下膈，属大肠', path: [{ pt: 'ST12' }, { organ: 'fei' }, { organ: 'dachang' }] }],
  ST: [{ text: '入缺盆，下膈，属胃，络脾', path: [{ pt: 'ST12' }, { organ: 'wei' }, { organ: 'pi' }] }],
  SP: [{ text: '入腹，属脾，络胃，上膈，挟咽，连舌本', path: [{ pt: 'SP15' }, { organ: 'pi' }, { organ: 'wei' }, { pt: 'CV22' }] }],
  HT: [{ text: '起于心中，出属心系，下膈，络小肠；其直者，复从心系上肺，下出腋下', path: [{ organ: 'xin' }, { organ: 'xiaochang' }, { organ: 'xin' }, { organ: 'fei' }, { pt: 'HT1' }] }],
  SI: [{ text: '入缺盆，络心，循咽，下膈，抵胃，属小肠', path: [{ pt: 'ST12' }, { organ: 'xin' }, { organ: 'wei' }, { organ: 'xiaochang' }] }],
  BL: [{ text: '挟脊，抵腰中，入循膂，络肾，属膀胱', path: [{ pt: 'BL23' }, { organ: 'shen' }, { organ: 'pangguang' }] }],
  KI: [
    { text: '上股内后廉，贯脊，属肾，络膀胱', path: [{ pt: 'KI12' }, { organ: 'shen' }, { organ: 'pangguang' }] },
    { text: '其直者，从肾上贯肝膈，入肺中，循喉咙，挟舌本；其支者，从肺出络心，注胸中', path: [{ organ: 'shen' }, { organ: 'gan' }, { organ: 'fei' }, { pt: 'CV22' }, { organ: 'xin' }] },
  ],
  PC: [{ text: '起于胸中，出属心包络，下膈，历络三焦', path: [{ pt: 'CV17' }, { organ: 'xinbao' }, { pt: 'CV8' }] }],
  TE: [{ text: '入缺盆，散落心包，下膈，循属三焦', path: [{ pt: 'ST12' }, { organ: 'xinbao' }, { pt: 'CV8' }] }],
  GB: [{ text: '以下胸中，贯膈，络肝，属胆，循胁里，出气街', path: [{ pt: 'CV17' }, { organ: 'gan' }, { organ: 'dan' }, { pt: 'GB30' }] }],
  LR: [
    { text: '过阴器，抵小腹，挟胃，属肝，络胆，上贯膈，布胁肋', path: [{ pt: 'CV2' }, { organ: 'wei' }, { organ: 'gan' }, { organ: 'dan' }, { pt: 'LR14' }] },
    { text: '其支者，复从肝别贯膈，上注肺', path: [{ organ: 'gan' }, { organ: 'fei' }] },
  ],
};

/** 站序里 cur 的前一站、后一站；到头了返回 -1 */
export function stepOf(order: number[], cur: number, dir: 1 | -1): number {
  const k = order.indexOf(cur);
  if (k < 0) return dir > 0 ? (order[0] ?? -1) : -1;
  return order[k + dir] ?? -1;
}
