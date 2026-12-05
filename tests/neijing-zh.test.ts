/**
 * 内景·结构的中文名：界面上一律不出现英文名。
 * 说明表（anatomy-studio 的资料）只收了一部分结构，其余的靠 core/zh 里的对照表兜底。
 * 这里直接读六个内层的模型文件，逐个结构核对有没有中文名，再加一条对照表自身的检查。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test, expect } from 'vitest';
import { ZH_EXTRA } from '../src/neijing/core/zh';
import { HIDDEN_STRUCTURES, LAYER_IDS, type LayerId } from '../src/neijing/core/tables';
import { catalogKey } from '../src/neijing/palette';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalog: Record<string, { zh: string }> = JSON.parse(fs.readFileSync(path.join(root, 'src/neijing/assets/data/catalog.json'), 'utf8'));

/** 读模型文件的 JSON 块，取出每个结构的原名。每个结构是场景根上一个具名节点，下面挂着一个没名字的网格 */
function structureNames(layer: LayerId): string[] {
  const buf = fs.readFileSync(path.join(root, 'src/neijing/assets/body', `${layer}.glb`));
  // 12 字节文件头，然后是长度（4 字节）和类型（4 字节），第一块是 JSON
  const gltf = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
  return gltf.scenes[gltf.scene ?? 0].nodes.map((i: number) => gltf.nodes[i].name as string).filter((n) => n && !HIDDEN_STRUCTURES.has(n));
}
const zhOf = (name: string) => catalog[catalogKey(name)]?.zh ?? ZH_EXTRA[catalogKey(name)] ?? null;

const inner = LAYER_IDS.filter((id) => id !== 'skin');

describe('结构的对照表', () => {
  test('每个键都是规范形式（不然按名字查的时候永远对不上），每个中文名都非空', () => {
    const keys = Object.keys(ZH_EXTRA);
    expect(keys.length).toBeGreaterThan(900);
    for (const [k, zh] of Object.entries(ZH_EXTRA)) {
      expect(catalogKey(k), `键不是规范形式：${k}`).toBe(k);
      expect(zh.trim().length, `没有中文名：${k}`).toBeGreaterThan(0);
      expect(zh, `首尾有空格：${k}`).toBe(zh.trim());
    }
  });

  test('中文名不重复到分不清：同一个名字最多对应两个键', () => {
    // 左右成对的结构共用一个名字很正常（模型里有的带后缀、有的不带），三个以上多半是译重了
    const byZh = new Map<string, string[]>();
    for (const [k, zh] of Object.entries(ZH_EXTRA)) byZh.set(zh, [...(byZh.get(zh) ?? []), k]);
    const crowded = [...byZh].filter(([, ks]) => ks.length > 2).map(([zh, ks]) => `${zh}：${ks.join('、')}`);
    expect(crowded, '一个中文名对上了三个以上的键').toEqual([]);
  });

  test('各节段的椎间盘和髓核按部位写：颈 2-3、胸 12-腰 1', () => {
    expect(ZH_EXTRA['intervertebral disc c2-c3']).toBe('颈2-3椎间盘');
    expect(ZH_EXTRA['nucleus pulposus l4-l5']).toBe('腰4-5髓核');
    expect(ZH_EXTRA['intervertebral disc c7-t1']).toBe('颈7-胸1椎间盘');
    expect(ZH_EXTRA['intervertebral disc t12-l1']).toBe('胸12-腰1椎间盘');
    expect(ZH_EXTRA['intervertebral disc l5-s1']).toBe('腰5-骶1椎间盘');
  });
});

describe('模型里每个结构都有中文名', () => {
  for (const layer of inner) {
    test(`${layer} 层`, () => {
      const names = structureNames(layer);
      expect(names.length).toBeGreaterThan(0);
      expect(names.filter((n) => !zhOf(n))).toEqual([]);
    });
  }

  test('页面上不画的那些结构不在对照表里，没白起名字', () => {
    // 说明表里本来就有的不算（它比隐藏名单早），只看补充表
    const wasted = [...HIDDEN_STRUCTURES].filter((n) => ZH_EXTRA[catalogKey(n)] && !catalog[catalogKey(n)]);
    expect(wasted).toEqual([]);
  });
});
