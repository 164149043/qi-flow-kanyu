#!/usr/bin/env node
// 内景的模型资产管线。换了 Acu361 的数据或改了压缩参数时重跑一次：
//   <Acu361>/data/body/<层>.glb        -> src/neijing/assets/body/<层>.glb
//                                        gltfpack：meshopt 压缩、16 位位置，保留节点名和 extras
//   <Acu361>/site/display/garment.glb   -> src/neijing/assets/body/garment.glb（骨盆处的遮挡件）
//   <Acu361>/data/points.json、meridians.json -> src/neijing/assets/data/
//   lift.json    遮挡件下面的穴位和经线采样点，沿皮肤法线移到遮挡件外表面（只影响显示，不改数据）
//   index.json   每层的字节数与结构数
// 用法：node scripts/neijing-assets.mjs [Acu361 仓库目录]   默认是与本仓库平级的 ../Acu361
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, TriGrid, merge } from './lib/glb.mjs';

const run = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ACU = path.resolve(ROOT, process.argv[2] || '../Acu361');
const DATA = path.join(ACU, 'data');
const OUT = path.join(ROOT, 'src/neijing/assets');
const GLTFPACK = path.join(ROOT, 'node_modules/gltfpack/cli.js');
const FLAGS = ['-cc', '-ce', 'ext', '-vp', '16', '-kn', '-ke'];
const LAYERS = ['skin', 'muscle', 'bone', 'ligament', 'organ', 'vessel', 'nerve'];
const kb = (b) => `${(b / 1024).toFixed(0)} KB`;

async function pool(items, n, fn) {
  const res = new Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; res[i] = await fn(items[i], i); }
  }));
  return res;
}

async function main() {
  const t0 = Date.now();
  const inputs = [
    ...LAYERS.map((l) => ({ id: l, src: path.join(DATA, 'body', `${l}.glb`) })),
    { id: 'garment', src: path.join(ACU, 'site/display/garment.glb') },
    { id: 'points', src: path.join(DATA, 'points.json'), json: true },
    { id: 'meridians', src: path.join(DATA, 'meridians.json'), json: true },
  ];
  const missing = (await Promise.all(inputs.map(async (i) => (await fs.stat(i.src).catch(() => null)) ? '' : i.src))).filter(Boolean);
  if (missing.length) {
    console.error(`neijing-assets: 找不到这些输入文件，请把 Acu361 仓库目录作为第一个参数传入：\n  ${missing.join('\n  ')}`);
    process.exit(1);
  }
  await fs.mkdir(path.join(OUT, 'body'), { recursive: true });
  await fs.mkdir(path.join(OUT, 'data'), { recursive: true });

  // 1. 压缩
  const jobs = Math.max(2, Math.min(4, os.cpus().length - 1));
  await pool(inputs.filter((i) => !i.json), jobs, async (inp) => {
    const out = path.join(OUT, 'body', `${inp.id}.glb`);
    await run(process.execPath, [GLTFPACK, '-i', inp.src, '-o', out, ...FLAGS], { maxBuffer: 1 << 24 });
  });

  // 2. 清点
  const layers = {};
  for (const inp of inputs.filter((i) => !i.json)) {
    const ob = await fs.readFile(inp.src); const cb = await fs.readFile(path.join(OUT, 'body', `${inp.id}.glb`));
    const o = await readGlb(ob);
    layers[inp.id] = { file: `body/${inp.id}.glb`, bytes: cb.length, source_bytes: ob.length, nodes: o.meshes.length };
    console.log(`  ${inp.id.padEnd(9)} ${kb(ob.length).padStart(9)} -> ${kb(cb.length).padStart(8)}  ${String(o.meshes.length).padStart(4)} 个结构`);
  }

  // 3. 遮挡件下面的穴位与经线采样点 -> 遮挡件外表面
  const skinOrig = await readGlb(await fs.readFile(path.join(DATA, 'body/skin.glb')));
  const points = JSON.parse(await fs.readFile(path.join(DATA, 'points.json'), 'utf8')).points;
  const so = merge(skinOrig.meshes);
  const gridO = new TriGrid(so.V, so.F, 8);
  const garment = merge((await readGlb(await fs.readFile(path.join(OUT, 'body/garment.glb')))).meshes);
  const gGrid = new TriGrid(garment.V, garment.F, 8);
  const gb = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
  for (let i = 0; i < garment.V.length; i += 3) for (let c = 0; c < 3; c++) {
    gb.lo[c] = Math.min(gb.lo[c], garment.V[i + c]); gb.hi[c] = Math.max(gb.hi[c], garment.V[i + c]);
  }
  const inBox = (p, m) => p.every((v, c) => v >= gb.lo[c] - m && v <= gb.hi[c] + m);
  const REACH = 30, OUTWARD = 0.9;
  function lift(p) {
    if (!inBox(p, 2)) return null;
    const near = gridO.closest(p, 4); if (!near) return null;
    const n = gridO.normal(near.t);
    const o = [p[0] - n[0] * 0.5, p[1] - n[1] * 0.5, p[2] - n[2] * 0.5];
    let d = n, hs = gGrid.hits(o, n, REACH);
    // 会阴处皮肤法线朝侧向，改为向下投到遮挡件上
    if (!hs.length && Math.abs(p[0]) < 40 && p[1] < 800) { d = [0, -1, 0]; hs = gGrid.hits(p, d, REACH); o[0] = p[0]; o[1] = p[1]; o[2] = p[2]; }
    if (!hs.length) return null;
    const s = Math.max(...hs) + OUTWARD;
    return [o[0] + d[0] * s, o[1] + d[1] * s, o[2] + d[2] * s].map((v) => +v.toFixed(2));
  }
  const liftedPoints = {};
  for (const p of points) { const q = lift(p.pos); if (q) liftedPoints[p.id] = q; }
  const meridians = JSON.parse(await fs.readFile(path.join(DATA, 'meridians.json'), 'utf8')).meridians;
  const liftedLines = {}; let nSamples = 0;
  for (const [m, mer] of Object.entries(meridians)) {
    for (const [side, segs] of Object.entries(mer.lines)) {
      segs.forEach((seg, si) => {
        const rows = [];
        seg.points.forEach((q, k) => { const r = lift(q); if (r) rows.push([k, ...r]); });
        if (rows.length) { ((liftedLines[m] ||= {})[side] ||= {})[si] = rows; nSamples += rows.length; }
      });
    }
  }
  await fs.writeFile(path.join(OUT, 'body/lift.json'), JSON.stringify({
    description: '只影响显示：遮挡件下面的穴位和经线采样点，移到遮挡件外表面。',
    points: liftedPoints, lines: liftedLines,
  }));

  // 4. 数据与索引
  for (const inp of inputs.filter((i) => i.json)) await fs.copyFile(inp.src, path.join(OUT, 'data', `${inp.id}.json`));
  await fs.writeFile(path.join(OUT, 'body/index.json'), JSON.stringify({
    flags: FLAGS.join(' '), layers,
  }, null, 1));
  const total = Object.values(layers).reduce((s, l) => s + l.bytes, 0);
  console.log(`neijing-assets: 遮挡件上显示 ${Object.keys(liftedPoints).length} 个穴位、${nSamples} 个经线采样点；模型共 ${kb(total)}，用时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
}

main().catch((e) => { console.error(`neijing-assets 失败: ${e.message}`); process.exit(1); });
