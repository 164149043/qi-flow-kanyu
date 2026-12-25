import { sample, syncRooms, bounds, evaluatePlan, furnitureReport } from './model.js';
import { makeItem } from './furniture.js';
import { checkLayout } from './layout.js';
import { bazhaiPan, degToGua } from '../core/fengshui/bazhai.js';
import { degToMountain } from '../core/fengshui/twentyfour.js';
import { yearFeixingPan } from '../core/fengshui/feixing-year.js';
import { oppositeMountain, xuankongPan } from '../core/index.js';
import { comprehensiveScore } from '../core/fengshui/scoring.js';

export const layerSize = 640;
export { planKey, saveIfCurrent, defaultNames, listPlans, uniqueName, newId, imageOf, releaseImage } from '../../plan/storage.js';
const rect = (type, x, y, w, h) => ({ type, x: x + w / 2, y: y + h / 2, w, h });
const door = (type, x, y, angle = 0) => ({ type, x, y, angle });
function adjusted() {
  const objects = sample();
  objects.find((o) => o.type === 'entry').y = 86;
  objects.find((o) => o.type === 'bed' && o.y > 0).y = 114;
  return objects;
}
function wallStudio() {
  const sketch = {
    objects: [
      [-200, -150, 200, -150],
      [200, -150, 200, 150],
      [200, 150, -200, 150],
      [-200, 150, -200, -150],
      [-50, -150, -50, 150],
      [80, -150, 80, -40],
      [-50, -40, 200, -40],
    ].map(([x, y, x2, y2]) => ({ type: 'wall', x, y, x2, y2 })),
  };
  syncRooms(sketch);
  for (const o of sketch.objects.filter((o) => o.rings)) {
    o.type = o.x < -50 ? 'master' : o.y > -40 ? 'living' : o.x < 80 ? 'bathroom' : 'kitchen';
  }
  return [
    ...sketch.objects,
    door('door', -50, 58, 90),
    door('door', 24, -40),
    door('door', 130, -40),
    door('window', -125, -150),
    door('window', 54, 150),
    door('entry', 200, 102, 90),
    makeItem('bed', -150, -60, 270),
    makeItem('desk', -120, 107),
    makeItem('sofa', -20, 55, 90),
    makeItem('stove', 140, -130, 180),
  ];
}
export const templates = [
  {
    name: '一室一厅',
    note: '独立卧室 · 开放客餐厅',
    build: () => [
      rect('master', -180, -140, 160, 280),
      rect('bathroom', -20, -140, 90, 95),
      rect('kitchen', 70, -140, 110, 95),
      rect('living', -20, -45, 200, 185),
      door('entry', 180, 90, 90),
      door('door', -20, 45, 90),
      door('door', 25, -45),
      door('door', 125, -45),
      door('window', -100, -140),
      door('window', 95, 140),
      door('window', 130, -140),
      makeItem('bed', -130, -40, 270),
      makeItem('desk', -105, 100),
      makeItem('sofa', 10, 38, 90),
      makeItem('stove', 130, -105, 180),
    ],
  },
  { name: '两室一厅', note: '双卧室 · 南向阳台', build: sample },
  { name: '两室一厅 · 调整版', note: '移动入户门与次卧床位', build: adjusted },
  { name: '墙线练习 · 一室', note: '拖动隔墙 · 门窗跟随', build: wallStudio },
  {
    name: '三室一厅',
    note: '南北分区 · 独立厨房',
    build: () => [
      rect('master', -240, -180, 165, 180),
      rect('bedroom', -240, 0, 165, 180),
      rect('bedroom', 90, -180, 150, 130),
      rect('bathroom', -75, -180, 165, 85),
      rect('kitchen', 90, 50, 150, 130),
      rect('living', -75, -95, 165, 275),
      rect('storage', 90, -50, 150, 100),
      door('entry', 0, 180),
      door('door', -75, -48, 90),
      door('door', -75, 65, 90),
      door('door', 5, -95),
      door('door', 90, -73, 90),
      door('door', 90, 5, 90),
      door('door', 90, 108, 90),
      door('window', -160, -180),
      door('window', -160, 180),
      door('window', 175, -180),
      door('window', 180, 180),
      makeItem('bed', -190, -120, 270),
      makeItem('bed', -190, 120, 270),
      makeItem('bed', 190, -116, 90),
      makeItem('sofa', -40, 15, 90),
      makeItem('stove', 220, 120, 270),
    ],
  },
];
export function analyzeState(state, year = new Date().getFullYear()) {
  const {
    objects = [],
    doorDir = 180,
    buildYear = 2010,
    center = { x: 0, y: 0 },
    rotation = 0,
    size = 1,
  } = state;
  const radians = (rotation * Math.PI) / 180,
    innerR = layerSize * 0.16;
  const { rooms, doorGua } = evaluatePlan(objects, center, radians, size, innerR);
  const bazhai = { ...bazhaiPan(degToGua(doorDir)), doorGua };
  const yearFx = yearFeixingPan(state.flowYear || year);
  const xuankong = xuankongPan(buildYear, oppositeMountain(degToMountain(doorDir)));
  const items = furnitureReport(objects, center, radians, size, innerR, bazhai, yearFx);
  const score = comprehensiveScore({ rooms, bazhai, yearFx, xuankong, innerR });
  return { rooms, bazhai, yearFx, xuankong, score, items };
}
export function summarize(state) {
  const { score, rooms, items } = analyzeState(state);
  const layout = checkLayout(state.objects, state.unitsPerMeter);
  return {
    score,
    rooms: rooms.length,
    layout,
    items,
    flags: layout.reduce((s, g) => s + g.count, 0),
    ids: new Set(state.objects.map((o) => o.uid).filter(Boolean)),
    box: bounds(state.objects),
  };
}
export function compareGroups(a, b) {
  const shared = [...a.ids].some((id) => b.ids.has(id));
  return a.layout.map((g, i) => {
    const next = b.layout[i],
      left = g.rows.filter((r) => r.flag),
      right = next.rows.filter((r) => r.flag);
    const key = (r) => (shared && r.refs?.every(Boolean) ? r.refs.join('/') : r.label);
    const missing = g.missing || next.missing;
    const changes = [];
    const diff = (x, y, status, other) => {
      for (const r of x)
        if (!y.some((t) => key(t) === key(r))) {
          const absent = shared && r.refs?.some((id) => id && !other.ids.has(id));
          changes.push({ label: r.label, status: absent ? '对象有变' : status });
        }
    };
    if (!missing) {
      diff(left, right, shared ? '已消除' : '仅原方案', b);
      diff(right, left, shared ? '新增' : '仅当前方案', a);
    }
    return { name: g.name, from: g.status, to: next.status, missing, changes };
  });
}
