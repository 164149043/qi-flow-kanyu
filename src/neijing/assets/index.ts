// 模型和数据的位置。资产放在 src/neijing/assets 里随入口打包，而不是放进 public：
// 这样只有内景这一个入口的构建会带上这 12MB，另外五个入口不受影响。
// 资产由 scripts/neijing-assets.mjs 生成，没有的话先运行 npm run neijing:assets。
// organ-hi.glb（脏腑的未减面版）另由 scripts/neijing-viscera.mjs 从 Z-Anatomy 的 Blender 工程导出，需要装了 Blender 才能重跑；仓库里带着一份。
//
// 两处写法是有讲究的：
// 1. 逐个显式导入，不用 import.meta.glob：这台机器上 Vite 5 在 Windows 下，以 ../ 开头的通配符匹配不到文件，
//    会被静默编译成空表。显式导入少了哪个文件构建时直接报错。
// 2. 这个文件放在资产目录里面，全部用 ./ 引用：同样是那个 Windows 问题，以 ../ 开头、带 ?url 的导入解析不了。
import skinUrl from './body/skin.glb?url';
import muscleUrl from './body/muscle.glb?url';
import boneUrl from './body/bone.glb?url';
import ligamentUrl from './body/ligament.glb?url';
import organUrl from './body/organ.glb?url';
import organHiUrl from './body/organ-hi.glb?url';
import vesselUrl from './body/vessel.glb?url';
import nerveUrl from './body/nerve.glb?url';
import garmentUrl from './body/garment.glb?url';
import indexUrl from './body/index.json?url';
import liftUrl from './body/lift.json?url';
import pointsUrl from './data/points.json?url';
import meridiansUrl from './data/meridians.json?url';
import catalogUrl from './data/catalog.json?url';
import pointsInfoUrl from './data/points-info.json?url';
import matcapUrl from './matcap/basic_bright.png?url';
import type { Atlas, BodyIndex, CodeInfo, Lift, Meridians, Point } from '../types';

const files: Record<string, string> = {
  'body/skin.glb': skinUrl,
  'body/muscle.glb': muscleUrl,
  'body/bone.glb': boneUrl,
  'body/ligament.glb': ligamentUrl,
  'body/organ.glb': organUrl,
  'body/organ-hi.glb': organHiUrl,
  'body/vessel.glb': vesselUrl,
  'body/nerve.glb': nerveUrl,
  'body/garment.glb': garmentUrl,
  'body/index.json': indexUrl,
  'body/lift.json': liftUrl,
  'data/points.json': pointsUrl,
  'data/meridians.json': meridiansUrl,
  'data/catalog.json': catalogUrl,
  'data/points-info.json': pointsInfoUrl,
  'matcap/basic_bright.png': matcapUrl,
};

export function assetUrl(p: string): string {
  const u = files[p];
  if (!u) throw new Error(`缺少资产 ${p}，先运行 npm run neijing:assets`);
  return u;
}

export async function fetchJson<T>(p: string): Promise<T> {
  const r = await fetch(assetUrl(p));
  if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`);
  return (await r.json()) as T;
}

/** 带进度的二进制下载 */
export async function fetchBuffer(p: string, onProgress?: (f: number) => void): Promise<ArrayBuffer> {
  const r = await fetch(assetUrl(p));
  if (!r.ok || !r.body) throw new Error(`${p}: HTTP ${r.status}`);
  const total = Number(r.headers.get('content-length')) || 0;
  const reader = r.body.getReader(); const chunks: Uint8Array[] = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
    onProgress?.(total ? Math.min(0.99, got / total) : 0.5);
  }
  const out = new Uint8Array(got); let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  onProgress?.(1);
  return out.buffer;
}

export function loadImage(p: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`图片加载失败：${p}`));
    img.src = assetUrl(p);
  });
}

export async function loadAtlas(): Promise<Atlas> {
  const [pts, meridians, lift, body] = await Promise.all([
    fetchJson<{ points: Point[] }>('data/points.json'),
    fetchJson<{ meridians: Meridians }>('data/meridians.json'),
    fetchJson<Lift>('body/lift.json'),
    fetchJson<BodyIndex>('body/index.json'),
  ]);
  const points = pts.points;
  const byId = new Map(points.map((p) => [p.id, p]));
  const codeMap = new Map<string, CodeInfo>();
  for (const p of points) {
    let c = codeMap.get(p.code);
    if (!c) codeMap.set(p.code, (c = { code: p.code, meridian: p.meridian, index: p.index, pinyin: p.name_pinyin, zh: p.name_zh, ids: [] }));
    c.ids.push(p.id);
  }
  return { points, byId, codes: [...codeMap.values()], meridians: meridians.meridians, lift, body };
}
