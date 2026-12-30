import { expect, it } from 'vitest';
import { createEditor } from '../src/kanyu/editor/editor.js';
import { setLength } from '../src/kanyu/editor/constraints.js';
import { draftPoint } from '../src/kanyu/editor/drafting.js';
import { KanyuStage } from '../src/kanyu/render/canvas2d/KanyuStage.js';

const line = (x, y, x2, y2) => ({ type: 'wall', x, y, x2, y2 });
const event = (clientX, clientY, extra = {}) => ({ clientX, clientY, ...extra });
function setup(objects = [], tool = 'wall') {
  const stage = { scale: 1, screenToRotateLayer: (x, y) => ({ x, y }), render() {} };
  let units = null;
  const warnings = [];
  const ed = createEditor(
    stage,
    () => {},
    () => 'living',
    () => units,
    (m) => warnings.push(m),
    (u) => {
      units = u;
    },
  );
  ed.load({ objects, center: { x: 0, y: 0 } });
  ed.tool = tool;
  const draw = stage.onDraw;
  const click = (x, y) => {
    draw.down(event(x, y));
    draw.up(event(x, y));
  };
  const drag = (a, b, extra) => {
    draw.down(event(...a, extra));
    draw.move(event(...b, extra));
    draw.up(event(...b, extra));
  };
  return { ed, draw, click, drag, warnings, units: () => units };
}

it('连画预览与实际端点一致，近水平吸附不留下细缝', () => {
  const { ed, draw, click } = setup([line(100, 5, 100, 150)]);
  click(0, 0);
  draw.hover(event(101, 4));
  expect(ed.guide.b).toMatchObject({ x: 100, y: 5, kind: '端点' });
  expect(ed.objects).toHaveLength(1);
  click(101, 4);
  expect(ed.objects[1]).toMatchObject({ x2: 100, y2: 5 });
});

it('正交锁定捕捉斜墙交点，关闭吸附可按原坐标画线', () => {
  const opts = { origin: { x: 0, y: 0 }, range: 9, ortho: true, snap: true };
  expect(draftPoint({ x: 101, y: 34 }, [[70, -30, 130, 30]], opts)).toMatchObject({ x: 100, y: 0 });
  const { ed, drag } = setup();
  drag([0, 0], [103, 45], { shiftKey: true });
  expect(ed.objects[0]).toMatchObject(line(0, 0, 100, 0));
  drag([50, 30], [117, 32], { altKey: true });
  expect(ed.objects[1]).toMatchObject(line(50, 30, 117, 32));
});

it('回到起点自动结束并选中围合区域，撤销和重做同步更新', () => {
  const { ed, click } = setup();
  for (const p of [
    [0, 0],
    [110, 0],
    [110, 100],
    [0, 100],
    [1, 2],
  ])
    click(...p);
  expect(ed.anchor).toBeNull();
  expect(ed.selected.type).toBe('unassigned');
  expect(ed.objects).toHaveLength(5);
  ed.undo();
  expect(ed.objects).toHaveLength(3);
  ed.redo();
  expect(ed.objects).toHaveLength(5);
});

it('首点撤销只取消起点，反向复描也不增加重复墙体', () => {
  const { ed, click, drag, warnings } = setup();
  drag([0, 0], [100, 0]);
  click(130, 50);
  ed.undo();
  expect(ed.anchor).toBeNull();
  drag([100, 0], [0, 0]);
  expect(ed.objects).toHaveLength(1);
  expect(warnings).toHaveLength(1);
});
it('测距不生成墙线，不受默认网格取整影响，比例可撤销和重做', () => {
  const { ed, click, units } = setup([], 'measure');
  click(13, 15);
  click(113, 15);
  expect(ed.measurement).toMatchObject({ a: { x: 13, y: 15 }, b: { x: 113, y: 15 } });
  ed.calibrate(25);
  expect(units()).toBe(25);
  ed.undo();
  expect(units()).toBeNull();
  ed.redo();
  expect(units()).toBe(25);
  expect(ed.objects).toHaveLength(0);
});
it('移动房间按增量吸附，点按轻抖不移动图纸', () => {
  const { ed, drag } = setup([{ type: 'living', x: 55, y: 55, w: 110, h: 110 }], 'select');
  drag([55, 55], [56, 55]);
  drag([55, 55], [59, 55], { pointerType: 'touch' });
  expect(ed.objects[0]).toMatchObject({ x: 55, y: 55 });
  expect(ed.history().undo).toBe(false);
  drag([55, 55], [67, 55]);
  expect(ed.objects[0]).toMatchObject({ x: 65, y: 55 });
});
it('缩短墙体造成重叠时，输入长度与拖动端点均整体回退', () => {
  const original = [
    line(0, 0, 100, 0),
    ...[25, 75].map((x) => ({ type: 'door', x, y: 0, angle: 0, span: 34 })),
  ];
  const { ed, drag, warnings } = setup(structuredClone(original), 'select');
  ed.selected = ed.objects[0];
  setLength(ed, ed.selected, 50);
  expect(ed.objects).toEqual(original);
  drag([100, 0], [50, 0]);
  expect(ed.objects).toEqual(original);
  expect(warnings).toHaveLength(2);
  expect(ed.history().undo).toBe(false);
});
it('门窗预览和落点一致且悬停不会保存对象', () => {
  const { draw, ed, click } = setup([line(10, 10, 180, 10)], 'entry');
  draw.hover(event(12, 13));
  expect(ed.objects).toHaveLength(1);
  expect(ed.guide.b).toMatchObject({ x: 30, y: 10 });
  click(12, 13);
  expect(ed.selected).toMatchObject({ type: 'entry', x: 30, y: 10, span: 40 });
});
it('旋转后滚轮与双指缩放，焦点跟随指针或手势中点', () => {
  const canvas = { getBoundingClientRect: () => ({ left: 90, top: 50 }) };
  const stage = Object.assign(Object.create(KanyuStage.prototype), {
    canvas,
    stage: { canvas },
    w: 600,
    h: 400,
    offsetX: -32,
    offsetY: 40,
    scale: 1.1,
    rotation: 0.7,
    render() {},
  });
  const p = stage.screenToRotateLayer(290, 250);
  stage.zoomAt(2, 290, 250);
  stage.zoomAt(3, 290, 250, 20, -10);
  const q = stage.screenToRotateLayer(310, 240);
  expect(q.x).toBeCloseTo(p.x);
  expect(q.y).toBeCloseTo(p.y);
});

it('双指缩放打断未落笔的墙段后，继续从上个端点连画', () => {
  const { draw, ed, click } = setup();
  click(0, 0);
  click(100, 0);
  draw.down(event(100, 90));
  draw.cancel();
  expect(ed.objects).toHaveLength(1);
  expect(ed.anchor).toMatchObject({ x: 100, y: 0 });
  click(100, 130);
  expect(ed.objects[1]).toMatchObject(line(100, 0, 100, 130));
});

it('连续精确画墙不吸到网格，闭合后选中房间，首次设定的比例跟随撤销', () => {
  const { ed, click, units } = setup();
  click(0, 0);
  expect(ed.drawExact(350, 0, 40)).toBe(true);
  expect(units()).toBe(40);
  ed.undo();
  expect(units()).toBeNull();
  expect(ed.objects).toHaveLength(0);
  ed.redo();
  expect(units()).toBe(40);
  click(350, 0);
  ed.drawExact(0, 254);
  ed.drawExact(-350, 0);
  ed.drawExact(0, -254);
  expect(ed.objects.filter((o) => o.type === 'wall').map((o) => [o.x2, o.y2])).toEqual([
    [350, 0],
    [350, 254],
    [0, 254],
    [0, 0],
  ]);
  expect(ed.objects.some((o) => o.rings)).toBe(true);
});

it('矩形房间支持两点、拖拽以及起点输入宽深，撤销粒度一致', () => {
  const { ed, click, drag, units } = setup([], 'room');
  click(0, 0);
  expect(ed.objects).toHaveLength(0);
  expect(ed.drawExact(10, 130, 40)).toBe(false);
  expect(ed.drawExact(NaN, 130, 40)).toBe(false);
  expect(units()).toBeNull();
  expect(ed.drawExact(201.6, 167.2, 40)).toBe(true);
  expect(ed.objects[0]).toMatchObject({ type: 'living', w: 201.6, h: 167.2, x: 100.8, y: 83.6 });
  expect(ed.anchor).toBeNull();
  ed.undo();
  click(0, 0);
  click(100, 80);
  const room = ed.objects[0];
  expect(room).toMatchObject({ w: 100, h: 80, x: 50, y: 40 });
  ed.undo();
  drag([100, 80], [0, 0]);
  expect(ed.objects[0]).toMatchObject({ w: 100, h: 80, x: 50, y: 40 });
});

it('精确分区线保留虚墙标记，反向重复绘制不改变已有线段', () => {
  const { ed, click, warnings } = setup([], 'divider');
  click(10, 10);
  expect(ed.drawExact(103.5, 0)).toBe(true);
  expect(ed.drawExact(-103.5, 0)).toBe(false);
  expect(ed.objects).toHaveLength(1);
  expect(ed.objects[0]).toMatchObject({ virtual: true, x2: 113.5 });
  expect(warnings).toHaveLength(1);
});

it('底图移动可以撤销和重做，替换图片后不再套用旧图变换', () => {
  const { ed } = setup();
  ed.tracing = { x: 0, scale: 1 };
  ed.change(() => {
    ed.tracing.x = 35;
  });
  ed.undo();
  expect(ed.tracing.x).toBe(0);
  ed.redo();
  expect(ed.tracing.x).toBe(35);
  ed.resetHistory();
  expect(ed.history()).toEqual({ undo: false, redo: false });
});
