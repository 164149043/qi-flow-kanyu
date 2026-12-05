// 页面状态。只有一个状态源；每帧都在变的东西（相机、悬停、粒子）不进这里，留在 Viewer 里。
import { create } from 'zustand';
import { NEUTRAL, type Wx, type WxState } from './core/wuxing';
import { LAYERS, type LayerId } from './core/tables';
import type { SoloTarget } from './core/solo';

export type Tab = 'wuxing' | 'shichen' | 'bazi' | 'yinshi' | 'yundong';
export const TABS: { id: Tab; zh: string; soon?: boolean }[] = [
  { id: 'wuxing', zh: '五行' },
  { id: 'shichen', zh: '时辰' },
  { id: 'bazi', zh: '八字', soon: true },
  { id: 'yinshi', zh: '饮食', soon: true },
  { id: 'yundong', zh: '运动', soon: true },
];

export type Selection =
  | { kind: 'zangfu'; id: string }
  | { kind: 'meridian'; id: string }
  | { kind: 'point'; id: string }
  | { kind: 'structure'; layer: LayerId; name: string };

export interface Effects {
  /** 光照贴图；关掉换成普通的灯光，用来对照 */
  matcap: boolean;
  /** 环境光遮蔽的强度：凹陷加暗里大结构的那部分 */
  ao: number;
  /** 屏幕空间曲率的强度：凹陷加暗里细部浮雕的那部分 */
  cavity: number;
  /** 轮廓线的不透明度 */
  outline: number;
}
// 默认不开光照贴图：渲染对照（neijing.html?lab=A 到 F）里，方向光那一组比光照贴图亮得多、结构也清楚，
// 光照贴图是从相机正前方打的平光，在这套管线里又暗又糊。留作选项，在右栏“渲染”里可以切换。
export const DEFAULT_EFFECTS: Effects = { matcap: false, ao: 0.85, cavity: 0.6, outline: 1 };

/** 打开内层时，皮肤自动降到的不透明度 */
export const AUTO_SKIN = 0.26;
/** 肌肉层默认的不透明度：半透明，开着的时候看得见里面的骨骼和脏腑 */
export const MUSCLE_OPACITY = 0.35;

const defaultLayers = () => Object.fromEntries(LAYERS.map((l) => [l.id, l.default])) as Record<LayerId, boolean>;

interface NeijingState {
  tab: Tab;
  setTab: (t: Tab) => void;
  /** 手动滑块给的旺衰 */
  manual: WxState;
  setManual: (w: Wx, v: number) => void;
  resetManual: () => void;
  sel: Selection | null;
  /**
   * 选中一个东西。第二个参数是单独查看的主体：传 null 退出单独查看；
   * 不传表示主体不变（还在不在单独查看里，跟原来一样）。
   */
  select: (s: Selection | null, solo?: SoloTarget | null) => void;
  /** 单独查看的主体：进入时选中的那个脏腑或结构；没进入时是 null */
  solo: SoloTarget | null;
  /** 悬停在经线列表上的经 */
  hoverMer: string | null;
  setHoverMer: (code: string | null) => void;
  layers: Record<LayerId, boolean>;
  setLayerRaw: (id: LayerId, on: boolean) => void;
  /** 图层回到刚打开时的样子 */
  resetLayers: () => void;
  /** 皮肤透明度是不是程序自动调的；用户自己拖过之后就不再自动 */
  skinAuto: boolean;
  skinOpacity: number;
  setSkinOpacity: (a: number, auto?: boolean) => void;
  /** 器官层里不属于脏腑的那些结构（淋巴结、腺体之类）要不要显示 */
  extraOrgans: boolean;
  setExtraOrgans: (on: boolean) => void;
  showPoints: boolean;
  showLines: boolean;
  setShow: (k: 'points' | 'lines', on: boolean) => void;
  effects: Effects;
  setEffects: (e: Partial<Effects>) => void;
  /** 手动指定的当令时辰；跟着当前时间时为 null */
  dutyOverride: number | null;
  setDutyOverride: (i: number | null) => void;
  /** 当前时间戳，每分钟更新一次 */
  now: number;
  setNow: (t: number) => void;
  /** 对照模式：只摆几个器官、不画界面的画面，用来看不同渲染方案的差别 */
  lab: string | null;
  setLab: (v: string | null) => void;
  /** 拆解：0 是完整人体，100 是全部展开排成一面墙 */
  explode: number;
  setExplode: (v: number) => void;
  /** 画面上要不要显示结构的名字标签 */
  labels: boolean;
  setLabels: (on: boolean) => void;
  /** 镜头绕着人身慢慢转 */
  autoRotate: boolean;
  setAutoRotate: (on: boolean) => void;
  /** 肌肉的不透明度，0 到 1 */
  muscleOpacity: number;
  setMuscleOpacity: (a: number) => void;
  /** “关于”抽屉开没开 */
  about: boolean;
  setAbout: (on: boolean) => void;
  /** 窄屏下从侧面拉出来的那一栏：窗口不够宽时，左栏（700 以下）和五行操作台（1120 以下）收起来，按按钮才出来 */
  drawer: 'explorer' | 'ops' | null;
  setDrawer: (d: 'explorer' | 'ops' | null) => void;
}

export const useNeijing = create<NeijingState>()((set) => ({
  tab: 'wuxing',
  setTab: (tab) => set({ tab }),
  manual: { ...NEUTRAL },
  setManual: (w, v) => set((s) => ({ manual: { ...s.manual, [w]: v } })),
  resetManual: () => set({ manual: { ...NEUTRAL } }),
  sel: null,
  // 选中了东西就把抽屉收起来，好看见画面
  select: (sel, solo) => set(solo === undefined ? { sel, drawer: null } : { sel, solo, drawer: null }),
  solo: null,
  hoverMer: null,
  setHoverMer: (hoverMer) => set({ hoverMer }),
  layers: defaultLayers(),
  setLayerRaw: (id, on) => set((s) => ({ layers: { ...s.layers, [id]: on } })),
  resetLayers: () => set({ layers: defaultLayers() }),
  skinAuto: true,
  skinOpacity: AUTO_SKIN,
  setSkinOpacity: (skinOpacity, auto = false) => set({ skinOpacity, skinAuto: auto }),
  extraOrgans: false,
  setExtraOrgans: (extraOrgans) => set({ extraOrgans }),
  showPoints: true,
  showLines: true,
  setShow: (k, on) => set(k === 'points' ? { showPoints: on } : { showLines: on }),
  effects: { ...DEFAULT_EFFECTS },
  setEffects: (e) => set((s) => ({ effects: { ...s.effects, ...e } })),
  dutyOverride: null,
  setDutyOverride: (dutyOverride) => set({ dutyOverride }),
  now: Date.now(),
  setNow: (now) => set({ now }),
  lab: null,
  setLab: (lab) => set({ lab }),
  explode: 0,
  setExplode: (explode) => set({ explode }),
  labels: true,
  setLabels: (labels) => set({ labels }),
  autoRotate: false,
  setAutoRotate: (autoRotate) => set({ autoRotate }),
  muscleOpacity: MUSCLE_OPACITY,
  setMuscleOpacity: (muscleOpacity) => set({ muscleOpacity }),
  about: false,
  setAbout: (about) => set({ about }),
  drawer: null,
  setDrawer: (drawer) => set({ drawer }),
}));

/** 读 URL 里的对照模式，例如 neijing.html?lab=C */
export function labFromUrl(): string | null {
  return new URLSearchParams(location.search).get('lab');
}
