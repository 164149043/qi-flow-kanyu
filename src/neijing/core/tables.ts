// 内景的几张基础表：七层人体、十四经、脏腑及其在人体模型上的对应结构、五输穴。纯数据，不碰界面和 three。
import type { Wx } from './wuxing';
import { WX, type WxState } from './wuxing';

export type LayerId = 'skin' | 'muscle' | 'bone' | 'ligament' | 'organ' | 'vessel' | 'nerve';
export const LAYER_IDS: LayerId[] = ['skin', 'muscle', 'bone', 'ligament', 'organ', 'vessel', 'nerve'];

/**
 * 模型是裸体男性。外生殖器官和输精管、尿道这些结构页面上不画（骨盆处另罩一件遮挡件），也不用给它们起中文名。
 * 名字是模型里的原名，带左右后缀的各算一条
 */
export const HIDDEN_STRUCTURES: ReadonlySet<string> = new Set([
  'Corpus cavernosum of penis', 'Corpus spongiosum of penis', 'Glans penis', 'Testis.l', 'Testis.r', 'Epididymis.l', 'Epididymis.r',
  'Deep artery of penis.l', 'Deep artery of penis.r', 'Dorsal artery of penis.l', 'Dorsal artery of penis.r',
  'Deep dorsal vein of penis', 'Superficial dorsal veins of penis', 'Urethra', 'Ductus deferens.l', 'Ductus deferens.r',
  'External pudendal veins.l', 'External pudendal veins.r', 'Superficial external pudendal artery.l', 'Superficial external pudendal artery.r',
  'Right testicular artery.r', 'Left testicular artery', 'Right testicular vein', 'Left testicular vein',
  'Genital branch of genitofemoral nerve.l', 'Genital branch of genitofemoral nerve.r',
]);

export interface LayerInfo { id: LayerId; zh: string; short: string; default: boolean }
/** 由外到内。默认只开皮肤和脏腑：脏腑是主角，别的层要看时再加载。 */
export const LAYERS: LayerInfo[] = [
  { id: 'skin', zh: '皮肤', short: '皮', default: true },
  { id: 'organ', zh: '脏腑', short: '脏', default: true },
  { id: 'muscle', zh: '肌肉', short: '肉', default: false },
  { id: 'bone', zh: '骨骼', short: '骨', default: false },
  { id: 'ligament', zh: '筋（韧带肌腱）', short: '筋', default: false },
  { id: 'vessel', zh: '血脉', short: '脉', default: false },
  { id: 'nerve', zh: '神经', short: '神', default: false },
];

export interface MeridianInfo {
  code: string;
  zh: string;
  /** 俗称：肺经、任脉…… */
  en: string;
  wx: Wx | null;
  /** 相表里的脏腑，对应 ZANGFU 里的 id */
  zangfu: string;
  color: string;
}
/** 十四经。颜色沿用 Acu361 的分配思路（体表上相邻的经颜色差最大），为深灰底整体提亮了。 */
export const MERIDIANS: MeridianInfo[] = [
  { code: 'LU', zh: '手太阴肺经', en: '肺经', wx: '金', zangfu: 'fei', color: '#f07a9e' },
  { code: 'LI', zh: '手阳明大肠经', en: '大肠经', wx: '金', zangfu: 'dachang', color: '#c95ab0' },
  { code: 'ST', zh: '足阳明胃经', en: '胃经', wx: '土', zangfu: 'wei', color: '#d08a4a' },
  { code: 'SP', zh: '足太阴脾经', en: '脾经', wx: '土', zangfu: 'pi', color: '#e3b03a' },
  { code: 'HT', zh: '手少阴心经', en: '心经', wx: '火', zangfu: 'xin', color: '#e8564a' },
  { code: 'SI', zh: '手太阳小肠经', en: '小肠经', wx: '火', zangfu: 'xiaochang', color: '#4aa6ee' },
  { code: 'BL', zh: '足太阳膀胱经', en: '膀胱经', wx: '水', zangfu: 'pangguang', color: '#2fb39f' },
  { code: 'KI', zh: '足少阴肾经', en: '肾经', wx: '水', zangfu: 'shen', color: '#5a7ff0' },
  { code: 'PC', zh: '手厥阴心包经', en: '心包经', wx: '火', zangfu: 'xinbao', color: '#8fa8c8' },
  { code: 'TE', zh: '手少阳三焦经', en: '三焦经', wx: '火', zangfu: 'sanjiao', color: '#f58a3a' },
  { code: 'GB', zh: '足少阳胆经', en: '胆经', wx: '木', zangfu: 'dan', color: '#9a70e0' },
  { code: 'LR', zh: '足厥阴肝经', en: '肝经', wx: '木', zangfu: 'gan', color: '#30c4c8' },
  { code: 'GV', zh: '督脉', en: '督脉', wx: null, zangfu: '', color: '#55c878' },
  { code: 'CV', zh: '任脉', en: '任脉', wx: null, zangfu: '', color: '#b0c040' },
];
export const MERIDIAN = new Map(MERIDIANS.map((m) => [m.code, m]));

export interface ZangfuInfo {
  id: string;
  zh: string;
  en: string;
  kind: '脏' | '腑' | '心包' | '三焦';
  wx: Wx;
  /** 相表里的脏腑 */
  paired: string;
  meridian: string;
  /** 五体所主：肝主筋、心主脉、脾主肉、肺主皮、肾主骨；腑不主 */
  tissue: string;
  tissueLayer: LayerId | null;
  opens: string;
  manifests: string;
  emotion: string;
  fluid: string;
  season: string;
  functions: string;
  note: string;
  /** 在人体模型器官层里的对应结构：按 Acu361 节点的解剖分组（group_en）或结构名匹配 */
  groups: string[];
  names: string[];
  /**
   * 这个脏腑在模型里另有一个整体表示（肝有一整块，另外还有 8 个分段，范围完全重合）。
   * 默认只画整体；分段是这个脏腑的部件，被选中时才画。没有这个字段的脏腑，成员都默认画。
   */
  whole?: string[];
}

export const ZANGFU: ZangfuInfo[] = [
  {
    id: 'gan', zh: '肝', en: 'Liver', kind: '脏', wx: '木', paired: 'dan', meridian: 'LR',
    tissue: '筋', tissueLayer: 'ligament', opens: '目', manifests: '爪', emotion: '怒', fluid: '泪', season: '春',
    functions: '主疏泄，主藏血', note: '肝为将军之官，谋虑出焉。',
    // 整块的肝在模型里挂在 Digestive system 分组下，要按名字收进来
    groups: ['Liver'], names: ['Liver'], whole: ['Liver'],
  },
  {
    id: 'dan', zh: '胆', en: 'Gallbladder', kind: '腑', wx: '木', paired: 'gan', meridian: 'GB',
    tissue: '', tissueLayer: null, opens: '', manifests: '', emotion: '', fluid: '', season: '',
    functions: '贮存和排泄胆汁，主决断', note: '胆为中正之官，决断出焉；胆附于肝，与肝相表里。',
    groups: ['Extrahepatic bile ducts'], names: ['Gallbladder'],
  },
  {
    id: 'xin', zh: '心', en: 'Heart', kind: '脏', wx: '火', paired: 'xiaochang', meridian: 'HT',
    tissue: '脉', tissueLayer: 'vessel', opens: '舌', manifests: '面', emotion: '喜', fluid: '汗', season: '夏',
    functions: '主血脉，主藏神', note: '心为君主之官，神明出焉。',
    groups: ['Heart', 'Aortic valve', 'Pulmonary valve', 'Right atrioventricular valve', 'Left ventricle', 'Right ventricle'], names: [],
  },
  {
    id: 'xiaochang', zh: '小肠', en: 'Small intestine', kind: '腑', wx: '火', paired: 'xin', meridian: 'SI',
    tissue: '', tissueLayer: null, opens: '', manifests: '', emotion: '', fluid: '', season: '',
    functions: '受盛化物，泌别清浊', note: '小肠为受盛之官，化物出焉。',
    groups: ['Small intestine'], names: [],
  },
  {
    id: 'xinbao', zh: '心包', en: 'Pericardium', kind: '心包', wx: '火', paired: 'sanjiao', meridian: 'PC',
    tissue: '', tissueLayer: null, opens: '', manifests: '', emotion: '', fluid: '', season: '',
    functions: '护心，代心受邪', note: '心包是心的外膜。人体模型里没有单独的心包结构，图中用心脏代替。',
    groups: [], names: [],
  },
  {
    id: 'sanjiao', zh: '三焦', en: 'Triple energizer', kind: '三焦', wx: '火', paired: 'xinbao', meridian: 'TE',
    tissue: '', tissueLayer: null, opens: '', manifests: '', emotion: '', fluid: '', season: '',
    functions: '通行元气，运行水液', note: '上焦如雾，中焦如沤，下焦如渎。三焦是体腔的三个区段，没有单独的器官，图中只亮三焦经。',
    groups: [], names: [],
  },
  {
    id: 'pi', zh: '脾', en: 'Spleen', kind: '脏', wx: '土', paired: 'wei', meridian: 'SP',
    tissue: '肉', tissueLayer: 'muscle', opens: '口', manifests: '唇', emotion: '思', fluid: '涎', season: '长夏',
    functions: '主运化，主升清，主统血', note: '脾胃为仓廪之官，五味出焉。',
    groups: ['Secondary lymphoid organs'], names: ['Spleen'],
  },
  {
    id: 'wei', zh: '胃', en: 'Stomach', kind: '腑', wx: '土', paired: 'pi', meridian: 'ST',
    tissue: '', tissueLayer: null, opens: '', manifests: '', emotion: '', fluid: '', season: '',
    functions: '受纳腐熟水谷，主通降', note: '胃为水谷之海，以降为和。',
    groups: ['Stomach'], names: ['Stomach'],
  },
  {
    id: 'fei', zh: '肺', en: 'Lung', kind: '脏', wx: '金', paired: 'dachang', meridian: 'LU',
    tissue: '皮', tissueLayer: 'skin', opens: '鼻', manifests: '毛', emotion: '悲', fluid: '涕', season: '秋',
    functions: '主气司呼吸，主宣发肃降，通调水道', note: '肺为相傅之官，治节出焉。',
    groups: ['Left lung', 'Right lung'], names: [],
  },
  {
    id: 'dachang', zh: '大肠', en: 'Large intestine', kind: '腑', wx: '金', paired: 'fei', meridian: 'LI',
    tissue: '', tissueLayer: null, opens: '', manifests: '', emotion: '', fluid: '', season: '',
    functions: '传化糟粕', note: '大肠为传道之官，变化出焉。',
    groups: ['Colon', 'Taeniae coli'], names: [],
  },
  {
    id: 'shen', zh: '肾', en: 'Kidney', kind: '脏', wx: '水', paired: 'pangguang', meridian: 'KI',
    tissue: '骨', tissueLayer: 'bone', opens: '耳及二阴', manifests: '发', emotion: '恐', fluid: '唾', season: '冬',
    functions: '主藏精，主水，主纳气', note: '肾为作强之官，伎巧出焉。',
    groups: [], names: ['Kidney.l', 'Kidney.r'],
  },
  {
    id: 'pangguang', zh: '膀胱', en: 'Bladder', kind: '腑', wx: '水', paired: 'shen', meridian: 'BL',
    tissue: '', tissueLayer: null, opens: '', manifests: '', emotion: '', fluid: '', season: '',
    functions: '贮存和排泄尿液', note: '膀胱为州都之官，津液藏焉。',
    groups: [], names: ['Urinary bladder'],
  },
];
export const ZANGFU_BY_ID = new Map(ZANGFU.map((z) => [z.id, z]));

/** 五脏，按木火土金水的顺序 */
export const FIVE_ZANG = ZANGFU.filter((z) => z.kind === '脏');
export const zangOf = (w: Wx) => FIVE_ZANG.find((z) => z.wx === w)!;
/** 每一行在结论文字里的称呼：木说“肝”，火说“心”…… */
export const WX_NAMES: Record<Wx, string> = { 木: '肝', 火: '心', 土: '脾', 金: '肺', 水: '肾' };

/** 一个脏腑是否对应人体模型里的某个结构 */
export function belongsTo(z: ZangfuInfo, name: string, group: string): boolean {
  return z.names.includes(name) || z.groups.includes(group);
}

/** 器官层里不属于任何脏腑、但和脏腑挨着、默认一起显示的结构（按分组） */
export const ORGAN_ALLIES = new Set([
  'Digestive canal', 'Digestive system', 'Pancreas', 'Endocrine glands', 'Urinary system', 'Tracheobronchial tree', 'Bronchi',
]);

/** 五行在环上的方位：左木、上火、右金、下水、土居中。坐标是百分比。 */
export const WX_POS: Record<Wx, [number, number]> = { 木: [12, 50], 火: [50, 10], 土: [50, 50], 金: [88, 50], 水: [50, 90] };

// ---------------------------------------------------------------- 五输穴
const YIN_MERIDIANS = new Set(['LU', 'SP', 'HT', 'KI', 'PC', 'LR']);
/** 任督两脉：不配五行，也没有五输穴 */
const NO_SHU = new Set(MERIDIANS.filter((m) => !m.wx).map((m) => m.code));
const SHU_YIN = ['', '井', '荥', '输', '经', '合'];
const SHU_YANG = ['', '井', '荥', '输', '原', '经', '合'];
const SHU_WX_YIN: Record<string, Wx> = { 井: '木', 荥: '火', 输: '土', 经: '金', 合: '水' };
const SHU_WX_YANG: Record<string, Wx> = { 井: '金', 荥: '水', 输: '木', 经: '火', 合: '土' };

export interface ShuXue { name: string; wx: Wx | null; yuan: boolean }
/**
 * 五输穴（井荥输经合）的五行。阴经从木起（井木荥火输土经金合水），阳经从金起（井金荥水输木经火合土）。
 * 阴经的输穴同时是原穴，阳经第 4 个穴是原穴；原穴不配五行。任督两脉没有五输穴。
 */
export function shuXue(meridian: string, index: number): ShuXue | null {
  // 不先挡掉的话，任督会被当成阳经，第 4 个穴成了“原穴”
  if (NO_SHU.has(meridian)) return null;
  if (!YIN_MERIDIANS.has(meridian)) {
    const n = SHU_YANG[index];
    if (!n) return null;
    return n === '原' ? { name: n, wx: null, yuan: true } : { name: n, wx: SHU_WX_YANG[n], yuan: false };
  }
  const n = SHU_YIN[index];
  if (!n) return null;
  return { name: n, wx: SHU_WX_YIN[n], yuan: n === '输' };
}

/** 穴位的完整称呼：经的俗称加序号，例如“肝经 3” */
export function pointLabel(code: string, index: number): string {
  const m = MERIDIAN.get(code);
  return `${m ? m.en : code} ${index}`;
}

/** 五行旺衰里最旺和最衰的两行，用来给一句话结论 */
export function extremes(state: WxState): { top: Wx; low: Wx } {
  let top: Wx = '木', low: Wx = '木';
  for (const w of WX) {
    if (state[w] > state[top]) top = w;
    if (state[w] < state[low]) low = w;
  }
  return { top, low };
}
