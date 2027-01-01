import { expect, it, vi } from 'vitest';
import { createEditor } from '../src/kanyu/editor/editor.js';
import { paintPlan } from '../src/kanyu/editor/paint.js';
import { layoutDimensions } from '../src/kanyu/editor/dimensions.js';
import { KanyuStage } from '../src/kanyu/render/canvas2d/KanyuStage.js';

function recordingContext() {
  const labels = [];
  let depth = 0;
  const ctx = new Proxy(
    {
      save() {
        depth++;
      },
      restore() {
        depth--;
      },
      fillText(value) {
        labels.push(value);
      },
    },
    { get: (target, key) => target[key] ?? (() => {}) },
  );
  return { ctx, labels, depth: () => depth };
}

it('从共墙角点连续画不同房间，横向和纵向吸附的中间帧不破坏画布', () => {
  const { ctx, depth, labels } = recordingContext();
  let type = 'living';
  const stage = {
    scale: 1,
    screenToRotateLayer: (x, y) => ({ x, y }),
    render() {
      labels.length = 0;
      paintPlan(ctx, ed.objects, ed.selected, 0, true, 1, 1, null, { interactive: false });
      expect(depth()).toBe(0);
    },
  };
  const ed = createEditor(stage, stage.render, () => type);
  ed.tool = 'room';
  const draw = stage.onDraw;
  const at = (clientX, clientY) => ({ clientX, clientY });
  draw.down(at(0, 0));
  draw.move(at(120, 100));
  draw.up(at(120, 100));
  expect(labels).toEqual(['客厅']);

  type = 'kitchen';
  draw.down(at(120, 0));
  draw.move(at(136, 4));
  expect(ed.selected).toMatchObject({ w: 20, h: 0 });
  expect(labels).toEqual(['客厅']);
  expect(layoutDimensions(ed.selected, 1, 0, 40, {}, () => 20)).toEqual([]);
  draw.move(at(220, 100));
  draw.up(at(220, 100));

  type = 'bedroom';
  draw.down(at(120, 100));
  draw.move(at(122, 125));
  expect(ed.selected.w).toBe(0);
  expect(labels).toEqual(['客厅', '厨房']);
  draw.move(at(220, 200));
  draw.up(at(220, 200));
  expect(labels).toEqual(['客厅', '厨房', '卧室']);
  expect(ed.objects).toMatchObject([
    { type: 'living', x: 60, y: 50, w: 120, h: 100 },
    { type: 'kitchen', x: 170, y: 50, w: 100, h: 100 },
    { type: 'bedroom', x: 170, y: 150, w: 100, h: 100 },
  ]);
  ed.undo();
  expect(labels).toEqual(['客厅', '厨房']);
  ed.redo();
  expect(labels).toEqual(['客厅', '厨房', '卧室']);
});

it('矩形预览退化为点或单边时不显示房名，独立点位与围合房间仍显示', () => {
  const { ctx, depth, labels } = recordingContext();
  const spot = { type: 'study', x: -100, y: 20 };
  const face = {
    type: 'living',
    x: 50,
    y: 50,
    rings: [
      [
        [0, 0],
        [100, 0],
        [100, 100],
        [0, 100],
      ],
    ],
  };
  for (const [w, h] of [
    [0, 0],
    [0, 100],
    [100, 0],
  ]) {
    labels.length = 0;
    const draft = { type: 'kitchen', x: 160, y: 60, w, h };
    paintPlan(ctx, [spot, face, draft], draft, 0.7, true, 1, 1.2);
    expect(labels).toEqual(['书房', '客厅']);
    expect(depth()).toBe(0);
  }
});

it('图层异常时重置未配对的画布状态，同时保留原报错和用户视角', () => {
  const error = new Error('图层绘制中断');
  const { ctx } = recordingContext();
  const resize = vi.fn();
  const stage = Object.assign(Object.create(KanyuStage.prototype), {
    stage: { ctx, clear() {}, resize },
    w: 800,
    h: 540,
    offsetX: 35,
    offsetY: -21,
    scale: 1.6,
    rotation: 0.3,
    plateScale: 1,
    layers: [],
    overlays: [],
  });
  stage.addLayer(
    '户型图',
    (c) => {
      c.save();
      throw error;
    },
    true,
    true,
  );
  expect(() => stage.render()).toThrow(error);
  expect(resize).toHaveBeenCalledWith(800, 540);
  stage.layers[0].visible = false;
  stage.render();
  expect(resize).toHaveBeenCalledTimes(1);
  expect(stage).toMatchObject({ offsetX: 35, offsetY: -21, scale: 1.6, rotation: 0.3 });
});
