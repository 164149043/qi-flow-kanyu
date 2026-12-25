// 穴位点：朝向相机的搪瓷圆片。大小跟着约 5 毫米的真实尺寸走，并夹在一个像素范围内，
// 所以从全身到一只手都看得清。单采样渲染目标用透明混合平滑边缘，保留深度测试。
// 第二套材质把穴位编号写进颜色，给显卡拾取用。移植自 Acu361 的 viewer/points.ts，为深底换了描边色。
import * as THREE from 'three-next';

const VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iColor;
attribute float iSize;
attribute float iFlag;
attribute float iId;
uniform float uWorld;
uniform float uPixelRatio;
uniform float uMinPx;
uniform float uMaxPx;
uniform float uProjScale;
uniform vec2 uPxToNdc;
uniform float uLift;
uniform float uPick;
varying vec2 vUv;
varying vec3 vColor;
varying float vFlag;
varying float vPx;
varying float vId;
void main() {
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  bool ortho = projectionMatrix[2][3] == 0.0;
  vec3 toCam = ortho ? vec3(0.0, 0.0, 1.0) : normalize(-mv.xyz);
  mv.xyz += toCam * uLift;
  vec4 clip = projectionMatrix * mv;
  float w = ortho ? 1.0 : -mv.z;
  float px = clamp(uWorld * uProjScale / w, uMinPx * uPixelRatio, uMaxPx * uPixelRatio) * iSize;
  if (iFlag > 0.5 && iFlag < 1.5) px *= 1.9;
  // 拾取时只写中心附近的编号。整块放大会让邻穴的编号被较近的圆片覆盖。
  if (uPick > 0.5) px = clamp(px, 3.0 * uPixelRatio, 5.0 * uPixelRatio) * step(0.001, iSize);
  vPx = px;
  vUv = position.xy * 2.0;
  vColor = iColor;
  vFlag = iFlag;
  vId = iId;
  clip.xy += position.xy * px * uPxToNdc * clip.w;
  gl_Position = clip;
}`;

const FRAG = /* glsl */ `
uniform float uPixelRatio;
uniform vec3 uRim;
uniform vec3 uInk;
uniform vec3 uRing;
uniform float uStyle;
varying vec2 vUv;
varying vec3 vColor;
varying float vFlag;
varying float vPx;
varying float vId;
float band(float d, float a, float b, float aa) { return smoothstep(a - aa, a, d) * (1.0 - smoothstep(b - aa, b, d)); }
void main() {
  float d = length(vUv);
  float aa = 2.4 / max(vPx, 1.0);
  float alpha;
  vec3 col;
  if (uStyle > 0.5) {
    alpha = 1.0 - smoothstep(1.0 - aa, 1.0, d);
    col = mix(uRim, vColor, smoothstep(0.52 - aa, 0.52, d));
    col = mix(col, uInk, smoothstep(0.92 - aa, 0.98, d) * 0.6);
  } else {
    bool sel = vFlag > 0.5 && vFlag < 1.5;
    float dotPx = sel ? vPx * 0.56 : vPx;
    float r = sel ? d / 0.56 : d;
    float raa = 2.0 / max(dotPx, 1.0);
    float edge = 1.0 - smoothstep(1.0 - raa, 1.0, r);
    // 亮边约占直径的 14%，至少 1 像素
    float rim = 1.0 - clamp(dotPx * 0.14, 0.9, 2.4) * 2.0 / max(dotPx, 1.0);
    vec3 core = vColor * (1.20 - 0.42 * r * r);
    float hl = 1.0 - smoothstep(0.0, 0.42, length(vUv / (sel ? 0.56 : 1.0) - vec2(-0.26, 0.30)));
    core = mix(core, vec3(1.0), hl * 0.48);
    col = mix(core, uRim, smoothstep(rim - raa * 0.6, rim, r));
    col = mix(col, uInk, smoothstep(1.0 - 1.6 * raa, 1.0 - 0.3 * raa, r) * 0.42);
    // 远景的小点减少白边，只在选中或放大时保留完整的亮环。
    if (!sel) col = mix(core, col, smoothstep(3.0,10.0,vPx / uPixelRatio));
    alpha = edge;
    if (sel) {
      float ring = band(d, 0.80, 0.97, aa);
      float halo = band(d, 0.56, 0.80, aa);
      col = mix(col, uRim, halo * 0.85);
      col = mix(col, uRing, ring);
      alpha = max(edge, max(ring, halo * 0.85));
    }
  }
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}`;

const PICK_FRAG = /* glsl */ `
varying vec2 vUv;
varying float vId;
void main() {
  if (length(vUv) > 1.0) discard;
  float id = vId + 1.0;
  gl_FragColor = vec4(mod(id, 256.0) / 255.0, floor(id / 256.0) / 255.0, 0.0, 1.0);
}`;

export interface PointStyle { worldMm: number; minPx: number; maxPx: number; lift: number; style?: number }

export class PointCloud {
  readonly mesh: THREE.Mesh;
  readonly pickMesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly pickMaterial: THREE.ShaderMaterial;
  readonly count: number;
  private pos: THREE.InstancedBufferAttribute;
  private col: THREE.InstancedBufferAttribute;
  private size: THREE.InstancedBufferAttribute;
  private flag: THREE.InstancedBufferAttribute;

  constructor(positions: Float32Array, colors: Float32Array, style: PointStyle) {
    this.count = positions.length / 3;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.pos = new THREE.InstancedBufferAttribute(positions, 3);
    this.col = new THREE.InstancedBufferAttribute(colors, 3);
    this.size = new THREE.InstancedBufferAttribute(new Float32Array(this.count).fill(1), 1);
    this.flag = new THREE.InstancedBufferAttribute(new Float32Array(this.count), 1);
    const ids = new Float32Array(this.count); for (let i = 0; i < this.count; i++) ids[i] = i;
    geo.setAttribute('iPos', this.pos); geo.setAttribute('iColor', this.col); geo.setAttribute('iSize', this.size);
    geo.setAttribute('iFlag', this.flag); geo.setAttribute('iId', new THREE.InstancedBufferAttribute(ids, 1));
    geo.instanceCount = this.count;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 860, 0), 1200);
    const uniforms = {
      uPixelRatio: { value: 1 }, uWorld: { value: style.worldMm }, uMinPx: { value: style.minPx }, uMaxPx: { value: style.maxPx },
      uProjScale: { value: 1 }, uPxToNdc: { value: new THREE.Vector2(0.001, 0.001) }, uLift: { value: style.lift }, uPick: { value: 0 },
      uRim: { value: new THREE.Color('#f4f0e8') }, uInk: { value: new THREE.Color('#173238') }, uRing: { value: new THREE.Color('#ffe9ad') },
      uStyle: { value: style.style || 0 },
    };
    this.material = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: true });
    this.pickMaterial = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: PICK_FRAG,
      uniforms: { ...uniforms, uPick: { value: 1 } },
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.pickMesh = new THREE.Mesh(geo, this.pickMaterial);
    this.pickMesh.frustumCulled = false;
  }

  /** 将当前焦平面上的穴位半径折回 CSS 像素，全身视角也保留可点范围。 */
  pickRadius(distance: number) {
    const u = this.material.uniforms;
    const px = u.uWorld.value * u.uProjScale.value / (2 * distance * u.uPixelRatio.value);
    return THREE.MathUtils.clamp(px, 7, 10);
  }

  setPixelRatio(dpr: number) { this.material.uniforms.uPixelRatio.value = dpr; }

  /** 每帧：按相机和视口换算像素 */
  setView(camera: THREE.Camera, viewportPx: { w: number; h: number }, ndcPx?: { w: number; h: number }) {
    const P = (camera as THREE.PerspectiveCamera).projectionMatrix.elements;
    let p11 = P[5];
    const cam = camera as THREE.PerspectiveCamera | THREE.OrthographicCamera;
    if (cam.view?.enabled) p11 = p11 * cam.view.height / cam.view.fullHeight;
    const u = this.material.uniforms;
    u.uProjScale.value = p11 * viewportPx.h * 0.5;
    const n = ndcPx || viewportPx;
    u.uPxToNdc.value.set(2 / n.w, 2 / n.h);
  }
  setPositions(p: Float32Array) { (this.pos.array as Float32Array).set(p); this.pos.needsUpdate = true; }
  get positions(): Float32Array { return this.pos.array as Float32Array; }
  get colors(): Float32Array { return this.col.array as Float32Array; }
  get sizes(): Float32Array { return this.size.array as Float32Array; }
  get flags(): Float32Array { return this.flag.array as Float32Array; }
  /** 直接改过 colors、sizes、flags 之后调一次，一次性上传 */
  commit() { this.col.needsUpdate = true; this.size.needsUpdate = true; this.flag.needsUpdate = true; }
  setStyle(s: Partial<PointStyle>) {
    const u = this.material.uniforms;
    if (s.worldMm !== undefined) u.uWorld.value = s.worldMm;
    if (s.minPx !== undefined) u.uMinPx.value = s.minPx;
    if (s.maxPx !== undefined) u.uMaxPx.value = s.maxPx;
    if (s.lift !== undefined) u.uLift.value = s.lift;
  }
}
