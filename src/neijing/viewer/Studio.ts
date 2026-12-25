// 工作台观感的渲染管线，照 Z-Anatomy 的工作台设置复刻：
//   光照贴图（Matcap）+ 凹陷加暗（大结构用屏幕空间遮蔽，细部用屏幕空间曲率）+ 黑色轮廓线。
// 结构着色之后画皮肤、经线和穴位，共用场景深度。
// 第二遍同时记录结构编号、法线和深度，用于拾取、描边和凹陷加暗。
// 最后按需计算半分辨率遮蔽，再合成到屏幕。
// 着色那遍每个结构一个材质实例（颜色、压暗、高亮各不相同；着色器程序只有一份）。
// 编号不走材质：写在每个结构几何的顶点属性 aId 里，所以画编号那遍所有结构共用一个材质。
import * as THREE from 'three-next';
import { FullScreenQuad } from 'three-next/examples/jsm/postprocessing/Pass.js';
import { BG, DIM, GARMENT_COLOR, OUTLINE, SKIN_COLOR } from '../palette';

const LIGHT = /* glsl */ `
uniform sampler2D uMatcap;
uniform float uMode;
vec3 studioLight(vec3 N, vec3 V) {

  // 对照用：相机左上前方一盏主光，右后方一盏轮廓光，加上半球环境光和一点高光
  vec3 L1 = normalize(vec3(-0.5, 0.7, 0.8));
  vec3 L2 = normalize(vec3(0.8, 0.2, -0.6));
  float hemi = N.y * 0.5 + 0.5;
  vec3 l = mix(vec3(0.18,0.21,0.24),vec3(0.54,0.57,0.58),hemi);
  l += vec3(0.95, 0.93, 0.90) * max(dot(N, L1), 0.0) * 0.82;
  l += vec3(0.55, 0.62, 0.75) * max(dot(N, L2), 0.0) * 0.35;
  l += vec3(pow(max(dot(N, normalize(L1 + V)), 0.0), 24.0) * 0.22);
  // 近景下以视线为基准采样，避免画面边缘的高光错位。
  if (uMode > 0.5) {
    vec3 right = normalize(vec3(V.z, 0.0, -V.x));
    vec2 uv = vec2(dot(right, N), dot(cross(V, right), N));
    l = mix(l, texture2D(uMatcap, uv * 0.495 + 0.5).rgb, 0.78);
  }
  return l;
}`;

const STRUCT_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vV = mv.xyz;
  vN = normalMatrix * normal;
  gl_Position = projectionMatrix * mv;
}`;

const STRUCT_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uGlow;
uniform float uGlowK;
uniform float uTissue;
uniform float uDim;
uniform vec3 uDimColor;
uniform float uOpacity;
varying vec3 vN;
varying vec3 vV;
${LIGHT}
void main() {
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(-vV);
  vec3 light = studioLight(N, V);
  vec3 col = uColor * light;
  // 压暗：向背景灰靠
  col = mix(col, uDimColor * (0.6 + 0.4 * light), uDim * 0.8);
  // 高亮：向高亮色靠并整体提亮
  col = mix(col, uGlow * (0.45 + 0.55 * light), uGlowK * 0.7);
  col *= 1.0 + uGlowK * 0.18;
  // 组织的湿润高光与边缘的散射。骨面保持哑光。
  vec3 halfDir = normalize(V + normalize(vec3(-0.6,0.76,0.64)));
  float facing = clamp(dot(N,V),0.0,1.0);
  float sheen = pow(max(dot(N,halfDir),0.0),mix(16.0,64.0,uTissue));
  float scatter = max(0.0, dot(N,normalize(vec3(0.85,-0.2,-0.45))));
  col += uColor * vec3(0.26,0.09,0.055) * scatter * uTissue * (1.0-uDim);
  float rim = pow(1.0-facing,3.0);
  col += (1.0-uDim) * (vec3(0.96,0.81,0.68)*sheen*mix(0.025,0.15,uTissue)
       + (vec3(0.028,0.058,0.062)+uColor*0.18*uTissue)*rim);
  gl_FragColor = vec4(col, uOpacity);
  #include <colorspace_fragment>
}`;

// 编号走几何里的顶点属性 aId（每顶点相同的 RGB，归一化的 8 位值）：编号加一拆成低八位和高八位
const ID_VERT = /* glsl */ `
attribute vec3 aId;
varying vec3 vId;
varying vec3 vN;
void main() {
  vId = aId;
  vN = normalMatrix * normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const ID_FRAG = /* glsl */ `
varying vec3 vId;
varying vec3 vN;
layout(location = 1) out vec4 outNormal;
void main() {
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  gl_FragColor = vec4(vId, 1.0);
  outNormal = vec4(N * 0.5 + 0.5, 1.0);
}`;

const SKIN_VERT = STRUCT_VERT;
const SKIN_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec3 vN;
varying vec3 vV;
${LIGHT}
void main() {
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(-vV);
  float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.2);
  vec3 col = uColor * studioLight(N, V);
  // 掠射角更实一点，把身体轮廓勾出来；轮廓处再略提亮
  float a = uOpacity + fres * 0.62 * (1.0 - uOpacity);
  col *= mix(vec3(0.64,1.06,1.07), vec3(1.0), uOpacity);
  float soft = 0.5 + 0.5 * dot(N, normalize(vec3(-0.4,0.6,0.7)));
  col = mix(col, uColor * vec3(0.66,0.94,0.90) * (0.34 + 0.68 * soft), 0.16);
  // 主光一侧保留暖色，背光侧用冷色勾边，透明区域保留脏腑颜色。
  float key = smoothstep(-0.65,0.85,dot(N,normalize(vec3(-0.8,0.5,0.3))));
  vec3 edge = mix(vec3(0.08,0.28,0.31),vec3(0.28,0.35,0.24),key);
  col += edge * fres * (1.0 - 0.8*uOpacity);
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
  #include <colorspace_fragment>
}`;

// 深度纹理里的值还原成到相机的距离（毫米）
const DEPTH_GLSL = /* glsl */ `
uniform sampler2D uDepth;
uniform vec2 uProjScale;
uniform vec2 uProjOffset;
uniform float uNear;
uniform float uFar;
float viewDepth(vec2 uv) {
  float d = texture2D(uDepth, uv).x;
  float z = 2.0 * uNear * uFar / (uFar + uNear - (d * 2.0 - 1.0) * (uFar - uNear));
  return z;
}
vec3 viewPos(vec2 uv, float z) {
  return vec3((uv * 2.0 - 1.0 + uProjOffset) / uProjScale * z, -z);
}`;

// 屏幕空间遮蔽：沿法线的半球里撒采样点，看有多少被前面的表面挡住
const AO_FRAG = /* glsl */ `
uniform sampler2D uNormal;
uniform vec2 uFullTexel;
uniform float uRadius;
varying vec2 vUv;
${DEPTH_GLSL}
const vec3 K0 = vec3(-0.30, -0.64, 0.52), K1 = vec3(0.62, -0.44, 0.52), K2 = vec3(-0.56, 0.38, 0.60), K3 = vec3(0.44, 0.58, 0.56);
const vec3 K4 = vec3(-0.72, -0.12, 0.46), K5 = vec3(0.72, -0.05, 0.45), K6 = vec3(-0.02, 0.75, 0.52), K7 = vec3(0.10, -0.78, 0.48);
const vec3 K8 = vec3(-0.90, 0.22, 0.20), K9 = vec3(0.86, 0.32, 0.22), K10 = vec3(-0.22, -0.92, 0.18), K11 = vec3(0.24, 0.90, 0.20);
void main() {
  vec4 n4 = texture2D(uNormal, vUv);
  if (n4.a < 0.5) { gl_FragColor = vec4(0.0); return; }
  vec3 N = normalize(n4.xyz * 2.0 - 1.0);
  float zc = viewDepth(vUv);
  vec3 P = viewPos(vUv, zc);
  vec3 up = abs(N.y) < 0.98 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 T = normalize(cross(up, N));
  vec3 B = cross(N, T);
  // 每个像素换一个转角，打散采样图案
  float a = 6.2831853 * fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  vec2 ca = vec2(cos(a), sin(a));
  mat2 R = mat2(ca.x, ca.y, -ca.y, ca.x);
  float occ = 0.0;
  vec3 K[12];
  K[0] = K0; K[1] = K1; K[2] = K2; K[3] = K3; K[4] = K4; K[5] = K5; K[6] = K6; K[7] = K7; K[8] = K8; K[9] = K9; K[10] = K10; K[11] = K11;
  for (int i = 0; i < 12; i++) {
    vec3 k = K[i];
    k.xy = R * k.xy;
    vec3 S = P + (T * k.x + B * k.y + N * k.z) * uRadius;
    float zs = -S.z;
    vec2 suv = ((S.xy / zs) * uProjScale - uProjOffset) * 0.5 + 0.5;
    if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) continue;
    float zd = viewDepth(suv);
    // 采样点被更近的表面挡住才算遮蔽；挡得太远的不算，免得物体边缘发黑
    float range = smoothstep(0.0, 1.0, uRadius / max(abs(zd - zs), 0.001));
    occ += step(zd + 0.6, zs) * range;
  }
  // 合成时以遮蔽量压暗，空旷处为零。
  gl_FragColor = vec4(vec3(occ / 12.0), 1.0);
}`;

const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D uColor;
uniform sampler2D uId;
uniform sampler2D uAO;
uniform vec2 uTexel;
uniform vec2 uAoTexel;
uniform float uPx;
uniform float uAoStrength;
uniform float uCavity;
uniform float uOutline;
uniform vec3 uOutlineColor;
uniform vec3 uBgCenter;
uniform vec3 uBgEdge;
uniform float uAspect;
varying vec2 vUv;
${DEPTH_GLSL}
float idOf(vec2 uv) {
  vec4 t = texture2D(uId, uv);
  return floor(t.r * 255.0 + 0.5) + floor(t.g * 255.0 + 0.5) * 256.0;
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// 这个像素要不要描边：邻居是背景（a < 0.5），或者邻居是另一个结构且编号更小
float edgeTo(float a, float id) {
  return max(1.0 - step(0.5, a), (1.0 - step(abs(a - id), 0.5)) * step(a + 0.5, id));
}
void main() {
  vec4 base = texture2D(uColor, vUv);
  // 轮廓跨过背景时才取相邻像素，直接混合预乘颜色和透明度。
  // 平坦背景和模型内部不做全屏模糊。
  float coverage = fwidth(base.a);
  if (coverage > 0.15 && uPx < 1.5) {
    vec2 x = vec2(uTexel.x, 0.0), y = vec2(0.0, uTexel.y);
    vec4 around = texture2D(uColor, vUv-x) + texture2D(uColor, vUv+x)
                + texture2D(uColor, vUv-y) + texture2D(uColor, vUv+y);
    if (min(base.a, around.a * 0.25) < 0.24) base = mix(base, around * 0.25, 0.36);
  }
  float id = idOf(vUv);
  float isBody = step(0.5, id) * base.a;
  // 遮蔽：四个点平均，顺带把半分辨率的噪点抹平
  float ao = 0.0;
  if (uAoStrength > 0.001) {
    ao = texture2D(uAO, vUv + uAoTexel * vec2(-0.6, -0.6)).r + texture2D(uAO, vUv + uAoTexel * vec2(0.6, -0.6)).r
           + texture2D(uAO, vUv + uAoTexel * vec2(-0.6, 0.6)).r + texture2D(uAO, vUv + uAoTexel * vec2(0.6, 0.6)).r;
    ao *= 0.25;
  }
  // 曲率：同一结构内，中心比对角四个点远多少。远就是凹陷，近就是凸起。两个尺度叠加。
  float cavity = 0.0;
  if (uCavity > 0.001 && isBody > 0.5) {
    float lc = log(viewDepth(vUv));
    for (int s = 0; s < 2; s++) {
      float r = s == 0 ? 1.0 : 3.0;
      vec2 o = uTexel * uPx * r;
      float acc = 0.0; float n = 0.0;
      vec2 dirs[4];
      dirs[0] = vec2(1.0, 1.0); dirs[1] = vec2(-1.0, 1.0); dirs[2] = vec2(1.0, -1.0); dirs[3] = vec2(-1.0, -1.0);
      for (int i = 0; i < 4; i++) {
        vec2 uv2 = vUv + dirs[i] * o;
        if (idOf(uv2) == id) { acc += log(viewDepth(uv2)); n += 1.0; }
      }
      if (n > 0.5) {
        float lap = acc / n - lc;
        cavity += clamp(lap * (s == 0 ? 2600.0 : 700.0), -1.0, 1.0);
      }
    }
    cavity *= 0.5;
  }
  // 轮廓线：邻居是背景或编号更小的结构，本像素描边。这样一条边只描一侧，线宽恒定
  float line = 0.0;
  if (uOutline > 0.001 && isBody > 0.5) {
    vec2 o = uTexel * uPx;
    float a1 = idOf(vUv + vec2(o.x, 0.0)), a2 = idOf(vUv - vec2(o.x, 0.0)), a3 = idOf(vUv + vec2(0.0, o.y)), a4 = idOf(vUv - vec2(0.0, o.y));
    line = max(max(edgeTo(a1, id), edgeTo(a2, id)), max(edgeTo(a3, id), edgeTo(a4, id)));
  }
  vec3 col = base.rgb;
  col *= 1.0 - ao * uAoStrength * isBody;
  col *= 1.0 - max(-cavity, 0.0) * uCavity * 0.55;
  col *= 1.0 + max(cavity, 0.0) * uCavity * 0.16;
  col = mix(col, uOutlineColor, line * uOutline);
  // 背景：屏幕径向渐变，中心偏上一点，加一点抖动防色带
  vec2 q = (vUv - vec2(0.51, 0.57)) * vec2(uAspect, 1.0);
  vec3 bg = mix(uBgCenter, uBgEdge, smoothstep(0.08, 1.05, length(q) * 1.15));
  // 透明叠加层已经按 alpha 混过一次，不能再次将其颜色乘以 alpha。
  bg += (hash(gl_FragCoord.xy) - 0.5) * 0.0012;
  col += bg * (1.0 - base.a);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export interface CompositeOpts {
  ao: number; cavity: number; outline: number;
}

export class Studio {
  /** 画结构编号用的材质，所有结构共用（编号在各自行几何的属性里） */
  readonly idMat: THREE.ShaderMaterial;
  readonly skinMat: THREE.ShaderMaterial;
  readonly garmentMat: THREE.ShaderMaterial;
  /** 所有材质共用的几个参数对象：换光照贴图时改这里，每个结构的材质、皮肤一起变 */
  private shared: { uMatcap: THREE.IUniform; uMode: THREE.IUniform; uDimColor: THREE.IUniform };
  private rtScene!: THREE.WebGLRenderTarget;
  private rtId!: THREE.WebGLRenderTarget;
  private rtAO!: THREE.WebGLRenderTarget;
  private aoMat: THREE.ShaderMaterial;
  private compMat: THREE.ShaderMaterial;
  private quad: FullScreenQuad;
  w = 1; h = 1;
  near = 20; far = 30000;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.shared = {
      uMatcap: { value: null },
      uMode: { value: 0 },
      uDimColor: { value: new THREE.Color(DIM) },
    };
    this.idMat = new THREE.ShaderMaterial({ vertexShader: ID_VERT, fragmentShader: ID_FRAG, side: THREE.DoubleSide });
    this.skinMat = new THREE.ShaderMaterial({ vertexShader: SKIN_VERT, fragmentShader: SKIN_FRAG, transparent: true, depthWrite: false, side: THREE.FrontSide,
      uniforms: { uMatcap: this.shared.uMatcap, uMode: this.shared.uMode, uColor: { value: new THREE.Color(SKIN_COLOR) }, uOpacity: { value: 1 } } });
    this.garmentMat = new THREE.ShaderMaterial({ vertexShader: SKIN_VERT, fragmentShader: SKIN_FRAG, side: THREE.DoubleSide,
      uniforms: { uMatcap: this.shared.uMatcap, uMode: this.shared.uMode, uColor: { value: new THREE.Color(GARMENT_COLOR) }, uOpacity: { value: 1 } } });

    const depth = (w: number, h: number) => new THREE.DepthTexture(w, h, THREE.FloatType);
    // 结构和叠加层画在这张图里：sRGB 的 8 位图，深灰底上的渐变不会出色带
    this.rtScene = new THREE.WebGLRenderTarget(1, 1, { depthTexture: depth(1, 1), depthBuffer: true });
    this.rtScene.texture.colorSpace = THREE.SRGBColorSpace;
    // 附件 0 保持最近邻采样，避免编号插值；附件 1 仍用线性采样。
    this.rtId = new THREE.WebGLRenderTarget(1, 1, { count: 2, depthTexture: depth(1, 1) });
    this.rtId.texture.minFilter = THREE.NearestFilter; this.rtId.texture.magFilter = THREE.NearestFilter;
    this.rtAO = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });

    const shared = {
      uDepth: { value: this.rtId.depthTexture }, uProjScale: { value: new THREE.Vector2(1, 1) }, uProjOffset: { value: new THREE.Vector2() }, uNear: { value: this.near }, uFar: { value: this.far },
    };
    this.aoMat = new THREE.ShaderMaterial({
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: AO_FRAG, depthTest: false, depthWrite: false,
      uniforms: { ...shared, uNormal: { value: this.rtId.textures[1] }, uFullTexel: { value: new THREE.Vector2(1, 1) }, uRadius: { value: 16 } },
    });
    this.compMat = new THREE.ShaderMaterial({
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: COMPOSITE_FRAG, depthTest: false, depthWrite: false,
      uniforms: {
        ...shared, uColor: { value: this.rtScene.texture }, uId: { value: this.rtId.texture }, uAO: { value: this.rtAO.texture },
        uTexel: { value: new THREE.Vector2(1, 1) }, uAoTexel: { value: new THREE.Vector2(1, 1) }, uPx: { value: 1 },
        uAoStrength: { value: 0.85 }, uCavity: { value: 0.6 }, uOutline: { value: 1 }, uOutlineColor: { value: new THREE.Color(OUTLINE) },
        uBgCenter: { value: new THREE.Color(BG.center) }, uBgEdge: { value: new THREE.Color(BG.edge) }, uAspect: { value: 1 },
      },
    });
    this.quad = new FullScreenQuad(this.compMat);
  }

  /**
   * 给一个结构新建着色材质。每结构一个实例：three 对连着画的同一个材质不会重新上传参数，
   * 所以“共用一个材质、画之前再改颜色”行不通，后画的会把前面的颜色盖掉。
   * 光照贴图和压暗色是指向共享对象的引用，换贴图时不用逐个改。着色器代码都一样，程序在显卡上只有一份。
   */
  createStructMaterial(tissue = 0): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      vertexShader: STRUCT_VERT, fragmentShader: STRUCT_FRAG, side: THREE.DoubleSide,
      uniforms: {
        uMatcap: this.shared.uMatcap, uMode: this.shared.uMode, uDimColor: this.shared.uDimColor,
        uTissue: { value: tissue }, uColor: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uGlowK: { value: 0 }, uDim: { value: 0 },
        // 不透明度。平时都是 1；肌肉层可以调低，半透明时看得见里面的骨骼和脏腑（材质的 transparent 由 Body 管）
        uOpacity: { value: 1 },
      },
    });
  }

  /** 换光照贴图；传 null 退回普通灯光 */
  setMatcap(tex: THREE.Texture | null) {
    this.shared.uMatcap.value = tex;
    this.shared.uMode.value = tex ? 1 : 0;
  }

  setSize(w: number, h: number, dpr = 1) {
    this.w = Math.max(1, Math.floor(w)); this.h = Math.max(1, Math.floor(h));
    const aw = Math.max(1, Math.floor(this.w / 2)), ah = Math.max(1, Math.floor(this.h / 2));
    this.rtScene.setSize(this.w, this.h); this.rtId.setSize(this.w, this.h); this.rtAO.setSize(aw, ah);
    const u = this.compMat.uniforms;
    u.uTexel.value.set(1 / this.w, 1 / this.h);
    u.uAoTexel.value.set(1 / aw, 1 / ah);
    u.uAspect.value = this.w / this.h;
    // 轮廓线和曲率按屏幕像素算；屏幕像素密度高时按比例放大，看上去才一样粗
    u.uPx.value = Math.max(1, Math.round(dpr));
    this.aoMat.uniforms.uFullTexel.value.set(1 / this.w, 1 / this.h);
  }

  /** 相机的投影参数变了之后调一次 */
  setCamera(cam: THREE.PerspectiveCamera) {
    const e = cam.projectionMatrix.elements;
    // 透视投影的缩放，可能带着镜头偏移，按未被偏移的部分还原
    const sx = e[0], sy = e[5];
    this.near = cam.near; this.far = cam.far;
    for (const m of [this.aoMat, this.compMat]) {
      const u = m.uniforms;
      u.uProjScale.value.set(sx, sy); u.uProjOffset.value.set(e[8], e[9]); u.uNear.value = cam.near; u.uFar.value = cam.far;
    }
  }

  setEffects(e: CompositeOpts, radius: number) {
    const u = this.compMat.uniforms;
    u.uAoStrength.value = e.ao; u.uCavity.value = e.cavity; u.uOutline.value = e.outline;
    this.aoMat.uniforms.uRadius.value = radius;
  }

  /** 结构的编号图，点选结构时读像素用 */
  get idTarget() { return this.rtId; }

  /**
   * 画一帧。structGroup 是不透明的人体结构；overlayGroup 是皮肤、经线、穴位，画在结构后面并共用深度。
   */
  render(structGroup: THREE.Scene, overlayGroup: THREE.Scene, camera: THREE.Camera, effects: CompositeOpts, aoRadius = 16) {
    const r = this.renderer;
    this.setEffects(effects, aoRadius);
    r.setRenderTarget(this.rtScene);
    r.setClearColor(0x000000, 0);
    if (!r.autoClear) r.clear(true, true, false);
    r.render(structGroup, camera);
    const ac = r.autoClear; r.autoClear = false;
    r.render(overlayGroup, camera);
    r.autoClear = ac;
    // 一次提交同时写入编号和法线，共享深度。
    structGroup.overrideMaterial = this.idMat;
    r.setRenderTarget(this.rtId);
    r.setClearColor(0x000000, 0);
    if (!r.autoClear) r.clear(true, true, false);
    r.render(structGroup, camera);
    structGroup.overrideMaterial = null;
    // 遮蔽，合成
    const needAo = effects.ao > 0.001;
    if (needAo) {
      r.setRenderTarget(this.rtAO);
      this.quad.material = this.aoMat;
      this.quad.render(r);
    }
    r.setRenderTarget(null);
    this.quad.material = this.compMat;
    this.compMat.uniforms.uAoStrength.value = needAo ? effects.ao : 0;
    this.quad.render(r);
    r.setClearColor(BG.edge, 1);
  }

  dispose() {
    this.rtScene.dispose(); this.rtId.dispose(); this.rtAO.dispose();
    this.idMat.dispose(); this.skinMat.dispose(); this.garmentMat.dispose();
    this.aoMat.dispose(); this.compMat.dispose();
  }
}
