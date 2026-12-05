#!/usr/bin/env node
// 内景用的脏腑（未减面版）：从 Z-Anatomy 的 Blender 工程导出，压缩成 src/neijing/assets/body/organ-hi.glb。
// 换了 Blender 工程、改了导出名单（在 neijing-viscera.py 里）或者改了细分级数时重跑一次：
//   <Startup.blend> 里的脏腑  ->  Blender 后台模式导出（neijing-viscera.py）  ->  gltfpack 压缩  ->  src/neijing/assets/body/organ-hi.glb
// 用法：npm run neijing:viscera [-- <Blender 程序> <Startup.blend> [--only 名字,名字] [--subdiv 1]]
//   两个路径不传的话：Blender 先看环境变量 BLENDER，再到两个盘的 Program Files 下找；工程默认是与本仓库平级的 ../Models-of-human-anatomy
// 运行时只按节点名把几何换上去，颜色、归属、编号都沿用原来的，所以这个文件不带材质。
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'src/neijing/assets/body/organ-hi.glb');
const GLTFPACK = path.join(ROOT, 'node_modules/gltfpack/cli.js');
const FLAGS = ['-cc', '-ce', 'ext', '-vp', '16', '-kn'];
const kb = (b) => `${(b / 1024).toFixed(0)} KB`;

/** 读一个 GLB 的 JSON 块 */
async function readJson(file) {
  const b = await fs.readFile(file);
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
}

/** 现有模型里每个结构的三角形数和包围盒（毫米），用来核对导出的对不对 */
async function existing(file) {
  const g = await readJson(file);
  const out = new Map();
  for (const n of g.nodes) {
    if (!n.name) continue;
    let tri = 0; const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    const walk = (k) => {
      const m = g.nodes[k];
      if (m.mesh != null) for (const p of g.meshes[m.mesh].primitives) {
        tri += (p.indices != null ? g.accessors[p.indices].count : g.accessors[p.attributes.POSITION].count) / 3;
        const a = g.accessors[p.attributes.POSITION];
        for (let c = 0; c < 3; c++) {
          const s = m.scale?.[c] ?? 1, t = m.translation?.[c] ?? 0;
          lo[c] = Math.min(lo[c], a.min[c] * s + t); hi[c] = Math.max(hi[c], a.max[c] * s + t);
        }
      }
      for (const c of m.children ?? []) walk(c);
    };
    walk(g.nodes.indexOf(n));
    if (tri) out.set(n.name, { tri: Math.round(tri), lo, hi });
  }
  return out;
}

async function findBlender(explicit) {
  const candidates = [explicit, process.env.BLENDER].filter(Boolean);
  for (const drive of ['C:', 'D:']) {
    const dir = `${drive}/Program Files/Blender Foundation`;
    const subs = await fs.readdir(dir).catch(() => []);
    for (const s of subs) candidates.push(path.join(dir, s, 'blender.exe'));
  }
  for (const c of candidates) if (await fs.stat(c).catch(() => null)) return c;
  throw new Error('找不到 blender.exe。把它的路径作为第一个参数传入，或者设环境变量 BLENDER');
}

async function main() {
  const args = process.argv.slice(2).filter((a) => a !== '--');
  const passthrough = [];
  if (args.includes('--only')) passthrough.push('--only', args[args.indexOf('--only') + 1]);
  if (args.includes('--subdiv')) passthrough.push('--subdiv', args[args.indexOf('--subdiv') + 1]);
  const positional = args.filter((a, i) => !a.startsWith('--') && !['--only', '--subdiv'].includes(args[i - 1]));
  const blender = await findBlender(positional[0]);
  const blend = path.resolve(ROOT, positional[1] ?? '../Models-of-human-anatomy/Z-Anatomy/Startup.blend');
  if (!(await fs.stat(blend).catch(() => null))) throw new Error(`找不到 Blender 工程：${blend}。把它的路径作为第二个参数传入`);
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'neijing-viscera-'));
  const t0 = Date.now();
  try {
    // 1. 导出。--disable-autoexec 必须带：工程里内嵌了自启动脚本
    const { stdout } = await run(blender, [
      '--background', '--factory-startup', '--disable-autoexec', blend,
      '--python', path.join(ROOT, 'scripts/neijing-viscera.py'), '--', '--out', tmp, ...passthrough,
    ], { maxBuffer: 1 << 26 });
    const rows = stdout.split(/\r?\n/).filter((l) => l.startsWith('VISCERA|')).map((l) => l.split('|').slice(1));
    // 每行是 名字|类型|三角形数|顶点数|包围盒
    const exported = rows.filter((r) => r.length === 5).map(([name, kind, tri, vert, box]) => ({ name, kind, tri: +tri, vert: +vert, box: box ? box.split(',').map(Number) : null }));
    const missing = exported.filter((r) => !r.tri);
    if (missing.length) console.warn(`  没导出来的（工程里找不到，或者是空网格）：${missing.map((r) => r.name).join('、')}`);

    // 2. 压缩
    const raw = path.join(tmp, 'viscera-raw.glb');
    await run(process.execPath, [GLTFPACK, '-i', raw, '-o', OUT, ...FLAGS], { maxBuffer: 1 << 24 });

    // 3. 和现有模型逐个核对
    const now = await existing(path.join(ROOT, 'src/neijing/assets/body/organ.glb'));
    let bad = 0, from = 0, to = 0;
    console.log('  结构'.padEnd(48) + '现在'.padStart(7) + '导出'.padStart(8) + '  包围盒最大偏差');
    for (const r of exported.filter((x) => x.tri)) {
      const o = now.get(r.name);
      from += o?.tri ?? 0; to += r.tri;
      // 偏差取六个面里差得最多的那个
      const dev = o ? Math.max(...r.box.map((v, i) => Math.abs(v - (i < 3 ? o.lo[i] : o.hi[i - 3])))) : NaN;
      if (!(dev < 2)) bad++;
      console.log(`  ${r.name.padEnd(48)}${String(o?.tri ?? '—').padStart(7)}${String(r.tri).padStart(8)}  ${o ? dev.toFixed(1) + ' mm' : '现有模型里没有'}`);
    }
    const bytes = (await fs.stat(OUT)).size;
    console.log(`neijing-viscera: ${exported.filter((x) => x.tri).length} 个结构，三角形 ${from} -> ${to}（${(to / from).toFixed(1)} 倍），${kb(bytes)}，用时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
    if (bad) { console.error(`neijing-viscera: 有 ${bad} 个结构的包围盒和现有模型差了 2 毫米以上，换上去会错位，别用这份文件`); process.exitCode = 1; }
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
}

main().catch((e) => { console.error(`neijing-viscera 失败: ${e.message}`); process.exit(1); });
