import { expect, it, vi } from 'vitest';
import { createEditor } from '../src/kanyu/editor/editor.js';
import { areaOf } from '../src/kanyu/editor/geometry.js';

const event = (clientX, clientY, extra = {}) => ({ clientX, clientY, ...extra });
const wall = (x, y, x2, y2) => ({ type: 'wall', x, y, x2, y2 });
function setup(objects = [], tool = 'outline') {
  let units = null;
  const stage = { scale: 1, rotation: 0, screenToRotateLayer: (x, y) => ({ x, y }), render: vi.fn() };
  const refresh = vi.fn(),
    warn = vi.fn();
  const ed = createEditor(
    stage,
    refresh,
    () => 'study',
    () => units,
    warn,
    (n) => {
      units = n;
    },
  );
  ed.objects = objects;
  ed.tool = tool;
  const draw = stage.onDraw;
  const click = (x, y, extra) => {
    draw.down(event(x, y, extra));
    draw.up(event(x, y, extra));
  };
  return { ed, draw, click, refresh, warn, units: () => units };
}

it('逐点画 L 形，输入墙长后可以切换补边路线，闭合前不落盘也不改变校尺', () => {
  const { ed, click, refresh, units } = setup();
  click(0, 0);
  expect(ed.drawExact(360, 0, 40)).toBe(true);
  for (const d of [
    [0, 120],
    [-120, 0],
    [0, 120],
  ])
    expect(ed.drawExact(...d)).toBe(true);
  expect(ed.outline.chosen()).toMatchObject({ via: { x: 0, y: 240 }, area: 45 * 1600 });
  ed.outline.choose(1);
  expect(ed.outline.chosen().area).toBe(27 * 1600);
  ed.undo();
  expect(ed.anchor).toMatchObject({ x: 240, y: 120 });
  ed.redo();
  expect(ed.outline.chosen().area).toBe(27 * 1600);
  ed.outline.choose(0);
  expect(ed.objects).toHaveLength(0);
  expect(units()).toBeNull();
  expect(refresh).not.toHaveBeenCalled();
  expect(ed.outline.close()).toBe(true);
  expect(ed.objects).toHaveLength(7);
  expect(ed.selected.type).toBe('study');
  expect(areaOf(ed.selected.rings)).toBeCloseTo(72000);
  expect(units()).toBe(40);
  expect(ed.anchor).toBeNull();
  expect(ed.outline.points).toHaveLength(0);
  ed.tool = 'select';
  ed.undo();
  expect(ed.objects).toHaveLength(0);
  expect(units()).toBeNull();
  ed.redo();
  expect(ed.selected.type).toBe('study');
  expect(units()).toBe(40);
});

it('触摸靠近非网格起点自动闭合，生成的凹形房间与预览一致', () => {
  const { ed, click, draw } = setup();
  click(2.5, 3.5, { altKey: true });
  for (const [dx, dy] of [
    [220, 0],
    [0, 200],
    [-60, 0],
    [0, -100],
    [-80, 0],
    [0, 100],
    [-80, 0],
  ])
    ed.drawExact(dx, dy);
  const choice = ed.outline.chosen();
  expect(choice.via).toBeNull();
  draw.hover(event(11, 16, { pointerType: 'touch' }));
  expect(ed.guide.b).toMatchObject({ x: 2.5, y: 3.5, kind: '闭合房间' });
  click(11, 16, { pointerType: 'touch' });
  expect(areaOf(ed.selected.rings)).toBeCloseTo(choice.area);
  expect(ed.objects.filter((o) => o.type === 'wall')).toHaveLength(8);
});

it('折返与自交实时提示，误点和双指中断均不丢失已有轮廓', () => {
  const { ed, click, draw, warn } = setup();
  click(0, 0);
  click(120, 0);
  click(120, 90);
  draw.hover(event(120, 40));
  expect(ed.guide.invalid).toContain('折返');
  click(120, 40);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('折返'));
  draw.down(event(90, 90));
  draw.move(event(70, -60));
  expect(ed.guide.invalid).toContain('相交');
  draw.cancel();
  expect(ed.outline.points).toHaveLength(3);
  expect(ed.objects).toHaveLength(0);
  expect(ed.anchor).toMatchObject({ x: 120, y: 90 });
  click(0, 90);
  expect(ed.outline.close()).toBe(true);
});

it('操作中途回退、重画、取消不产生残留墙体或虚假的校尺', () => {
  const { ed, click, units } = setup();
  click(100, 100);
  ed.drawExact(110.35, 0, 40);
  ed.undo();
  expect(ed.outline.units).toBeNull();
  expect(ed.history().redo).toBe(true);
  click(190, 100);
  expect(ed.history().redo).toBe(false);
  ed.finish();
  expect(ed.outline.points).toHaveLength(0);
  expect(ed.history()).toEqual({ undo: false, redo: false });
  expect(units()).toBeNull();
  expect(ed.objects).toHaveLength(0);
});

it('闭合前排除完整包住房间或内部有墙体的方案，避免出现误导预览', () => {
  for (const original of [{ type: 'living', x: 90, y: 90, w: 90, h: 90 }, wall(60, 20, 60, 160)]) {
    const { ed, click, warn } = setup([original]);
    click(0, 0);
    click(240, 0);
    click(240, 180);
    expect(ed.outline.chosen()).toBeUndefined();
    expect(ed.outline.closeError).toMatch(/重叠|墙体/);
    expect(ed.outline.close()).toBe(false);
    expect(warn).toHaveBeenCalledWith(ed.outline.closeError);
    expect(ed.objects).toEqual([original]);
    expect(ed.outline.points).toHaveLength(3);
  }
});

it('方向锁定不会把新边强行斜接回起点，Alt 可以绕开角点吸附', () => {
  const { ed, click, draw } = setup();
  click(0, 0);
  click(150, 0);
  click(150, 100);
  draw.hover(event(5, 2, { shiftKey: true }));
  expect(ed.guide.b.y).toBe(100);
  draw.hover(event(5, 2, { altKey: true }));
  expect(ed.guide.b).toMatchObject({ x: 5, y: 2 });
  draw.hover(event(5, 2));
  expect(ed.guide.b).toMatchObject({ x: 0, y: 0, kind: '闭合房间' });
});

it('普通墙体连画，撤销后续画或重做都保留正确端点', () => {
  const { ed, click } = setup([], 'wall');
  click(0, 0);
  click(110, 0);
  click(110, 160);
  ed.undo();
  expect(ed.anchor).toMatchObject({ x: 110, y: 0 });
  ed.redo();
  expect(ed.anchor).toMatchObject({ x: 110, y: 160 });
  ed.undo();
  click(110, 0);
  expect(ed.drawExact(0, 90)).toBe(true);
  expect(ed.objects[1]).toMatchObject(wall(110, 0, 110, 90));
  expect(ed.history().redo).toBe(false);
});

it('墙段部分重复时悬停、输入、拖动和实际确定采用同一条提示', () => {
  const { ed, click, draw, warn } = setup([wall(0, 0, 120, 0)], 'wall');
  click(60, 0);
  draw.hover(event(200, 0));
  const message = ed.guide.invalid;
  expect(message).toContain('重叠');
  expect(ed.previewEdge(ed.anchor, { x: 200, y: 0 }).invalid).toBe(message);
  draw.down(event(90, 0));
  draw.move(event(200, 0));
  expect(ed.guide.invalid).toBe(message);
  draw.up(event(200, 0));
  expect(warn).toHaveBeenCalledWith(message);
  expect(ed.objects).toHaveLength(1);
  expect(ed.anchor).toMatchObject({ x: 60, y: 0 });
});
