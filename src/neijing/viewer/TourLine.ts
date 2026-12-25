// 循行线：循行走的那条线路单独画一层，未走过的段压暗，头上发亮。内行支（经入体连到脏腑的那条）也用它画，是虚线。
// 粗线材质自带的样子不够用，编译着色器时给它打了个补丁：每个线段带上“全线走到百分之几了”，按进度改变明暗。
import * as THREE from 'three-next';
import { LineSegments2 } from 'three-next/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three-next/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three-next/examples/jsm/lines/LineMaterial.js';
import type { Vec3 } from '../types';

export class TourLine {
  readonly line: LineSegments2;
  private mat: LineMaterial;
  private raw: number[] = [];
  private lifted: number[] = [];
  private width = 1.6;
  private dpr = 1;
  /** 走到全线百分之几（0 到 1）、头上多长一段发亮、按不按进度裁剪 */
  private uT = { value: 0 };
  private uHead = { value: 0.12 };
  private uDirection = { value: 0 };
  private uOn = { value: 1 };

  /**
   * pts 是这条线路的采样点，lifted 是每个点在遮挡件表面上的位置（皮肤显示时用），没有挪过的传 null。
   * dashed 为真画成虚线。
   */
  constructor(pts: Vec3[], lifted: (Vec3 | null)[], color: THREE.Color, dashed = false, distances?: number[]) {
    const cum = distances ?? [0];
    for (let k = 1; !distances && k < pts.length; k++) {
      const a = pts[k - 1], b = pts[k];
      cum.push(cum[k - 1] + Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
    }
    const total = cum[cum.length - 1] || 1;
    const t0: number[] = [], t1: number[] = [];
    for (let k = 0; k + 1 < pts.length; k++) {
      this.raw.push(...pts[k], ...pts[k + 1]);
      this.lifted.push(...(lifted[k] ?? pts[k]), ...(lifted[k + 1] ?? pts[k + 1]));
      t0.push(cum[k] / total); t1.push(cum[k + 1] / total);
    }
    const geo = new LineSegmentsGeometry();
    geo.setPositions(this.raw);
    geo.setAttribute('iT0', new THREE.InstancedBufferAttribute(new Float32Array(t0), 1));
    geo.setAttribute('iT1', new THREE.InstancedBufferAttribute(new Float32Array(t1), 1));

    const mat = new LineMaterial({ color, linewidth: this.width, worldUnits: false, dashed, dashSize: 26, gapSize: 16 });
    if (dashed) { mat.depthTest = false; mat.depthWrite = false; mat.transparent = true; }
    mat.polygonOffset = true; mat.polygonOffsetFactor = -3; mat.polygonOffsetUnits = -8;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTourT = this.uT; shader.uniforms.uTourHead = this.uHead; shader.uniforms.uTourOn = this.uOn;
      shader.uniforms.uTourDirection = this.uDirection;
      // 粗线的顶点着色器里 uv.y 在线段起点是 -1、终点是 1，折成 0 到 1 就是这一点在整条线上走到百分之几
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float iT0;\nattribute float iT1;\nvarying float vTourT;')
        .replace('#include <fog_vertex>', '#include <fog_vertex>\nvTourT = mix(iT0, iT1, clamp(uv.y * 0.5 + 0.5, 0.0, 1.0));');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
varying float vTourT;
uniform float uTourT;
uniform float uTourHead;
uniform float uTourOn;
uniform float uTourDirection;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
if (uTourOn > 0.5) {
  vec3 ink = diffuseColor.rgb;
  float delta = uTourT - vTourT;
  float core = 1.0 - smoothstep(0.18, 1.0, abs(vUv.x));
  vec3 passed = mix(ink * 0.68, ink + vec3(0.13, 0.11, 0.07), core);
  diffuseColor.rgb = delta < 0.0 ? mix(ink * 0.20, vec3(0.09,0.14,0.15),0.25) : passed;
  // 两道短亮纹跟随实际路程，反向步进时拖尾换边，到站自动收起。
  float d = delta * uTourDirection / uTourHead;
  if (uTourDirection != 0.0 && d >= 0.0 && d < 1.0) {
    float crest = 1.0 - smoothstep(0.0, 0.45, d);
    float ripple = 1.0 - smoothstep(0.0, 0.16, abs(d - 0.58));
    float light = (crest + ripple * 0.5) * (0.48 + 0.52 * core);
    diffuseColor.rgb = mix(passed, vec3(1.0, 0.96, 0.76), light);
  }
}`);
    };
    mat.customProgramCacheKey = () => 'neijing-tour-line';
    this.mat = mat;

    const line = new LineSegments2(geo, mat);
    line.renderOrder = dashed ? 5 : 2;
    line.frustumCulled = false;
    if (dashed) line.computeLineDistances();
    // 头上发亮的一段大约 80 毫米，短线按比例占得多一些
    this.uHead.value = THREE.MathUtils.clamp(80 / total, 0.01, 0.6);
    this.line = line;
  }

  /** 皮肤显示时，遮挡件下面的那一截挪到遮挡件表面 */
  setLifted(on: boolean) { (this.line.geometry as LineSegmentsGeometry).setPositions(on ? this.lifted : this.raw); }
  setResolution(w: number, h: number, dpr: number) {
    this.dpr = dpr;
    this.mat.resolution.set(w, h);
    this.applyWidth();
  }
  setWidth(px: number) { if (px === this.width) return; this.width = px; this.applyWidth(); }
  private applyWidth() { this.mat.linewidth = this.width * this.dpr; }
  /** 走到全线百分之几；on 为假时整条都显示 */
  setProgress(t: number, on = true, direction = 0) {
    this.uT.value = Math.max(0, Math.min(1, t));
    this.uOn.value = on ? 1 : 0;
    this.uDirection.value = direction;
  }
  setColor(c: THREE.Color) { this.mat.color.copy(c); }
  dispose() { this.line.geometry.dispose(); this.mat.dispose(); }
}
