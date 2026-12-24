// HeatmapRenderer.js —— 三模式热力图渲染
// 浅色地板 + 热成像浓度：炁流/采光=绿黄红，风场=深蓝青白黄红气动色
// 双线性亚像素采样（平滑无锯齿）+ gamma 提升低值可见度 + 地板 alpha 混合
// 风场颜色只由速度和涡量决定。
// 热力色图（绿→黄→红）：energy/light 用
const STOPS = [
  [0.00, 10, 90, 36], [0.18, 63, 174, 42], [0.38, 165, 212, 0],
  [0.55, 255, 230, 0], [0.75, 255, 140, 0], [1.00, 255, 30, 0],
];
// 气动色图（深蓝→青→白→黄→红）：speed 用
const STOPS_AERO = [
  [0.00, 10, 20, 80], [0.15, 20, 60, 180], [0.35, 30, 160, 220],
  [0.55, 120, 220, 230], [0.75, 255, 220, 80], [1.00, 255, 50, 30],
];
const FLOOR_RGB = [225, 229, 235];   // 地板浅灰
const WALL_RGB = [248, 249, 251];    // 墙体近白
const GLASS_RGB = [186, 216, 238];   // 玻璃浅蓝
const SPEED_MAX = 6;

function stopLerp(stops, t) {
  for (let s = 0; s < stops.length - 1; s++) {
    const t0 = stops[s][0], t1 = stops[s + 1][0];
    if (t >= t0 && t <= t1) {
      const f = (t - t0) / (t1 - t0);
      return [
        stops[s][1] + (stops[s + 1][1] - stops[s][1]) * f,
        stops[s][2] + (stops[s + 1][2] - stops[s][2]) * f,
        stops[s][3] + (stops[s + 1][3] - stops[s][3]) * f,
      ];
    }
  }
  const last = stops[stops.length - 1];
  return [last[1], last[2], last[3]];
}

export class HeatmapRenderer {
  constructor(canvas, W, H, scale = 4) {
    this.W = W; this.H = H; this.scale = scale;
    canvas.width = W * scale;
    canvas.height = H * scale;
    this.ctx = canvas.getContext('2d');
    this.img = this.ctx.createImageData(canvas.width, canvas.height);
    this.dyeMaxEMA = 0.001;     // dye EMA 归一化（energy/speed）
    this.lightMaxEMA = 0.001;   // light EMA 归一化（light）
  }

  setMode(m) { /* 色带按 render 的 mode 参数走，无需状态 */ }

  /** 双线性插值采样（亚像素平滑，对齐 FluidSolver.sample）*/
  _sample(f0, x, y, SW) {
    const { W, H } = this;
    if (x < 0.5) x = 0.5; else if (x > W + 0.5) x = W + 0.5;
    if (y < 0.5) y = 0.5; else if (y > H + 0.5) y = H + 0.5;
    const i0 = x | 0, i1 = i0 + 1;
    const j0 = y | 0, j1 = j0 + 1;
    const s1 = x - i0, s0 = 1 - s1;
    const t1 = y - j0, t0 = 1 - t1;
    return s0 * (t0 * f0[i0 + SW * j0] + t1 * f0[i0 + SW * j1]) +
           s1 * (t0 * f0[i1 + SW * j0] + t1 * f0[i1 + SW * j1]);
  }

  /**
   * 渲染一帧
   * @param mode 'energy'|'speed'|'light'
   * @param dye  dye 场（light 模式时传 light 场）
   * @param u,v  速度场（speed 模式用）
   * @param solid,glass 掩码
   */
  render(mode, dye, u, v, curl, solid, glass, SW) {
    const { W, H, scale, img, ctx } = this;
    const W2 = W * scale, H2 = H * scale;
    const isSpeed = mode === 'speed';
    const isLight = mode === 'light';

    // 能量与采光的颜色范围分别平滑。
    let curMax = 0.0001;
    if(!isSpeed)for (let j = 1; j <= H; j++) {
      const jSW = j * SW;
      for (let i = 1; i <= W; i++) {
        const c = i + jSW;
        if (!solid[c] && isFinite(dye[c]) && dye[c] > curMax) curMax = dye[c];
      }
    }
    if (isLight) {
      this.lightMaxEMA = Math.max(Math.min(curMax, this.lightMaxEMA * 1.3), this.lightMaxEMA * 0.92);
      if (!isFinite(this.lightMaxEMA) || this.lightMaxEMA <= 0) this.lightMaxEMA = 0.001;
    } else if(!isSpeed) {
      this.dyeMaxEMA = Math.max(Math.min(curMax, this.dyeMaxEMA * 1.3), this.dyeMaxEMA * 0.92);
      if (!isFinite(this.dyeMaxEMA) || this.dyeMaxEMA <= 0) this.dyeMaxEMA = 0.001;
    }
    const norm = (isLight ? this.lightMaxEMA : this.dyeMaxEMA) * 0.9;

    const px = img.data;
    for (let py = 0; py < H2; py++) {
      const gy = (py + 0.5) / scale;
      const gj = Math.min(H - 1, gy | 0);
      const pyRow = py * W2;
      for (let pxx = 0; pxx < W2; pxx++) {
        const gx = (pxx + 0.5) / scale;
        const gi = Math.min(W - 1, gx | 0);
        const c = (gi + 1) + SW * (gj + 1);
        const o = (pyRow + pxx) * 4;

        // 墙 / 玻璃
        if (solid[c]) {
          // 风场边界裁剪：外边界墙画地板色低 alpha（开放边界，不显示风能）
          if (isSpeed && (gi === 0 || gi === W - 1 || gj === 0 || gj === H - 1)) {
            px[o] = FLOOR_RGB[0]; px[o + 1] = FLOOR_RGB[1]; px[o + 2] = FLOOR_RGB[2]; px[o + 3] = 180;
            continue;
          }
          const rgb = glass[c] ? GLASS_RGB : WALL_RGB;
          px[o] = rgb[0]; px[o + 1] = rgb[1]; px[o + 2] = rgb[2]; px[o + 3] = 255;
          continue;
        }

        // 归一化场值 t（双线性亚像素采样）
        let t;
        if (isSpeed) {
          // 格心在整数坐标，墙边没有额外提亮。静止的格子不应出现风迹。
          const su = this._sample(u, gx + .5, gy + .5, SW);
          const sv = this._sample(v, gx + .5, gy + .5, SW);
          const sc = this._sample(curl, gx + .5, gy + .5, SW);
          const speedT = Math.min(1, Math.hypot(su, sv) / SPEED_MAX);
          const curlT = Math.min(1, Math.abs(sc));
          t = speedT * .75 + curlT * .25;
        } else {
          t = this._sample(dye, gx + .5, gy + .5, SW) / norm;
        }
        if (!isFinite(t) || t < 0) t = 0; else if (t > 1) t = 1;
        t = Math.pow(t, isSpeed ? 0.5 : 0.75);   // gamma：提升中低浓度可见度

        // 地板混合：极弱→地板色，否则热力色按 alpha 混入
        if (t < 0.03) {
          px[o] = FLOOR_RGB[0]; px[o + 1] = FLOOR_RGB[1]; px[o + 2] = FLOOR_RGB[2]; px[o + 3] = 255;
        } else {
          const col = stopLerp(isSpeed ? STOPS_AERO : STOPS, t);
          const a = Math.min(1, t * (isSpeed ? 1.6 : 2.0)) * (isSpeed ? 0.88 : 0.95);
          px[o]     = FLOOR_RGB[0] * (1 - a) + col[0] * a;
          px[o + 1] = FLOOR_RGB[1] * (1 - a) + col[1] * a;
          px[o + 2] = FLOOR_RGB[2] * (1 - a) + col[2] * a;
          px[o + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }
}
