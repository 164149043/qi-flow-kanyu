// 说明表（anatomy-studio 的资料，见 catalog.ts）没收的那些结构的中文名：淋巴结、韧带、血管、神经，脏腑层里少数几个没收录的。
// 目录、悬停提示、选中条、详情卡取名时，说明表里查不到就来这里查。按解剖学标准译名逐个对出来的，按层分在四个文件里。
import { ZH_ORGAN } from './organ';
import { ZH_LIGAMENT } from './ligament';
import { ZH_VESSEL } from './vessel';
import { ZH_NERVE } from './nerve';

/** 椎骨部位的字头：c 颈、t 胸、l 腰、s 骶 */
const REGION: Record<string, string> = { c: '颈', t: '胸', l: '腰', s: '骶' };
/** 模型里有椎间盘的椎骨，从上到下相邻两块之间一个 */
const VERTEBRAE = [
  ...['c2', 'c3', 'c4', 'c5', 'c6', 'c7'],
  ...Array.from({ length: 12 }, (_, i) => `t${i + 1}`),
  ...Array.from({ length: 5 }, (_, i) => `l${i + 1}`),
  's1',
];
/**
 * “intervertebral disc t12-l1”这样的名字换成中文。
 * 同一部位内的写“胸4-5椎间盘”，跨部位的写全“胸12-腰1椎间盘”
 */
function between(kind: '椎间盘' | '髓核', upper: string, lower: string): string {
  const name = (v: string) => `${REGION[v[0]]}${v.slice(1)}`;
  return upper[0] === lower[0] ? `${name(upper)}-${lower.slice(1)}${kind}` : `${name(upper)}-${name(lower)}${kind}`;
}

export const ZH_EXTRA: Record<string, string> = { ...ZH_ORGAN, ...ZH_LIGAMENT, ...ZH_VESSEL, ...ZH_NERVE };
for (let i = 0; i + 1 < VERTEBRAE.length; i++) {
  const seg = `${VERTEBRAE[i]}-${VERTEBRAE[i + 1]}`;
  ZH_EXTRA[`intervertebral disc ${seg}`] = between('椎间盘', VERTEBRAE[i], VERTEBRAE[i + 1]);
  ZH_EXTRA[`nucleus pulposus ${seg}`] = between('髓核', VERTEBRAE[i], VERTEBRAE[i + 1]);
}
