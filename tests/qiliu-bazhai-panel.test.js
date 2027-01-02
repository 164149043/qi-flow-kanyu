import { describe, expect, it, vi } from 'vitest';
import { analyzeState, templates } from '../src/kanyu/editor/plans.js';
import { convertPlan } from '../src/plan/convert.js';
import { DataPanel } from '../src/ui/DataPanel.js';

// 测试侧栏与三维场景、导入方案间的绑定，省去其余实时图表的 canvas。
vi.mock('../src/ui/BazhaiPanel.js', () => ({
  installBazhaiPanel: (_, handlers) => ({ ...handlers, update: vi.fn() }),
}));

function panel() {
  const p = Object.assign(Object.create(DataPanel.prototype), {
    bazhaiSection: { querySelector: vi.fn(), scrollIntoView: vi.fn() },
    sub: { bazhaiNote: {} },
    _drawGrid: vi.fn(),
    onBazhaiSelect: vi.fn(),
  });
  p._bindBazhai();
  p.updateFengshui({ doorFacing: 180, year: 2026 });
  return p;
}

const grid = { W: 150, H: 100, cell: 0.2 };
const shares = (rooms) =>
  rooms.map((room) => Object.fromEntries(room.coverage.map(({ gong, percent }) => [gong, percent])));

describe('炁流八宅面板', () => {
  it.each(templates)('$name 带入原始房间边界，朝向变化后与堪舆各宫占比一致', ({ build }) => {
    const state = {
      objects: build(),
      size: 1.2,
      center: { x: 20, y: -10 },
      unitsPerMeter: 50,
      rotation: 37,
    };
    const { source, planOffset } = convertPlan({ state }, grid);
    const p = panel();
    expect(source.bazhaiRadius).toBeCloseTo((102.4 * 1.2) / 50);
    p.setBazhaiSource(JSON.parse(JSON.stringify(source)), planOffset);
    expect(shares(p.bazhai.rooms)).toEqual(shares(analyzeState(state).rooms));
    p.setBazhaiOffset(90);
    expect(shares(p.bazhai.rooms)).toEqual(shares(analyzeState({ ...state, rotation: 90 }).rooms));
    expect(p.bazhai.rooms.every((r) => !('value' in r))).toBe(true);
  });

  it('从右侧切换图层后与左侧同步，隐藏时退出房间和方位分析', () => {
    const p = panel();
    p.onToggleBazhai = () => p.setBazhaiVisible(!p.bazhai.layerVisible);
    p.bazhaiPanel.onToggle();
    expect(p.bazhai.layerVisible).toBe(true);
    p.selectBazhai('离');
    p.bazhaiPanel.onToggle();
    expect(p.bazhai).toMatchObject({ layerVisible: false, selected: null, selectedRoom: null });
    p.setBazhaiVisible(true);
    expect(p.bazhai.selected).toBeNull();
  });

  it('调整图上方向后，与堪舆区分门位和宅向，选中的房间仍联动', () => {
    const state = { objects: templates[0].build(), center: { x: 0, y: 0 }, doorDir: 180 };
    const { source } = convertPlan({ state }, grid);
    const p = panel();
    p.setBazhaiSource(source);
    p.bazhaiPanel.onRoom(0);
    p.setBazhaiOffset(90);
    expect(p.onBazhaiSelect).toHaveBeenLastCalledWith(null, p.bazhai.rooms[0]);
    const { bazhai } = analyzeState({ ...state, rotation: 90 });
    expect(p.bazhai.pan.doorGua).toBe(bazhai.doorGua);
    expect(p.bazhai.pan.xiangGua).toBe(bazhai.xiangGua);
    p.setBazhaiVisible(false);
    expect(p.bazhai.selectedRoom).toBeNull();
  });

  it('同一房间切换模式时只切换模拟读数，不改动八宅占比', () => {
    const p = panel();
    const { source } = convertPlan({ state: { objects: templates[0].build() } }, grid);
    p.setBazhaiSource(source);
    p.bazhaiSection.open = true;
    const before = shares(p.bazhai.rooms);
    const field = (v) => new Float32Array((grid.W + 2) * (grid.H + 2)).fill(v);
    const frame = { ...grid, solid: field(0), u: field(3), v: field(4), dye: field(0.625) };
    const readings = [];
    p.bazhaiPanel.updateMetrics = (label, read) => readings.push([label, read(0)]);
    p.mode = 'energy';
    p.updateBazhaiReadings(frame, grid.cell);
    expect(readings).toHaveLength(0);
    p.bazhaiPanel.onRoom(0);
    for (const mode of ['energy', 'speed', 'light']) {
      p.mode = mode;
      p.updateBazhaiReadings(frame, grid.cell);
    }
    expect(readings).toEqual([
      ['相对炁浓度 · 房间均值', '0.6250'],
      ['流速 · 房间均值', '5.000'],
      ['相对光强 · 房间均值', '0.625'],
    ]);
    expect(shares(p.bazhai.rooms)).toEqual(before);
  });

  it('换图后清除旧选择，旧存档不从标注点猜测落宫', () => {
    const p = panel();
    const { source } = convertPlan({ state: { objects: templates[0].build() } }, grid);
    p.setBazhaiSource(source);
    p.bazhaiPanel.onRoom(0);
    expect(p.bazhai.selectedRoom).toBe(0);
    p.setBazhaiSource({ rooms: [{ name: '主卧', i: 1, j: 2 }] });
    expect(p.bazhai).toMatchObject({ selected: null, selectedRoom: null, rooms: [] });
    expect(p.sub.bazhaiNote.textContent).toContain('重新载入');
    p.selectBazhai('中');
    p.setBazhaiSource(null);
    expect(p.bazhai).toMatchObject({ selected: null, rooms: [] });
  });

  it('点击面板通知场景，场景点选不回发，门向变化重排星名并保留选宫', () => {
    const p = panel();
    expect(p.bazhai.pan.zuoGua).toBe('坎');
    p.bazhaiPanel.onSelect('乾');
    p.bazhaiPanel.onSelect(null);
    expect(p.onBazhaiSelect.mock.calls).toEqual([['乾'], [null]]);
    p.selectBazhai('巽');
    expect(p.bazhaiSection.open).toBe(true);
    p.updateFengshui({ doorFacing: 0, year: 2027 });
    expect(p.bazhai).toMatchObject({ selected: '巽', pan: { zuoGua: '离' } });
    expect(p._drawGrid).toHaveBeenLastCalledWith(2027);
    p.selectBazhai(null);
    expect(p.onBazhaiSelect).toHaveBeenCalledTimes(2);
    expect(p.bazhaiSection.scrollIntoView).toHaveBeenCalledTimes(1);
  });
});
