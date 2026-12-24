export function traceCells(i, j, bearing, len, W, H) {
  const SW = W + 2;
  const rad = (bearing * Math.PI) / 180;
  const dx = Math.sin(rad),
    dz = -Math.cos(rad);
  const out = [];
  const push = (ci, cj) => {
    if (ci < 1 || cj < 1 || ci > W || cj > H) return;
    const c = ci + SW * cj;
    if (out[out.length - 1] !== c) out.push(c);
  };
  let pi = Math.round(i),
    pj = Math.round(j);
  push(pi, pj);
  let x = i,
    z = j;
  for (let t = 0; t < len; t += 0.5) {
    x += dx * 0.5;
    z += dz * 0.5;
    const ci = Math.round(x),
      cj = Math.round(z);
    if (ci !== pi && cj !== pj) push(pi, cj); // 对角补格
    if (ci !== pi || cj !== pj) {
      push(ci, cj);
      pi = ci;
      pj = cj;
    }
  }
  return out;
}
