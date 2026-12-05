// 3D 核心：相机、轨道控制、七层人体、经线、穴位、拾取、按需渲染、单独查看。
// 不依赖 React。外面用 apply() 把页面状态推进来，用 setView、focusPoint、focusSelection 指挥镜头。
// 移植自 Acu361 的 viewer/viewer.ts，渲染部分换成了 Studio 的工作台管线。
import * as THREE from 'three-next';
import { OrbitControls } from 'three-next/examples/jsm/controls/OrbitControls.js';
import type { Atlas, Point } from '../types';
import { MERIDIANS, ZANGFU_BY_ID, type LayerId } from '../core/tables';
import { excess, type WxState } from '../core/wuxing';
import { SKIN_COLOR, WX_COLOR } from '../palette';
import { DETAIL_BOTTOM, DETAIL_BOTTOM_RATIO, DETAIL_INSET, fitBoxDistance, inSolo, isPart, isRef, shownZangfu, soloKey, viewArea, type Insets, type SoloTarget, type StructRef, type ViewArea } from '../core/solo';
import { explodeOffset, packWall, type ExplodePiece, type Wall } from '../core/explode';
import { loadImage } from '../assets';
import type { Effects } from '../store';
import { PointCloud } from './PointCloud';
import { MeridianLines, type LineState } from './MeridianLines';
import { Body, type Structure } from './Body';
import { Studio } from './Studio';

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
  effects: Effects;
  /** 拆解进度，0 到 100 */
  explode: number;
  /** 肌肉的不透明度，0 到 1 */
  muscleOpacity: number;
  /** 镜头要不要绕着目标慢慢转 */
  autoRotate: boolean;
}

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
  private detailSide: 'right' | 'bottom' = 'right';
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
  /** 算遮挡让路时投角点用的临时向量（四维的：要留着投影后的 w 好除） */
  private _v4 = new THREE.Vector4();
  private _v3 = new THREE.Vector3();
  /** 每画完一帧调一次。画面上的名字标签靠它跟着镜头走 */
  onFrame: () => void = () => {};
  /** 让路的名单变了调一次。左下角“可见结构”的数目靠它跟着改 */
  onOcclude: () => void = () => {};
  /** 各层的加载进度，界面上的进度条用 */
  onLayer: (id: LayerId, f: number, state: 'idle' | 'loading' | 'ready' | 'error') => void = () => {};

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
    c.addEventListener('start', () => { this.tween = null; this.soloMoved = true; });
    this.controls = c;

    this.body = new Body(atlas.body, this.studio);
    this.body.onChange = () => { this.updateLift(); this.requestRender(); };
    this.body.onProgress = (id, f, state) => {
      this.onLayer(id, f, state);
      if (state !== 'ready') return;
      // 新到的结构要按当前的选中状态和旺衰上色；墙上有它的一格，排墙要重来
      this.syncColors(this.last); this.wall = null;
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
    this.reducedMotion.addEventListener?.('change', () => this.requestRender());
  }

  /** 光照贴图是异步加载的，到了再换上 */
  async loadMatcap() {
    try {
      const img = await loadImage('matcap/basic_bright.png');
      const tex = new THREE.Texture(img); tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
      tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
      this.matcap = tex;
      this.studio.setMatcap(this.last.effects.matcap ? tex : null);
      this.requestRender();
    } catch (e) { console.error(e); }
  }

  // ---------------------------------------------------------------- 状态
  get state() { return this.last; }
  /** 现在是不是在单独查看 */
  get solo() { return this.soloHome !== null; }

  /** 画面四周被挡住多少（窗口大小变了的时候会变） */
  setInsets(insets: Insets) { this.insets = insets; this.area = this.areaFor(); }
  /** 详情卡换了一边贴（窗口拉窄、拉宽跨过 700 像素） */
  setDetailSide(side: 'right' | 'bottom') {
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
    // 窄屏的详情卡贴在拆解条上面，最高占画面高度的 46%（数字见 core/solo.ts）
    const bottom = this.detailOn && this.detailSide === 'bottom' ? Math.max(this.insets.bottom ?? 0, this.height * DETAIL_BOTTOM_RATIO + DETAIL_BOTTOM) : this.insets.bottom ?? 0;
    return viewArea(this.width, this.height, { ...this.insets, right, bottom });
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
    let colors = force;
    if (colors || a.layers !== b.layers || a.extraOrgans !== b.extraOrgans) {
      for (const id of Object.keys(b.layers) as LayerId[]) if (a.layers[id] !== b.layers[id] || force) this.body.want(id, b.layers[id]);
      this.body.extraOrgans = b.extraOrgans;
      this.body.applyVisibility();
    }
    if (colors || a.skinOpacity !== b.skinOpacity) this.body.setSkinOpacity(b.skinOpacity);
    if (colors || a.muscleOpacity !== b.muscleOpacity) this.body.setMuscleOpacity(b.muscleOpacity);
    // 详情卡出进来、收回去（选中了东西就有）。要排在单独查看的取景前面：取景得知道右边让出了多少
    const detail = !!(b.solo || b.zangfu || b.meridian || b.pointId || b.structure);
    if (detail !== this.detailOn) this.setDetail(detail, true);
    // 单独查看的进入、退出、换目标、换部件。第一次推进状态时不飞镜头
    const soloChanged = colors || a.solo !== b.solo || a.structure !== b.structure;
    if (soloChanged) this.applySolo(b, a.solo, !force);
    // 拆解：进度变了，或者进出了单独查看（单独查看时结构都回到原位）
    if (soloChanged || a.explode !== b.explode) this.applyExplode(b.explode, !!b.solo);
    if (colors || a.zangfu !== b.zangfu || a.meridian !== b.meridian || a.hoverMeridian !== b.hoverMeridian || a.duty !== b.duty
      || a.solo !== b.solo || a.structure !== b.structure || a.explode !== b.explode
      || a.pointId !== b.pointId || a.wuxing !== b.wuxing || a.showPoints !== b.showPoints || a.showLines !== b.showLines) {
      this.syncColors(b); colors = true;
    }
    if (force || a.effects !== b.effects) {
      this.studio.setMatcap(b.effects.matcap ? this.matcap : null);
      this.studio.setEffects(b.effects, 16);
    }
    if (force || a.autoRotate !== b.autoRotate) this.setAutoRotate(b.autoRotate);
    this.last = b;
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
    const wx = s.wuxing;
    const wxColor = new THREE.Color();
    const organFocus = !!zf;
    const solo = !!s.solo;
    const part = this.partOf(s);
    // 平时选中的一个结构（不是整个脏腑）
    const picked = !s.solo && s.structure ? s.structure : null;
    // 当令的经所属的脏腑。心包没有实体，用心脏代替
    const dutyMer = !zf && s.duty ? merByCode.get(s.duty) : undefined;
    const dutyZf = dutyMer ? (dutyMer.zangfu === 'xinbao' ? 'xin' : dutyMer.zangfu) : null;
    const dutyWx = dutyMer?.wx ?? null;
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
      } else if (dutyZf && dutyWx && st.zangfu === dutyZf) {
        wxColor.set(WX_COLOR[dutyWx]); st.glow.copy(wxColor); glowK = 0.45;
      }
      if (st.zangfu) {
        const z = ZANGFU_BY_ID.get(st.zangfu);
        if (z) {
          // 旺衰的轻重跟着偏离的程度走：刚过门槛看不出什么，拉到头才到最亮、最暗
          const x = excess(wx[z.wx]);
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
      } else if (s.duty) ls = m.code === s.duty ? 2 : 0.5;
      if (bare) ls = 0;
      this.lines.setState(m.code, ls, dim, emphasis);
    }

    // 穴位
    const P = this.points, pts = this.atlas.points;
    const C = P.colors, S = P.sizes, F = P.flags;
    const zangOfMer = new Map(MERIDIANS.map((m) => [m.code, m.zangfu]));
    for (let i = 0; i < pts.length; i++) {
      const m = pts[i].meridian;
      const focused = s.meridian === m || (!s.meridian && !!zf && zangOfMer.get(m) === zf.id) || (!s.meridian && !zf && s.duty === m);
      const dimmed = (s.meridian || s.hoverMeridian || zf || s.duty) && !focused;
      const sel = s.pointId === pts[i].id;
      const c = this.baseColors[i];
      if (dimmed && !sel) { C[i * 3] = c.r + (dim.r - c.r) * 0.72; C[i * 3 + 1] = c.g + (dim.g - c.g) * 0.72; C[i * 3 + 2] = c.b + (dim.b - c.b) * 0.72; }
      else { C[i * 3] = c.r; C[i * 3 + 1] = c.g; C[i * 3 + 2] = c.b; }
      // 穴位。单独查看、拆解的时候不画
      S[i] = !s.showPoints || bare ? 0 : sel ? 1 : i === this.hoverPoint ? 1.4 : focused ? 1.2 : dimmed ? 0.62 : 1;
      F[i] = sel ? 1 : 0;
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

  private updateLift() {
    const on = this.body.skinShown;
    if (on === this.liftOn) return;
    this.liftOn = on;
    const P = this.points.positions, pts = this.atlas.points;
    pts.forEach((p, i) => P.set(on ? (this.atlas.lift.points[p.id] ?? p.pos) : p.pos, i * 3));
    this.points.setPositions(P);
    this.lines.setLifted(on);
  }

  // ---------------------------------------------------------------- 镜头
  resize(w: number, h: number, dpr = Math.min(window.devicePixelRatio || 1, 2)) {
    w = Math.max(w, 1); h = Math.max(h, 1);
    this.width = w; this.height = h; this.dpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(h, 1);
    this.applyLens();
    this.studio.setSize(Math.round(w * dpr), Math.round(h * dpr), dpr);
    this.lines.setResolution(Math.round(w * dpr), Math.round(h * dpr), dpr);
    this.area = this.areaFor();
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
    if (!animate || this.reducedMotion.matches) {
      this.tween = null;
      this.controls.target.copy(target); this.camera.position.copy(position); this.controls.update(); this.requestRender(); return;
    }
    const dist = this.camera.position.distanceTo(position) + this.controls.target.distanceTo(target);
    this.tween = { t0: performance.now(), dur: THREE.MathUtils.clamp(500 + dist * 0.18, 650, 1300), p0: this.camera.position.clone(), p1: position.clone(), q0: this.controls.target.clone(), q1: target.clone() };
    this.requestRender();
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
    let more = false;
    if (this.tween) {
      const k = Math.min(1, (performance.now() - this.tween.t0) / this.tween.dur); const e = ease(k);
      this.controls.target.lerpVectors(this.tween.q0, this.tween.q1, e);
      // 沿着绕目标的弧线走，不从身体里穿过去
      const a = this.tween.p0.clone().sub(this.tween.q0), b = this.tween.p1.clone().sub(this.tween.q1);
      const la = a.length(), lb = b.length();
      const dir = a.normalize().lerp(b.normalize(), e);
      if (dir.lengthSq() < 1e-6) dir.copy(b);
      this.camera.position.copy(this.controls.target).addScaledVector(dir.normalize(), la + (lb - la) * e);
      if (k >= 1) this.tween = null; else more = true;
    }
    // 详情卡出进来、收回去，画面跟着横着挪
    if (this.lensTween) {
      const t = this.lensTween, k = Math.min(1, (performance.now() - t.t0) / t.dur);
      this.lensShift = t.from + (this.lensTo - t.from) * ease(k);
      this.applyLens();
      if (k >= 1) this.lensTween = null; else more = true;
    }
    if (this.controls.update()) more = true;
    if (this.needs || more) this.render();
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
    this.studio.setCamera(this.camera);
    const W = this.studio.w, H = this.studio.h;
    this.points.setView(this.camera, { w: W, h: H });
    // 单独查看时镜头凑得很近，遮蔽按毫米算的半径要跟着缩小，不然整个脏腑都是暗的
    this.studio.render(this.structRoot, this.overlayRoot, this.camera, this.last.effects, this.solo ? 6 : 16);
    // 画完了告诉界面一声：画面上的名字标签要跟着镜头走
    this.onFrame();
  }

  // ---------------------------------------------------------------- 拾取
  /** (x, y) 处 radius 像素内最近的穴位编号；没有返回 -1 */
  pickPoint(x: number, y: number, radius = 4): number {
    const dpr = this.dpr, W = Math.round(this.width * dpr), H = Math.round(this.height * dpr);
    const s = Math.max(1, Math.round(radius * 2 * dpr));
    const px = Math.round(x * dpr - s / 2), py = Math.round(y * dpr - s / 2);
    if (this.pickRT.width !== s) this.pickRT.setSize(s, s);
    const cam = this.camera;
    cam.setViewOffset(W, H, px, py, s, s);
    this.points.setView(cam, { w: W, h: H }, { w: s, h: s });
    const r = this.renderer;
    const hidden: [THREE.Object3D, boolean][] = [];
    const hide = (o: THREE.Object3D) => { hidden.push([o, o.visible]); o.visible = false; };
    hide(this.points.mesh); hide(this.lines.group); if (this.shadowPlane) hide(this.shadowPlane);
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
    cam.clearViewOffset();
    for (const [o, v] of hidden) o.visible = v;
    this.applyLens();
    let best = -1, bd = Infinity;
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
      const o = (j * s + i) * 4; const id = buf[o] + buf[o + 1] * 256;
      if (!id) continue;
      const dd = (i - s / 2) ** 2 + (j - s / 2) ** 2;
      if (dd < bd) { bd = dd; best = id - 1; }
    }
    this.requestRender();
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
    cancelAnimationFrame(this.raf);
    this.controls.dispose();
    this.body.dispose();
    this.studio.dispose();
    this.pickRT.dispose();
    this.depthOnly.dispose();
    this.renderer.dispose();
  }
}
