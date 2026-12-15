// 穴位的资料：定位、主治、常用配伍。Acu361 的数据只有坐标和骨性标志，这几样是另外整理的，按经穴代码存（左右两侧共用一份）。
// 定位按国家标准《经穴名称与定位》的写法，主治按通行教材《针灸学》的口径；取法只给有公认简便取法的穴。
// 常用配伍按通行教材和歌赋整理，没有逐条出处，所以只做了头一批，没有往后补。
// 不写针刺深度：那是会伤人的数据，这个工具也不是给针灸师用的；只记禁针、禁灸、孕妇慎用这类禁忌。
// 只收录了一部分经，没收到的穴位在卡片上写明“还没有收录”。
import { fetchJson } from './assets';

export interface PointPair {
  /** 配在一起的穴，经穴代码 */
  with: string[];
  /** 治什么 */
  for: string;
}
export interface PointInfo {
  locate: string;
  /** 简便取法，有公认的才写 */
  find?: string;
  /** 主治的前几条是要点，卡片上做实，其余做淡。不多于四条 */
  key: number;
  indications: string[];
  /** 常用配伍。只有头一批（肺经、大肠经、任脉、督脉）有，后面的穴没有补 */
  pairs?: PointPair[];
  /** 禁忌，比如“孕妇慎用” */
  note?: string;
}

let table: Record<string, PointInfo> | null = null;

/** 读进来。read 默认从打包的资产里取；测试里可以换成直接读文件 */
export async function loadPointInfo(read: (p: string) => Promise<Record<string, PointInfo>> = fetchJson) {
  table = await read('data/points-info.json');
}

/** 一个经穴的资料；没收录返回 null */
export function describePoint(code: string): PointInfo | null {
  return table?.[code] ?? null;
}

/** 有资料的全部经穴代码（不分左右），按经、按序号排 */
export function pointCodes(): string[] {
  return table ? Object.keys(table) : [];
}
