// 拆解：把人身的各个结构从身体里挪开。前半段各层前后分开、往外散；后半段收拢，排成一面墙。纯函数。
// 排墙的做法移植自 anatomy-studio 的 explosion-layout.ts，单位换成毫米。
import { LAYER_IDS, type LayerId } from './tables';

export interface ExplodePiece {
  id: number;
  layer: LayerId;
  /** 结构自己的中心（世界坐标，毫米） */
  center: [number, number, number];
  /** 结构自己的包围盒尺寸 */
  size: [number, number, number];
}

/** 身体中心的高度（毫米） */
export const BODY_MID_Y = 865;

/** “分层”那一段里每一层往身体前后挪多少毫米，正为往前。七层前后错开，才看得出是一层一层的 */
export const LAYER_Z: Record<LayerId, number> = { skin: 0, muscle: -150, bone: 0, ligament: 140, organ: 340, vessel: 500, nerve: -330 };

/** 墙上留给每个结构的那一格 */
export interface WallSlot { center: [number, number, number]; width: number; height: number }
export interface Wall { slots: Map<number, WallSlot>; width: number; height: number }

const smooth = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
type V3 = [number, number, number];

/** “分层”那一段要挪开的量：离身体中心越远挪得越多，各层再前后错开 */
export function spreadTo(p: ExplodePiece): V3 {
  const [x, y, z] = p.center;
  const side = Math.sign(x) || 1;
  return [x * 0.9 + side * 40, (y - BODY_MID_Y) * 0.5, z * 1.6 + LAYER_Z[p.layer]];
}

/**
 * 把所有结构按层分组、高的排在前面，一行一行排成一面墙。墙立在身体中心的高度，左右居中，正面朝前。
 * 每一格比结构本身的包围盒四周各大 12 毫米，最小的一格是 28 毫米。
 * 行宽按总面积估出来；结构少、一行排不满的时候，按实际占用的宽度居中（照搬来的算法是靠左的，它默认有一千多个结构能排满）。
 */
export function packWall(pieces: ExplodePiece[]): Wall {
  const order = (l: LayerId) => LAYER_IDS.indexOf(l);
  const cards = pieces
    .map((p) => ({ id: p.id, layer: p.layer, w: Math.max(28, p.size[0]) + 24, h: Math.max(28, p.size[1]) + 24 }))
    .sort((a, b) => order(a.layer) - order(b.layer) || b.h - a.h || a.id - b.id);
  const area = cards.reduce((s, c) => s + c.w * c.h, 0);
  const rowWidth = Math.max(1800, Math.sqrt(area * 1.65));
  const raw: WallSlot[] = [];
  let x = 0, y = 0, rowH = 0, used = 0;
  for (const c of cards) {
    if (x && x + c.w > rowWidth) { x = 0; y += rowH; rowH = 0; }
    raw.push({ center: [x + c.w / 2, y + c.h / 2, 0], width: c.w, height: c.h });
    x += c.w;
    used = Math.max(used, x);
    rowH = Math.max(rowH, c.h);
  }
  const height = y + rowH;
  const slots = new Map<number, WallSlot>();
  cards.forEach((c, i) => slots.set(c.id, { ...raw[i], center: [raw[i].center[0] - used / 2, BODY_MID_Y + height / 2 - raw[i].center[1], 0] }));
  return { slots, width: used, height };
}

/**
 * 一个结构在拆解进度 k（0 到 1）时离开原位多远。
 * 前 58% 从原位散到“分层”的位置，从 38% 起开始往墙上的那一格收，两段之间是平滑过渡的。
 */
export function explodeOffset(p: ExplodePiece, slot: WallSlot | undefined, k: number): V3 {
  if (k <= 0) return [0, 0, 0];
  const spread = smooth(k / 0.58), pack = smooth((k - 0.38) / 0.62);
  const a = spreadTo(p);
  const b: V3 = slot
    ? [slot.center[0] - p.center[0], slot.center[1] - p.center[1], slot.center[2] - p.center[2]]
    : a;
  return [0, 1, 2].map((i) => a[i] * spread * (1 - pack) + b[i] * pack) as V3;
}
