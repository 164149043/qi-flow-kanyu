import { expect, it } from 'vitest';
import { bazhaiPan } from '../src/kanyu/core/fengshui/bazhai.js';
import { paintRing, ringHit } from '../src/kanyu/editor/paint.js';

const pan = bazhaiPan('离');
const r = 320;
const directions = ['正北', '东北', '正东', '东南', '正南', '西南', '正西', '西北'];
const gongs = [...'坎艮震巽离坤兑乾'];

function draw(scale, options = {}, analysis = true) {
  const labels = [],
    highlights = [],
    arcs = [],
    fills = [],
    stack = [];
  let radius;
  const ctx = new Proxy(
    {
      globalAlpha: 1,
      save() {
        stack.push(this.globalAlpha);
      },
      restore() {
        this.globalAlpha = stack.pop();
      },
      fillText(text, x, y) {
        labels.push({ text, x, y, opacity: this.globalAlpha });
      },
      roundRect(x, y, w, h) {
        highlights.push({ x, y, w, h });
      },
      beginPath() {
        radius = null;
      },
      arc(x, y, value) {
        radius = value;
      },
      fill() {
        fills.push({ radius, opacity: this.globalAlpha });
      },
      stroke() {
        if (radius === 307) arcs.push(this.lineWidth);
      },
    },
    { get: (target, key) => target[key] ?? (() => {}) },
  );
  paintRing(ctx, pan, r, analysis, scale, options);
  expect(stack).toHaveLength(0);
  expect(ctx.globalAlpha).toBe(1);
  return { labels, highlights, arcs, fills };
}

it.each([0.35, 0.8, 2])('缩放 %s 时，方位与星名分别可点，均指向判宫方位', (scale) => {
  const { labels, highlights } = draw(scale);
  expect(highlights).toHaveLength(0);
  expect(labels).toHaveLength(16);
  for (const [i, gong] of gongs.entries()) {
    const palace = pan.palaces.find((p) => p.gong === gong);
    for (const text of [directions[i], palace.info.name]) {
      const { x, y } = labels.find((label) => label.text === text);
      expect(Math.hypot(x, y)).toBeGreaterThan(r);
      expect(Math.hypot(x, y)).toBeLessThan(1.32 * r);
      expect(ringHit(x, y, r, scale)).toBe(gong);
    }
    const a = (i * Math.PI) / 4;
    expect(ringHit(r * Math.sin(a), -r * Math.cos(a), r, scale)).toBe(gong);
  }
  expect(ringHit(0, 0.32 * r - 0.01, r, scale)).toBe('中');
  expect(ringHit(0, 0.32 * r, r, scale)).toBe('离');
  expect(ringHit(0, -1.32 * r, r, scale)).toBeNull();
  expect(ringHit(340, 100, r, scale)).toBeNull();
});

it('窄屏双行标签的点击框覆盖文字，并给盘外按钮留出位置', () => {
  const scale = 0.27;
  for (const gong of gongs) {
    const {
      highlights: [box],
    } = draw(scale, { selected: gong });
    expect(box.w * scale).toBeGreaterThanOrEqual(30);
    expect(box.h * scale).toBeGreaterThanOrEqual(26);
    expect(Math.abs(box.y + box.h / 2) + box.h / 2).toBeLessThan(430);
    expect(ringHit(box.x + box.w / 2, box.y + box.h / 2, r, scale)).toBe(gong);
  }
});

it('单独点选宫位才对该区域着色，选中房间则同时加粗相交各宫的外弧', () => {
  const chosen = draw(0.4, { selected: '巽' });
  expect(chosen.highlights).toHaveLength(1);
  const [{ x, y, w, h }] = chosen.highlights;
  expect(ringHit(x + w / 2, y + h / 2, r, 0.4)).toBe('巽');
  expect(chosen.fills.filter((f) => f.radius === 302)).toHaveLength(1);
  const room = draw(0.4, { coverage: [{ gong: '巽' }, { gong: '离' }, { gong: '中' }] });
  expect(room.highlights).toHaveLength(0);
  expect(room.fills.every((f) => f.radius == null || f.radius < 100)).toBe(true);
  expect(room.arcs).toHaveLength(8);
  expect(room.arcs.map((width) => width > room.arcs[0])).toEqual(gongs.map((g) => '巽离'.includes(g)));
});

it('透明度滑块只改变图层强度，不影响星名的可读性', () => {
  const opacity = [0.1, 0.65, 1].map((alpha) => {
    const { labels, fills } = draw(1, { selected: '中', alpha });
    expect(labels.every((label) => label.opacity === 1)).toBe(true);
    return fills.find((f) => f.radius === 0.32 * r).opacity;
  });
  expect(opacity[0]).toBeLessThan(opacity[1]);
  expect(opacity[1]).toBeLessThan(opacity[2]);
});

it('校准模式沿用八方文字，盘内不出现星名和选区', () => {
  const { labels, highlights } = draw(1, { selected: '巽' }, false);
  expect(labels.map((p) => p.text)).toEqual(directions.map((s) => s.replace('正', '')));
  expect(highlights).toHaveLength(0);
});
