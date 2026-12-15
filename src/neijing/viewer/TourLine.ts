// 循行线：循行走的那条线路单独画一层，只显示走过的那一段，头上发亮。内行支（经入体连到脏腑的那条）也用它画，是虚线。
// 粗线材质自带的样子不够用，编译着色器时给它打了个补丁：每个线段带上“全线走到百分之几了”，按进度把后面的扔掉。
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
  private uOn = { value: 1 };

  /**
   * pts 是这条线路的采样点，lifted 是每个点在遮挡件表面上的位置（皮肤显示时用），没有挪过的传 null。
   * dashed 为真画成虚线。
   */
  constructor(pts: Vec3[], lifted: (Vec3 | null)[], color: THREE.Color, dashed = false) {
    const cum = [0];
    for (let k = 1; k < pts.length; k++) {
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
    mat.polygonOffset = true; mat.polygonOffsetFactor = -3; mat.polygonOffsetUnits = -8;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTourT = this.uT; shader.uniforms.uTourHead = this.uHead; shader.uniforms.uTourOn = this.uOn;
      // 粗线的顶点着色器里 uv.x 在线段起点是 -1、终点是 1，折成 0 到 1 就是这一点在整条线上走到百分之几
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float iT0;\nattribute float iT1;\nvarying float vTourT;')
        .replace('#include <fog_vertex>', '#include <fog_vertex>\nvTourT = mix(iT0, iT1, uv.x * 0.5 + 0.5);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vTourT;\nuniform float uTourT;\nuniform float uTourHead;\nuniform float uTourOn;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nif (uTourOn > 0.5) {\n  if (vTourT > uTourT) discard;\n  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.99, 0.94), smoothstep(uTourT - uTourHead, uTourT, vTourT) * 0.85);\n}');
    };
    mat.customProgramCacheKey = () => 'neijing-tour-line';
    this.mat = mat;

    const line = new LineSegments2(geo, mat);
    line.renderOrder = 2;
    line.frustumCulled = false;
    if (dashed) line.computeLineDistances();
    // 头上发亮的一段大约 140 毫米，短线按比例占得多一些
    this.uHead.value = THREE.MathUtils.clamp(140 / total, 0.04, 0.6);
    this.line = line;
  }

  /** 皮肤显示时，遮挡件下面的那一截挪到遮挡件表面 */
  setLifted(on: boolean) { (this.line.geometry as LineSegmentsGeometry).setPositions(on ? this.lifted : this.raw); }
  setResolution(w: number, h: number, dpr: number) {
    this.dpr = dpr;
    this.mat.resolution.set(w, h);
    this.applyWidth();
  }
  setWidth(px: number) { this.width = px; this.applyWidth(); }
  private applyWidth() { this.mat.linewidth = this.width * this.dpr; }
  /** 走到全线百分之几；on 为假时整条都显示 */
  setProgress(t: number, on = true) { this.uT.value = Math.max(0, Math.min(1, t)); this.uOn.value = on ? 1 : 0; }
  setColor(c: THREE.Color) { this.mat.color.copy(c); }
  dispose() { this.line.geometry.dispose(); this.mat.dispose(); }
}
