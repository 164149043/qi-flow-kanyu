import { expect, it } from 'vitest';
import { wallDraftIssue } from '../src/kanyu/editor/wall-draft.js';

const wall = (x, y, x2, y2) => ({ type: 'wall', x, y, x2, y2 });
const divider = (...coords) => ({ ...wall(...coords), virtual: true });
const room = { type: 'living', x: 50, y: 40, w: 100, h: 80 };
const duplicate = '这条边已存在，无需重复绘制';

it('正反向重描、局部回折与多个共线墙段完整覆盖采用相同提示', () => {
  const parts = [wall(90, 0, 50, 0), divider(90, 0, 135, 0), wall(0, 0, 60, 0)];
  for (const line of [wall(50, 0, 90, 0), wall(60, 0, 20, 0), divider(135, 0, 0, 0), wall(3, 0, 128, 0)])
    expect(wallDraftIssue(parts, line)).toBe(duplicate);
});

it('已有墙线仅覆盖中间、头尾或局部时均提示从墙端续画，不把空隙算入整段', () => {
  const lines = [wall(0, 0, 20, 0), wall(30, 0, 80, 0)];
  for (const candidate of [wall(0, 0, 80, 0), wall(22, 0, 90, 0), divider(40, 0, 26, 0), wall(10, 0, 21, 0)])
    expect(wallDraftIssue(lines, candidate)).toContain('重叠');
  expect(wallDraftIssue(lines, wall(20, 0, 30, 0))).toBe('');
});

it('斜墙允许浮点误差，共点延长、垂直接墙和错开的平行线可以落笔', () => {
  const diagonal = wall(0.1, 0.2, 60.1, 80.2);
  expect(wallDraftIssue([diagonal], wall(30.1, 40.20000001, 60.1, 80.2))).toBe(duplicate);
  expect(wallDraftIssue([diagonal], wall(30.1, 40.2, 90.1, 120.2))).toContain('重叠');
  for (const candidate of [
    wall(60.1, 80.2, 120.1, 160.2),
    wall(30.1, 40.2, 70.1, 10.2),
    wall(70.1, 10.2, -9.9, 70.2),
    wall(0.1, 0.3, 60.1, 80.3),
  ])
    expect(wallDraftIssue([diagonal], candidate)).toBe('');
});

it('矩形外框可接分区线、可与其他矩形共墙，直接重描外框则提示', () => {
  expect(wallDraftIssue([room], divider(100, 75, 100, 5))).toBe(duplicate);
  expect(wallDraftIssue([room], wall(25, 80, 135, 80))).toContain('重叠');
  expect(wallDraftIssue([room], divider(0, 40, 100, 40))).toBe('');
  expect(wallDraftIssue([room], { ...room, x: 150 })).toBe('');
});

it('穿门窗预警只针对实体边，排除已解除绑定的开口和贴门框的接头', () => {
  const line = wall(50, 70, 50, 0);
  for (const type of ['door', 'entry', 'window']) {
    const item = { type, x: 50, y: 0, angle: 180, span: 40 };
    const plan = [room, item];
    expect(wallDraftIssue(plan, line)).toContain('穿过门窗');
    expect(wallDraftIssue([...plan, line], line)).toContain('穿过门窗');
    expect(wallDraftIssue(plan, { ...room, x: 100 })).toContain('穿过门窗');
    expect(wallDraftIssue(plan, divider(50, 70, 50, 0))).toBe('');
    expect(wallDraftIssue(plan, wall(30, 0, 30, 60))).toBe('');
    expect(wallDraftIssue([room, { ...item, detached: true }], line)).toBe('');
  }
});

it('预览不修改原对象，忽略正在拖动的候选、笔迹与零长起点', () => {
  const draft = wall(30, 20, 50, 20);
  const objects = [
    {
      type: 'pen',
      points: [
        [0, 20],
        [100, 20],
      ],
    },
    room,
    draft,
  ];
  const before = structuredClone(objects);
  expect(wallDraftIssue(objects, draft)).toBe('');
  expect(wallDraftIssue(objects, wall(0, 0, 0, 0))).toBe('');
  expect(wallDraftIssue(objects, wall(0, 0, NaN, 0))).toContain('无效');
  expect(objects).toEqual(before);
});
