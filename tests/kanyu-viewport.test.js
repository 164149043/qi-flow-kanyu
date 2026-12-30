import { it, expect, vi } from 'vitest';
import { drawingFrame, editView, zoomFocus } from '../src/kanyu/editor/viewport.js';
import { paintGrid } from '../src/kanyu/editor/drafting.js';
import { createEditor } from '../src/kanyu/editor/editor.js';
import { project, sample } from '../src/kanyu/editor/model.js';
import { KanyuStage } from '../src/kanyu/render/canvas2d/KanyuStage.js';

const center = { x: 0, y: 0 };
const wall = { type: 'wall', x: 200, y: 120, x2: 200, y2: 280, thickness: 10 };

it('适应全图以图形中心为准，偏移盘心不改变屏幕位置或图纸', () => {
  const objects = sample();
  const original = structuredClone(objects);
  const compare = (pivot) => {
    const frame = drawingFrame(objects, pivot, Math.PI / 3);
    const view = editView(960, 550, frame, 60);
    const p = project(objects[0], pivot, Math.PI / 3);
    return [view.scale, view.offsetX + view.scale * p.x, view.offsetY + view.scale * p.y];
  };
  const normal = compare(center);
  compare({ x: -1770, y: 80 }).forEach((n, i) => expect(n).toBeCloseTo(normal[i]));
  expect(objects).toEqual(original);
});

it('横长户型利用屏幕宽度，旋转后仍完整显示并避开下方工具栏', () => {
  const room = [{ type: 'living', x: 758, y: -100, w: 850, h: 100 }];
  const wide = drawingFrame(room, center, 0);
  const tall = drawingFrame(room, center, Math.PI / 2);
  const view = editView(980, 520, wide, 60);
  expect(view.scale).toBeGreaterThan(1);
  const phone = editView(360, 320, tall, 50);
  const middle = 160 + phone.offsetY + tall.y * phone.scale;
  expect(middle).toBeCloseTo(135);
  expect(middle - (tall.h / 2) * phone.scale).toBeGreaterThan(15);
  expect(middle + (tall.h / 2) * phone.scale).toBeLessThan(270);
});

it('绘制范围包含外开门、墙厚、旋转家具、笔迹、底图及未闭合的角点', () => {
  const door = { type: 'entry', x: 200, y: 180, angle: 90, reverseSwing: false, span: 55 };
  const furniture = { type: 'bed', x: 0, y: 0, angle: 90, width: 120, depth: 60 };
  const ink = {
    type: 'pen',
    points: [
      [80, 15],
      [10, 330],
    ],
  };
  const frame = drawingFrame([wall, door, ink, furniture], center, 0);
  expect(frame.x + frame.w / 2).toBeGreaterThanOrEqual(255);
  expect(frame.x - frame.w / 2).toBeCloseTo(-30);
  expect(frame.y - frame.h / 2).toBeCloseTo(-60);
  expect(frame.y + frame.h / 2).toBeGreaterThanOrEqual(330);
  expect(drawingFrame([wall], center, 0)).toMatchObject({ x: 200, y: 200, w: 10, h: 170 });
  const image = { left: 10, top: 18, width: 100, height: 200 };
  expect(drawingFrame([], center, Math.PI / 2, image, [{ x: 110, y: -22 }]).w).toBeCloseTo(240);
  expect(drawingFrame([], center, 0)).toBeNull();
  expect(editView(800, 628, null, 60)).toEqual({ scale: 1, offsetX: 0, offsetY: -22 });
});

it('局部缩放保持选中墙中点，离开屏幕后以可用视区中心为焦点', () => {
  const stage = { w: 600, h: 400, scale: 1.5, offsetX: 6, offsetY: 5, rotation: Math.PI / 2 };
  const pivot = { x: 180, y: 160 };
  const focus = zoomFocus(stage, pivot, wall, 60);
  expect(focus.x).toBeCloseTo(246);
  expect(focus.y).toBeCloseTo(235);
  stage.offsetX = -460;
  expect(zoomFocus(stage, pivot, wall, 60)).toEqual({ x: 300, y: 170 });
});

it('超长墙全图的首次缩放不跳变', () => {
  const frame = drawingFrame([{ ...wall, y2: 9120 }], center, 0);
  const view = editView(350, 320, frame, 50);
  const stage = Object.assign(Object.create(KanyuStage.prototype), view, {
    canvas: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
    w: 350,
    h: 320,
    minScale: view.scale * 0.75,
    render() {},
  });
  stage.zoomAt(view.scale * 1.1, 175, 135);
  expect(stage.scale).toBeCloseTo(view.scale * 1.1, 6);
});

it('拖空白处不改选区、存档和撤销栈，轻点取消选中，双指打断不会误触', () => {
  const stage = {
    scale: 1,
    offsetX: 18,
    offsetY: 22,
    screenToRotateLayer: (x, y) => ({ x, y }),
    render() {},
  };
  const refresh = vi.fn();
  const ed = createEditor(stage, refresh, () => 'living');
  ed.load({ objects: [wall], center });
  refresh.mockClear();
  ed.selected = ed.objects[0];
  const selected = ed.selected;
  const draw = stage.onDraw;
  const touch = (x, y) => ({ clientX: x, clientY: y, pointerType: 'touch' });
  draw.down(touch(1, 1));
  draw.move(touch(5, 2));
  expect(stage.offsetX).toBe(18);
  draw.move(touch(21, 11));
  draw.up(touch(21, 11));
  expect(stage).toMatchObject({ offsetX: 38, offsetY: 32, viewAdjusted: true });
  expect(ed.selected).toBe(selected);
  expect(ed.history().undo).toBe(false);
  expect(refresh).not.toHaveBeenCalled();
  draw.down(touch(30, 10));
  draw.cancel();
  expect(ed.selected).toBe(selected);
  draw.down(touch(1, 1));
  draw.up(touch(1, 1));
  expect(ed.selected).toBeNull();
  expect(ed.objects).toEqual([wall]);
});

it('双指缩放从墙面开始时，保留原选区且不写回图纸', () => {
  const stage = { scale: 1, screenToRotateLayer: (x, y) => ({ x, y }), render() {} };
  const refresh = vi.fn();
  const ed = createEditor(stage, refresh, () => 'living');
  ed.load({ objects: [wall, { type: 'bed', x: 300, y: 200, angle: 0, width: 35, depth: 50 }], center });
  refresh.mockClear();
  ed.selected = ed.objects[1];
  const before = ed.selected;
  stage.onDraw.down({ clientX: 200, clientY: 200, pointerType: 'touch' });
  expect(ed.selected).toBe(ed.objects[0]);
  stage.onDraw.cancel();
  expect(ed.selected).toBe(before);
  expect(refresh).not.toHaveBeenCalled();
  expect(ed.busy()).toBe(false);
});

it('超长图纸缩到极小时，网格绘制次数仍按屏幕大小控制', () => {
  let count = 0;
  const c = {
    save() {},
    restore() {},
    fillRect() {
      if (++count > 5000) throw Error('网格过密');
    },
  };
  paintGrid(c, { w: 360, h: 440, rotation: 0.6, scale: 0.0005, offsetX: -55, offsetY: 150 }, center);
  expect(count).toBeGreaterThan(100);
});
