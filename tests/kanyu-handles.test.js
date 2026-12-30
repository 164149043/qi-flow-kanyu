import { expect, it, vi } from 'vitest';
import { handlesFor, hitHandle, paintHandles } from '../src/kanyu/editor/handles.js';
import { cursorFor, selectionAt } from '../src/kanyu/editor/selection.js';
import { createEditor } from '../src/kanyu/editor/editor.js';

const wall = (x, y, x2, y2) => ({ type: 'wall', x, y, x2, y2 });
const room = () => ({ type: 'living', x: 100, y: 75, w: 200, h: 150 });
function setup(objects) {
  const stage = {
    scale: 1,
    rotation: 0,
    canvas: { style: {} },
    screenToRotateLayer: (x, y) => ({ x, y }),
    render: vi.fn(),
  };
  const refresh = vi.fn();
  const ed = createEditor(stage, refresh, () => 'living');
  ed.objects = objects;
  ed.selected = objects[0];
  const event = (x, y, pointerType = 'mouse') => ({ clientX: x, clientY: y, pointerType });
  const drag = (a, b, pointerType = 'mouse') => {
    stage.onDraw.down(event(...a, pointerType));
    stage.onDraw.move(event(...b, pointerType));
    stage.onDraw.up(event(...b, pointerType));
  };
  return { stage, draw: stage.onDraw, ed, event, drag, refresh };
}
it('圆点和中点的屏幕尺寸不随缩放变化，手指命中区比鼠标更宽', () => {
  const a = wall(0, 0, 400, 0);
  for (const scale of [0.25, 0.5, 1, 3, 6]) {
    expect(hitHandle(a, { x: 0, y: 9 / scale }, scale, 'mouse', [a])).toMatchObject({
      kind: 'corner',
      index: 0,
    });
    expect(hitHandle(a, { x: 0, y: 13 / scale }, scale, 'mouse', [a])).toBeNull();
    expect(hitHandle(a, { x: 0, y: 13 / scale }, scale, 'touch', [a])).toMatchObject({
      kind: 'corner',
      index: 0,
    });
    expect(hitHandle(a, { x: 200, y: 0 }, scale, 'mouse', [a]).kind).toBe('body');
    const calls = [];
    const c = new Proxy(
      {},
      {
        get:
          (_, k) =>
          (...args) =>
            calls.push([k, ...args]),
      },
    );
    paintHandles(c, a, [a], scale, null);
    expect(calls).toContainEqual(['scale', 1 / scale, 1 / scale]);
    expect(calls).toContainEqual(['arc', 0, 0, 5, 0, Math.PI * 2]);
    expect(calls).toContainEqual(['roundRect', -9, -5, 18, 10, 4]);
  }
});
it('短墙保留可拖动的中段，长墙手柄避开门窗和交点', () => {
  const w = wall(0, 0, 200, 0),
    short = wall(0, 0, 20, 0);
  const win = { type: 'window', x: 100, y: 0, angle: 0, span: 48 };
  expect(handlesFor(short, 1, [short])).toHaveLength(2);
  expect(hitHandle(short, { x: 10, y: 0 }, 1, 'touch', [short])).toBeNull();
  const grip = handlesFor(w, 1, [w, win, wall(60, 0, 60, 50)]).find((h) => h.kind === 'body');
  expect(Math.abs(grip.x - 100)).toBeGreaterThan(24);
  expect(grip.x).not.toBe(60);
  expect(selectionAt([w, win], w, { x: 100, y: 0 }, 1, 'touch').object).toBe(win);
  win.x = 24;
  expect(selectionAt([w, win], w, { x: 10, y: 0 }, 1, 'touch').object).toBe(win);
  expect(selectionAt([w, win], w, { x: 0, y: 0 }, 1, 'touch').handle.index).toBe(0);
});
it('相邻墙选择更近的一条，指针和按下的目标一致，悬停不保存', () => {
  const a = wall(0, 0, 200, 0),
    b = wall(0, 7, 200, 7);
  const { draw, ed, stage, event, refresh } = setup([a, b]);
  ed.selected = null;
  draw.hover(event(60, 1));
  expect(ed.hover.object).toBe(a);
  expect(stage.canvas.style.cursor).toBe('ns-resize');
  draw.hover(event(62, 1));
  expect(stage.render).toHaveBeenCalledTimes(1);
  draw.leave();
  expect(ed.hover).toBeNull();
  expect(refresh).not.toHaveBeenCalled();
  draw.down(event(60, 1));
  expect(ed.selected).toBe(a);
  draw.up(event(60, 1));
  expect(ed.history().undo).toBe(false);
});
it('旋转后侧边与墙身的拖动方向同步，角点优先于相邻房间', () => {
  const a = room(),
    b = { ...room(), x: 300 };
  const hit = selectionAt([a, b], a, { x: 201, y: 1 }, 1, 'mouse');
  expect(hit).toMatchObject({ object: a, handle: { kind: 'corner', index: 1 } });
  expect(cursorFor(hit)).toBe('nesw-resize');
  const side = selectionAt([a, b], a, { x: 200, y: 75 }, 1, 'mouse');
  expect(cursorFor(side)).toBe('ew-resize');
  expect(cursorFor(side, Math.PI / 2)).toBe('ns-resize');
  expect(cursorFor({ object: wall(0, 0, 100, 0) }, Math.PI / 2)).toBe('ew-resize');
});
it('从圆点边缘开始拖动时保留抓取偏移，撤销后尺寸恢复', () => {
  const a = wall(0, 0, 200, 0);
  const { ed, drag } = setup([a]);
  ed.snap = false;
  drag([189, 6], [209, 6], 'touch');
  expect(a).toMatchObject({ x2: 220, y2: 0 });
  ed.undo();
  expect(ed.objects[0]).toEqual(wall(0, 0, 200, 0));
});
it('按实测尺寸画出的共墙只对移动增量吸附，不沿网格跳位', () => {
  const a = { ...room(), x: 107, w: 214 },
    b = { ...room(), x: 314, w: 200 };
  const { drag, ed } = setup([a, b]);
  drag([214, 75], [214, 89]);
  expect(a.w).toBe(214);
  expect(ed.history().undo).toBe(false);
  drag([214, 75], [235, 75]);
  expect([a.w, b.w]).toEqual([234, 180]);
});

it('触摸范围内的相邻平行墙仍可单独点中', () => {
  const a = wall(0, 0, 200, 0),
    b = wall(0, 9, 200, 9);
  expect(selectionAt([a, b], a, { x: 100, y: 9 }, 1, 'touch').object).toBe(b);
  expect(selectionAt([a, b], a, { x: 100, y: 4 }, 1, 'touch').handle.kind).toBe('body');
});
