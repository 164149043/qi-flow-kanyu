// 结构的中文说明。主表 633 条，来自 anatomy-studio 的资料表，补了一条“脾”，只收了骨骼、肌肉和一部分器官；
// 表里没有的（淋巴结、韧带、血管、神经等 996 个名字）用 core/zh 里的中文名兜底，界面上一律不出现英文名。
// 键都是 catalogKey(模型里的名字)：小写，去掉末尾的序号、左右后缀和星号。
import { fetchJson } from './assets';
import { catalogKey } from './palette';
import { ZH_EXTRA } from './core/zh';

export { catalogKey };

export interface CatalogEntry { zh: string; en?: string; description?: string; functions?: string; location?: string }

let table: Record<string, CatalogEntry> | null = null;

export async function loadCatalog() {
  table = await fetchJson<Record<string, CatalogEntry>>('data/catalog.json');
}

/** 一个结构的说明：主表里有就返回那一条；只有中文名的返回只带 zh 的一条；都没有返回 null */
export function describeStructure(name: string): CatalogEntry | null {
  const k = catalogKey(name);
  return table?.[k] ?? (ZH_EXTRA[k] ? { zh: ZH_EXTRA[k] } : null);
}
