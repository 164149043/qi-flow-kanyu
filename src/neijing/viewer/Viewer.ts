// 3D 核心：相机、轨道控制、七层人体、经线、穴位、拾取、按需渲染、单独查看。
// 不依赖 React。外面用 apply() 把页面状态推进来，用 setView、focusPoint、focusSelection 指挥镜头。
// 移植自 Acu361 的 viewer/viewer.ts，渲染部分换成了 Studio 的工作台管线。
import * as THREE from 'three-next';
import { OrbitControls } from 'three-next/examples/jsm/controls/OrbitControls.js';
import type { Atlas, Point, Vec3 } from '../types';
import { MERIDIANS, ZANGFU_BY_ID, type LayerId } from '../core/tables';
import { excess, type WxState, type Wx, WX, NEUTRAL } from '../core/wuxing';
import { SKIN_COLOR, WX_COLOR } from '../palette';
import { DETAIL_INSET, fitBoxDistance, inSolo, isPart, isRef, shownZangfu, soloKey, viewArea, type Insets, type SoloTarget, type StructRef, type ViewArea } from '../core/solo';
import { explodeOffset, packWall, type ExplodePiece, type Wall } from '../core/explode';
import { INNER, pointAt, routeOf, stepOf, tourPlan, type InnerAnchor, type TourPlan, type TourRoute } from '../core/tour';
import { groupOf, nearPoints } from '../core/find';
import { loadImage } from '../assets';
import type { Effects, TourState } from '../store';
import { PointCloud } from './PointCloud';
import { MeridianLines, type LineState } from './MeridianLines';
import { Body, type Structure } from './Body';
import { Studio } from './Studio';
import { TourLine } from './TourLine';
import { QualityControl, renderScale, type Quality } from '../core/quality';
import { Surface } from './Surface';
import { makeOrb } from './Orb';

export const BODY_CENTER = new THREE.Vector3(0, 865, 0);
export const BODY_HEIGHT = 1709.5;
export type View = 'front' | 'back' | 'left' | 'right' | 'home';
export const VIEW_DIR: Record<View, THREE.Vector3> = {
  front: new THREE.Vector3(0, 0, 1),
  back: new THREE.Vector3(0, 0, -1),
  left: new THREE.Vector3(1, 0, 0), // 人体的左侧朝向 +x
  right: new THREE.Vector3(-1, 0, 0),
  home: new THREE.Vector3(0.30, 0.06, 1).normalize(),
};
/** 镜头离目标的最近距离：平时看全身，单独查看时凑到脏腑跟前 */
const HOME_MIN_DISTANCE = 90, SOLO_MIN_DISTANCE = 40;
const UP = new THREE.Vector3(0, 1, 0);
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** 页面推给 3D 的状态快照 */
export interface SceneState {
  quality: Quality;
  layers: Record<LayerId, boolean>;
  skinOpacity: number;
  extraOrgans: boolean;
  showPoints: boolean;
  showLines: boolean;
  /** 选中的脏腑、经、穴位 */
  zangfu: string | null;
  meridian: string | null;
  pointId: string | null;
  /** 选中的单个结构（不是整个脏腑） */
  structure: StructRef | null;
  /** 单独查看的主体；没进入时是 null */
  solo: SoloTarget | null;
  /** 悬停的经 */
  hoverMeridian: string | null;
  /** 当令的经（按当前时辰）。没有选中任何东西时，它和它所属的脏腑默认亮着 */
  duty: string | null;
  /** 最终的五行旺衰 */
  wuxing: WxState;
  wxSource: Wx | null;
  effects: Effects;
  /** 拆解进度，0 到 100 */
  explode: number;
  /** 肌肉的不透明度，0 到 1 */
  muscleOpacity: number;
  /** 镜头要不要绕着目标慢慢转 */
  autoRotate: boolean;
  /** 经络循行；没在循行时是 null */
  tour: TourState | null;
  /** 身上亮着的一组穴位（按病名找的处方、按主治找的穴、点中处附近的穴）；记号怎么写见 core/find。没有时是 null */
  group: string | null;
}

/**
 * 循行的运行时状态。每帧都在变，不进页面状态；页面那一份只管循行哪条经、走哪一侧、是不是在播。
 * cur 是已经走到的那一站，到了才换；从这一站走向下一站的那一路上它不变。
 */
interface TourRun {
  state: TourState;
  plan: TourPlan;
  /** 已经走到的那一站：穴位序号 */
  cur: number;
  /** 到过的站 */
  passed: Set<number>;
  /** 现在在第几条线路上、在这条线路上的位置（弧长，毫米） */
  leg: number;
  s: number;
  /** 前几条是体表上的线路，排在后面的是内行支（没有站，光珠直接走过去） */
  surface: number;
  /** 正在走的一段：起点、终点、何时开始、走多久 */
  from: number; to: number; t0: number; dur: number;
  pausedAt?: number; manual?: boolean; tail?: boolean;
  moving: boolean;
  /** 换线路的时候镜头先飞过去，到位了再往前走 */
  waitCam: boolean;
  holdUntil: number;
  /** 全部走完了 */
  done: boolean;
  /** 镜头跟不跟着光珠走（用户拖动过镜头就不跟了） */
  follow: boolean;
  /** 镜头离光珠多远 */
  dist: number;
  /** 上一帧的时间 */
  last: number;
}
/** 循行时镜头离光珠多远（毫米） */
const TOUR_DISTANCE = 640;
/** 循行走到一站停多久（毫秒，一倍速下）。倍速再按比例缩短 */
const TOUR_HOLD = 2000;

const merByCode = new Map(MERIDIANS.map((m) => [m.code, m]));
/** 整个人身连同手脚的范围（世界坐标）。什么结构都没画出来的时候拿它取景 */
const WHOLE_BODY = new THREE.Box3(new THREE.Vector3(-270, -24, -150), new THREE.Vector3(270, 1712, 150));
/** “周身”视角装进画面的范围：人身，脚下多留一截给底座 */
const HOME_BOX = new THREE.Box3(new THREE.Vector3(-270, -70, -150), new THREE.Vector3(270, 1716, 150));
const pieceOf = (s: Structure): ExplodePiece => ({ id: s.index, layer: s.layer, center: [s.center.x, s.center.y, s.center.z], size: [s.size.x, s.size.y, s.size.z] });

export class Viewer {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly studio: Studio;
  readonly body: Body;
  readonly points: PointCloud;
  readonly lines: MeridianLines;
  // 结构和叠加层各放在一个场景里：three 只对场景应用替换材质（画法线和编号时要用），普通分组不行
  readonly structRoot = new THREE.Scene();
  readonly overlayRoot = new THREE.Scene();
  private depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  private pickRT = new THREE.WebGLRenderTarget(1, 1);
  private pickScene = new THREE.Scene();
  private shadowPlane: THREE.Object3D | null = null;
  private needs = true;
  private raf = 0;
  private tween: { t0: number; dur: number; p0: THREE.Vector3; p1: THREE.Vector3; q0: THREE.Vector3; q1: THREE.Vector3 } | null = null;
  readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  private liftOn = false;
  private baseColors: THREE.Color[];
  private last: SceneState;
  private hoverPoint = -1;
  private lastLw = 0;
  private homeFraming = false;
  private shownWx: WxState = { ...NEUTRAL };
  private wxTransition?: { start: number; from: WxState };
  private matcap: THREE.Texture | null = null;
  width = 1; height = 1; dpr = 1;
  /**
   * 画面内容横着挪了多少 CSS 像素（负是往左）。选中之后右边浮出详情卡，画面跟着往左挪半张卡的宽度，人身不被它压着。
   * 改的是镜头的胶片偏移，机器本身不动，转起来还是绕着原来的中心。对照模式里清零
   */
  lensShift = 0;
  private lensTo = 0;
  private lensTween: { t0: number; dur: number; from: number } | null = null;
  /** 详情卡开没开：开着的时候取景要让出它占的那一条 */
  private detailOn = false;
  /** 详情卡贴在哪一边：宽屏在右边，画面横着让出半张卡；窄屏贴在底下，取景时下面多让一截，画面不挪 */
  private detailSide: 'right' | 'inline' = 'right';
  /** 画面四周被顶栏、拆解条挡住多少像素（CSS 像素）。详情浮层不算在里面，取景时按需要再加 */
  private insets: Insets = {};
  /** 画面里没被面板挡住的那一块（CSS 像素），现在生效的那一份：单独查看时算上了详情浮层 */
  private area: ViewArea = { cx: 0, cy: 0, halfW: 1, halfH: 1 };
  /** 单独查看：进入前的视角和当时的主体 */
  private soloHome: { key: string; pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  /** 进入单独查看之后用户动没动过镜头。没动过的话，窗口大小一变就重新取景 */
  private soloMoved = false;
  /** 要取景、但目标所在的层还没加载完的那个目标 */
  private pendingSoloFit: SoloTarget | null = null;
  /** 拆解的排墙结果。有新的一层加载完就作废，下次用的时候重排 */
  private wall: Wall | null = null;
  /** 鼠标悬停的结构，提亮一点。不进页面状态：每帧都可能变 */
  private hoverStruct: Structure | null = null;
  /** 亮着的那一组穴位是哪些（穴位编号，分左右）。记号没变就用上一次算的 */
  private groupSet(q: string | null): Set<string> | null {
    if (!q) return null;
    if (this.groupIdSet?.q === q) return this.groupIdSet.ids;
    const g = groupOf(q);
    if (!g) return null;
    const ids = new Set<string>();
    if (g.around) for (const { point } of nearPoints(this.atlas.points, g.around)) ids.add(point.id);
    else for (const p of this.atlas.points) if (g.codes.includes(p.code)) ids.add(p.id);
    this.groupIdSet = { q, ids };
    return ids;
  }
  /** 循行：没在循行时是 null */
  private tour: TourRun | null = null;
  /** 循行的线（每条线路一层）和光珠 */
  private tourLines: TourLine[] = [];
  private orb: THREE.Group | null = null;
  private pulseStart = -Infinity;
  onStation?: (x: number, y: number, label: string) => void;
  /** 光珠此刻被不被身体挡着 */
  private surface?: Surface;
  onPhase = (_phase: number) => {};
  private orbSolid = true;
  /** 开始循行时镜头在哪，结束了飞回去 */
  private tourHome: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  /** 循行时镜头相对光珠的方向 */
  private tourDir = new THREE.Vector3(0, 0.25, 1);
  /** 停站时排下的定时器：停够了叫醒一帧 */
  private tourTimer = 0;
  /** 亮着的那一组穴位换成哪一份了（穴位编号，分左右）。记号没变就不重算 */
  private groupIdSet: { q: string; ids: Set<string> } | null = null;
  /** 选中一条经时画着的内行支（虚线，左右各几条）。循行的时候不单独画：它在循行的线路里 */
  private innerLines: TourLine[] = [];
  private innerKey = '';
  /** 这一会儿鼠标是不是按在画布上。轨道控制在滚轮和拖动时发的是同一个“开始”，靠它分清楚 */
  private pointerHeld = false;
  private onPointerUp = () => { this.pointerHeld = false; };
  /** 每条线路显示用的点（皮肤显示时，遮挡件下面的点用挪到遮挡件表面上的那个） */
  private tourDisp: Vec3[][] = [];
  private _raw = new THREE.Vector3();
  private _n = new THREE.Vector3();
  private _want = new THREE.Vector3();
  private aim = new THREE.Vector3();
  /** 算遮挡让路时投角点用的临时向量（四维的：要留着投影后的 w 好除） */
  private _v4 = new THREE.Vector4();
  private _v3 = new THREE.Vector3();
  /** 每画完一帧调一次。画面上的名字标签靠它跟着镜头走 */
  onProgress?: (progress: number) => void;
  onFrame: () => void = () => {};
  /** 让路的名单变了调一次。左下角“可见结构”的数目靠它跟着改 */
  onOcclude: () => void = () => {};
  /** 各层的加载进度，界面上的进度条用 */
  onLayer: (id: LayerId, f: number, state: 'idle' | 'loading' | 'ready' | 'error') => void = () => {};
  /** 循行走到了一站（穴位序号）。界面跟着换卡片 */
  onTourArrive: (index: number) => void = () => {};
  /** 循行全部走完 */
  onTourEnd: () => void = () => {};
  /** 循行里用户拖了镜头：停下来，不再跟着走 */
  onTourPause: () => void = () => {};

  constructor(readonly canvas: HTMLCanvasElement, readonly atlas: Atlas, initial: SceneState) {
    this.last = initial;
    const r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping;
    r.setPixelRatio(1);
    this.renderer = r;
    this.studio = new Studio(r);
    this.camera = new THREE.PerspectiveCamera(24, 1, 20, 30000);
    const c = new OrbitControls(this.camera, canvas);
    c.enableDamping = true; c.dampingFactor = 0.09;
    c.rotateSpeed = 0.62; c.zoomSpeed = 1.1; c.panSpeed = 0.9;
    c.screenSpacePanning = true; c.zoomToCursor = true;
    c.minDistance = 90; c.maxDistance = 14000;
    c.minPolarAngle = 0.02; c.maxPolarAngle = Math.PI - 0.02;
    c.autoRotateSpeed = 0.65;
    c.target.copy(BODY_CENTER);
    c.addEventListener('change', () => this.requestRender());
    c.addEventListener('start', () => { this.homeFraming = false; this.tween = null; this.soloMoved = true; this.tourInterrupt(); });
    // 捕获阶段先于轨道控制自己的监听：它一动就报“用户动了镜头”，那时要已经知道鼠标按着没有
    canvas.addEventListener('pointerdown', () => { this.pointerHeld = true; }, { capture: true });
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel',this.onPointerUp);
    this.controls = c;

    this.body = new Body(atlas.body, this.studio);
    this.body.onChange = () => { this.updateLift(); this.requestRender(); };
    this.body.onProgress = (id, f, state) => {
      this.onLayer(id, f, state);
      if (state !== 'ready') return;
      if (id === 'skin' && this.tour && !this.surface) {
        const { state, cur } = this.tour;
        this.dropTour(); this.beginTour(state,cur);
      }
      // 新到的结构要按当前的选中状态和旺衰上色；墙上有它的一格，排墙要重来
      this.syncColors(this.last); this.wall = null;
      // 脏腑层到了，选中着的经的内行支这才连得到脏腑上
      this.innerKey = ''; this.syncInner(this.last);
      if (this.last.explode > 0) this.applyExplode(this.last.explode, !!this.last.solo);
      this.requestRender();
      // 单独查看的目标所在的层到了：补上取景
      if (this.soloHome && this.pendingSoloFit && this.last.solo) {
        this.pendingSoloFit = null; this.frameSolo(this.last.solo, this.partOf(this.last), false); return;
      }

    };
    this.structRoot.add(this.body.structGroup);
    this.overlayRoot.add(this.body.overlayGroup);
    this.shadowPlane = this.body.overlayGroup.getObjectByName('contact-shadow') ?? null;

    const n = atlas.points.length;
    const col = new Float32Array(n * 3);
    this.baseColors = atlas.points.map((p, i) => {
      const m = MERIDIANS.find((x) => x.code === p.meridian)!;
      const c = new THREE.Color(m.color); col.set([c.r, c.g, c.b], i * 3);
      return c;
    });
    this.points = new PointCloud(new Float32Array(n * 3), col, { worldMm: 5.2, minPx: 6.5, maxPx: 15, lift: 3 });
    this.overlayRoot.add(this.points.mesh);
    this.pickScene.add(this.points.pickMesh);
    this.lines = new MeridianLines(atlas);
    this.overlayRoot.add(this.lines.group);

    this.apply(initial, true);
    this.reducedMotion.addEventListener?.('change', this.onMotionChange);
  }

  private onMotionChange = () => this.requestRender();

  /** 光照贴图是异步加载的，到了再换上 */
  private loadingMatcap = false;
  private disposed = false;
  private async loadMatcap() {
    if (this.loadingMatcap || this.matcap || this.disposed) return;
    this.loadingMatcap = true;
    try {
      const img = await loadImage('matcap/basic_bright.png');
      if (this.disposed) return;
      const tex = new THREE.Texture(img); tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
      tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
      this.matcap = tex;
      if (this.last.effects.matcap) {
        this.studio.setMatcap(tex);
        this.requestRender();
      }
    } catch (e) { console.error(e); }
    finally { this.loadingMatcap = false; }
  }

  // ---------------------------------------------------------------- 状态
  get state() { return this.last; }
  /** 现在是不是在单独查看 */
  get solo() { return this.soloHome !== null; }

  /** 画面四周被挡住多少（窗口大小变了的时候会变） */
  setInsets(insets: Insets) { this.insets = insets; this.area = this.areaFor(); }
  /** 宽屏右侧悬浮，窄屏直接使用分区后的画布尺寸。 */
  setDetailSide(side: 'right' | 'inline') {
    if (side === this.detailSide) return;
    this.detailSide = side;
    this.area = this.areaFor();
    this.lensTo = this.lensShift = this.lensGoal();
    this.lensTween = null;
    this.applyLens();
    this.requestRender();
  }
  /** 详情卡开着、贴在右边的时候，画面该往左挪多少像素；其余时候是 0 */
  private lensGoal() { return this.detailOn && this.detailSide === 'right' ? -DETAIL_INSET / 2 : 0; }
  /** 没被挡住的那一块。详情卡开着的时候把它占的那一条也让出来 */
  private areaFor(): ViewArea {
    const right = (this.insets.right ?? 0) + (this.detailOn && this.detailSide === 'right' ? DETAIL_INSET : 0);
    if (this.detailOn && this.detailSide === 'inline') return viewArea(this.width, this.height, { top: this.tour ? 0 : 46 });
    return viewArea(this.width, this.height, { ...this.insets, right });
  }
  /** 详情卡出进来、收回去：取景的区域变了，画面横着挪过去。机器不动 */
  private setDetail(on: boolean, animate: boolean) {
    this.detailOn = on;
    this.area = this.areaFor();
    this.lensTo = this.lensGoal();
    if (!animate || this.reducedMotion.matches || this.lensShift === this.lensTo) {
      this.lensTween = null; this.lensShift = this.lensTo; this.applyLens(); return;
    }
    this.lensTween = { t0: performance.now(), dur: 420, from: this.lensShift };
    this.requestRender();
  }

  apply(next: SceneState, force = false) {
    const a = this.last, b = next;
    // 抽屉、标签和搜索框的变化不影响场景，避免唤醒静止画布。
    if (!force && (Object.keys(b) as (keyof SceneState)[]).every(k => a[k] === b[k])) return;
    let colors = force;
    if (colors || a.layers !== b.layers || a.extraOrgans !== b.extraOrgans) {
      for (const id of Object.keys(b.layers) as LayerId[]) if (a.layers[id] !== b.layers[id] || force) this.body.want(id, b.layers[id]);
      this.body.extraOrgans = b.extraOrgans;
      this.body.applyVisibility();
    }
    if (colors || a.skinOpacity !== b.skinOpacity) this.body.setSkinOpacity(b.skinOpacity);
    if (colors || a.muscleOpacity !== b.muscleOpacity) this.body.setMuscleOpacity(b.muscleOpacity);
    // 详情卡出进来、收回去（选中了东西就有）。要排在单独查看的取景前面：取景得知道右边让出了多少
    const detail = !!(b.solo || b.zangfu || b.meridian || b.pointId || b.structure || b.group);
    if (detail !== this.detailOn) this.setDetail(detail, true);
    // 单独查看的进入、退出、换目标、换部件。第一次推进状态时不飞镜头
    const soloChanged = colors || a.solo !== b.solo || a.structure !== b.structure;
    if (soloChanged) this.applySolo(b, a.solo, !force);
    // 拆解：进度变了，或者进出了单独查看（单独查看时结构都回到原位）
    if (soloChanged || a.explode !== b.explode) this.applyExplode(b.explode, !!b.solo);
    // 循行：开始、结束、暂停、继续、换边
    if (a.tour !== b.tour) this.applyTour(b.tour);
    if (force || a.wuxing !== b.wuxing || a.tour !== b.tour) {
      if (force || this.reducedMotion.matches || b.tour || !b.wxSource) {
        this.wxTransition = undefined;
        this.shownWx = b.wuxing;
      } else {
        this.wxTransition = { start: performance.now(), from: { ...this.shownWx } };
      }
    }
    if (colors || a.wxSource !== b.wxSource || a.zangfu !== b.zangfu || a.meridian !== b.meridian || a.hoverMeridian !== b.hoverMeridian || a.duty !== b.duty
      || a.solo !== b.solo || a.structure !== b.structure || a.explode !== b.explode || a.tour !== b.tour || a.group !== b.group
      || a.pointId !== b.pointId || a.wuxing !== b.wuxing || a.showPoints !== b.showPoints || a.showLines !== b.showLines) {
      this.syncColors(b); colors = true;
    }
    if (force || a.effects !== b.effects) {
      if (b.effects.matcap) void this.loadMatcap();
      this.studio.setMatcap(b.effects.matcap ? this.matcap : null);
      this.studio.setEffects(b.effects, 16);
    }
    if (force || a.autoRotate !== b.autoRotate) this.setAutoRotate(b.autoRotate);
    this.syncInner(b);
    this.last = b;
    if (a.quality !== b.quality) {
      clearTimeout(this.restoreTimer);
      this.control.reset();
      this.updateBuffers();
    }
    this.requestRender();
  }

  /**
   * 拆解：按进度把结构挪离原位，前半段散开、后半段排上墙。
   * 单独查看时结构都回到原位，进度留着，退出来接着用。底座在拆解过三成之后收起来。
   */
  private applyExplode(percent: number, solo: boolean) {
    const k = solo || percent <= 0 ? 0 : percent / 100;
    if (k <= 0) { this.body.place(null); this.body.setStage(!solo); return; }
    this.wall ??= packWall(this.body.structures.map(pieceOf));
    const slots = this.wall.slots;
    this.body.place((s) => { const p = pieceOf(s); return explodeOffset(p, slots.get(p.id), k); });
    this.body.setStage(percent < 35);
  }

  /**
   * 单独查看的进入、退出、换目标。prev 是上一次的主体。
   * 过滤器里存的是目标和部件，不是算好的名单：目标所在的层后加载完，新到的结构自动按它算。
   */
  private applySolo(b: SceneState, prev: SoloTarget | null, animate: boolean) {
    const t = b.solo;
    const part = this.partOf(b);
    // 看整个脏腑时不画它的分段（分段和整块范围重合）；选中的是某个分段时只留它。
    // 主体自己就是一个结构时（平时点了某个部件再进来），哪怕它是分段，也照画。
    this.body.setFilter(t ? (s) => (part ? isRef(part, s) : inSolo(t, s) && (!s.part || (t.kind === 'structure' && isRef(t, s)))) : null);
    this.body.setShown(!t && b.structure ? b.structure : null);
    if (t) {
      if (!this.soloHome) {
        // 进入：记下视角。镜头还在飞的话记终点，不是半路的位置
        this.soloHome = {
          key: soloKey(t),
          pos: this.tween ? this.tween.p1.clone() : this.camera.position.clone(),
          target: this.tween ? this.tween.q1.clone() : this.controls.target.clone(),
        };
        this.soloMoved = false;
        this.controls.minDistance = SOLO_MIN_DISTANCE;
      }
      this.frameSolo(t, part, animate);
      return;
    }
    // 退出
    const home = this.soloHome;
    if (!home) return;
    this.soloHome = null; this.pendingSoloFit = null;
    this.controls.minDistance = HOME_MIN_DISTANCE;
    // 进入以来没换过主体：飞回进入前的视角。换过主体：进去之前的那个视角已经对不上了，回周身
    if (home.key === soloKey(prev)) { this.flyTo(home.target, home.pos, animate); return; }
    this.setView('home', animate);
  }

  /** 单独查看里当前选中的部件；选中的是主体本身时为 null */
  private partOf(s: SceneState): StructRef | null {
    return s.solo && s.structure && isPart(s.solo, { kind: 'structure', layer: s.structure.layer, name: s.structure.name }) ? s.structure : null;
  }

  /** 单独查看的主体在模型里的全部成员 */
  soloMembers(t: SoloTarget): Structure[] {
    if (t.kind === 'structure') return this.body.structuresOf(t);
    const key = shownZangfu(t.id);
    return this.body.byLayer.organ.filter((s) => s.zangfu === key);
  }

  /** 单独查看时给当前目标取景：主体的全部成员，或者选中的那个部件 */
  private frameSolo(t: SoloTarget, part: StructRef | null, animate = true, from?: THREE.Vector3) {
    const list = part ? this.body.structuresOf(part) : this.soloMembers(t);
    if (!list.length) {
      // 目标所在的层还没加载完：记着，加载完再取景。已经加载完了却找不到，就没什么可取的
      const layer = part?.layer ?? (t.kind === 'structure' ? t.layer : 'organ');
      this.pendingSoloFit = this.body.state(layer) !== 'ready' ? t : null;
      return;
    }
    this.pendingSoloFit = null;
    this.body.structGroup.updateMatrixWorld(true);
    const box = new THREE.Box3();
    for (const s of list) box.expandByObject(s.mesh);
    this.frameBox(box, animate, from);
  }

  /**
   * 把一个包围盒装进画面里没被挡住的那一块。方向沿用当前视线，或者用给定的 from；scale 小于 1 是再留些边。
   * area 是按哪一块没被挡住的区域算，默认是现在生效的那一块
   */
  frameBox(box: THREE.Box3, animate = true, from?: THREE.Vector3, scale = 1, area = this.area) {
    const cam = this.camera;
    const cur = from ?? cam.position.clone().sub(this.controls.target).normalize();
    if (cur.lengthSq() < 1e-8) cur.copy(VIEW_DIR.home);
    // 焦距（像素）从投影矩阵里取
    const f = (this.height / 2) * cam.projectionMatrix.elements[5];
    const c = box.getCenter(new THREE.Vector3());
    const h = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const d = fitBoxDistance({ c: c.toArray(), h: h.toArray() }, cur.toArray(), UP.toArray(), f, area.halfW * scale, area.halfH * scale,
      this.controls.minDistance * 1.05, this.controls.maxDistance * 0.9);
    // 目标点顺着画面的上下左右各挪一点，盒子中心才落在可用区域的正中（右边有详情浮层，下面有拆解条）。
    // 距离 d 处挪一个单位，画面上挪 f/d 个像素。画面自己已经横着挪了 lensTo 像素，这里补的是差的那一点
    cam.updateMatrixWorld();
    const target = c.clone();
    target.addScaledVector(new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), ((this.width / 2 + this.lensTo - area.cx) / f) * d);
    target.addScaledVector(new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1), ((area.cy - this.height / 2) / f) * d);
    this.flyTo(target, target.clone().addScaledVector(cur, d), animate);
  }

  /** 把现在画得出来的东西装进画面（适应画面）。from 给了就从那个方向看，否则沿用当前的视线 */
  fit(animate = true, from?: THREE.Vector3) {
    this.body.structGroup.updateMatrixWorld(true);
    const box = this.body.visibleBox(new THREE.Box3());
    this.frameBox(box.isEmpty() ? WHOLE_BODY : box, animate, from, 0.92);
  }

  /** 推近（factor 小于 1）或拉远（大于 1） */
  zoom(factor: number) {
    this.homeFraming = false;
    this.tween = null;
    this.camera.position.sub(this.controls.target).multiplyScalar(factor)
      .clampLength(this.controls.minDistance * 1.05, this.controls.maxDistance).add(this.controls.target);
    this.controls.update();
    this.requestRender();
  }

  /**
   * 镜头绕着目标慢慢转。系统设了“减少动态效果”时，飞镜头直接落到终点，可转动不省：
   * 这是用户按下按钮点名要的，省了的话按钮亮着画面不动
   */
  setAutoRotate(on: boolean) {
    this.controls.autoRotate = on;
    this.requestRender();
  }

  /**
   * “拉近观察”：把选中的东西装进画面。脏腑按它全部成员的包围盒，结构按它自己，经按它一路的穴位，穴位飞到它跟前。
   * 单独查看里本来就装满了，所以再凑近一些，不然点了没反应。
   */
  focusSelection() {
    const s = this.last;
    if (s.pointId) { this.focusPointById(s.pointId); return; }
    // 亮着的一组穴位：全装进画面
    if (s.group) {
      const ids = this.groupSet(s.group), box = new THREE.Box3();
      if (ids) for (const p of this.atlas.points) if (ids.has(p.id)) box.expandByPoint(new THREE.Vector3(...p.pos));
      if (!box.isEmpty()) this.frameBox(box, true, undefined, 0.92);
      return;
    }
    let list: Structure[] = [];
    if (s.solo) {
      const part = this.partOf(s);
      list = part ? this.body.structuresOf(part) : this.soloMembers(s.solo);
    } else if (s.zangfu) list = this.soloMembers({ kind: 'zangfu', id: s.zangfu });
    else if (s.structure) list = this.body.structuresOf(s.structure);
    if (list.length) {
      this.body.structGroup.updateMatrixWorld(true);
      const box = new THREE.Box3();
      for (const st of list) box.expandByObject(st.mesh);
      // 单独查看里本来就装满了，所以再凑近一些，不然点了没反应
      this.frameBox(box, true, undefined, s.solo ? 0.68 : 0.82);
      return;
    }
    if (s.meridian) {
      const box = new THREE.Box3();
      for (const p of this.atlas.points) if (p.meridian === s.meridian) box.expandByPoint(new THREE.Vector3(...p.pos));
      if (!box.isEmpty()) this.frameBox(box, true, undefined, 0.92);
    }
  }

  /** 鼠标悬停的结构：提亮一点。不进页面状态，每帧都可能变 */
  setHoverStructure(st: Structure | null) {
    if (st === this.hoverStruct) return;
    this.hoverStruct = st;
    this.syncColors(this.last);
    this.requestRender();
  }

  /**
   * 穴位现在画不画得出来：关了穴位开关，或者单独查看、拆解的时候。
   * 画不出来就不去拾取：全身视图下胸腹部穴位很密，不关掉的话点脏腑十有八九被穴位截走
   */
  get pointsHidden() { return !this.last.showPoints || !!this.last.solo || this.last.explode > 2; }

  /** 把选中、悬停、旺衰翻译成每个结构、每条经、每个穴位的颜色 */
  private syncColors(s: SceneState) {
    // 单独查看时，主体才是“选中的脏腑”：里面选了部件，其余成员也在它的上下文里
    const zfId = s.solo?.kind === 'zangfu' ? s.solo.id : s.zangfu;
    const zf = zfId ? ZANGFU_BY_ID.get(zfId) ?? null : null;
    const targets = zf ? (zf.id === 'xinbao' ? ['xin'] : [zf.id]) : [];
    const wx = this.shownWx;
    const source = !s.meridian && !s.pointId && !s.structure && !s.group && !s.hoverMeridian &&
      !s.solo && !s.tour && !zf && s.explode <= 2 ? s.wxSource : null;
    const wxColor = new THREE.Color();
    const organFocus = !!zf;
    const solo = !!s.solo;
    const part = this.partOf(s);
    // 平时选中的一个结构（不是整个脏腑）
    const picked = !s.solo && s.structure ? s.structure : null;
    // 当令的经所属的脏腑。心包没有实体，用心脏代替。亮着一组穴位的时候，当令的先不亮，免得混进去
    const dutyMer = !source && !zf && s.duty && !s.group ? merByCode.get(s.duty) : undefined;
    const dutyZf = dutyMer ? (dutyMer.zangfu === 'xinbao' ? 'xin' : dutyMer.zangfu) : null;
    const dutyWx = dutyMer?.wx ?? null;
    // 选中一条经：它属、络的脏腑（相表里的那一对）亮起来，和内行支的虚线对着看。
    // 心包没有实体，算在心脏头上；三焦没有实体，不算
    const selMer = !zf && s.meridian ? merByCode.get(s.meridian) : undefined;
    const relOf = (id: string) => (id === 'xinbao' ? 'xin' : id === 'sanjiao' ? '' : id);
    const merRel = selMer?.zangfu ? new Set([relOf(selMer.zangfu), relOf(ZANGFU_BY_ID.get(selMer.zangfu)?.paired ?? '')].filter(Boolean)) : null;
    for (const st of this.body.structures) {
      st.show.copy(st.color);
      let dim = 0, glowK = 0;
      if (part && isRef(part, st)) {
        // 单独查看里选中的部件：染上它所属脏腑的五行色
        const z = st.zangfu ? ZANGFU_BY_ID.get(st.zangfu) : undefined;
        st.glow.set(z ? WX_COLOR[z.wx] : '#f4f0e8'); glowK = 0.28;
      } else if (solo) {
        // 单独查看：目标不压暗，五行色只染一点点，看得到它本来的颜色（染重了肝会变成土黄）
        if (organFocus && st.zangfu && targets.includes(st.zangfu) && zf) { wxColor.set(WX_COLOR[zf.wx]); st.glow.copy(wxColor); glowK = 0.14; }
      } else if (picked) {
        // 平时选中的一个结构：它高亮，其余压暗
        if (isRef(picked, st)) { st.glow.set('#f4f0e8'); glowK = 0.6; } else dim = st.layer === 'organ' ? 0.62 : 0.5;
      } else if (organFocus) {
        if (st.zangfu && targets.includes(st.zangfu) && zf) {
          wxColor.set(WX_COLOR[zf.wx]); st.glow.copy(wxColor); glowK = 1;
        } else if (zf && st.layer === zf.tissueLayer) {
          // 这一脏所主的那一层整体染上它的五行色
          wxColor.set(WX_COLOR[zf.wx]); st.show.lerp(wxColor, 0.55); st.glow.copy(wxColor); glowK = 0.25;
        } else dim = st.layer === 'organ' ? 0.62 : 0.45;
      } else if (merRel && st.zangfu && merRel.has(st.zangfu)) {
        wxColor.set(selMer?.wx ? WX_COLOR[selMer.wx] : '#f4f0e8'); st.glow.copy(wxColor); glowK = 0.55;
      } else if (dutyZf && dutyWx && st.zangfu === dutyZf) {
        wxColor.set(WX_COLOR[dutyWx]); st.glow.copy(wxColor); glowK = 0.45;
      }
      if (st.zangfu && !s.tour && !s.solo && !picked && !zf && !s.meridian && !s.pointId && !s.group) {
        const z = ZANGFU_BY_ID.get(st.zangfu);
        if (z) {
          // 旺衰的轻重跟着偏离的程度走：刚过门槛看不出什么，拉到头才到最亮、最暗
          const x = excess(wx[z.wx]);
          if (source) {
            const strength = Math.abs(wx[z.wx]-50)/50;
            const primary = source === z.wx;
            st.show.lerp(wxColor.set(WX_COLOR[z.wx]),primary ? 0.33 : strength*0.55);
            if (primary) { st.glow.copy(wxColor); glowK = 0.24 + 0.58 * Math.max(0, (wx[z.wx] - 50) / 50); }
            else dim = 0.34 * (1-strength);
          }
          if (x > 0) {
            if (wx[z.wx] > 50) { wxColor.set(WX_COLOR[z.wx]); st.glow.copy(wxColor); glowK = Math.max(glowK, 0.6 * x); }
            else if (!solo) dim = Math.max(dim, 0.42 * x);
          }
        }
      }
      // 悬停的结构提亮一点。本来就在高亮的（选中、当令、偏旺）不动
      if (st === this.hoverStruct && glowK < 0.3) { st.glow.set('#f4f0e8'); glowK = 0.26; }
      st.dim = dim; st.glowK = glowK;
      const u = st.mat.uniforms;
      (u.uColor.value as THREE.Color).copy(st.show);
      (u.uGlow.value as THREE.Color).copy(st.glow);
      u.uGlowK.value = glowK; u.uDim.value = dim;
    }
    // 肺主皮：选中肺时皮肤也染一染
    const skinTint = zf?.tissueLayer === 'skin' ? new THREE.Color(SKIN_COLOR).lerp(new THREE.Color(WX_COLOR[zf.wx]), 0.4) : new THREE.Color(SKIN_COLOR);
    this.studio.skinMat.uniforms.uColor.value.copy(skinTint);

    // 经线。单独查看、拆解的时候不画
    const bare = solo || s.explode > 2;
    const dim = this.lines.dimmedColor;
    for (const m of MERIDIANS) {
      let ls: LineState = s.showLines ? 1 : 0;
      let emphasis: THREE.Color | null = null;
      if (s.meridian) { ls = m.code === s.meridian ? 2 : 0.5; if (ls === 2 && m.wx) emphasis = new THREE.Color(WX_COLOR[m.wx]); }
      else if (s.hoverMeridian) ls = m.code === s.hoverMeridian ? 2 : 0.5;
      else if (zf) {
        ls = m.zangfu === zf.id ? 2 : 0.5;
        if (ls === 2 && zf.wx) emphasis = new THREE.Color(WX_COLOR[zf.wx]);
      } else if (source) {
        const active = m.wx === source;
        ls = active ? 2 : 0.5;
        if (active) emphasis = new THREE.Color(WX_COLOR[source]).multiplyScalar(0.65 + wx[source]/120);
      } else if (s.duty && !s.group) ls = m.code === s.duty ? 2 : 0.5;
      if (bare || !s.showLines) ls = 0;
      // 循行线自己画明暗两段，避免两套路径重影。
      if (this.tour) ls = 0;
      this.lines.setState(m.code, ls, dim, emphasis);
    }

    // 穴位
    const P = this.points, pts = this.atlas.points;
    const C = P.colors, S = P.sizes, F = P.flags;
    const zangOfMer = new Map(MERIDIANS.map((m) => [m.code, m.zangfu]));
    const tour = this.tour;
    // 亮着的那一组穴位：按病名找的处方、按主治找的穴，或者点中处附近的穴。组里的放大一点，其余的压暗
    const grp = this.groupSet(s.group);
    for (let i = 0; i < pts.length; i++) {
      const m = pts[i].meridian;
      const inGroup = grp !== null && grp.has(pts[i].id);
      const linked = source && merByCode.get(m)?.wx === source;
      const focused = source ? linked : s.meridian === m || (!s.meridian && !!zf && zangOfMer.get(m) === zf.id) || (!s.meridian && !zf && !grp && s.duty === m) || inGroup;
      const dimmed = (source || s.meridian || s.hoverMeridian || zf || s.duty || grp !== null) && !focused;
      const sel = s.pointId === pts[i].id;
      const c = linked && source ? wxColor.set(WX_COLOR[source]) : this.baseColors[i];
      if (dimmed && !sel) { C[i * 3] = c.r + (dim.r - c.r) * 0.72; C[i * 3 + 1] = c.g + (dim.g - c.g) * 0.72; C[i * 3 + 2] = c.b + (dim.b - c.b) * 0.72; }
      else { C[i * 3] = c.r; C[i * 3 + 1] = c.g; C[i * 3 + 2] = c.b; }
      // 穴位。单独查看、拆解的时候不画
      S[i] = !s.showPoints || bare ? 0 : sel ? 1 : i === this.hoverPoint ? 1.4 : inGroup ? 1.25 : focused ? 1.2 : dimmed ? 0.62 : 1;
      F[i] = sel ? 1 : 0;
      // 循行：只留这条经这一侧的穴。走到的那一站带上选中的环，到过的亮着，没到的先暗着
      if (tour) {
        const mine = tour.leg < tour.surface && !bare && m === tour.state.meridian && pts[i].side === tour.state.side;
        if (!mine) S[i] = 0;
        else if (pts[i].index === tour.cur) { S[i] = 1; F[i] = 1; }
        else {
          const passed = tour.passed.has(pts[i].index);
          S[i] = passed ? 1.2 : 0.6;
          if (!passed) { C[i * 3] = c.r * 0.55; C[i * 3 + 1] = c.g * 0.55; C[i * 3 + 2] = c.b * 0.55; }
        }
      }
    }
    P.commit();
  }

  /** 鼠标悬停在哪个穴位上（-1 是没有） */
  setHoverPoint(i: number) {
    if (i === this.hoverPoint) return;
    const old = this.hoverPoint; this.hoverPoint = i;
    this.syncColors(this.last);
    if (old >= 0 || i >= 0) this.requestRender();
  }
  get hoverPointIndex() { return this.hoverPoint; }

  // ---------------------------------------------------------------- 循行
  /** 循行的站序里走到了百分之几（界面上的进度条用） */
  get tourProgress(): number {
    const T = this.tour;
    if (!T) return 0;
    const n = T.plan.order.length;
    if (T.done) return 1;
    if (T.leg >= T.surface) return (T.leg - T.surface) / (T.plan.routes.length - T.surface);
    return n > 1 ? Math.max(0,T.plan.order.indexOf(T.cur)) / (n - 1) : 0;
  }

  get pathProgress() {
    const t = this.tour;
    if (!t || t.done) return t ? 1 : 0;
    const routes = t.plan.routes;
    const total = routes.reduce((sum,r) => sum+r.total,0);
    let distance = t.s;
    for (let i=0; i<t.leg; i++) distance += routes[i].total;
    return total ? distance/total : 0;
  }

  /** 拖动进度条时定位到所在段。恢复播放只补走这一段剩余的路。 */
  seekTour(fraction: number) {
    const t = this.tour;
    if (!t || t.state.playing) return;
    const routes = t.plan.routes;
    let s = THREE.MathUtils.clamp(fraction,0,1) * routes.reduce((sum,r) => sum+r.total,0);
    let leg = 0;
    while (leg+1 < routes.length && s > routes[leg].total) s -= routes[leg++].total;
    const r = routes[leg];
    const passed = routes.slice(0,leg).flatMap(x => x.stops).concat(r.stops.filter(x => x.s <= s));
    const next = r.stops.find(x => x.s > s);
    t.passed = new Set(passed.map(x => x.index));
    t.cur = passed.at(-1)?.index ?? -1;
    t.leg = leg; t.from = t.s = Math.min(s,r.total); t.to = next?.s ?? r.total;
    t.dur = this.tourDur(t,t.from,t.to);
    t.pausedAt = t.t0 = performance.now(); t.holdUntil = t.t0;
    t.manual = t.waitCam = false;
    t.done = fraction >= 1;
    t.moving = !t.done && t.s < t.to;
    t.tail = t.moving && !next;
    this.tween = null;
    this.drawTour(t);
    t.follow = !t.state.fixed;
    if (t.follow) this.tourLook(t,false);
    this.onTourArrive(t.cur);
    this.onPhase(Math.max(0,leg-t.surface+1));
    this.syncColors(this.last);
    this.requestRender();
  }

  private applyTour(next: TourState | null) {
    const T = this.tour;
    if (!next) { if (T) this.endTour(); return; }
    // 新开一段、换边、走完了再播：都重新搭
    if (!T || T.state.meridian !== next.meridian || T.state.mode !== next.mode) { this.dropTour(); this.beginTour(next,next.start); return; }
    if (T.state.side !== next.side) { const cur = T.cur; this.dropTour(); this.beginTour(next, cur); return; }
    if (next.playing && T.done) { this.dropTour(); this.beginTour(next,next.start); return; }
    // 停下之后接着播：镜头回到光珠上
    if (!next.playing && T.state.playing) {
      T.pausedAt = performance.now();
      T.manual = false;
      if (this.tween) T.follow = false;
      this.tween = null;
    }
    if (next.playing && !T.state.playing) {
      const elapsed = T.pausedAt === undefined ? 0 : performance.now() - T.pausedAt;
      T.t0 += elapsed; T.holdUntil += elapsed;
      T.pausedAt = undefined; T.manual = false;
      if (!T.follow && !next.fixed && next.fixed === T.state.fixed) {
        this.tourLook(T, true);
        // 拖动后先回到暂停点，再从剩余路段继续，避免镜头飞回时错过穴位。
        if (this.tween && T.moving) {
          T.from = T.s;
          T.dur = this.tourDur(T, T.from, T.to);
          T.waitCam = true;
        } else if (this.tween) T.holdUntil += this.tween.dur;
      }
      T.follow = !next.fixed;
    }
    if (next.speed !== T.state.speed) this.tourRespeed(T, next.speed);
    if (next.fixed !== T.state.fixed) {
      this.tween = null;
      T.follow = !next.fixed;
      if (T.follow) this.tourLook(T,true);
    }
    T.state = next;
    this.armTour();
  }

  /**
   * 停在站上的时候画面是不画的（按需渲染），得有人记得“停够了没有”：
   * 排一个定时器，到点叫醒一帧。走动着、或者没在播的时候不用排。
   */
  private armTour() {
    if (this.tourTimer) { clearTimeout(this.tourTimer); this.tourTimer = 0; }
    const T = this.tour;
    if (!T || !T.state.playing || T.done || T.moving) return;
    this.tourTimer = window.setTimeout(() => { this.tourTimer = 0; this.requestRender(); }, Math.max(0, T.holdUntil - performance.now()) + 16);
  }

  /** 开始循行。keep 给了就站在那一站上（换边的时候用），不然从第一站开始 */
  private beginTour(t: TourState, keep?: number) {
    const mer = this.atlas.meridians[t.meridian];
    const base = tourPlan(t.meridian, mer?.lines[t.side] ?? [], (i) => this.atlas.byId.get(`${t.meridian}${i}_${t.side}`)?.pos ?? null);
    if (!base || !base.routes.length) return;
    const surface = t.mode === 'inner' ? 0 : base.routes.length;
    // 只有主动选择完整循行或内行示意才连接脏腑。
    const inner = (t.mode === 'full' || t.mode === 'inner') && t.side !== 'M' && this.last.layers.organ ? this.innerRoutes(t.meridian, t.side) : [];
    if (!surface && !inner.length) { queueMicrotask(() => this.onTourEnd()); return; }
    const plan: TourPlan = { routes: [...base.routes.slice(0, surface), ...inner], order: surface ? base.order : [] };
    if (this.body.skinMesh && this.body.garment) this.surface ??= new Surface(this.body.skinMesh, this.body.garment);
    const color = new THREE.Color(merByCode.get(t.meridian)?.color ?? '#ffffff');
    const W = Math.round(this.width * this.dpr), H = Math.round(this.height * this.dpr);
    this.tourDisp = [];
    this.tourLines = plan.routes.map((r, ri) => {
      // 遮挡件下面的采样点，皮肤显示时用挪到遮挡件表面上的那个位置。内行支在身体里，没有这一说
      let moved: (Vec3 | null)[] = ri < surface ? r.src.map((s) => {
        if (!s) return null;
        const row = this.atlas.lift.lines[t.meridian]?.[t.side]?.[s[0]]?.find((x) => x[0] === s[1]);
        return row ? [row[1], row[2], row[3]] : null;
      }) : [];
      if (ri < surface && this.surface) {
        const prepared = this.surface.prepare(t.meridian + ':' + t.side + ':' + ri, r, moved);
        plan.routes[ri] = r = prepared.route;
        moved = prepared.display;
      }
      this.tourDisp.push(r.pts.map((p, k) => moved[k] ?? p));
      const l = new TourLine(r.pts, moved, color, ri >= surface, r.cum);
      l.setResolution(W, H, this.dpr);
      l.setLifted(this.liftOn);
      this.overlayRoot.add(l.line);
      return l;
    });
    this.pulseStart = -Infinity;
    this.orbSolid = true; this.orb = makeOrb(color);
    this.overlayRoot.add(this.orb);
    // 镜头：记下现在在哪儿，循行结束了飞回来。换边、走完了重播也会到这里来，那两次不记，不然记下的是半路上的镜头
    this.tourHome ??= this.tween ? { pos: this.tween.p1.clone(), target: this.tween.q1.clone() } : { pos: this.camera.position.clone(), target: this.controls.target.clone() };
    const T: TourRun = { state: t, plan, surface, cur: -1, passed: new Set(), leg: 0, s: 0, from: 0, to: 0, t0: 0, dur: 0, moving: false, waitCam: false, holdUntil: Infinity, done: false, follow: true, dist: TOUR_DISTANCE, last: performance.now() };
    this.tour = T;
    this.alignStops();
    this.area = this.areaFor();
    if (!surface) {
      T.to = plan.routes[0].total; T.moving = T.waitCam = true; T.dur = this.tourDur(T,0,T.to);
    } else this.tourStand(T, keep !== undefined && plan.order.includes(keep) ? keep : plan.order[0]);
    this.drawTour(T);
    this.syncColors(this.last);
    if (!t.fixed) this.tourLook(T, true);
    if (surface && this.tween && !t.fixed) {
      this.pulseStart = this.tween.t0 + this.tween.dur;
      T.holdUntil = Math.max(T.holdUntil,this.pulseStart + 500/t.speed);
    }
    // 回调放到微任务里：界面会据此改页面状态，那会把状态再推进来一次，不能在搭到一半的时候进来
    queueMicrotask(() => { if (this.tour === T) { this.onTourArrive(T.cur); this.onPhase(surface ? 0 : 1); } });
    this.armTour();
    this.requestRender();
  }

  /** 结束循行：线和光珠收走，镜头飞回开始循行之前的位置 */
  private endTour() {
    const home = this.tourHome;
    this.dropTour();
    this.tourHome = null;
    this.area = this.areaFor();
    this.syncColors(this.last);
    if (home) this.flyTo(home.target, home.pos, true); else this.setView('home');
    this.requestRender();
  }

  private dropTour() {
    if (this.tourTimer) { clearTimeout(this.tourTimer); this.tourTimer = 0; }
    for (const l of this.tourLines) { this.overlayRoot.remove(l.line); l.dispose(); }
    this.tourLines = [];
    this.tourDisp = [];
    if (this.orb) { this.overlayRoot.remove(this.orb);
      for (const o of this.orb.children) {
        if (o instanceof THREE.Mesh) { o.geometry.dispose(); o.material.dispose(); }
        if (o instanceof THREE.Sprite) { o.material.map?.dispose(); o.material.dispose(); }
      }
      this.orb = null; }
    this.tour = null;
    this.onStation?.(0,0,'');
    this.alignStops();
  }

  /** 让光珠直接站到某一站上，不走过去 */
  private tourStand(T: TourRun, index: number) {
    const leg = T.plan.routes.findIndex((r) => r.stops.some((s) => s.index === index));
    if (leg < 0) return;
    const stop = T.plan.routes[leg].stops.find((s) => s.index === index)!;
    this.pulseStart = performance.now();
    T.leg = leg; T.s = stop.s; T.cur = index; T.moving = false; T.waitCam = false;
    T.holdUntil = performance.now() + TOUR_HOLD / T.state.speed;
    T.passed = new Set(T.plan.order.slice(0, T.plan.order.indexOf(index) + 1));
  }

  /** 循行里走到上一站、下一站。走过去，到了停住（停着还是接着播由页面状态定） */
  tourStep(dir: 1 | -1) {
    const T = this.tour;
    if (!T) return;
    const target = stepOf(T.plan.order, T.cur, dir);
    if (target < 0) return;
    const leg = T.plan.routes.findIndex((r) => r.stops.some((s) => s.index === target));
    if (leg < 0) return;
    const route = T.plan.routes[leg];
    const k = route.stops.findIndex((s) => s.index === target);
    const jumped = leg !== T.leg;
    // 同一条线路上从现在的位置走过去；换了线路，从这一站的前一站（前面没有就是线路的起点）走过去
    T.from = jumped ? (k > 0 ? route.stops[k - 1].s : 0) : T.s;
    T.leg = leg;
    if (jumped) T.s = T.from;
    T.to = route.stops[k].s;
    T.dur = this.tourDur(T, T.from, T.to);
    T.moving = true; T.waitCam = jumped; T.t0 = performance.now();
    T.done = false; T.follow = true; T.manual = true; T.tail = false; T.pausedAt = undefined; this.onPhase(0);
    this.armTour();
    if (jumped) { this.drawTour(T); if (!T.state.fixed) this.tourLook(T, true); }
    this.requestRender();
  }

  /** 短段保留起停时间，长段以平稳的速度走完。 */
  private tourDur(T: TourRun, from: number, to: number): number {
    const mm = Math.abs(to-from);
    return Math.max(140, Math.min(4800, 360 + 1000*mm/275) / T.state.speed);
  }

  /** 倍速换了：正停着的站剩下的时间、正走着的这一段剩下的路，都按新的快慢接着走，不从头来 */
  private tourRespeed(T: TourRun, speed: number) {
    const k = T.state.speed / speed, now = T.pausedAt ?? performance.now();
    T.holdUntil = now + (T.holdUntil - now) * k;
    T.dur *= k;
    T.t0 = now - (now - T.t0) * k;
  }

  /** 到站了：记下这是哪一站，停一会儿 */
  private tourArrive(T: TourRun, now: number) {
    const route = T.plan.routes[T.leg];
    // 内行支走到头了：它没有站，不停，接着看后面还有没有线路
    if (!route.stops.length || T.tail) {
      T.tail = false; T.manual = false;
      if (T.state.playing) this.tourAdvance(T, now);
      return;
    }
    T.manual = false;
    if (!T.state.playing) T.pausedAt = now;
    let stop = route.stops[0];
    for (const s of route.stops) if (Math.abs(s.s - T.s) < Math.abs(stop.s - T.s)) stop = s;
    T.cur = stop.index;
    this.pulseStart = now;
    T.holdUntil = now + TOUR_HOLD / T.state.speed;
    T.passed = new Set(T.plan.order.slice(0, T.plan.order.indexOf(stop.index) + 1));
    this.syncColors(this.last);
    this.armTour();
    this.onTourArrive(stop.index);
  }

  /** 这一站停够了：去下一站。返回真 = 动起来了 */
  private tourAdvance(T: TourRun, now: number): boolean {
    this.armTour();
    const route = T.plan.routes[T.leg];
    const k = route.stops.findIndex((s) => s.index === T.cur);
    // 这条线路上后面还有站
    if (k >= 0 && k + 1 < route.stops.length) {
      T.from = T.s; T.to = route.stops[k + 1].s; T.dur = this.tourDur(T, T.from, T.to);
      T.moving = true; T.waitCam = false; T.t0 = now;
      return true;
    }
    // 已访问过的终点不会再作为停靠站，但仍需走完回程。
    if (route.stops.length && T.s < route.total - 0.001) {
      T.from = T.s; T.to = route.total; T.tail = true;
      T.dur = this.tourDur(T,T.from,T.to); T.moving = true; T.t0 = now;
      return true;
    }
    // 这条线路走完了，换下一条：光珠落到那条线路的起点上，镜头飞过去，到位了再起步
    if (T.leg + 1 < T.plan.routes.length) {
      T.leg++;
      if (T.leg >= T.surface) { this.onPhase(T.leg - T.surface + 1); this.syncColors(this.last); }
      const next = T.plan.routes[T.leg];
      // 内行支没有站，一口气走到头
      T.from = 0; T.s = 0; T.to = next.stops[0]?.s ?? next.total; T.dur = this.tourDur(T, 0, T.to);
      T.moving = true; T.waitCam = true;
      this.drawTour(T);
      if (!T.state.fixed) this.tourLook(T, true);
      return true;
    }
    // 全走完了
    T.done = true;
    this.onTourEnd();
    return false;
  }

  /** 每帧：光珠往前走、镜头跟着。返回真 = 还在动，下一帧接着画 */
  private updateTour(now: number): boolean {
    const T = this.tour;
    if (!T) return false;
    let more = false;
    if (!T.state.playing && !T.manual) { this.drawTour(T); return false; }
    if (T.moving) {
      if (T.waitCam && !this.tween) { T.waitCam = false; T.t0 = now; }
      if (!T.waitCam) {
        const k = Math.min(1, (now - T.t0) / T.dur);
        T.s = T.from + (T.to - T.from) * ease(k);
        if (k >= 1) { T.moving = false; this.tourArrive(T, now); }
        more = true;
      }
    } else if (T.state.playing && !T.done && now >= T.holdUntil) {
      more = this.tourAdvance(T, now) || more;
    }
    this.drawTour(T);
    // 跟随模式由标签的 CSS 动画提示到站。固定镜头仍用有深度测试的光晕，避免隔着身体显示。
    const elapsed = now - this.pulseStart;
    if (T.state.fixed && this.orb && !this.reducedMotion.matches && elapsed >= 0 && elapsed < 800 && !T.moving) {
      const pulse = Math.sin(Math.PI * elapsed / 800);
      this.orb.children[0].scale.setScalar(42 + 22*pulse);
      more = true;
    }
    if (!T.state.fixed && T.follow && !this.tween) more = this.tourFollow(T, now) || more;
    T.last = now;
    return more;
  }

  /** 线亮到哪儿、光珠在哪儿 */
  private drawTour(T: TourRun) {
    T.plan.routes.forEach((r,i) => {
      const line = this.tourLines[i];
      if (!line) return;
      line.line.visible = T.leg < T.surface ? i < T.surface : i === T.leg;
      const direction = i === T.leg && T.moving && !T.waitCam && !this.reducedMotion.matches
        ? Math.sign(T.to - T.from) : 0;
      line.setProgress(i < T.leg ? 1 : i > T.leg ? 0 : r.total > 0 ? T.s / r.total : 1, true, direction);
    });
    if (this.orb) {
      // 皮肤显示着的时候，遮挡件下面的那一截画在遮挡件表面上，光珠也跟着挪上去
      const route = T.plan.routes[T.leg];
      const pts = this.body.skinShown ? this.tourDisp[T.leg] : route.pts;
      this.orb.position.fromArray(pointAt({ ...route, pts }, T.s));
      this.orb.children[0].scale.setScalar(42);
      // 走到内行支上，光珠在脏腑里头：不再被挡，隔着身体也看得见
      const solid = T.leg < T.surface;
      if (solid !== this.orbSolid) {
        this.orbSolid = solid;
        this.orb.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) { m.depthTest = solid;
          if (o instanceof THREE.Mesh) { m.transparent = !solid; m.depthWrite = solid; }
          m.needsUpdate = true; } });
      }
    }
  }

  /**
   * 循行的镜头该从哪一边看线上的这一点：体表上的照皮肤的法线；内行支上的点在身体里，没有朝向可说，
   * 从这条内行支入体那一面的正对面看（前或后，整条线一个方向，不然半路得绕身体一圈），隔着半透明的身体看得见光珠和虚线。
   */
  private tourLookDir(T: TourRun, p: Vec3): THREE.Vector3 {
    if (T.leg < T.surface) return this.tourNormal(this._raw.set(p[0], p[1], p[2]));
    const entry = T.plan.routes[T.leg].pts[0];
    return this._n.set(0, 0.2, entry[2] < -20 ? -1 : 1).normalize();
  }

  /**
   * 循行的镜头该从哪一边看身上的一点：皮肤的法线。拿不到（皮肤没画出来）就按部位估一个。
   * 躯干正中别从正侧面看，那里被胳膊和另一条腿挡着；会阴一带挨着的是腿根的皮，法线指向侧面，
   * 这儿直接定成从偏下往上看：会阴从前方正对着（从后面看被臀部挡住），长强从后面（它在尾骨尖下）。
   */
  private tourNormal(p: THREE.Vector3): THREE.Vector3 {
    if (Math.abs(p.x) < 60 && p.y > 650 && p.y < 800) {
      return this._n.set(Math.sign(p.x) * 0.12, -0.3, p.z < -80 ? -0.95 : 0.95).normalize();
    }
    const n = this.body.normalAt(p) ?? this.roughNormal(p, this._n);
    if (Math.abs(p.x) < 130 && p.y < 1000) n.x *= 0.25;
    // 上臂、前臂：内侧的穴挨着躯干，皮肤的法线指向身体里侧，顺着它看镜头就落到了躯干另一边，被身体挡住。
    // 这一段一律从外侧的前方或者后方看：前还是后照法线来，侧向的分量改成朝手臂所在的这一边
    const ax = Math.abs(p.x);
    if (ax > 120 && ax < 340 && p.y > 830 && p.y < 1520) {
      n.x = Math.sign(p.x) * 0.35;
      n.z = Math.sign(n.z || 1) * Math.max(0.75, Math.abs(n.z));
    }
    return n.normalize();
  }

  /**
   * 镜头跟着光珠走。返回真 = 还在走，或者还没贴上去。
   * 方向顺着这一处皮肤的朝向，再混一点现在的方向和一点从上往下，经线绕到身体另一侧时镜头也慢慢转过去。
   */
  private tourFollow(T: TourRun, now: number): boolean {
    const orb = this.orb;
    if (!orb) return false;
    const dt = Math.max(0.001, Math.min(0.05, (now - T.last) / 1000));
    const cam = this.camera, target = this.controls.target;
    // 镜头跟得紧不紧跟着倍速走：快了要追得上光珠，慢了跟得柔一些
    const quick = Math.min(4, T.state.speed);
    // 滚过轮的话，离光珠多远按滚过之后的算
    T.dist = THREE.MathUtils.clamp(cam.position.distanceTo(target), 180, 3600);
    const pixel = 2 * T.dist / (cam.projectionMatrix.elements[5] * this.height);
    const route = T.plan.routes[T.leg];
    // 朝当前段的前方取景，预看不越过下一站。限制滞后，窄屏和近距离也能看见光珠。
    const budget = T.dist * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * Math.min(1, cam.aspect) * 0.34;
    const aim = this.aim.copy(orb.position);
    if (T.moving && !T.waitCam && !this.reducedMotion.matches) {
      const k = THREE.MathUtils.clamp((now - T.t0 + 110 / quick) / T.dur, 0, 1);
      const ahead = T.from + (T.to - T.from) * ease(k);
      const pts = this.body.skinShown ? this.tourDisp[T.leg] : route.pts;
      aim.fromArray(pointAt({ ...route, pts }, ahead)).sub(orb.position)
        .clampLength(0, budget).add(orb.position);
    }
    // 到站后只追到一个 CSS 像素内，避免惯性更新为亚像素变化反复重画。
    target.lerp(aim, 1 - Math.exp(-dt * (T.moving ? 8 : 14) * quick));
    if (!T.moving && target.distanceToSquared(orb.position) <= pixel * pixel) target.copy(orb.position);
    target.sub(orb.position).clampLength(0, budget).add(orb.position);
    if (this.surface && this.body.skinShown && T.leg < T.surface) {
      const planned = this.surface.direction(route,T.s,
        p => this.tourNormal(this._raw.fromArray(p)));
      const safe = this.surface.view(orb.position,planned,T.dist);
      // 视线允许时限制角速度。转弯时跟随速度与播放倍速同步。
      const angle = this.tourDir.angleTo(safe);
      const limit = dt * 3.5 * quick;
      if (angle > limit && !this.reducedMotion.matches) {
        const turn = new THREE.Quaternion().setFromUnitVectors(this.tourDir,safe);
        const gradual = this.tourDir.clone().applyQuaternion(new THREE.Quaternion().slerp(turn,limit/angle));
        if (!this.surface.blocked(orb.position,gradual,T.dist)) this.tourDir.copy(gradual);
        else this.tourDir.copy(safe);
      } else this.tourDir.copy(safe);
      this.surface.fitTarget(orb.position, target, this.tourDir, T.dist);
    } else {
      this._want.copy(this.tourLookDir(T, pointAt(route, T.s)));
      this.tourDir.lerp(this._want,1 - Math.exp(-dt * 4 * quick)).normalize();
    }
    cam.position.copy(target).addScaledVector(this.tourDir, T.dist);
    return T.moving || target.distanceToSquared(orb.position) > pixel * pixel;
  }

  /** 把镜头挪到光珠跟前，顺着的方向和跟随时用的是同一个 */
  private tourLook(T: TourRun, animate: boolean) {
    const orb = this.orb;
    if (!orb) return;
    const r = pointAt(T.plan.routes[T.leg], T.s);
    const cur = this.camera.position.clone().sub(this.controls.target);
    this.tourDir.copy(this.tourLookDir(T, r)).multiplyScalar(0.7);
    if (cur.lengthSq() > 1) this.tourDir.addScaledVector(cur.normalize(), 0.35);
    this.tourDir.y = Math.max(-0.1, this.tourDir.y + 0.16);
    this.tourDir.normalize();
    if (this.surface && this.body.skinShown && T.leg < T.surface)
      this.tourDir.copy(this.surface.view(orb.position,
        this.surface.direction(T.plan.routes[T.leg],T.s,
          p => this.tourNormal(this._raw.fromArray(p))),T.dist));
    this.flyTo(orb.position.clone(), orb.position.clone().addScaledVector(this.tourDir, T.dist), animate);
  }

  /** 皮肤没画出来的时候拿不到皮肤的法线：按这一点在身上的部位，估一个看得见它的方向 */
  private roughNormal(p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const side = Math.sign(p.x) || 1;
    // 上肢：从外侧看
    if (Math.abs(p.x) > 165 && p.y > 850 && p.y < 1500) out.set(side, 0.15, 0.35);
    else out.set(side * 0.35, 0.2, p.z < -35 ? -1 : 1);
    return out.normalize();
  }

  /** 轨道控制报“用户动了镜头”。拖动：循行停下，镜头不再跟着光珠；滚轮只改远近，不用管 */
  private tourInterrupt() {
    const T = this.tour;
    if (!T || !this.pointerHeld) return;
    if (T.state.fixed) return;
    T.follow = false;
    T.manual = false;
    this.onTourPause();
  }

  // ---------------------------------------------------------------- 内行支
  /**
   * 一条经的内行支排成线路。穴位取这一侧的（中线上的穴只有一份），脏腑取它在器官层里全部成员的中心；
   * 有一个点取不到（比如脏腑层还没加载完），这一条就不画。
   */
  private innerRoutes(code: string, side: 'L' | 'R'): TourRoute[] {
    const out: TourRoute[] = [];
    for (const { path } of INNER[code] ?? []) {
      const at: THREE.Vector3[] = [];
      for (const a of path) {
        const p = this.innerAnchor(a, side);
        if (!p) { at.length = 0; break; }
        at.push(p);
      }
      if (at.length < 2) continue;
      out.push(routeOf(new THREE.CatmullRomCurve3(at, false, 'centripetal').getPoints(at.length * 16).map((v) => v.toArray() as Vec3)));
    }
    return out;
  }

  /** 内行支上的一个锚点在哪儿 */
  private innerAnchor(a: InnerAnchor, side: 'L' | 'R'): THREE.Vector3 | null {
    if ('pt' in a) {
      const p = this.atlas.byId.get(`${a.pt}_${side}`) ?? this.atlas.byId.get(`${a.pt}_M`);
      return p ? new THREE.Vector3(...p.pos) : null;
    }
    // 心包没有实体，用心脏；三焦没有实体，数据里不拿它当锚点
    const key = a.organ === 'xinbao' ? 'xin' : a.organ;
    const list = this.body.byLayer.organ.filter((s) => s.zangfu === key);
    if (!list.length) return null;
    this.body.structGroup.updateMatrixWorld(true);
    const box = new THREE.Box3();
    for (const s of list) box.expandByObject(s.mesh);
    return box.getCenter(new THREE.Vector3());
  }

  /**
   * 选中一条经：把它的内行支画出来（左右各几条虚线），和亮起来的属、络脏腑对着看。
   * 循行的时候不单独画（它在循行的线路里）；拆解着、单独查看、脏腑层没开的时候也不画。
   */
  private syncInner(s: SceneState) {
    const want = !s.tour && s.meridian && s.layers.organ && !s.solo && s.explode <= 2 ? s.meridian : '';
    if (want === this.innerKey) return;
    this.innerKey = want;
    for (const l of this.innerLines) { this.overlayRoot.remove(l.line); l.dispose(); }
    this.innerLines = [];
    if (!want) return;
    // 用这条经自己的颜色（五行色里金是浅色，在深底上看不出来），提亮一点，跟循行线的亮法一样
    const color = new THREE.Color(merByCode.get(want)?.color ?? '#ffffff').lerp(new THREE.Color('#ffffff'), 0.25);
    const W = Math.round(this.width * this.dpr), H = Math.round(this.height * this.dpr);
    for (const side of ['L', 'R'] as const) {
      for (const r of this.innerRoutes(want, side)) {
        const l = new TourLine(r.pts, [], color, true);
        l.setProgress(0, false);
        l.setResolution(W, H, this.dpr);
        this.overlayRoot.add(l.line);
        this.innerLines.push(l);
      }
    }
    if (this.innerLines.length) this.requestRender();
  }

  // 展示坐标跟随可见的播放路径，不改动原始穴位数据。
  private alignStops() {
    const P = this.points.positions, t = this.tour;
    const stops = new Map<number,Vec3>();
    if (t && this.body.skinShown) t.plan.routes.forEach((r,i) => {
      for (const stop of r.stops) stops.set(stop.index,pointAt({...r,pts:this.tourDisp[i]},stop.s));
    });
    this.atlas.points.forEach((p,i) => {
      const display = t && p.meridian === t.state.meridian && p.side === t.state.side ? stops.get(p.index) : null;
      P.set(display ?? (this.body.skinShown ? this.atlas.lift.points[p.id] ?? p.pos : p.pos),i*3);
    });
    this.points.setPositions(P);
  }

  private updateLift() {
    const on = this.body.skinShown;
    if (on === this.liftOn) return;
    this.liftOn = on;
    this.alignStops();
    this.lines.setLifted(on);
    for (const l of this.tourLines) l.setLifted(on);
  }

  // ---------------------------------------------------------------- 镜头
  private nativeDpr = 1;
  private readonly control = new QualityControl();
  private restoreTimer = 0;

  // 切换分辨率不能触发 resize 里的相机重新取景。
  private updateBuffers() {
    const dpr = renderScale(this.last.quality,this.nativeDpr,this.control.reduced);
    this.dpr = dpr;
    if (this.renderer.getPixelRatio() !== dpr) this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width,this.height,false);
    const {width:w,height:h} = this.canvas;
    this.studio.setSize(w,h,dpr);
    this.points.setPixelRatio(dpr);
    this.lines.setResolution(w,h,dpr);
    for (const line of [...this.tourLines,...this.innerLines]) line.setResolution(w,h,dpr);
  }

  private adapt(now: number) {
    if (this.last.quality !== 'auto') return;
    const previous = this.control.reduced;
    this.control.sample(now);
    if (!previous && this.control.reduced) this.updateBuffers();
    clearTimeout(this.restoreTimer);
    this.restoreTimer = window.setTimeout(() => {
      const reduced = this.control.reduced;
      this.control.reset();
      if (reduced) { this.updateBuffers(); this.requestRender(); }
    }, 450);
  }

  resize(w: number, h: number, dpr = Math.min(window.devicePixelRatio || 1, 2)) {
    w = Math.max(w, 1); h = Math.max(h, 1);
    this.width = w; this.height = h; this.nativeDpr = dpr;
    this.camera.aspect = w / h;
    this.applyLens();
    this.updateBuffers();
    this.area = this.areaFor();
    // 仅自动重排未手动操作的周身视角，横竖屏切换时给工具条留出空间。
    if (this.homeFraming && !this.detailOn && !this.last.autoRotate && !this.last.explode) this.setView('home', false);
    // 单独查看时用户还没动过镜头的话，窗口大小一变就重新取景，目标不会跑到面板底下
    if (this.solo && this.last.solo && !this.soloMoved) this.frameSolo(this.last.solo, this.partOf(this.last), false);
    this.requestRender();
  }

  /** 画面内容横着挪 lensShift 个 CSS 像素（正是往右） */
  applyLens() {
    const cam = this.camera;
    // 胶片偏移按毫米算：画面高 H 像素对应半视角的正切 tan，近裁剪面的半高是 H 像素、半宽挪 lensShift 像素，
    // 折成胶片上的长度是 lensShift / H * filmGauge * tan * 2。实测核对过：偏移 10 毫米、画面高 836 像素时，内容挪 562 像素
    cam.filmOffset = this.lensShift ? (-this.lensShift / this.height) * cam.filmGauge * 2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) : 0;
    cam.updateProjectionMatrix();
    this.studio.setCamera(cam);
  }

  setView(v: View, animate = true) {
    // 单独查看里：绕着当前目标转到那个方向。“周身”不动机器，还在单独查看里
    if (this.solo && this.last.solo) {
      if (v !== 'home') this.frameSolo(this.last.solo, this.partOf(this.last), animate, VIEW_DIR[v].clone());
      return;
    }
    // 拆解着的时候人身已经不是原样了：改成把现在画得出来的东西装进画面，方向用指定的那个
    if (this.last.explode > 0) { this.fit(animate, VIEW_DIR[v === 'home' ? 'home' : v].clone()); return; }
    // 平时：正面、背面、左侧、右侧是绕着身体中心转，距离不变；“周身”把整个人身连底座装进没被挡住的那一块
    if (v !== 'home') {
      const cur = this.camera.position.clone().sub(this.controls.target);
      const dir = VIEW_DIR[v].clone().normalize();
      this.flyTo(this.controls.target.clone(), this.controls.target.clone().addScaledVector(dir, cur.length()), animate);
      return;
    }
    this.frameBox(HOME_BOX, animate, VIEW_DIR.home.clone(), 0.96);
    this.homeFraming = true;
  }

  /** 把一个球（世界坐标中心加半径）装进画面 */
  focusSphere(center: THREE.Vector3, radius: number, animate = true, from?: THREE.Vector3) {
    const vfov = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const hfov = 2 * Math.atan(Math.tan(vfov) * this.camera.aspect * (1 - Math.abs(this.lensShift) * 2 / this.width));
    const d = Math.max(radius / Math.sin(Math.min(vfov, hfov / 2)) * 1.15, this.controls.minDistance * 1.2);
    const cur = from ?? this.camera.position.clone().sub(this.controls.target).normalize();
    this.flyTo(center.clone(), center.clone().addScaledVector(cur, d), animate);
  }

  /** 飞到一个穴位跟前：顺着它的皮肤法线看过去，再混进一点当前的方向 */
  focusPoint(p: Point, distance = 820, animate = true) {
    const i = this.atlas.points.indexOf(p); if (i < 0) return;
    // 窄屏里至少留出约 320 毫米的视野
    const hfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * this.camera.aspect);
    distance = Math.max(distance, 160 / Math.tan(hfov / 2));
    const pos = this.pointPosition(i);
    const n = this.body.normalAt(new THREE.Vector3(...p.pos)) || new THREE.Vector3(Math.sign(p.pos[0]) * 0.5, 0, p.pos[2] >= 0 ? 1 : -1).normalize();
    const cur = this.camera.position.clone().sub(this.controls.target).normalize();
    const dir = n.clone().multiplyScalar(0.8).add(cur.multiplyScalar(0.2));
    dir.y = THREE.MathUtils.clamp(dir.y, -0.35, 0.6);
    dir.normalize();
    this.flyTo(pos, pos.clone().addScaledVector(dir, distance), animate);
  }

  focusPointById(id: string, animate = true) {
    const p = this.atlas.byId.get(id);
    if (p) this.focusPoint(p, undefined, animate);
  }

  flyTo(target: THREE.Vector3, position: THREE.Vector3, animate = true) {
    this.homeFraming = false;
    if (!animate || this.reducedMotion.matches) {
      this.tween = null;
      this.controls.target.copy(target); this.camera.position.copy(position); this.controls.update(); this.requestRender(); return;
    }
    const dist = this.camera.position.distanceTo(position) + this.controls.target.distanceTo(target);
    this.tween = { t0: performance.now(), dur: THREE.MathUtils.clamp(500 + dist * 0.18, 650, 1300), p0: this.camera.position.clone(), p1: position.clone(), q0: this.controls.target.clone(), q1: target.clone() };
    this.requestRender();
  }

  /**
   * 从画面上的一点往身上打一条线，打在皮肤或者遮挡件表面上的地方（世界坐标）；打不到返回 null。
   * 长按找穴用：拿打中的地方找离它最近的几个穴。
   */
  surfacePoint(x: number, y: number): THREE.Vector3 | null {
    const targets = this.body.surface();
    if (!targets.length) return null;
    this.camera.updateMatrixWorld();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1), this.camera);
    const hit = ray.intersectObjects(targets, true)[0];
    return hit ? hit.point.clone() : null;
  }

  /** 第 i 个穴位现在的世界坐标（皮肤显示时，遮挡件下面的穴位在遮挡件表面） */
  pointPosition(i: number) {
    const P = this.points.positions;
    return new THREE.Vector3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
  }

  /** CSS 像素 */
  project(v: THREE.Vector3): { x: number; y: number } | null {
    const p = v.clone().project(this.camera);
    if (p.z > 1) return null;
    return { x: (p.x + 1) / 2 * this.width, y: (1 - p.y) / 2 * this.height };
  }

  // ---------------------------------------------------------------- 渲染
  requestRender() {
    this.needs = true;
    if (!this.raf) this.raf = requestAnimationFrame(() => this.frame());
  }

  private frame() {
    // 这一帧跑完之前 this.raf 保持着不是 0：轨道控制在帧里发的 change 事件也会来要求重画，挡住它另排一帧。
    // 以前一进来就清零，帧里排一个、末尾又排一个，下一帧变两个、再下一帧变四个——
    // 自动旋转一开半秒就卡死，拖动一下白画八百多帧
    const now = performance.now();
    let more = false;
    if (this.tween) {
      const k = Math.min(1, (now - this.tween.t0) / this.tween.dur); const e = ease(k);
      this.controls.target.lerpVectors(this.tween.q0, this.tween.q1, e);
      // 沿着绕目标的弧线走，不从身体里穿过去
      const a = this.tween.p0.clone().sub(this.tween.q0), b = this.tween.p1.clone().sub(this.tween.q1);
      const la = a.length(), lb = b.length();
      // 接近正反面切换时，线性插值会在中点瞬间翻转。
      const rotation = new THREE.Quaternion().setFromUnitVectors(a.normalize(),b.normalize());
      const dir = a.applyQuaternion(new THREE.Quaternion().slerp(rotation,e));
      this.camera.position.copy(this.controls.target).addScaledVector(dir.normalize(), la + (lb - la) * e);
      if (k >= 1) this.tween = null; else more = true;
    }
    // 循行：光珠往前走、镜头跟着
    if (this.updateTour(now)) more = true;
    // 详情卡出进来、收回去，画面跟着横着挪
    if (this.lensTween) {
      const t = this.lensTween, k = Math.min(1, (performance.now() - t.t0) / t.dur);
      this.lensShift = t.from + (this.lensTo - t.from) * ease(k);
      this.applyLens();
      if (k >= 1) this.lensTween = null; else more = true;
    }
    if (this.wxTransition) {
      const {start,from} = this.wxTransition;
      const k = Math.min(1,Math.max(0,(now-start)/360));
      const values = { ...from };
      for (const w of WX) values[w] = THREE.MathUtils.lerp(from[w],this.last.wuxing[w],1-(1-k)**3);
      this.shownWx = values;
      this.syncColors(this.last);
      if (k < 1) more = true; else this.wxTransition = undefined;
      this.needs = true;
    }
    if (this.controls.update()) more = true;
    if (this.needs || more || this.tour) {
      if (more) this.adapt(now);
      this.render();
    }
    // 还在动（飞镜头、惯性、自动旋转），或者画的过程中又有谁要求重画：下一帧接着画。下一帧只在这里排
    if (more || this.needs) this.raf = requestAnimationFrame(() => this.frame());
    else this.raf = 0;
    this.needs = false;
  }

  /**
   * 选中的东西被别的器官挡住了，挡在前面的先不画，把它让出来。
   * 肾在肠子后面、膀胱在小肠后面，光把别的压暗没有用：选了肾，画面里看不见肾在哪。
   * 按画面上的位置判断：一个器官的包围盒投到画面上，和选中那一块的投影搭着边，又比它更靠近镜头，就算挡路。
   * 只管器官层；单独查看、拆解的时候不算。镜头每动一下遮挡关系都会变，所以每次画之前都算，名单没变就不动画面
   */
  private updateOcclusion() {
    const s = this.last, body = this.body, cam = this.camera;
    const on = !s.solo && s.explode < 1 && !!(s.zangfu || s.structure);
    if (!on) { if (body.occluded.size) { body.occluded.clear(); body.applyVisibility(); this.onOcclude(); } return; }
    // 镜头这一帧刚动过，它自己的矩阵还没更新（渲染时才更新），先更新，不然判断慢一拍
    cam.updateMatrixWorld();
    // 选中的那一块：脏腑按它画得出来的成员算，结构按它自己
    const targets = (s.zangfu ? this.soloMembers({ kind: 'zangfu', id: s.zangfu }) : body.structuresOf(s.structure!)).filter((t) => t.mesh.visible);
    const box = (st: Structure): number[] | null => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < 8; i++) {
        const p = this._v3.set(st.center.x + (i & 1 ? 0.5 : -0.5) * st.size.x, st.center.y + (i & 2 ? 0.5 : -0.5) * st.size.y, st.center.z + (i & 4 ? 0.5 : -0.5) * st.size.z).add(st.pivot.position);
        const v = this._v4.set(p.x, p.y, p.z, 1).applyMatrix4(cam.matrixWorldInverse);
        // 比近裁剪面还靠后的角点投出来是反的，这个结构不算
        if (v.z > -cam.near) return null;
        v.applyMatrix4(cam.projectionMatrix);
        const px = (v.x / v.w + 1) / 2 * this.width, py = (1 - v.y / v.w) / 2 * this.height;
        x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py);
      }
      return [x0, y0, x1, y1];
    };
    let x0 = -Infinity, y0 = -Infinity, x1 = Infinity, y1 = -Infinity, dist = Infinity;
    for (const t of targets) {
      const b = box(t);
      if (!b) { this.setOccluded([]); return; }
      x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]);
      dist = Math.min(dist, cam.position.distanceTo(this._v3.copy(t.center).add(t.pivot.position)));
    }
    const next: Structure[] = [];
    if (targets.length) {
      for (const o of body.byLayer.organ) {
        if (targets.includes(o) || !body.shownNormally(o)) continue;
        const b = box(o);
        if (!b) continue;
        // 框往里收一成：只擦到一点边的不算挡路
        const k = 0.1, w = (b[2] - b[0]) * k, h = (b[3] - b[1]) * k;
        const overlaps = b[0] + w < x1 && b[2] - w > x0 && b[1] + h < y1 && b[3] - h > y0;
        if (overlaps && cam.position.distanceTo(this._v3.copy(o.center).add(o.pivot.position)) < dist) next.push(o);
      }
    }
    this.setOccluded(next);
  }
  /** 换一份让路的名单。和原来一样就不动画面，不然每帧都重排可见性，停不下来 */
  private setOccluded(list: Structure[]) {
    const cur = this.body.occluded;
    if (list.length === cur.size && list.every((o) => cur.has(o))) return;
    cur.clear();
    for (const o of list) cur.add(o);
    this.body.applyVisibility();
    this.onOcclude();
  }

  render() {
    this.updateOcclusion();
    // 离得远线细一点，凑近了略粗
    const d = this.camera.position.distanceTo(this.controls.target);
    const lw = Math.round(THREE.MathUtils.clamp(THREE.MathUtils.mapLinear(d, 700, 3600, 2.0, 1.2), 1.2, 2.0) * 20) / 20;
    if (lw !== this.lastLw) { this.lastLw = lw; this.lines.setWidth(lw); }
    // 循行线比底下的那条暗线粗一些，才盖得住；内行支是虚线，细一些
    for (const l of this.tourLines) l.setWidth(lw * 1.45);
    for (const l of this.innerLines) l.setWidth(lw * 1.1);
    this.studio.setCamera(this.camera);
    const W = this.studio.w, H = this.studio.h;
    this.points.setView(this.camera, { w: W, h: H });
    // 单独查看时镜头凑得很近，遮蔽按毫米算的半径要跟着缩小，不然整个脏腑都是暗的
    const light = this.last.quality === 'smooth' || this.control.reduced;
    // 不透明皮肤挡住了脏腑，合成时也要收起底下结构的轮廓、曲率和阴影。
    const opacity = this.body.skinMesh?.visible ? this.body.skinOpacity : 0;
    const inner = 1 - THREE.MathUtils.smoothstep(opacity, 0.3, 1);
    const { ao, cavity, outline } = this.last.effects;
    const effects = { ao: light ? 0 : ao * inner, cavity: light ? 0 : cavity * inner, outline: outline * inner };
    this.studio.render(this.structRoot, this.overlayRoot, this.camera, effects, this.solo ? 6 : 16);
    // 画完了告诉界面一声：画面上的名字标签要跟着镜头走
    if (this.tour) this.onProgress?.(this.pathProgress);
    if (this.onStation && this.tour && this.orb) {
      const t = this.tour;
      const p = this.atlas.byId.get(t.state.meridian+t.cur+'_'+t.state.side);
      const ndc = this._v3.copy(this.orb.position).project(this.camera);
      const visible = p && t.follow && !t.moving && !this.tween && t.leg < t.surface && !t.state.fixed && ndc.z < 1;
      this.onStation((ndc.x+1)*this.width/2, (1-ndc.y)*this.height/2, visible ? p.code+' · '+p.name_zh : '');
    }
    this.onFrame();
  }

  // ---------------------------------------------------------------- 拾取
  /** 找离指针最近的可见穴位，radius 是命中半径的额外余量（CSS 像素）。 */
  pickPoint(x: number, y: number, radius = 4): number {
    const dpr = this.dpr, W = this.studio.w, H = this.studio.h;
    // 在较大的小窗中收集通过深度测试的穴位，按圆心到指针的距离选最近一个。
    const reach = radius + this.points.pickRadius(this.camera.position.distanceTo(this.controls.target));
    const s = Math.ceil(reach * 2 * dpr);
    const px = Math.round(x * dpr - s / 2), py = Math.round(y * dpr - s / 2);
    if (this.pickRT.width !== s) this.pickRT.setSize(s, s);
    const cam = this.camera;
    const aspect = cam.aspect;
    cam.setViewOffset(W, H, px, py, s, s);
    this.points.setView(cam, { w: W, h: H }, { w: s, h: s });
    const r = this.renderer;
    const hidden: [THREE.Object3D, boolean][] = [];
    const hide = (o: THREE.Object3D) => { hidden.push([o, o.visible]); o.visible = false; };
    hide(this.points.mesh); hide(this.lines.group); if (this.shadowPlane) hide(this.shadowPlane);
    for (const l of this.tourLines) hide(l.line); if (this.orb) hide(this.orb);
    for (const l of this.innerLines) hide(l.line);
    r.setRenderTarget(this.pickRT);
    r.setClearColor(0x000000, 0); r.clear();
    // 挡在穴位前面的东西只写深度
    this.structRoot.overrideMaterial = this.depthOnly;
    this.overlayRoot.overrideMaterial = this.depthOnly;
    r.render(this.structRoot, cam);
    const ac = r.autoClear; r.autoClear = false;
    r.render(this.overlayRoot, cam);
    this.structRoot.overrideMaterial = null;
    this.overlayRoot.overrideMaterial = null;
    // 穴位编号
    r.render(this.pickScene, cam);
    r.autoClear = ac;
    const buf = new Uint8Array(s * s * 4);
    r.readRenderTargetPixels(this.pickRT, 0, 0, s, s, buf);
    r.setRenderTarget(null);
    cam.aspect = aspect;
    cam.clearViewOffset();
    for (const [o, v] of hidden) o.visible = v;
    this.applyLens();
    let best = -1, bd = reach * reach;
    const seen = new Set<number>();
    for (let o = 0; o < buf.length; o += 4) {
      const id = buf[o] + buf[o + 1] * 256 - 1;
      if (id < 0 || seen.has(id)) continue;
      seen.add(id);
      const center = this.project(this.pointPosition(id));
      if (!center) continue;
      const dd = (center.x - x) ** 2 + (center.y - y) ** 2;
      if (dd < bd) { bd = dd; best = id; }
    }
    this.points.setView(cam, { w: W, h: H });
    return best;
  }

  /**
   * (x, y) 处的结构；没有返回 null。读上一帧编号图里的一个像素。
   * 用同步读：异步读（readRenderTargetPixelsAsync）在这台机器的软件渲染下第一次常读到 0、连着读全是 0，
   * 读到 0 就被当成“什么都没点到”，点脏腑十次里有几下没反应。同步读只读一个像素，Acu361 原版也是这么做的。
   */
  pickStructure(x: number, y: number): Structure | null {
    const t = this.studio.idTarget;
    const px = Math.min(t.width - 1, Math.max(0, Math.floor(x * this.dpr)));
    const py = Math.min(t.height - 1, Math.max(0, Math.floor((this.height - y) * this.dpr)));
    const buf = new Uint8Array(4);
    try { this.renderer.readRenderTargetPixels(t, px, py, 1, 1, buf); }
    catch { return null; }
    const id = buf[0] + buf[1] * 256 - 1;
    return id >= 0 ? (this.body.structures.find((s) => s.index === id && s.mesh.visible) ?? null) : null;
  }

  dispose() {
    this.disposed = true;
    this.reducedMotion.removeEventListener?.('change', this.onMotionChange);
    this.matcap?.dispose();
    clearTimeout(this.restoreTimer);
    cancelAnimationFrame(this.raf);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel',this.onPointerUp);
    this.dropTour();
    for (const l of this.innerLines) l.dispose();
    this.controls.dispose();
    this.body.dispose();
    this.studio.dispose();
    this.pickRT.dispose();
    this.depthOnly.dispose();
    this.renderer.dispose();
  }
}
