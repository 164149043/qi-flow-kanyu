// 五行：顺序、生克、传导、叠加。纯函数，不碰界面，也不碰 three。

export type Wx = '木' | '火' | '土' | '金' | '水';
export const WX = ['木', '火', '土', '金', '水'] as const;
/** 五行的旺衰，50 为中性，范围 0 到 100 */
export type WxState = Record<Wx, number>;

/** 相生：木生火，火生土…… */
export const SHENG: Record<Wx, Wx> = { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' };
/** 相克：木克土，土克水…… */
export const KE: Record<Wx, Wx> = { 木: '土', 火: '金', 土: '水', 金: '木', 水: '火' };

function invert(t: Record<Wx, Wx>): Record<Wx, Wx> {
  const out = {} as Record<Wx, Wx>;
  for (const a of WX) out[t[a]] = a;
  return out;
}
/** 生我：木的生我是水 */
export const SHENG_BY = invert(SHENG);
/** 克我：木的克我是金 */
export const KE_BY = invert(KE);

export const NEUTRAL: WxState = { 木: 50, 火: 50, 土: 50, 金: 50, 水: 50 };

const clamp = (v: number) => Math.max(0, Math.min(100, v));

// ---------------------------------------------------------------- 旺衰的门槛
/**
 * 偏离中线多少才算旺、算衰：过了 62 是旺，不到 38 是衰，中间算平。
 * 这个数没有出处，是定的；它和下面的传导系数是配套的（系数乘 50 要大于它，被带出来的行才越得过门槛）。
 * 五行环上的线什么时候亮，也用这个门槛。
 */
export const PIAN = 12;
export const isWang = (v: number) => v > 50 + PIAN;
export const isShuai = (v: number) => v < 50 - PIAN;

export type Tone = 'kang' | 'shuai' | 'ping';
/** kang / shuai 只是代码里的标识，界面上写“旺”“衰” */
export const TONE_LABEL: Record<Tone, string> = { kang: '旺', shuai: '衰', ping: '平' };
export function tone(v: number): Tone {
  return isWang(v) ? 'kang' : isShuai(v) ? 'shuai' : 'ping';
}
/** 偏离得厉害到什么程度：刚过门槛是 0，拉到头（偏离 50）是 1；没过门槛也是 0 */
export function excess(v: number): number {
  return clamp((Math.abs(v - 50) - PIAN) / (50 - PIAN));
}

// ---------------------------------------------------------------- 传导
export interface Coeffs { sheng: number; zi: number; ke: number; woKe: number }
/**
 * 传导系数：相邻的一行偏了多少，这一行跟着偏它的几成。
 * 传统只给了方向，没有公式，这四个数是定的。定的时候守了两条：
 *   次序照《难经·五十难》给“邪气从哪来”起的名字——
 *     “从后来者为虚邪，从前来者为实邪，从所不胜来者为贼邪，从所胜来者为微邪。”
 *     从生我的一方来的是虚邪，从我生的一方来的是实邪，从克我的一方来的是贼邪，从我克的一方来的是微邪。
 *     贼、虚、实、微，轻重在名字里：克我的一方影响最大，我所克的一方影响最小。
 *   最小的也在 0.26 以上：拉到头时带出来的偏离至少 13，取整之后仍然越得过 12 的门槛，别的行也说得上话。
 */
export const COEFFS: Coeffs = { sheng: 0.4, zi: 0.3, ke: 0.45, woKe: 0.28 };

/**
 * 按生克把一组基础旺衰传导成最终旺衰。只走一步，没有连锁：
 * 传统讲的“亢则害，承乃制”那种一环扣一环的制衡，这里没有做。
 *   sheng  生我的一方旺，我得生；它虚，我失养
 *   zi     我生的一方旺，我也跟着旺（子盛及母）；它虚，反过来累我（子盗母气）
 *   ke     克我的一方旺，我被乘；它虚，我少受制
 *   woKe  我克的一方旺，我受它的侮；它虚，我去乘它
 */
export function propagate(base: WxState, k: Coeffs = COEFFS): WxState {
  const out = {} as WxState;
  for (const w of WX) {
    const d = k.sheng * (base[SHENG_BY[w]] - 50)
      + k.zi * (base[SHENG[w]] - 50)
      - k.ke * (base[KE_BY[w]] - 50)
      - k.woKe * (base[KE[w]] - 50);
    // 结果取整：界面上显示的就是参与判定的那个数，不会出现“显示 38 却算衰”
    out[w] = Math.round(clamp(base[w] + d));
  }
  return out;
}

/** 多个来源叠加：各自相对中性的偏移量相加，再截断。结果同样取整 */
export function combine(...sources: (Partial<WxState> | null | undefined)[]): WxState {
  const out = { ...NEUTRAL };
  for (const s of sources) {
    if (!s) continue;
    for (const w of WX) {
      const v = s[w];
      if (v !== undefined) out[w] += v - 50;
    }
  }
  for (const w of WX) out[w] = Math.round(clamp(out[w]));
  return out;
}

// ---------------------------------------------------------------- 生克结论
export interface Relation {
  /** 偏得更多的那一方 */
  from: Wx;
  to: Wx;
  kind: 'sheng' | 'ke';
  /** 主句 */
  text: string;
  /** 一句解释，里面带上出处或术语 */
  note: string;
}

/**
 * 把旺衰翻译成生克结论。有生克关系的每一对最多说两句，偏得越多越靠前。
 *
 * 克的四条出自《素问·五运行大论》：
 *   “气有余，则制己所胜而侮所不胜；其不及，则己所不胜侮而乘之，己所胜轻而侮之。”
 *   一行旺，它克的被克得太过（后世叫相乘），克它的那一行反被它欺（相侮）；
 *   一行虚，克它的乘虚而入，它克的反过来欺它。
 * 生的是母子相及（中医基础理论里的说法）：
 *   母病及子、子盗母气、子盛及母。“母旺及子”和“母病及子”是同一条路，方向相反。
 *
 * names 是每一行的称呼，例如“肝”。
 */
export function relations(state: WxState, names: Record<Wx, string>): Relation[] {
  const off = (w: Wx) => state[w] - 50; // 偏离中线的量：正为旺，负为衰
  const far = (w: Wx) => Math.abs(off(w));
  const out: { r: Relation; weight: number }[] = [];
  const add = (from: Wx, to: Wx, kind: Relation['kind'], text: string, note: string) =>
    out.push({ r: { from, to, kind, text, note }, weight: Math.max(far(from), far(to)) });

  // 分三轮说，同一行偏的时候顺序是先乘、后侮、再生
  // ---- 乘：a 克 b。a 旺则克得太过；b 虚则 a 乘虚而入；两个都占，说在一句话里
  for (const a of WX) {
    const b = KE[a];
    if (isWang(state[a])) {
      add(a, b, 'ke', isShuai(state[b]) ? `${names[a]}旺乘${names[b]}，${names[b]}又虚` : `${names[a]}旺，乘${names[b]}`,
        '“气有余，则制己所胜”：克得太过，后世叫相乘' + (isShuai(state[b]) ? `；${names[b]}自己又虚，两种原因凑在了一起` : ''));
    } else if (isShuai(state[b])) {
      add(a, b, 'ke', `${names[b]}虚，${names[a]}乘之`, '“其不及，则己所不胜侮而乘之”：克它的趁虚而入');
    }
  }
  // ---- 侮：a 克 b，b 反过来欺 a。b 旺则仗势欺 a；a 虚则 b 轻慢它；两个都占，说在一句话里
  for (const a of WX) {
    const b = KE[a];
    if (isWang(state[b])) {
      add(b, a, 'ke', isShuai(state[a]) ? `${names[b]}旺侮${names[a]}，${names[a]}又虚` : `${names[b]}旺，侮${names[a]}`,
        '“气有余……而侮所不胜”：被克的反过来欺它，后世叫相侮' + (isShuai(state[a]) ? `；${names[a]}自己又虚，两种原因凑在了一起` : ''));
    } else if (isShuai(state[a])) {
      add(b, a, 'ke', `${names[a]}虚，${names[b]}侮之`, '“己所胜轻而侮之”：它所克的反过来欺它');
    }
  }
  // ---- 生：a 生 c，a 是母，c 是子。母子都偏的时候才说，以偏得更多的那一方为主语
  for (const a of WX) {
    const c = SHENG[a];
    if (isWang(state[a]) && isWang(state[c])) {
      if (far(a) >= far(c)) add(a, c, 'sheng', `${names[a]}旺，${names[c]}得生而旺`, `母旺及子：${names[a]}是${names[c]}的母，母旺则子得生`);
      else add(c, a, 'sheng', `${names[c]}旺，${names[a]}随之旺`, `子盛及母：${names[c]}是${names[a]}的子，子旺则母气随之盛`);
    } else if (isShuai(state[a]) && isShuai(state[c])) {
      if (far(a) >= far(c)) add(a, c, 'sheng', `${names[a]}虚，${names[c]}失养`, `母病及子：母虚，子得不到滋养，母子两虚`);
      else add(c, a, 'sheng', `${names[c]}虚，累及${names[a]}`, `子盗母气：子虚，夺母之气自养，母也随之虚`);
    }
  }
  return out.sort((x, y) => y.weight - x.weight).map((x) => x.r);
}
