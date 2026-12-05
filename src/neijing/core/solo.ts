// 单独查看的规则：哪些东西能单独查看、现在该留哪个、怎么一层层退回去、部件怎么称呼、镜头离多远。
// 纯函数，不碰界面和 three。
import type { Selection } from '../store';
import type { LayerId } from './tables';

/** 指向人体模型里的一个结构。层加名字能唯一确定一个（六个内层里没有重名） */
export interface StructRef { layer: LayerId; name: string }

/**
 * 单独查看的主体：进入时选中的那个脏腑或结构。
 * 单独查看里还可以接着选中主体里的一个部件，那时选中的是部件，主体不变。
 */
export type SoloTarget = { kind: 'zangfu'; id: string } | ({ kind: 'structure' } & StructRef);

/** 没有实体的脏腑，单独查看不了 */
const NO_SOLID = new Set(['sanjiao']);
/** 没有实体、借别的脏腑显示的：心包用心脏 */
const BORROW: Record<string, string> = { xinbao: 'xin' };

export const soloKey = (t: SoloTarget | null): string =>
  !t ? '' : t.kind === 'zangfu' ? `z:${t.id}` : `s:${t.layer}/${t.name}`;

/** 这个脏腑在模型里实际用的编号（心包落到心脏） */
export const shownZangfu = (id: string) => BORROW[id] ?? id;

/** 一个选中项能不能单独查看；能的话主体是什么 */
export function soloTargetOf(sel: Selection | null): SoloTarget | null {
  if (!sel) return null;
  if (sel.kind === 'zangfu') return NO_SOLID.has(sel.id) ? null : { kind: 'zangfu', id: sel.id };
  if (sel.kind === 'structure') return { kind: 'structure', layer: sel.layer, name: sel.name };
  return null;
}

/** 主体对应的选中项 */
export function rootSelection(t: SoloTarget): Selection {
  return t.kind === 'zangfu' ? { kind: 'zangfu', id: t.id } : { kind: 'structure', layer: t.layer, name: t.name };
}

/** 一个引用指向的是不是这个结构 */
export const isRef = (ref: StructRef | null | undefined, s: StructRef): boolean => !!ref && ref.layer === s.layer && ref.name === s.name;

/** 一个结构是不是主体的成员。zangfu 是这个结构所属脏腑的编号，不属于脏腑为 null */
export function inSolo(t: SoloTarget, s: StructRef & { zangfu: string | null }): boolean {
  if (t.kind === 'zangfu') return s.zangfu === shownZangfu(t.id);
  return s.layer === t.layer && s.name === t.name;
}

/** 选中的是不是主体里的一个部件（不是主体本身）。不在单独查看里，或者选的就是主体，都返回 false */
export function isPart(t: SoloTarget | null, sel: Selection | null): boolean {
  if (!t || !sel) return false;
  if (t.kind === 'structure') return sel.kind === 'structure' && soloKey({ kind: 'structure', layer: sel.layer, name: sel.name }) !== soloKey(t);
  // 主体是脏腑：选中的是别的脏腑不算部件，选中的是结构才算
  return sel.kind === 'structure';
}

/**
 * 退一层。选中的是部件就回到主体；选中的就是主体就退出单独查看。
 * keepSel 为真时退出后还选中着主体（“返回全身”），否则取消选中（Esc、关闭）。
 */
export function back(t: SoloTarget | null, sel: Selection | null, keepSel: boolean): { solo: SoloTarget | null; sel: Selection | null; exit: boolean } {
  if (!t) return { solo: null, sel: keepSel ? sel : null, exit: false };
  if (isPart(t, sel)) return { solo: t, sel: rootSelection(t), exit: false };
  return { solo: null, sel: keepSel ? sel : null, exit: true };
}

/** 部件在清单里的称呼：中文名，左右各一个的加上“左”“右” */
export function partLabel(name: string, zh: string | null | undefined): string {
  const m = /\.(l|r)$/.exec(name);
  const base = (zh ?? name.replace(/\.(l|r)$/, '')).trim();
  return m ? `${base} · ${m[1] === 'l' ? '左' : '右'}` : base;
}

// ---------------------------------------------------------------- 镜头
type V3 = readonly number[];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): number[] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (v: V3): number[] => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/**
 * 把一个包围盒装进画面的可用区域，返回相机离盒心的距离。
 *   box   盒子的中心 c 和半尺寸 h（世界坐标）
 *   dir   从盒心指向相机的方向
 *   f     焦距，像素：画面高度的一半除以 tan(视场角的一半)
 *   halfW halfH  可用区域的半宽、半高，像素
 * 盒子的八个角各对四条边给出一个“距离至少要多远”的约束，取最紧的那个，再夹到 [min, max]。
 */
export function fitBoxDistance(box: { c: V3; h: V3 }, dir: V3, up: V3, f: number, halfW: number, halfH: number, min = 0, max = Infinity): number {
  const d = norm(dir);
  // 几乎正对着上方或下方看时，上向量和视线重合，换一个参考向量
  const u: V3 = Math.abs(d[1]) > 0.999 ? [0, 0, 1] : up;
  const r = norm(cross(u, d)), U = cross(d, r);
  let need = 0;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const p: V3 = [sx * box.h[0], sy * box.h[1], sz * box.h[2]];
    const along = dot(p, d); // 比盒心更靠近相机的角点，深度更小，要退远一点才装得下
    need = Math.max(need, along + f * Math.abs(dot(p, r)) / halfW, along + f * Math.abs(dot(p, U)) / halfH);
  }
  return Math.min(max, Math.max(min, need));
}

/** 选中之后右边浮出来的详情卡，连边距一共占的宽度。单独查看、“拉近观察”取景的时候把它让出来 */
export const DETAIL_INSET = 440;
/** 窄屏（700 像素以下）时详情卡贴在底下：离舞台底边 150 像素（拆解条和横过来的视角工具），最高占画面高度的 46%，取景再让 10 像素 */
export const DETAIL_BOTTOM = 160;
export const DETAIL_BOTTOM_RATIO = 0.46;

/** 画面的哪一侧被挡住了多少像素 */
export interface Insets { left?: number; right?: number; top?: number; bottom?: number }
export interface ViewArea { cx: number; cy: number; halfW: number; halfH: number }

/**
 * 画面里没被挡住的那一块：中心 (cx, cy) 和半宽、半高，都是 CSS 像素。
 * insets 是四边各被挡住多少（比如底部的拆解条、右侧的详情浮层），pad 是四周再让开的宽度。
 */
export function viewArea(W: number, H: number, insets: Insets = {}, pad = 12): ViewArea {
  const x0 = insets.left ?? 0, x1 = W - (insets.right ?? 0);
  const y0 = insets.top ?? 0, y1 = H - (insets.bottom ?? 0);
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, halfW: Math.max(1, (x1 - x0) / 2 - pad), halfH: Math.max(1, (y1 - y0) / 2 - pad) };
}
