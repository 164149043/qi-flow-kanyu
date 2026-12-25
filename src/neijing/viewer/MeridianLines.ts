// 经线：每条经一个屏幕空间粗线对象（左右两侧、所有分段）。位置有两套：一套贴在皮肤上，
// 一套把遮挡件下面的采样点挪到了遮挡件表面。移植自 Acu361 的 viewer/lines.ts，加了按状态改颜色。
import * as THREE from 'three-next';
import { LineSegments2 } from 'three-next/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three-next/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three-next/examples/jsm/lines/LineMaterial.js';
import type { Atlas } from '../types';
import { MERIDIANS } from '../core/tables';

interface Item { line: LineSegments2; mat: LineMaterial; raw: Float32Array; lifted: Float32Array; base: THREE.Color; state: number }

export type LineState = 0 | 0.5 | 1 | 2;

export class MeridianLines {
  readonly group = new THREE.Group();
  readonly items = new Map<string, Item>();
  private width = 1.6;
  private dpr = 1;

  constructor(atlas: Atlas) {
    for (const m of MERIDIANS) {
      const mer = atlas.meridians[m.code]; if (!mer) continue;
      const raw: number[] = [], lifted: number[] = [];
      for (const [side, segs] of Object.entries(mer.lines)) {
        segs.forEach((seg, si) => {
          const lift = new Map((atlas.lift.lines[m.code]?.[side]?.[si] || []).map((r) => [r[0], [r[1], r[2], r[3]]]));
          const P = seg.points;
          for (let k = 0; k + 1 < P.length; k++) {
            raw.push(...P[k], ...P[k + 1]);
            lifted.push(...(lift.get(k) || P[k]), ...(lift.get(k + 1) || P[k + 1]));
          }
        });
      }
      const geo = new LineSegmentsGeometry();
      geo.setPositions(raw);
      const base = new THREE.Color(m.color);
      const mat = new LineMaterial({ color: base.clone(), linewidth: this.width, worldUnits: false });
      // 单采样目标不能依赖硬件覆盖率。在线宽外多留一个物理像素，
      // 按到圆头线段的距离混合边缘，不改动经线的中心、深度和拾取。
      mat.transparent = true;
      mat.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
          #include <color_fragment>
          vec2 edge = vec2(vUv.x, max(abs(vUv.y) - 1.0, 0.0));
          alpha *= smoothstep(0.0, 1.0, (1.0 - length(edge)) * linewidth * 0.5);
          if (alpha < 0.015) discard;
        `);
      };
      mat.customProgramCacheKey = () => 'neijing-meridian-edge';
      mat.polygonOffset = true; mat.polygonOffsetFactor = -2; mat.polygonOffsetUnits = -6;
      const line = new LineSegments2(geo, mat);
      line.renderOrder = 2;
      line.frustumCulled = false;
      this.group.add(line);
      this.items.set(m.code, { line, mat, raw: new Float32Array(raw), lifted: new Float32Array(lifted), base, state: 1 });
    }
  }
  setLifted(on: boolean) {
    for (const it of this.items.values()) (it.line.geometry as LineSegmentsGeometry).setPositions(on ? it.lifted : it.raw);
  }
  setResolution(w: number, h: number, dpr: number) {
    this.dpr = dpr;
    for (const it of this.items.values()) { it.mat.resolution.set(w, h); this.applyWidth(it); }
  }
  setWidth(px: number) { this.width = px; for (const it of this.items.values()) this.applyWidth(it); }
  private applyWidth(it: Item) {
    const k = it.state === 2 ? 1.8 : it.state === 0.5 ? 0.8 : 1;
    it.mat.linewidth = this.width * k * this.dpr + 1;
  }
  /**
   * 设一条经的状态：0 隐藏，0.5 变暗，1 正常，2 强调。
   * 强调时可以换一个颜色（比如所属那一行的五行色），不传就用这条经自己的颜色。
   */
  setState(code: string, s: LineState, dimColor: THREE.Color, emphasis?: THREE.Color | null) {
    const it = this.items.get(code); if (!it) return;
    it.state = s;
    it.line.visible = s > 0;
    it.mat.color.copy(it.base);
    if (s === 0.5) it.mat.color.lerp(dimColor, 0.75);
    if (s === 2 && emphasis) it.mat.color.copy(emphasis);
    this.applyWidth(it);
  }
  get dimmedColor(): THREE.Color { return new THREE.Color('#57565a'); }
}
