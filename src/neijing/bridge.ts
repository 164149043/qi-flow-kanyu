// 页面状态和 3D 之间的桥：把状态折算成 Viewer 要的快照，以及一组带联动的动作（选一个脏腑，该开的层开；选穴位，镜头飞过去）。
import { AUTO_SKIN, MUSCLE_OPACITY, useNeijing, type Selection, type TourState } from './store';
import { combine, propagate, type WxState, NEUTRAL, WX } from './core/wuxing';
import { MERIDIAN, ZANGFU_BY_ID, LAYER_IDS, type LayerId } from './core/tables';
import { stepSpeed } from './core/tour';
import { groupOf } from './core/find';
import type { Vec3 } from './types';
import { SHICHEN, shichenIndexAt } from './core/shichen';
import { back, inSolo, isPart, rootSelection, soloTargetOf, type SoloTarget, type StructRef } from './core/solo';
import type { SceneState, Viewer, View } from './viewer/Viewer';
import { VIEW_DIR } from './viewer/Viewer';
import type { Structure } from './viewer/Body';

/** Viewer 是个命令式的对象，不放进 React 状态里；界面组件通过它指挥镜头和拾取 */
export const viewerRef: { current: Viewer | null } = { current: null };

// 演示使用独立输入，退出即回到用户原来的滑块值。
const examples = WX.map(w => ({ ...NEUTRAL, [w]: 95 }));
export function wxInputs(s: ReturnType<typeof useNeijing.getState>) {
  return s.demo ? examples[WX.indexOf(s.demo)] : s.manual;
}

let wxKey: WxState | null = null, wxVal: WxState | null = null;
/** 手动和演示输入使用同一套旺衰传导计算 */
export function finalWuxing(manual: WxState): WxState {
  if (manual !== wxKey) { wxKey = manual; wxVal = propagate(combine(manual)); }
  return wxVal!;
}

/** 现在当令的时辰：手动指定的优先，否则按当前时间 */
export function dutyIndex(now: number, override: number | null): number {
  return override ?? shichenIndexAt(new Date(now));
}

let structRef: StructRef | null = null;
/** 选中的那个结构的引用。选中项没变就返回同一个对象，Viewer 才认得出“没变” */
function structureOf(sel: Selection | null): StructRef | null {
  if (sel?.kind !== 'structure') return null;
  if (structRef && structRef.layer === sel.layer && structRef.name === sel.name) return structRef;
  return (structRef = { layer: sel.layer, name: sel.name });
}

export function sceneStateOf(s: ReturnType<typeof useNeijing.getState>): SceneState {
  const sel = s.sel;
  const zf = sel?.kind === 'zangfu' ? sel.id : null;
  const duty = s.lab ? null : SHICHEN[dutyIndex(s.now, s.dutyOverride)].meridian;
  return {
    quality: s.lab ? 'high' : s.quality,
    layers: s.layers,
    skinOpacity: s.skinOpacity,
    extraOrgans: s.extraOrgans,
    showPoints: s.showPoints,
    showLines: s.showLines,
    zangfu: zf,
    meridian: sel?.kind === 'meridian' ? sel.id : null,
    pointId: sel?.kind === 'point' ? sel.id : null,
    structure: structureOf(sel),
    solo: s.solo,
    hoverMeridian: s.hoverMer,
    duty,
    wuxing: finalWuxing(wxInputs(s)),
    wxSource: s.tab === 'wuxing' ? (s.demo ?? s.wxSource) : null,
    effects: s.effects,
    explode: s.explode,
    muscleOpacity: s.muscleOpacity,
    autoRotate: s.autoRotate,
    tour: s.tour,
    group: s.group,
  };
}
/**
 * 程序替用户打开一层，都走这里：皮肤不透明挡着内层的话，把它调淡（只调程序自动调的那种，用户自己拖过的不碰）。
 * 以前三处各自用 setLayerRaw，绕过了“开内层自动调淡皮肤”，皮肤不透明时选脏腑、搜结构都看不到。
 */
function openLayer(id: LayerId) {
  const s = useNeijing.getState();
  s.setLayerRaw(id, true);
  if (id !== 'skin' && s.layers.skin && s.skinOpacity > 0.99 && s.skinAuto) s.setSkinOpacity(AUTO_SKIN, true);
}

/**
 * 选中一样东西：镜头不动，高亮、选中条、详情卡跟上。想看仔细点，详情卡里有“拉近观察”和“单独查看”。
 * 以前选脏腑会把它所主的那一层也打开（肝合筋）再飞过去，结果筋和肋骨挡在脏腑前面。所主的那一层改成在详情卡里按需打开。
 */
function choose(sel: Selection | null, solo?: SoloTarget | null) {
  const s = useNeijing.getState();
  s.setAutoRotate(false);
  // 循行是在选中一条经的基础上走的：换选别的东西，循行就结束；亮着的那一组穴位也收起来
  if (s.tour) s.setTour(null);
  s.setGroup(null);
  s.select(sel, solo);
}

export const actions = {
  /** 选一个脏腑，打开脏腑层。传 null 取消选中 */
  selectZangfu(id: string | null) {
    if (!id) { actions.clear(); return; }
    if (!ZANGFU_BY_ID.has(id)) return;
    // 单独查看里换到别的脏腑：留在单独查看里，换目标（三焦没有实体，换成它就退出来）
    const sel: Selection = { kind: 'zangfu', id };
    choose(sel, useNeijing.getState().solo ? soloTargetOf(sel) : undefined);
    openLayer('organ');
  },
  selectMeridian(code: string | null) {
    // 经和穴位不能单独查看：选它们就退出单独查看
    choose(code ? { kind: 'meridian', id: code } : null, null);
    // 经线要正对着看
    if (code) viewerRef.current?.setView('front');
  },
  selectPoint(id: string | null, fly = false) {
    choose(id ? { kind: 'point', id } : null, null);
    // 穴位只是一个小圆点，不飞到跟前看不见
    if (id && fly) viewerRef.current?.focusPointById(id);
  },
  /** 开始循行这条经：从第一个穴走到最后一个穴，镜头跟着光珠走，卡片换成走到的那一站 */
  startTour(code: string, mode: TourState['mode'] = 'surface', from?: { index: number; side: TourState['side'] }) {
    const s = useNeijing.getState();
    if (!MERIDIAN.has(code)) return;
    // 任督两脉的线在中线上，只有一份；其余的经左右各一条，上次走哪侧还走哪侧。倍速也沿用上次的
    const mid = !!viewerRef.current?.atlas.meridians[code]?.lines.M;
    const side: TourState['side'] = mid ? 'M' : s.tour && s.tour.side !== 'M' ? s.tour.side : 'L';
    s.setAutoRotate(false);
    // 结构都在原位，线才贴在身上
    if (s.explode > 0) s.setExplode(0);
    s.setGroup(null);
    s.select({ kind: 'meridian', id: code }, null);
    s.setTour({ mode, start: from?.index, meridian: code, side: from?.side ?? side, i: from?.index ?? 0, playing: true, speed: s.tour?.speed ?? 1 });
  },
  /** 结束循行。经还是选中的，镜头回到循行之前的位置 */
  stopTour() { const s = useNeijing.getState(); if (s.tour) s.setTour(null); },
  /** 循行里走到的上一站、下一站：走过去，到了停住，等按了播放再接着走 */
  tourStep(dir: 1 | -1) {
    const s = useNeijing.getState();
    if (!s.tour || s.tour.phase) return;
    s.setTour({ ...s.tour, playing: false });
    viewerRef.current?.tourStep(dir);
  },
  /** 循行接着播，或者暂停。走完了之后再播是从头走 */
  tourPlaying(on: boolean) {
    const s = useNeijing.getState();
    if (s.tour) s.setTour({ ...s.tour, playing: on });
  },
  /** 循行换到另一侧的线上，还停在原来那一站 */
  tourSide(side: 'L' | 'R') {
    const s = useNeijing.getState();
    if (s.tour) s.setTour({ ...s.tour, side, playing: false });
  },
  /** 循行的倍速换一档：正走着、正停着的那一段立刻按新的快慢走。wrap 为真是点按钮，到头绕回去 */
  tourSpeed(dir: 1 | -1, wrap = false) {
    const s = useNeijing.getState();
    if (s.tour) s.setTour({ ...s.tour, speed: stepSpeed(s.tour.speed, dir, wrap) });
  },
  /**
   * 选一个结构。平时点到带脏腑归属的结构，按选整个脏腑处理；asPart 为真（从部件清单里点的）才只选这个部件。
   * 单独查看里：主体里的部件选成部件，别的东西换成新的主体，镜头都跟着取景。
   */
  selectStructure(st: Structure | null, asPart = false) {
    const s = useNeijing.getState();
    if (!st) { actions.clear(); return; }
    const sel: Selection = { kind: 'structure', layer: st.layer, name: st.name };
    if (s.solo) {
      const member = inSolo(s.solo, st);
      s.select(sel, member ? s.solo : sel);
      if (!member) openLayer(st.layer);
      return;
    }
    if (st.zangfu && !asPart) { actions.selectZangfu(st.zangfu); return; }
    choose(sel);
  },
  /** 选中一组穴位（q 怎么写见 core/find）：身上同时亮起，卡片列出来。镜头不动，想看全按“拉近观察” */
  selectGroup(q: string | null) {
    if (!q || !groupOf(q)) { actions.clear(); return; }
    choose({ kind: 'group', q }, null);
    useNeijing.getState().setGroup(q);
  },
  /** 长按身上的某一处：找离它最近的几个穴 */
  lookAround(at: Vec3) { actions.selectGroup(`a:${at[0].toFixed(1)},${at[1].toFixed(1)},${at[2].toFixed(1)}`); },
  /** 从一组穴位里点了一个穴：选中它、飞过去看；同组的别的穴照样亮着 */
  pickFromGroup(id: string) {
    const s = useNeijing.getState();
    s.setAutoRotate(false);
    if (s.tour) s.setTour(null);
    s.select({ kind: 'point', id }, null);
    viewerRef.current?.focusPointById(id);
  },
  /** 取消选中。镜头留在原地，“适应画面”或 H 键回周身 */
  clear() {
    const s = useNeijing.getState();
    if (s.tour) { s.setTour(null); return; }
    if (s.solo) { actions.exitSolo(); return; }
    s.setGroup(null);
    s.select(null);
  },
  /** 开始单独查看当前选中的东西。三焦没有实体，进不去。转着的镜头停下来 */
  enterSolo() {
    const s = useNeijing.getState();
    const t = soloTargetOf(s.sel); if (!t) return;
    s.setAutoRotate(false);
    s.select(s.sel, t);
  },
  /** 单独查看里的 Esc、关闭：退一层。选中的是部件就回到主体；选中的就是主体就退出并取消选中，镜头还原 */
  exitSolo() {
    const s = useNeijing.getState();
    const r = back(s.solo, s.sel, false);
    if (!r.exit) { s.select(r.sel, r.solo); return; }
    s.select(null, null);
  },
  /** “返回全身”：选中的是部件就先回到主体；选中的是主体就退出单独查看，保留选中，镜头还原 */
  backToBody() {
    const s = useNeijing.getState();
    if (!s.solo) return;
    if (isPart(s.solo, s.sel)) { s.select(rootSelection(s.solo), s.solo); return; }
    s.select(back(s.solo, s.sel, true).sel, null);
  },
  /** 开关一层。皮肤不透明时打开内层，自动把皮肤调淡；内层全关掉再调回来 */
  setLayer(id: LayerId, on: boolean) {
    const s = useNeijing.getState();
    if (id === 'organ' && !on && s.tour && s.tour.mode !== 'surface') s.setTour(null);
    s.setLayerRaw(id, on);
    const inner = Object.entries(s.layers).filter(([k, v]) => k !== 'skin' && k !== id && v).length + (on ? 1 : 0);
    if (id !== 'skin' && on && s.layers.skin && s.skinOpacity > 0.99 && s.skinAuto) s.setSkinOpacity(AUTO_SKIN, true);
    else if (id !== 'skin' && !on && inner === 0 && s.skinAuto) s.setSkinOpacity(1, true);
  },
  /** 拆解进度，0 到 100 */
  setExplode(v: number) { useNeijing.getState().setExplode(Math.max(0, Math.min(100, Math.round(v)))); },
  /** 视图预设：一键把几层开成预定的样子，并取消选中 */
  setPreset(p: Preset) {
    const s = useNeijing.getState();
    s.setTour(null);
    s.setGroup(null);
    s.select(null, null);
    for (const [id, on] of Object.entries(PRESETS[p])) s.setLayerRaw(id as LayerId, on);
    // 皮肤开着、里面也有开着的层：皮肤别挡着
    const anyInner = LAYER_IDS.some((id) => id !== 'skin' && s.layers[id]);
    if (s.layers.skin && anyInner && s.skinAuto && s.skinOpacity > 0.99) s.setSkinOpacity(AUTO_SKIN, true);
    viewerRef.current?.setView('home');
  },
  /** 重置一切：图层、拆解、标签、镜头、透明度、选中，都回到刚打开时的样子 */
  resetAll() {
    const s = useNeijing.getState();
    s.setTour(null);
    s.setGroup(null);
    s.select(null, null);
    s.resetLayers();
    s.setExplode(0);
    s.setLabels(true);
    s.setAutoRotate(false);
    s.setSkinOpacity(AUTO_SKIN, true);
    s.setMuscleOpacity(MUSCLE_OPACITY);
    s.setShow('points', true);
    s.setShow('lines', true);
    s.setExtraOrgans(false);
    viewerRef.current?.setAutoRotate(false);
    viewerRef.current?.setView('home');
  },
  /** 推近（小于 1）或拉远（大于 1） */
  zoom(factor: number) { viewerRef.current?.zoom(factor); },
  toggleRotate() { const s = useNeijing.getState(); s.setAutoRotate(!s.autoRotate); },
  /** 适应画面：把现在画得出来的东西装进画面 */
  fit() { viewerRef.current?.fit(); },
  /** 拉近观察：把选中的东西装进画面 */
  focusSelection() { viewerRef.current?.focusSelection(); },
  /** 切到正面、背面、左侧、右侧或者周身。镜头转着的时候停下来 */
  view(v: View) {
    useNeijing.getState().setAutoRotate(false);
    viewerRef.current?.setView(v);
  },
  /** 从结构目录、名字标签里选一个结构 */
  pick(st: Structure) {
    const s = useNeijing.getState();
    // 单独查看里换成新的目标
    if (s.solo) { actions.selectStructure(st); return; }
    // 平时点到带脏腑归属的结构，按选整个脏腑处理
    if (st.zangfu) { actions.selectZangfu(st.zangfu); return; }
    actions.selectStructure(st);
  },
  /** 一键全部展开：拆解拉到头，镜头转到正面把整面墙装进画面 */
  explodeAll() {
    const s = useNeijing.getState();
    s.setAutoRotate(false);
    s.setExplode(100);
    viewerRef.current?.fit(true, VIEW_DIR.front.clone());
  },
};

export type Preset = 'all' | 'zangfu' | 'bone';
/**
 * 三个视图预设各把哪几层打开。只管皮肤、肌肉、骨骼、脏腑这四层，筋、血脉、神经由左栏的开关各自管。
 * 综合视图里皮肤是关着的：皮肤半透明、肌肉也半透明，三层叠在一起什么也看不清。
 */
const PRESETS: Record<Preset, Partial<Record<LayerId, boolean>>> = {
  all: { skin: false, muscle: true, bone: true, organ: true },
  zangfu: { skin: false, muscle: false, bone: false, organ: true },
  bone: { skin: false, muscle: false, bone: true, organ: false },
};
export const PRESET_LIST: { id: Preset; zh: string }[] = [{ id: 'all', zh: '综合视图' }, { id: 'zangfu', zh: '脏腑' }, { id: 'bone', zh: '骨骼' }];
/** 现在的图层开关和哪个预设一模一样。哪个都不是（自己动过开关）返回 null */
export function presetOf(layers: Record<LayerId, boolean>): Preset | null {
  for (const [p, want] of Object.entries(PRESETS) as [Preset, Partial<Record<LayerId, boolean>>][]) {
    if ((Object.entries(want) as [LayerId, boolean][]).every(([id, on]) => layers[id] === on)) return p;
  }
  return null;
}
