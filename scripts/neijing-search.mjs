// 从 GLB 的 JSON 头读取具名祖先。无需解码网格，名称规则与 Body.owner 一致。
import { readFileSync, writeFileSync } from 'node:fs';
const assets = new URL('../src/neijing/assets/', import.meta.url);
const result = {};
for (const layer of ['bone','muscle','organ','ligament','vessel','nerve']) {
  const data = readFileSync(new URL('body/' + layer + '.glb', assets));
  const gltf = JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12)));
  const names = new Set();
  function visit(i, inherited) {
    const node = gltf.nodes[i];
    const name = node.name || inherited;
    if (node.mesh != null && name) names.add(name);
    for (const child of node.children ?? []) visit(child,name);
  }
  for (const i of gltf.scenes[gltf.scene ?? 0].nodes) visit(i);
  result[layer] = [...names];
}
writeFileSync(new URL('data/search.json',assets),JSON.stringify(result));
