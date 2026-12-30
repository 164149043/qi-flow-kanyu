import { expect, it, vi } from 'vitest';
import { createEditor } from '../src/kanyu/editor/editor.js';
import { syncRooms } from '../src/kanyu/editor/model.js';
import { areaOf } from '../src/kanyu/editor/geometry.js';
import { wallFrame, previewFrame } from '../src/kanyu/editor/reshape-view.js';

const wall = (x, y, x2, y2) => ({ type: 'wall', x, y, x2, y2 });
function setup() {
  const stage = { scale: 1, rotation: 0, screenToRotateLayer: (x, y) => ({ x, y }), render: vi.fn() };
  const warn = vi.fn();
  const ed = createEditor(
    stage,
    vi.fn(),
    () => 'living',
    () => 40,
    warn,
  );
  ed.objects = [wall(0, 0, 240, 0), wall(240, 0, 240, 160), wall(240, 160, 0, 160), wall(0, 160, 0, 0)];
  syncRooms(ed);
  ed.objects.forEach((o, i) => (o.uid = 'wall-or-room-' + i));
  ed.objects.at(-1).type = 'living';
  ed.selected = ed.objects[0];
  const drag = (x, y, u, v, up = true) => {
    stage.onDraw.down({ clientX: x, clientY: y });
    stage.onDraw.move({ clientX: u, clientY: v });
    if (up) stage.onDraw.up();
  };
  return { ed, draw: stage.onDraw, drag, warn };
}

it('加折点后拖动，拉直合并，每次操作分别可撤销并保留房间用途', () => {
  const { ed, drag } = setup();
  const original = structuredClone(ed.objects);
  expect(ed.reshapeWall({ kind: 'point', start: 120 })).toBe(true);
  expect(ed.selected.x2).toBe(120);
  drag(120, 0, 120, -40);
  const bent = structuredClone(ed.objects);
  expect(areaOf(bent.at(-1).rings)).toBe(43200);
  expect(ed.reshapeWall({ kind: 'join', end: true })).toBe(true);
  expect(ed.selected).toMatchObject(wall(0, 0, 240, 0));
  expect(ed.objects.at(-1).type).toBe('living');
  ed.undo();
  expect(ed.objects).toEqual(bent);
  ed.undo();
  expect(ed.objects).toHaveLength(6);
  ed.undo();
  expect(ed.objects).toEqual(original);
  expect(ed.selected).toBe(ed.objects[0]);
});

it('改动墙面一整组一次撤销和重做，操作保留选中段，冲突不产生新历史', () => {
  const { ed, warn } = setup();
  const before = structuredClone(ed.objects);
  expect(ed.reshapeWall({ kind: 'offset', start: 40, width: 100, depth: 30 })).toBe(true);
  const after = structuredClone(ed.objects);
  expect(ed.selected).toMatchObject(wall(40, 30, 140, 30));
  ed.undo();
  expect(ed.objects).toEqual(before);
  expect(ed.reshapeWall({ kind: 'offset', start: 80, width: 80, depth: 190 })).toBe(false);
  expect(warn).toHaveBeenCalled();
  expect(ed.history()).toEqual({ redo: true, undo: false });
  ed.redo();
  expect(ed.objects).toEqual(after);
  expect(ed.selected).toMatchObject(wall(40, 30, 140, 30));
});

it('越界拖动折点预警，拖回合法位置后可以提交', () => {
  const { ed, drag, draw, warn } = setup();
  ed.reshapeWall({ kind: 'point', start: 120 });
  drag(120, 0, 120, 190, false);
  expect(ed.guide.invalid).toBeTruthy();
  draw.move({ clientX: 120, clientY: 20 });
  expect(ed.guide.invalid).toBe('');
  draw.up();
  expect(warn).not.toHaveBeenCalled();
  expect(ed.selected.y2).toBe(20);
  expect(ed.objects[1].y).toBe(20);
});

it('拖到末端导致相邻墙退化时整组回退，原折点仍可选', () => {
  const { ed, drag, warn } = setup();
  ed.reshapeWall({ kind: 'point', start: 120 });
  const before = structuredClone(ed.objects);
  drag(120, 0, 240, 0);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('恢复原状'));
  expect(ed.objects).toEqual(before);
  expect(ed.selected).toBe(ed.objects[0]);
});

it('斜墙和旋转后的预览点击位置正确反算，方向文字跟随屏幕', () => {
  for (const rotation of [0, Math.PI / 2, Math.PI * 1.17]) {
    const frame = wallFrame(wall(-60, 34, 102, 217), rotation);
    const view = previewFrame(frame, { width: 800, height: 544 }, []);
    const [x, y] = frame.screen(...frame.at(82.45, -24));
    const p = view.locate(view.ox + x * view.scale, view.oy + y * view.scale);
    expect(p.along).toBeCloseTo(82.45);
    expect(p.depth).toBeCloseTo(-24);
  }
  expect(wallFrame(wall(0, 0, 80, 0), Math.PI / 2).direction).toEqual(['向左', '向右']);
});
