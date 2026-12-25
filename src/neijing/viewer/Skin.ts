import { Vector3 } from 'three-next';

// 仅修补当前皮肤模型的两处眼睑开口。按世界坐标找边界，不依赖导出时的顶点编号。
// 两侧都必须是闭合的单圈，遇到其他版本的模型保持原网格。
export function closeEyelids(positions: Float32Array, normals: Float32Array, indices: number[]) {
  const original = { positions, normals };
  const ids = new Map<number, number>();
  const welded = new Map<string, number>();
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    if (Math.abs(x) < 12 || Math.abs(x) > 49 || y < 1579 || y > 1602 || z < 66) continue;
    const key = [x, y, z].join();
    if (!welded.has(key)) welded.set(key, i / 3);
    ids.set(i / 3, welded.get(key)!);
  }
  const edges = new Map<number, [number, number]>();
  const count = positions.length / 3;
  for (let i = 0; i < indices.length; i++) {
    const a = ids.get(indices[i]);
    if (a === undefined) continue;
    const b = ids.get(indices[i % 3 === 2 ? i - 2 : i + 1]);
    if (b === undefined || a === b) continue;
    const key = Math.min(a,b) * count + Math.max(a,b);
    if (!edges.delete(key)) edges.set(key, [a,b]);
  }
  const loops = [-1, 1].map(side => [...edges.values()].filter(([a]) => positions[3*a] * side > 0));
  for (const loop of loops) {
    if (loop.length !== 21) return original;
    const next = new Map(loop);
    let current = loop[0][0];
    while (next.has(current)) {
      const n = next.get(current)!;
      next.delete(current);
      current = n;
    }
    if (current !== loop[0][0] || next.size) return original;
  }

  // 不移动原来的皮肤和穴位。补面与皮肤共享深度、光照和循行碰撞检测。
  const p = new Float32Array(positions.length + 6), n = new Float32Array(p.length);
  p.set(positions); n.set(normals);
  loops.forEach((loop, i) => {
    const center = count + i, side = i ? 1 : -1;
    p.set([side * 31, 1590, 82], center * 3);
    n.set([side * 0.28, 0, 0.96], center * 3);
    for (const [a, b] of loop) indices.push(b, a, center);
  });
  return { positions: p, normals: n };
}

// 原网格在眉弓、脸颊和四肢有分片。对重合点按三角形面积合并光照法线，
// 不改变顶点、索引和循行计算使用的原始法线。仅加载时计算一次。
export function smoothSkinNormals(p: Float32Array, normals: Float32Array, indices: number[]) {
  const shared = new Map<number, number>();
  const ids = new Uint32Array(p.length / 3);
  for (let i = 0; i < p.length; i += 3) {
    // 世界坐标单位毫米，0.01 mm 精度，每轴留 18 位。
    const key = Math.round(p[i]*100) + 262144 * (Math.round(p[i+1]*100) + 262144 * Math.round(p[i+2]*100));
    if (!shared.has(key)) shared.set(key, i);
    ids[i/3] = shared.get(key)!;
  }
  const sum = new Float32Array(p.length);
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (let i = 0; i < indices.length; i += 3) {
    a.fromArray(p, indices[i]*3);
    b.fromArray(p, indices[i+1]*3).sub(a);
    c.fromArray(p, indices[i+2]*3).sub(a);
    b.cross(c);
    for (let j = i; j < i+3; j++) {
      const k = ids[indices[j]];
      sum[k] += b.x; sum[k+1] += b.y; sum[k+2] += b.z;
    }
  }
  const out = normals.slice();
  for (let i = 0; i < ids.length; i++) {
    a.fromArray(sum, ids[i]);
    if (a.lengthSq() > 1e-10) a.normalize().toArray(out, i*3);
  }
  return out;
}
