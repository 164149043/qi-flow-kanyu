// 内景的配色：五行色、底色、七层人体里每个结构的颜色。
import zmat from './data/zmat.json';
import type { Wx } from './core/wuxing';
import type { LayerId } from './core/tables';
import { belongsTo, ZANGFU } from './core/tables';

/** 五行色，用的是仓库 DESIGN.md 里那套：为深底调的亮度，和炁流页一致 */
export const WX_COLOR: Record<Wx, string> = { 木: '#6abf4b', 火: '#ff5530', 土: '#c8a060', 金: '#c8d0e0', 水: '#4aa8ff' };

/** 底色。舞台是一圈径向渐变：中心一块青灰，往外收进近黑的蓝灰（照 anatomy-studio 的舞台） */
export const BG = { center: '#243236', edge: '#0c1317' };
export const INK = '#ebeeeb';
export const INK_DIM = '#93a1a3';
export const INK_FAINT = '#5e7276';
export const OUTLINE = '#06090b';
/** 被压暗的结构混向的颜色 */
export const DIM = '#141d21';
export const SKIN_COLOR = '#d9a887';
export const GARMENT_COLOR = '#a9a39b';

/** 把结构名规范化：去掉星号、括号和引号，去掉末尾的侧别和分段后缀（.l .r .o1l 之类），压空格，转小写 */
export function cleanName(n: string): string {
  return n.replace(/\*/g, '').replace(/[()[\]"']/g, '').replace(/\.\d+$/, '').replace(/\.(o|e)?\d*[lrms]$/, '')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}
/** 中文说明表的键：和 anatomy-studio 同一套规范化，保留括号，只去掉末尾的序号、左右后缀和星号 */
export function catalogKey(n: string): string {
  return n.replace(/\.\d+$/, '').replace(/\.[lrjmsg]$/, '').replace(/\*/g, '').trim().toLowerCase();
}

// Z-Anatomy 工程里的材质名。一个结构可能挂几个材质（骨头上覆着软骨，肌肉两端接着腱），
// 取最“具体”的那个：具体类别优先于分组编号，覆在表面的垫底。
const SURFACE = new Set(['Cartilage', 'Tendon', 'Fascia', 'Origin-Ligament', 'Bursa']);
const specificity = (m: string) => (/-\d/.test(m) ? 1 : SURFACE.has(m) ? 0.5 : 2);

/** 颜色底子是 Z-Anatomy 的默认配色；深灰底上太暗的几样（肝、肾、韧带）提亮了一点 */
const MAT_COLOR: Record<string, string> = {
  Bone: '#e7c397', Cartilage: '#c9dcdd', Suture: '#dccfb0', Teeth: '#e2ccc6', 'Teeth-roots': '#d4cdb7',
  Ligament: '#bfd0d2', Tendon: '#e8d2b4', Fascia: '#a9c4cc', Bursa: '#5aa9b8', 'Articular capsule': '#b3a3d6',
  Artery: '#e0605c', Vein: '#7b78e0', 'Pulmonary artery': '#a783e5', 'Pulmonary vein': '#e58597',
  Nerve: '#f2e58a', Brain: '#e7907a', 'Brain-Inner': '#f3cbb1', Cerebellum: '#9f7154', 'White matter': '#bebebe',
  Nucleus: '#bb7036', 'Nucleus (afferent fibers)': '#6f97b4', 'Nucleus (efferent fibers)': '#c04f4c', LCR: '#b1e7df',
  Eye: '#bebebe', Cornea: '#393939', Iris: '#1d0808',
  Organ: '#8a4a3a', Gallbladder: '#6d984e', 'Biliary system': '#56713f', Heart: '#cd3824', 'Lung-base': '#e7a39d',
  Intestine: '#e78c8c', Gland: '#e7895f', Mucosa: '#d17788', 'Mucosa of stomach': '#ff9db5', Peritoneum: '#c9c48a',
  Diaphragm: '#c9856a', Ductus: '#c9b98a', Fat: '#d3ac59', 'Skin-in': '#dd9788',
};
/** 按材质名匹配的：分了组的材质，以及 Z-Anatomy 按屈伸旋转给肌肉上的功能色 */
const MAT_RULE: [RegExp, string][] = [
  [/^Bone-\d/, '#e7c397'], [/^Suture-\d/, '#dccfb0'], [/^Lung-\d/, '#e7a39d'], [/^Bronchi/, '#98dfe7'],
  [/^Lymph-\d/, '#7fae86'], [/^Nerve-\d/, '#f2e58a'], [/^Organ-\d/, '#7d3a3a'], [/^Skin/, '#d9a887'],
  [/^(Origin-|End-)?(Abductor|Adductor|Flexion|Extension|External rotation|Internal rotator|Internal rotation|Levator|Depressor|Biarticular|Masticator|Ingestion|Orbicularis|Superficial)/, '#b25b4b'],
  [/Trapezius/, '#b25b4b'],
];
/** 按结构名匹配的：器官层的脏腑在这里定色，别的层没查到材质时也用它兜底 */
const NAME_RULE: [RegExp, string][] = [
  [/segment of liver|^liver$/i, '#95512c'],
  [/gallbladder|bile duct/i, '#6d984e'],
  [/atrium|ventricle|valve|leaflet|papillary/i, '#cd3824'],
  [/lobe of (left|right) lung/i, '#e7a39d'],
  [/bronch/i, '#98dfe7'], [/trachea/i, '#b9d8de'],
  [/oesophagus|esophagus/i, '#d8a08c'],
  [/stomach/i, '#e7a08a'],
  [/spleen/i, '#7a4a5a'],
  [/pancrea/i, '#e7b07a'],
  [/duodenum|jejunum|ileum/i, '#d8958a'],
  [/colon|appendix|caecum|cecum|rectum|taenia/i, '#e78c8c'],
  [/kidney|renal/i, '#8a4a3a'],
  [/ureter/i, '#c9b98a'], [/urinary bladder/i, '#9a7a5a'], [/urethra/i, '#c9b98a'],
  [/suprarenal|adrenal/i, '#d9a441'],
  [/thymus/i, '#b58a9a'],
  [/lymph|tonsil|\bnodes?\b/i, '#7fae86'],
  [/salivary|parotid|sublingual|submandibular/i, '#d9a07a'],
  [/thyroid/i, '#b56a5a'], [/hypophysis|pineal/i, '#d9b0a0'],
  [/artery|aorta/i, '#e0605c'], [/vein|vena cava/i, '#7b78e0'],
  [/nerve|plexus|gangli|ramus|rami/i, '#f2e58a'],
  [/muscle/i, '#b25b4b'], [/fascia|aponeurosis/i, '#a9c4cc'], [/tendon/i, '#e8d2b4'], [/ligament|retinaculum/i, '#bfd0d2'],
  [/bursa/i, '#5aa9b8'], [/cartilage|meniscus|labrum|disc/i, '#c9dcdd'],
  [/pleura|peritoneum|omentum|meso/i, '#c9c48a'],
  [/tongue|palate|gingiva|pharynx|larynx|epiglottis|nasal/i, '#d5928a'],
  [/prostate|seminal|testis|epididymis|penis|ductus|ejaculatory/i, '#c98f86'],
];
const LAYER_FALLBACK: Record<LayerId, string> = {
  skin: SKIN_COLOR, muscle: '#b25b4b', bone: '#e7c397', ligament: '#bfd0d2', organ: '#b08070', vessel: '#c06060', nerve: '#f2e58a',
};

function ruleColor(rules: [RegExp, string][], s: string): string | null {
  for (const [re, c] of rules) if (re.test(s)) return c;
  return null;
}

/** 一个结构的解剖底色 */
export function structureColor(layer: LayerId, name: string): string {
  if (layer === 'organ') { const c = ruleColor(NAME_RULE, name); if (c) return c; }
  const mats = (zmat as Record<string, string[]>)[cleanName(name)];
  if (mats) {
    for (const m of [...mats].sort((a, b) => specificity(b) - specificity(a))) {
      const c = MAT_COLOR[m] ?? ruleColor(MAT_RULE, m);
      if (c) return c;
    }
  }
  return ruleColor(NAME_RULE, name) ?? LAYER_FALLBACK[layer];
}

/** 器官层的这个结构属于哪个脏腑，不属于返回 null */
export function zangfuOfStructure(name: string, group: string) {
  return ZANGFU.find((z) => belongsTo(z, name, group)) ?? null;
}
