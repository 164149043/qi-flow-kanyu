import { describe, expect, test } from 'vitest';
import { beginEdit, binding, slideOnHost, setLength } from '../src/kanyu/editor/constraints.js';
import { createEditor } from '../src/kanyu/editor/editor.js';
import { isOpening } from '../src/kanyu/editor/model.js';
import {
  templates,
  summarize,
  compareGroups,
  listPlans,
  planKey,
  uniqueName,
  imageOf,
  releaseImage,
} from '../src/kanyu/editor/plans.js';

const build = (name) => templates.find((t) => t.name === name).build();
const wall = { type: 'wall', x: 0, y: 0, x2: 200, y2: 0 };
const opening = { type: 'door', x: 50, y: 0, angle: 180 };
function editor(objects) {
  const stage = { scale: 1, screenToRotateLayer: (x, y) => ({ x, y }), render() {} };
  const ed = createEditor(
    stage,
    () => {},
    () => 'living',
  );
  ed.load({ objects });
  return { ed, draw: stage.onDraw };
}
describe('墙体、共边与门窗', () => {
  test('一条边连接两间房，拖动时保持共边并约束最小宽度', () => {
    const a = { type: 'master', x: 50, y: 60, w: 100, h: 120 };
    const b = { type: 'living', x: 150, y: 30, w: 100, h: 60 };
    const c = { ...b, y: 90 };
    const door = { ...opening, x: 100, y: 90, angle: 90 };
    const edit = beginEdit([a, b, c, door], b);
    edit.resize(3, 210);
    expect([a.w, b.w, c.w, door.x]).toEqual([185, 15, 15, 185]);
    edit.resize(3, 70);
    expect([a.w, b.w, c.w, door.x]).toEqual([70, 130, 130, 70]);
    beginEdit([a, b, c, door], a, true).resize(1, 50);
    expect([a.w, b.w, c.w]).toEqual([50, 130, 130]);
  });
  test('墙长输入固定起点，连接端点和丁字接头跟随，整次变更可以撤销重做', () => {
    const { ed } = editor([
      { ...wall },
      { ...wall, x: 100, x2: 100, y2: 50 },
      { ...wall, x: 200, y2: 80 },
      { ...opening },
    ]);
    setLength(ed, ed.objects[0], 300);
    expect(ed.objects.map((o) => o.x)).toEqual([0, 150, 300, 75]);
    expect(ed.objects[0].x2).toBe(300);
    ed.undo();
    expect(ed.objects.map((o) => o.x)).toEqual([0, 100, 200, 50]);
    ed.redo();
    expect(ed.objects.map((o) => o.x)).toEqual([0, 150, 300, 75]);
  });
  test('转动墙体保留门的翻转方向，沿墙滑动时不能越过端点，解除绑定后不跟随', () => {
    const w = { ...wall },
      door = { ...opening },
      win = { ...opening, type: 'window', detached: true };
    const objects = [w, door, win];
    beginEdit(objects, w).wall({ x2: 0, y2: 200 });
    expect(door).toMatchObject({ x: 0, y: 50, angle: 270 });
    expect(win.x).toBe(50);
    const saved = structuredClone(objects);
    slideOnHost(binding(saved, saved[1]), saved[1], { x: 70, y: 215 });
    expect(saved[1]).toMatchObject({ x: 0, y: 183 });
    expect(binding(saved, saved[2])).toBeNull();
  });
  test('新门吸附在墙端时留出半个门宽，按住 Alt 可以脱离', () => {
    const { ed, draw } = editor([{ ...wall }]);
    ed.tool = 'door';
    draw.down({ clientX: 3, clientY: 5 });
    draw.up();
    const door = ed.objects.at(-1);
    expect(door).toMatchObject({ x: 17, y: 0 });
    ed.tool = 'select';
    draw.down({ clientX: 17, clientY: 0 });
    draw.move({ clientX: 22, clientY: 40, altKey: true });
    draw.up();
    expect(door).toMatchObject({ x: 22, y: 40, detached: true });
  });
  test('拖动隔墙保持四个封闭区域与房间用途，内门随墙移动', () => {
    const { ed, draw } = editor(build('墙线练习 · 一室'));
    const rooms = () =>
      ed.objects
        .filter((o) => o.rings)
        .map((o) => o.type)
        .sort();
    const before = rooms();
    draw.down({ clientX: -50, clientY: -80 });
    draw.move({ clientX: -70, clientY: -66 });
    draw.up();
    expect(rooms()).toEqual(before);
    expect(ed.objects.find((o) => o.type === 'door').x).toBe(-70);
    ed.undo();
    expect(ed.objects.find((o) => o.type === 'door').x).toBe(-50);
  });
});
describe('方案与对照', () => {
  test.each(templates)('$name 独立创建，门窗均有对应墙体，固定评分资料完整', (t) => {
    const objects = t.build();
    expect(objects[0]).not.toBe(t.build()[0]);
    for (const o of objects.filter(isOpening)) expect(binding(objects, o)).toBeTruthy();
    const report = summarize({ objects });
    expect(report.rooms).toBeGreaterThanOrEqual(4);
    expect(report.score.missing).toEqual([]);
  });
  test('移动门床后只改变形势检查，不为此重复加分', () => {
    const report = (name) => summarize({ objects: build(name).map((o, i) => ({ ...o, uid: String(i) })) });
    const a = report('两室一厅'),
      b = report('两室一厅 · 调整版');
    expect([a.flags, b.flags, a.score.score, b.score.score]).toEqual([3, 0, 74, 74]);
    const status = (x, y) => compareGroups(x, y).flatMap((r) => r.changes.map((c) => c.status));
    expect(status(a, b)).toEqual(Array(3).fill('已消除'));
    expect(status(b, a)).toEqual(Array(3).fill('新增'));
    expect(status(a, summarize({ objects: [] }))).toEqual([]);
    expect(status(a, summarize({ objects: build('两室一厅 · 调整版') }))).toEqual(Array(3).fill('仅原方案'));
  });
  test('删除对象不等于消除问题', () => {
    const objects = build('两室一厅').map((o, i) => ({ ...o, uid: String(i) }));
    const next = objects.filter((o) => !(o.type === 'bed' && o.y > 0));
    const rows = compareGroups(summarize({ objects }), summarize({ objects: next })).flatMap(
      (r) => r.changes,
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((c) => c.status === '对象有变')).toBe(true);
  });
  test('保留旧户型、命名去重，最后一份引用删除后才释放底图', () => {
    const imageKey = 'kanyu:image';
    const data = new Map([
      [imageKey, 'old'],
      ['kanyu:state', '{"objects":[]}'],
      [planKey('copy'), JSON.stringify({ imageKey, name: '副本' })],
    ]);
    const storage = {
      get length() {
        return data.size;
      },
      key: (i) => [...data.keys()][i],
      getItem: (k) => data.get(k),
      removeItem: (k) => data.delete(k),
    };
    const plans = listPlans(storage);
    expect(plans.map((p) => p.id)).toEqual(['demo', 'mine', 'copy']);
    expect(uniqueName(plans, '副本')).toBe('副本 2');
    expect(imageOf('mine', plans[1].state)).toBe(imageKey);
    data.set('kanyu:state', '{"imageKey":null}');
    releaseImage(storage, imageKey);
    expect(data.has(imageKey)).toBe(true);
    data.delete(planKey('copy'));
    releaseImage(storage, imageKey);
    expect(data.has(imageKey)).toBe(false);
  });
});
