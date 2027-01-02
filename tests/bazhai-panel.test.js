import { expect, it, vi } from 'vitest';
import { installBazhaiPanel, roomsInPalace } from '../src/ui/BazhaiPanel.js';
import { bazhaiRoomCells } from '../src/ui/DataPanel.js';
import { bazhaiPan } from '../src/kanyu/core/fengshui/bazhai.js';
import { measure } from '../src/plan/rooms.js';
import { analyzeState } from '../src/kanyu/editor/plans.js';
import { sample, title } from '../src/kanyu/editor/model.js';

function setup() {
  let onClick;
  const root = {
    classList: { add: vi.fn() },
    contains: () => true,
    querySelector: () => null,
    addEventListener: (_, handler) => {
      onClick = handler;
    },
  };
  const click = (dataset) => onClick({ target: { closest: () => ({ dataset }) } });
  const onSelect = vi.fn(),
    onRoom = vi.fn();
  vi.stubGlobal('document', { activeElement: { dataset: {} } });
  const panel = installBazhaiPanel(root, { onSelect, onRoom });
  return { root, click, onSelect, onRoom, panel };
}

it('东南宫按各房间自身覆盖率排列，返回原始房间索引', () => {
  const { rooms } = analyzeState({ objects: sample() });
  const entries = roomsInPalace(rooms, '巽');
  expect(entries.map(({ room, part }) => [title(room), part.percent])).toEqual([
    ['阳台', '57.1%'],
    ['客厅', '17.4%'],
  ]);
  for (const { room, index } of entries) expect(rooms[index]).toBe(room);
});

it('八方、中宫、同名房间与面积条联动，外部更新不回传事件', () => {
  const { root, click, onSelect, onRoom, panel } = setup();
  try {
    const rooms = ['卧室', '卧室', '<img onerror=alert()>'].map((name) => ({
      name,
      coverage: [{ gong: '巽', percent: '100%', share: 1 }],
    }));
    panel.update({ pan: { ...bazhaiPan('离'), doorGua: '震' }, rooms });
    expect(onSelect).not.toHaveBeenCalled();
    expect(root.innerHTML).toContain('坎宅 · 坐北朝南');
    expect(root.innerHTML).toContain('门位正东');
    expect([...root.innerHTML.matchAll(/data-gong="(.)"/g)].map((m) => m[1]).join('')).toBe(
      '乾坎艮兑中震坤离巽',
    );
    click({ gong: '巽' });
    expect(root.innerHTML).toContain('135°');
    expect(root.innerHTML).not.toContain('<img');
    expect(root.innerHTML).toContain('卧室 2');
    click({ room: '1' });
    expect(onRoom).toHaveBeenCalledWith(1);
    expect(root.innerHTML).toContain('东南 · 生气');
    click({ jump: '巽' });
    panel.select('巽');
    expect(onSelect.mock.calls).toEqual([['巽'], ['巽'], [null]]);
    panel.select('中');
    expect(root.innerHTML).toContain('不布八星');
    expect(root.innerHTML).toContain('大游年歌诀');
  } finally {
    vi.unstubAllGlobals();
  }
});

it('模拟均值仅取原始房间内的格心，排除内孔和实时墙格', () => {
  const square = (r) => [
    [-r, -r],
    [r, -r],
    [r, r],
    [-r, r],
  ];
  const cells = bazhaiRoomCells([square(0.3), square(0.1)], 5, 5, 0.2);
  expect(cells).toEqual([16, 17, 18, 23, 25, 30, 31, 32]);
  const dye = new Float32Array(49).fill(2),
    solid = new Uint8Array(49);
  dye[16] = 5.5;
  dye[17] = 99;
  solid[17] = 1;
  expect(measure(cells, 'energy', { solid, dye }).mean).toBe(2.5);
});
