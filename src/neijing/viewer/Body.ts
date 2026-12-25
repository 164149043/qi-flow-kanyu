// 七层人体：按层加载，每个结构一条记录。移植自 Acu361 的 viewer/body.ts。
// 皮肤和骨盆处的遮挡件属于叠加层（半透明，画在结构后面）；其余六层的结构都进结构组，由 Studio 画两遍。
import * as THREE from 'three-next';
import { GLTFLoader } from 'three-next/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three-next/examples/jsm/libs/meshopt_decoder.module.js';
import { fetchBuffer } from '../assets';
import type { BodyIndex } from '../types';
import { HIDDEN_STRUCTURES as HIDDEN, LAYER_IDS, ORGAN_ALLIES, type LayerId } from '../core/tables';
import { isRef, type StructRef } from '../core/solo';
import { structureColor, zangfuOfStructure } from '../palette';
import { closeEyelids, smoothSkinNormals } from './Skin';
import type { Studio } from './Studio';

/** 遮挡件罩住的那块皮肤，世界坐标范围 */
const COVERED = { x: [-35, 35], y: [720, 840], z: [-3, 115] };

export type LayerState = 'idle' | 'loading' | 'ready' | 'error';
interface LayerRec { id: LayerId; group: THREE.Group; state: LayerState; progress: number; promise?: Promise<void> }

export interface Structure {
  /** 全页面唯一的编号，点选用 */
  index: number;
  layer: LayerId;
  /** 结构名，Z-Anatomy 里的原名 */
  name: string;
  /** Acu361 给的解剖分组 */
  group: string;
  mesh: THREE.Mesh;
  /** 这个结构自己的着色材质 */
  mat: THREE.ShaderMaterial;
  /** 解剖底色（线性） */
  color: THREE.Color;
  /** 现在显示的颜色：默认等于底色，整层染色时会变 */
  show: THREE.Color;
  glow: THREE.Color;
  glowK: number;
  /** 压暗程度 0 到 1 */
  dim: number;
  /** 所属脏腑的编号；不属于脏腑为 null */
  zangfu: string | null;
  /** 器官层里和脏腑挨着、默认一起显示的结构 */
  ally: boolean;
  /** 器官层里既不属于脏腑也不算联属的结构（淋巴结、腺体之类），默认不显示 */
  extra: boolean;
  /** 有整体表示的脏腑（肝）的一个分段：默认不画，被选中时才画 */
  part: boolean;
  /** 有整体表示的脏腑的那一整块（肝的 Liver）。它和全部分段的范围完全重合，不能和分段一起画 */
  whole: boolean;
  center: THREE.Vector3;
  radius: number;
  /** 包围盒的尺寸（没拆解时的世界坐标） */
  size: THREE.Vector3;
  /** 挪动这个结构要动的节点：有具名祖先就是它，否则是网格自己。拆解时挪的是它 */
  pivot: THREE.Object3D;
}

let loader: GLTFLoader | null = null;
function gltfLoader() {
  if (!loader) { loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); }
  return loader;
}

/** 把结构编号写进几何的顶点属性 aId（每顶点相同的归一化 8 位 RGB）：编号加一，拆成低八位和高八位。画编号那遍读它 */
function stampId(g: THREE.BufferGeometry, index: number) {
  const n = g.getAttribute('position').count;
  const arr = new Uint8Array(n * 3);
  const id = index + 1, lo = id % 256, hi = Math.floor(id / 256);
  for (let i = 0; i < n; i++) { arr[i * 3] = lo; arr[i * 3 + 1] = hi; }
  g.setAttribute('aId', new THREE.BufferAttribute(arr, 3, true));
}

// 压缩后每个结构是一个具名节点带一个或几个不带名字的网格子节点，名字和分组取最近的具名祖先
function owner(o: THREE.Object3D): THREE.Object3D | null {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.userData.name) return p;
  return null;
}

export class Body {
  /** 不透明的人体结构：肌肉、骨、筋、脏腑、血管、神经 */
  readonly structGroup = new THREE.Group();
  /** 叠加层：接触阴影、遮挡件、皮肤 */
  readonly overlayGroup = new THREE.Group();
  readonly layers = new Map<LayerId, LayerRec>();
  readonly structures: Structure[] = [];
  readonly byLayer: Record<LayerId, Structure[]> = { skin: [], muscle: [], bone: [], ligament: [], organ: [], vessel: [], nerve: [] };
  readonly wanted: Record<LayerId, boolean>;
  garment: THREE.Object3D | null = null;
  skinMesh: THREE.Mesh | null = null;
  private skinPrepass: THREE.Mesh | null = null;
  private skinV: Float32Array | null = null;
  private skinN: Float32Array | null = null;
  private depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.FrontSide });
  skinOpacity = 1;
  /** 器官层里的其他结构要不要显示 */
  extraOrgans = false;
  /** 肌肉层的不透明度，0 到 1 */
  muscleOpacity = 1;
  /** 结构现在是不是被挪离了原位（拆解中）。这时不画皮肤、接触阴影和底座 */
  exploded = false;
  /** 底座要不要画（拆解过三成、或者单独查看时不画） */
  private stageOn = true;
  /** 人脚下的底座：一块圆盘、两道细环、一张极坐标网格 */
  readonly stage = new THREE.Group();
  /** 单独查看的过滤器：给了就只画满足它的结构，皮肤、遮挡件、接触阴影都不画；null 表示不过滤 */
  private filter: ((s: Structure) => boolean) | null = null;
  /** 现在选中的单个结构。它是默认不画的分段时也要画出来，才看得到高亮 */
  private shown: StructRef | null = null;
  /**
   * 挡在选中的东西前面、先不画的器官层结构。选了肾，肠子和胃挡在前面，光把它们压暗还是看不见肾，所以让它们让路。
   * 谁让路由 Viewer 每次画之前算（镜头一动遮挡关系就变），这里只存着结果
   */
  readonly occluded = new Set<Structure>();
  /** 选中的是一个分段时，它那一整块的脏腑编号：那一整块要让位 */
  private hideWholeOf: string | null = null;
  private shadow: THREE.Object3D | null = null;
  onChange: () => void = () => {};
  onProgress: (id: LayerId, f: number, state: LayerState) => void = () => {};

  constructor(_index: BodyIndex, private studio: Studio) {
    this.wanted = Object.fromEntries(LAYER_IDS.map((id) => [id, false])) as Record<LayerId, boolean>;
    for (const id of LAYER_IDS) {
      const group = new THREE.Group(); group.name = id; group.visible = false;
      (id === 'skin' ? this.overlayGroup : this.structGroup).add(group);
      this.layers.set(id, { id, group, state: 'idle', progress: 0 });
    }
    this.makeStage();
  }

  state(id: LayerId): LayerState { return this.layers.get(id)!.state; }

  load(id: LayerId): Promise<void> {
    const L = this.layers.get(id)!;
    if (L.state === 'ready') return Promise.resolve();
    if (L.promise) return L.promise;
    L.state = 'loading'; this.onProgress(id, 0, 'loading');
    L.promise = (async () => {
      try {
        // 皮肤和遮挡件一起就绪再挂到场景，失败重试时不留下半套模型。
        const read = async (path: string, progress?: (f: number) => void) => {
          const buf = await fetchBuffer(path, progress);
          return gltfLoader().parseAsync(buf, '');
        };
        const [gltf, garment] = await Promise.all([
          read(`body/${id}.glb`, f => {
            if (L.state !== 'loading') return;
            L.progress = f; this.onProgress(id, f, 'loading');
          }),
          id === 'skin' ? read('body/garment.glb') : undefined,
        ]);
        gltf.scene.updateMatrixWorld(true);
        const root = gltf.scene;
        if (garment) { this.attachGarment(garment.scene); this.takeSkin(root); }
        const n0 = this.structures.length;
        root.traverse((o) => {
          const own = owner(o);
          if (own && HIDDEN.has(own.userData.name as string)) o.visible = false;
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const name = (own?.userData.name as string | undefined) ?? m.name;
          if (HIDDEN.has(name)) { m.visible = false; return; }
          const box = new THREE.Box3().setFromObject(m);
          const size = box.getSize(new THREE.Vector3());
          const s: Structure = {
            index: n0 + this.byLayer[id].length,
            layer: id, name, group: (own?.userData.group_en as string | undefined) ?? '', mesh: m,
            mat: this.studio.createStructMaterial(id === 'organ' ? 1 : id === 'muscle' ? 0.48 : id === 'vessel' ? 0.72 : 0),
            color: new THREE.Color(structureColor(id, name)), show: new THREE.Color(), glow: new THREE.Color('#ffffff'), glowK: 0, dim: 0,
            zangfu: null, ally: false, extra: false, part: false, whole: false,
            center: box.getCenter(new THREE.Vector3()), radius: Math.max(1, size.length() * 0.5), size, pivot: own ?? m,
          };
          s.show.copy(s.color);
          (s.mat.uniforms.uColor.value as THREE.Color).copy(s.color);
          m.material = s.mat;
          m.renderOrder = 0;
          stampId(m.geometry, s.index);
          if (id === 'organ') {
            const z = zangfuOfStructure(name, s.group);
            s.zangfu = z?.id ?? null;
            s.ally = !z && ORGAN_ALLIES.has(s.group);
            s.extra = !z && !s.ally;
            s.part = !!z?.whole?.length && !z.whole!.includes(name);
            s.whole = !!z?.whole?.includes(name);
          }
          this.structures.push(s); this.byLayer[id].push(s);
        });
        L.group.add(root);
        L.state = 'ready'; this.onProgress(id, 1, 'ready');

        // 脏腑到了就在后台换上高精度版，不等它：换不上也还在用减面版
        if (id === 'organ') void this.loadHi().catch((e: unknown) => console.error('脏腑的高精度版没换上，还在用减面版', e));
        // 肌肉到了就按现在的不透明度画
        if (id === 'muscle') this.setMuscleOpacity(this.muscleOpacity);
        this.applyVisibility();
      } catch (e) {
        L.state = 'error'; L.promise = undefined; this.onProgress(id, 0, 'error');
        throw e;
      }
    })();
    return L.promise;
  }

  /** 皮肤挪进叠加层：把顶点烘成世界坐标，删掉遮挡件下面那块三角面 */
  private takeSkin(root: THREE.Object3D) {
    const found: THREE.Mesh[] = [];
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) found.push(o as THREE.Mesh); });
    const mesh = found[0];
    if (!mesh) return;
    const g = mesh.geometry; const P = g.getAttribute('position'); const N = g.getAttribute('normal');
    const M = mesh.matrixWorld; const nm = new THREE.Matrix3().getNormalMatrix(M);
    const V = new Float32Array(P.count * 3), NN = new Float32Array(P.count * 3);
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    const inside = new Uint8Array(P.count);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(M); V.set([v.x, v.y, v.z], i * 3);
      if (N) { n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); NN.set([n.x, n.y, n.z], i * 3); }
      inside[i] = +(v.x > COVERED.x[0] && v.x < COVERED.x[1] && v.y > COVERED.y[0] && v.y < COVERED.y[1] && v.z > COVERED.z[0] && v.z < COVERED.z[1]);
    }
    let surface: { positions: Float32Array; normals: Float32Array } = { positions: V, normals: NN };
    let shading: Float32Array = NN;
    const idx = g.getIndex();
    if (idx) {
      const keep: number[] = [];
      for (let t = 0; t < idx.count; t += 3) {
        const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
        if (!inside[a] && !inside[b] && !inside[c]) keep.push(a, b, c);
      }
      if (N) {
        surface = closeEyelids(V, NN, keep);
        shading = smoothSkinNormals(surface.positions, surface.normals, keep);
      }
      g.setIndex(keep);
    }
    this.skinV = surface.positions; this.skinN = surface.normals;
    g.setAttribute('position', new THREE.BufferAttribute(surface.positions, 3));
    if (N) g.setAttribute('normal', new THREE.BufferAttribute(shading, 3));
    g.computeBoundingBox(); g.computeBoundingSphere();
    mesh.position.set(0, 0, 0); mesh.rotation.set(0, 0, 0); mesh.scale.set(1, 1, 1);
    mesh.material = this.studio.skinMat; mesh.renderOrder = 1;
    this.skinMesh = mesh;
    const skinGroup = this.layers.get('skin')!.group;
    skinGroup.add(mesh);
    // 深度预通道：只写深度不写颜色，让半透明的皮肤只混它最近的那层表面，后面的经线和穴位也被它正确挡住
    const pre = new THREE.Mesh(g, this.depthMat);
    pre.renderOrder = 0.5; pre.visible = false;
    this.skinPrepass = pre;
    skinGroup.add(pre);
  }

  private attachGarment(scene: THREE.Group) {
    scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.material = this.studio.garmentMat; m.renderOrder = 1; } });
    this.garment = scene;
    this.layers.get('skin')!.group.add(scene);
  }

  private hi: Promise<number> | null = null;

  /**
   * 把脏腑换成高精度几何（未减面版，scripts/neijing-viscera.mjs 从 Z-Anatomy 的 Blender 工程导出的，面数是原来的 3 倍）。
   * 按节点名对上原来的结构，只换几何：材质、颜色、归属、编号都不变。可以重复调用，只加载一次。
   * 返回换上了几个结构。
   */
  loadHi(): Promise<number> {
    if (!this.hi) {
      this.hi = (async () => {
        const buf = await fetchBuffer('body/organ-hi.glb');
        const gltf = await gltfLoader().parseAsync(buf, '');
        gltf.scene.updateMatrixWorld(true);
        this.structGroup.updateMatrixWorld(true);
        let n = 0;
        const spare: THREE.BufferGeometry[] = [];
        gltf.scene.traverse((o) => {
          const own = owner(o), m = o as THREE.Mesh;
          if (!m.isMesh || !own) return;
          const s = this.byLayer.organ.find((x) => x.name === own.userData.name);
          if (!s) { spare.push(m.geometry); return; }
          const g = m.geometry;
          // 压缩后的位置是 16 位整数加节点上的缩放和平移。换成世界坐标的浮点数再挪到旧网格自己的坐标系里，
          // 不然变换的结果写回整数属性时会被截成整数
          const cast = (name: string) => {
            const a = g.getAttribute(name); const f = new THREE.BufferAttribute(new Float32Array(a.count * a.itemSize), a.itemSize);
            for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) f.setComponent(i, c, a.getComponent(i, c));
            return f;
        };
          g.setAttribute('position', cast('position'));
          if (g.getAttribute('normal')) g.setAttribute('normal', cast('normal'));
          // 两边的网格各有各的父节点变换
          g.applyMatrix4(s.mesh.matrixWorld.clone().invert().multiply(m.matrixWorld));
          stampId(g, s.index);
          g.computeBoundingBox(); g.computeBoundingSphere();
          s.mesh.geometry.dispose();
          s.mesh.geometry = g;
          const box = new THREE.Box3().setFromObject(s.mesh);
          s.center.copy(box.getCenter(s.center)); box.getSize(s.size); s.radius = Math.max(1, s.size.length() * 0.5);
          n++;
        });
        spare.forEach((g) => g.dispose());
        this.hiDone = true;
        this.onChange();
        return n;
      })().catch((e: unknown) => { this.hi = null; throw e; });
    }
    return this.hi;
  }

  private makeStage() {
    // 底座上方的一张平面同时画刻线、网格和足底阴影。按屏幕导数控制线宽，
    // 低视角看远端也保持连续，圆环无需额外的几何和绘制调用。
    const marks = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: `
        varying vec2 floorPos;
        void main() {
          floorPos = vec2(position.x, -position.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
        }`,
      fragmentShader: `
        varying vec2 floorPos;
        float stripe(float dist, float px) {
          return 1.0 - smoothstep(0.08, 1.0, abs(dist) / max(px, 0.01));
        }
        void main() {
          vec2 p = floorPos;
          float r = length(p);
          float px = fwidth(r);
          float outer = stripe(r - 465.0, px);
          float inner = stripe(r - 412.0, px);
          vec2 q = abs(p);
          float axis = min(min(q.x, q.y), abs(q.x - q.y) * 0.707);
          float spokes = stripe(axis, fwidth(axis));
          float ink = 0.54 * outer + 0.24 * inner
                    + 0.09 * (spokes + stripe(r - 228.0, px)) * step(r, 456.0);
          // 模型脚跟与前掌的落点不同，鞋尖略向外。
          vec2 foot = vec2(q.x - 95.0 - 0.10*p.y, p.y - 18.0) / vec2(59.0,145.0);
          float shadow = 0.60 * exp(-1.7*dot(foot,foot)) + 0.21 * exp(-r*r/36000.0);
          float alpha = ink + shadow * (1.0 - ink);
          gl_FragColor = vec4(vec3(0.34,0.59,0.54) * ink / max(alpha,0.001), alpha);
          #include <colorspace_fragment>
        }`,
    });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(960, 960), marks);
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = -1.2;
    shadow.renderOrder = -1; shadow.name = 'contact-shadow';
    this.overlayGroup.add(shadow);
    this.shadow = shadow;

    const base = this.studio.createStructMaterial();
    base.uniforms.uColor.value.set('#183438');
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(470, 496, 20, 96), base);
    disc.position.y = -12;
    this.stage.add(disc);
    this.overlayGroup.add(this.stage);
  }

  want(id: LayerId, on: boolean) {
    this.wanted[id] = on;
    if (on && this.state(id) !== 'ready') this.load(id).catch(() => {});
    this.applyVisibility();
  }

  isWanted(id: LayerId) { return this.wanted[id]; }

  setSkinOpacity(a: number) { this.skinOpacity = a; this.applyVisibility(); }

  /** 皮肤现在画不画。画的话，遮挡件下面的穴位和经线要挪到遮挡件表面 */
  get skinShown() { return this.wanted.skin && this.state('skin') === 'ready' && this.skinOpacity > 0.02; }

  /** 单独查看：只画满足条件的结构，皮肤、遮挡件、接触阴影都不画。传 null 回到平时 */
  setFilter(f: ((s: Structure) => boolean) | null) { this.filter = f; this.applyVisibility(); }

  /** 现在选中的单个结构 */
  setShown(ref: StructRef | null) { this.shown = ref; this.applyVisibility(); }

  /** 现在是不是在单独查看 */
  get solo() { return this.filter !== null; }

  /** 底座要不要画 */
  setStage(on: boolean) { if (on === this.stageOn) return; this.stageOn = on; this.applyVisibility(); }

  /** 肌肉层的不透明度。不到 1 时这一层按半透明画：不写深度，排在不透明的结构后面 */
  setMuscleOpacity(a: number) {
    this.muscleOpacity = a;
    const translucent = a < 0.99;
    for (const s of this.byLayer.muscle) {
      s.mat.uniforms.uOpacity.value = a;
      if (s.mat.transparent !== translucent) { s.mat.transparent = translucent; s.mat.depthWrite = !translucent; }
    }
    this.onChange();
  }

  /**
   * 拆解：把每个结构挪离原位。f 给出每个结构的位移（世界坐标，毫米）；传 null 全部归位。
   * 挪的是每个结构的 pivot（它的具名父节点，或者它自己），网格自己的变换不动。
   */
  place(f: ((s: Structure) => readonly [number, number, number]) | null) {
    const on = !!f;
    // 已经归位、又要它归位，就不用挨个再设一遍
    if (!on && !this.exploded) return;
    for (const s of this.structures) {
      const o = f ? f(s) : null;
      s.pivot.position.set(o?.[0] ?? 0, o?.[1] ?? 0, o?.[2] ?? 0);
    }
    if (on !== this.exploded) { this.exploded = on; this.applyVisibility(); } else this.onChange();
  }

  /** 现在画得出来的结构有多少个 */
  visibleCount() {
    let n = 0;
    for (const s of this.structures) if (s.mesh.visible && this.layers.get(s.layer)!.group.visible) n++;
    return n;
  }

  /** 皮肤画着的时候把整个人身算进去：皮肤自己不在 structures 里 */
  private static SKIN_BOX = new THREE.Box3(new THREE.Vector3(-270, 0, -150), new THREE.Vector3(270, 1712, 150));
  private static _v = new THREE.Vector3();

  /** 现在画得出来的结构合起来的包围盒（世界坐标，算上拆解挪开的位移）。什么都没有时原样返回传进来的空盒 */
  visibleBox(out: THREE.Box3): THREE.Box3 {
    out.makeEmpty();
    for (const s of this.structures) {
      if (!s.mesh.visible || !this.layers.get(s.layer)!.group.visible) continue;
      const cx = s.center.x + s.pivot.position.x, cy = s.center.y + s.pivot.position.y, cz = s.center.z + s.pivot.position.z;
      out.expandByPoint(Body._v.set(cx - s.size.x / 2, cy - s.size.y / 2, cz - s.size.z / 2));
      out.expandByPoint(Body._v.set(cx + s.size.x / 2, cy + s.size.y / 2, cz + s.size.z / 2));
    }
    if (!this.exploded && !this.filter && this.skinShown) out.union(Body.SKIN_BOX);
    return out;
  }

  /** 找一个引用指向的全部结构（六个内层里没有重名，通常只有一个） */
  structuresOf(ref: StructRef): Structure[] { return this.byLayer[ref.layer].filter((s) => s.name === ref.name); }

  /** 脏腑的高精度版换上了没有 */
  get hiReady() { return !!this.hiDone; }
  private hiDone = false;

  /**
   * 每个结构画不画，只在这里定。
   * 平时听图层开关；器官层里的“其他结构”听 extraOrgans，有整体表示的脏腑的分段只在被选中时画。
   * 单独查看时一律听过滤器。
   */
  applyVisibility() {
    const solo = this.filter !== null, filter = this.filter, shown = this.shown;
    // 单独查看时每一层只要加载完就摆出来，画不画由过滤器定；平时听图层开关的
    for (const L of this.layers.values()) L.group.visible = L.state === 'ready' && (solo || this.wanted[L.id]);
    // 单独查看、拆解的时候不画皮肤。不透明度原样留着，回来后照旧
    const shownSkin = !solo && !this.exploded && this.skinShown, a = this.skinOpacity, translucent = a < 0.999;
    const sm = this.studio.skinMat;
    // 不透明时皮肤按普通不透明物体画并写深度；半透明时不写深度，改由预通道提供深度
    if (sm.transparent !== translucent) { sm.transparent = translucent; sm.depthWrite = !translucent; sm.needsUpdate = true; }
    sm.uniforms.uOpacity.value = a;
    if (this.skinMesh) this.skinMesh.visible = shownSkin;
    if (this.skinPrepass) this.skinPrepass.visible = shownSkin && translucent;
    if (this.garment) this.garment.visible = shownSkin;
    // 接触阴影和底座：单独查看、拆解、拆解过三成之后都不画
    const ground = !solo && !this.exploded && this.stageOn;
    if (this.shadow) this.shadow.visible = ground;
    this.stage.visible = ground;
    // 选中的是一个分段时，它的整块让位：两者范围完全重合，一起画会打架
    const picked = shown ? this.structuresOf(shown)[0] : null;
    this.hideWholeOf = picked?.part ? picked.zangfu : null;
    for (const s of this.structures) {
      s.mesh.visible = filter ? filter(s) : !this.occluded.has(s) && this.shownNormally(s);
    }
    this.onChange();
  }

  /**
   * 不是单独查看的时候，一个结构按图层开关该不该画，不算“挡在前面的让路”那一条。
   * 器官层里的“其他结构”听 extraOrgans，有整体表示的脏腑的分段只在被选中时画。
   * 单独成一个方法：Viewer 算谁该让路的时候，要的就是“不让路的话它画不画”
   */
  shownNormally(s: Structure): boolean {
    return s.layer !== 'organ' || ((!s.extra || this.extraOrgans) && (!s.part || isRef(this.shown, s)) && !(s.whole && s.zangfu === this.hideWholeOf));
  }

  /** 离 p 最近的皮肤顶点的法线（世界坐标） */
  normalAt(p: THREE.Vector3): THREE.Vector3 | null {
    const V = this.skinV, N = this.skinN; if (!V || !N) return null;
    let best = Infinity, bi = -1;
    for (let i = 0; i < V.length; i += 3) {
      const dx = V[i] - p.x, dy = V[i + 1] - p.y, dz = V[i + 2] - p.z; const d = dx * dx + dy * dy + dz * dz;
      if (d < best) { best = d; bi = i; }
    }
    if (bi < 0 || best > 900) return null;
    return new THREE.Vector3(N[bi], N[bi + 1], N[bi + 2]).normalize();
  }

  /**
   * 皮肤和遮挡件：长按找穴的时候，射线打在这两样表面上的地方就算“点在身上的这里”。
   * 皮肤没画出来也照样拿它算：穴位本来就在皮肤上。
   */
  surface(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    if (this.skinMesh) out.push(this.skinMesh);
    if (this.garment) out.push(this.garment);
    return out;
  }

  /** 拾取穴位时，能挡住穴位的东西：皮肤显示时是皮肤和遮挡件，否则是看得见的内层 */
  occluders(): THREE.Object3D[] {
    if (this.skinShown) {
      const occ: THREE.Object3D[] = [];
      if (this.skinMesh) occ.push(this.skinMesh);
      if (this.garment) occ.push(this.garment);
      return occ;
    }
    return [...this.layers.values()].filter((l) => l.group.visible && l.id !== 'skin').map((l) => l.group);
  }

  dispose() {
    for (const s of this.structures) { s.mesh.geometry.dispose(); s.mat.dispose(); }
    const release = (o: THREE.Object3D) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      o.material.dispose();
    };
    this.stage.traverse(release);
    this.shadow?.traverse(release);
    this.depthMat.dispose();
  }
}
