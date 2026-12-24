import { describe, test, expect } from 'vitest';
import { posToGong } from '../src/kanyu/core/fengshui/geju.js';
import { bazhaiPan, degToGua } from '../src/kanyu/core/fengshui/bazhai.js';
import { yearFeixingPan } from '../src/kanyu/core/fengshui/feixing-year.js';
import { xuankongPan } from '../src/kanyu/core/index.js';
import { comprehensiveScore } from '../src/kanyu/core/fengshui/scoring.js';
import { sample, evaluatePlan, closest, edges, bounds } from '../src/kanyu/editor/model.js';
import { createEditor } from '../src/kanyu/editor/editor.js';

const origin = { x: 0, y: 0 };
function analyze(objects, year = 2026) {
  const { rooms, doorGua } = evaluatePlan(objects, origin, 0, 1, 102.4);
  return comprehensiveScore({
    bazhai: { ...bazhaiPan('离'), doorGua },
    rooms,
    innerR: 102.4,
    yearFx: yearFeixingPan(year),
    xuankong: xuankongPan(2010, '子'),
  });
}
describe('堪舆工作台', () => {
  test('每度判宫与宅向一致，正北两侧同属坎', () => {
    for (let deg = 0; deg < 360; deg++) {
      const rad = (deg * Math.PI) / 180;
      expect(posToGong(180 * Math.sin(rad), -180 * Math.cos(rad), 30)).toBe(degToGua(deg));
    }
    expect(posToGong(-10, -180, 30)).toBe('坎');
    expect(posToGong(10, -180, 30)).toBe('坎');
    expect(posToGong(0, 0, 30)).toBe('中');
  });
  test('中心偏移、旋转和盘面缩放共同作用于门与房间', () => {
    const items = ['master', 'entry'].map((type) => ({ type, x: 20, y: -150 }));
    const { doorGua, rooms } = evaluatePlan(items, { x: 20, y: 50 }, Math.PI / 2, 2, 30);
    expect(doorGua).toBe('震');
    expect(rooms[0].x).toBeCloseTo(100);
    expect(rooms[0].y).toBeCloseTo(0);
  });
  test('房间顺序、次卧与年度均不影响固定评分', () => {
    const a = analyze(sample()),
      b = analyze(sample().reverse(), 2027);
    expect(a.missing).toEqual([]);
    expect(a.score).toBe(74);
    expect(a.groups.basePans).toEqual(b.groups.basePans);
    expect(a.groups.flowYear).not.toEqual(b.groups.flowYear);
    expect(analyze(sample().filter((o) => o.type !== 'bedroom')).score).toBe(a.score);
  });
  test('宅向不能替代门，普通卧室不能替代主卧', () => {
    const score = analyze([{ type: 'bedroom', x: 0, y: -140 }]);
    expect(score.missing).toEqual(['入户门', '主卧', '厨房']);
    expect(score.groups.basePans[1].score).toBeNull();
  });
  test('吸附边与端点，矩形外接中心', () => {
    const seg = edges({ x: 10, y: 20, w: 100, h: 100 });
    expect(closest({ x: 59, y: 0 }, seg, 4)).toMatchObject({ x: 60, y: 0 });
    expect(closest({ x: 61, y: 69 }, seg, 4, true)).toMatchObject({ x: 60, y: 70 });
    expect(bounds(sample())).toEqual({ x: 0, y: 0, w: 440, h: 340 });
  });
  test('拖出房间、调整角点、撤销、重做和取消手势', () => {
    const stage = { scale: 1, screenToRotateLayer: (x, y) => ({ x, y }), render() {} };
    const ed = createEditor(
      stage,
      () => {},
      () => 'master',
    );
    const event = (clientX, clientY) => ({ clientX, clientY });
    const draw = stage.onDraw;
    ed.tool = 'room';
    draw.down(event(0, 0));
    draw.move(event(100, 80));
    draw.up();
    ed.tool = 'select';
    draw.down(event(100, 80));
    draw.move(event(140, 90));
    draw.up();
    expect(ed.objects[0]).toMatchObject({ w: 140, h: 90, x: 70, y: 45 });
    ed.undo();
    expect(ed.objects[0].w).toBe(100);
    ed.redo();
    expect(ed.objects[0].w).toBe(140);
    ed.tool = 'pen';
    draw.down(event(0, 0));
    draw.cancel();
    expect(ed.objects).toHaveLength(1);
  });
});
