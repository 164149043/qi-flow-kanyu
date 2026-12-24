import { describe, test, expect } from 'vitest';
import { makeItem, overlaps, hitItem, isItem } from '../src/kanyu/editor/furniture.js';
import { sample, furnitureReport, evaluatePlan, syncRooms, pick } from '../src/kanyu/editor/model.js';
import { createEditor } from '../src/kanyu/editor/editor.js';
import { bazhaiPan } from '../src/kanyu/core/fengshui/bazhai.js';
import { yearFeixingPan } from '../src/kanyu/core/fengshui/feixing-year.js';
import { comprehensiveScore } from '../src/kanyu/core/fengshui/scoring.js';
import { xuankongPan } from '../src/kanyu/core/index.js';

const center = { x: 0, y: 0 };
const bazhai = bazhaiPan('离'),
  yearFx = yearFeixingPan(2026);
const analyze = (objects, rotation = 0) =>
  furnitureReport(objects, center, rotation, 1, 102.4, bazhai, yearFx);
const room = { type: 'master', x: 0, y: 0, w: 200, h: 200 };
describe('家具方位和房间归属', () => {
  test('示例的四类家具可以定位，家具不会参与房间计分', () => {
    const objects = sample();
    const rows = analyze(objects);
    expect(rows.map((r) => r.room)).toEqual(['主卧', '卧室', '厨房', '客厅', '卧室']);
    expect(rows.every((r) => !r.warnings.length)).toBe(true);
    expect(rows[0]).toMatchObject({ axis: '床头', degrees: 270, gong: '乾', facing: '兑' });
    const score = (objects) => {
      const { rooms, doorGua } = evaluatePlan(objects, center, 0, 1, 102.4);
      return comprehensiveScore({
        rooms,
        bazhai: { ...bazhai, doorGua },
        yearFx,
        innerR: 102.4,
        xuankong: xuankongPan(2010, '子'),
      });
    };
    expect(score(objects)).toEqual(score(objects.filter((o) => !isItem(o))));
  });
  test('叠加户型旋转后同时更新中心落位与朝向，独立旋转只改变朝向', () => {
    const item = makeItem('desk', 0, -150, 315);
    expect(analyze([item], Math.PI / 2)[0]).toMatchObject({ gong: '震', facing: '艮', degrees: 45 });
    item.angle = 270;
    expect(analyze([item], Math.PI / 2)[0]).toMatchObject({ gong: '震', facing: '坎', degrees: 0 });
  });
  test('点位不能冒充房间，重叠房间不猜归属', () => {
    const item = makeItem('sofa', 0, 0);
    expect(analyze([item, { type: 'living', ...center }])[0].room).toBe('未归属');
    expect(analyze([item, room, { ...room, type: 'living' }])[0].room).toBe('多区域重叠');
  });
  test('边界相切、跨墙与重叠', () => {
    const bed = makeItem('bed', 68, 0),
      desk = makeItem('desk', 9, 0);
    expect(overlaps(bed, desk)).toBe(false);
    expect(analyze([room, bed, desk])[0].warnings).toEqual([]);
    bed.angle = 45;
    expect(overlaps(bed, desk)).toBe(true);
    expect(analyze([room, bed, desk])[0].warnings).toHaveLength(2);
  });
  test('凹形墙内的桌子，局部跨越凹角时可识别', () => {
    const pts = [
      [0, 0],
      [200, 0],
      [200, 100],
      [100, 100],
      [100, 200],
      [0, 200],
    ];
    const ed = {
      objects: pts.map(([x, y], i) => ({
        type: 'wall',
        x,
        y,
        x2: pts[(i + 1) % 6][0],
        y2: pts[(i + 1) % 6][1],
      })),
    };
    syncRooms(ed);
    ed.objects.at(-1).type = 'study';
    const desk = makeItem('desk', 90, 90);
    const [row] = analyze([...ed.objects, desk]);
    expect(row.room).toBe('书房');
    expect(row.warnings[0]).toContain('边界');
  });
  test('命中区域随旋转改变，选中家具优先于房间', () => {
    const item = makeItem('desk', 0, 0, 90);
    expect(hitItem(item, { x: 23, y: 0 })).toBe(false);
    expect(pick([item, room], { x: 0, y: 23 }, 1)).toBe(item);
  });
  test('摆放、拖动、撤销、重做、房间移动和刷新', () => {
    const stage = { scale: 1, screenToRotateLayer: (x, y) => ({ x, y }), render() {} };
    const ed = createEditor(
      stage,
      () => {},
      () => 'living',
    );
    const drag = (tool, x, y, u, v) => {
      ed.tool = tool;
      stage.onDraw.down({ clientX: x, clientY: y });
      stage.onDraw.move({ clientX: u, clientY: v });
      stage.onDraw.up({});
    };
    ed.load({ objects: [{ ...room }], center });
    drag('bed', 0, 0, 10, 20);
    drag('select', 10, 20, 20, 30);
    ed.undo();
    expect(ed.objects[1]).toMatchObject({ x: 10, y: 20 });
    ed.redo();
    drag('select', -80, -80, -50, -80);
    expect(ed.objects[1]).toMatchObject({ x: 50, y: 30 });
    const state = JSON.parse(JSON.stringify({ objects: ed.objects, center }));
    ed.load(state);
    expect(analyze(ed.objects)[0].room).toBe('主卧');
  });
});
