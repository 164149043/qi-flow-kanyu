export const QUALITY = { auto: '自动', smooth: '流畅', balanced: '均衡', high: '高清' } as const;
export type Quality = keyof typeof QUALITY;

// 自动档只统计连续渲染的帧，静止、后台和首帧等待不计入平均值。
export class QualityControl {
  private samples = 0;
  private duration = 0;
  private previous?: number;
  reduced = false;

  reset() {
    this.samples = this.duration = 0;
    this.previous = undefined;
    this.reduced = false;
  }

  sample(now: number) {
    const dt = now - (this.previous ?? now);
    this.previous = now;
    if (dt <= 0 || dt > 300) {
      this.samples = this.duration = 0;
      return;
    }
    if (this.reduced) return;
    this.duration += dt;
    if (++this.samples >= 6) {
      this.reduced = this.duration / this.samples > 27;
      this.samples = this.duration = 0;
    }
  }
}

export function renderScale(mode: Quality, native: number, reduced: boolean) {
  if (mode === 'smooth' || (mode === 'auto' && reduced)) return Math.min(1, native * 0.8);
  return Math.min(native, mode === 'balanced' ? 1.5 : 2);
}
