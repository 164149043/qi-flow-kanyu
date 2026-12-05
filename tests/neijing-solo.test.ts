/**
 * 内景·单独查看的规则：哪些能单独查看、怎么退层、部件怎么称呼、镜头离多远、画面可用区域有多大。
 * 这些都是 core/solo.ts 里的纯函数，不碰界面和 three。
 */
import { describe, test, expect } from 'vitest';
import { back, fitBoxDistance, inSolo, isPart, partLabel, rootSelection, shownZangfu, soloKey, soloTargetOf, viewArea } from '../src/neijing/core/solo';
import { belongsTo, ZANGFU_BY_ID } from '../src/neijing/core/tables';
import type { Selection } from '../src/neijing/store';

const gan: Selection = { kind: 'zangfu', id: 'gan' };
const xin: Selection = { kind: 'zangfu', id: 'xin' };
const xinbao: Selection = { kind: 'zangfu', id: 'xinbao' };
const lv = { kind: 'structure', layer: 'organ', name: 'Left ventricle' } as Selection;
const seg = { kind: 'structure', layer: 'organ', name: 'Left medial segment of liver (IV)' } as Selection;

describe('能不能单独查看', () => {
  test('没选中东西、选的是经或穴位，都不能', () => {
    expect(soloTargetOf(null)).toBeNull();
    expect(soloTargetOf({ kind: 'meridian', id: 'LR' })).toBeNull();
    expect(soloTargetOf({ kind: 'point', id: 'LR3_L' })).toBeNull();
  });
  test('脏腑的主体是它自己', () => {
    expect(soloTargetOf(gan)).toEqual({ kind: 'zangfu', id: 'gan' });
  });
  test('三焦没有实体，不能单独查看', () => {
    expect(soloTargetOf({ kind: 'zangfu', id: 'sanjiao' })).toBeNull();
  });
  test('心包没有实体，借心脏显示：主体还是心包，显示时落到心脏', () => {
    expect(soloTargetOf(xinbao)).toEqual({ kind: 'zangfu', id: 'xinbao' });
    expect(shownZangfu('xinbao')).toBe('xin');
    expect(shownZangfu('gan')).toBe('gan');
  });
  test('单个结构也能单独查看', () => {
    expect(soloTargetOf(lv)).toEqual({ kind: 'structure', layer: 'organ', name: 'Left ventricle' });
  });
});

describe('主体和成员', () => {
  test('脏腑的主体：属于这个脏腑的结构都是成员', () => {
    const t = soloTargetOf(gan)!;
    expect(inSolo(t, { layer: 'organ', name: 'Liver', zangfu: 'gan' })).toBe(true);
    expect(inSolo(t, { layer: 'organ', name: 'Kidney.l', zangfu: 'shen' })).toBe(false);
  });
  test('心包的主体：心脏的结构是成员', () => {
    const t = soloTargetOf(xinbao)!;
    expect(inSolo(t, { layer: 'organ', name: 'Left ventricle', zangfu: 'xin' })).toBe(true);
  });
  test('结构的主体：只有它自己', () => {
    const t = soloTargetOf(lv)!;
    expect(inSolo(t, { layer: 'organ', name: 'Left ventricle', zangfu: 'xin' })).toBe(true);
    expect(inSolo(t, { layer: 'organ', name: 'Right ventricle', zangfu: 'xin' })).toBe(false);
    // 别的层里就算有同名的也不算
    expect(inSolo(t, { layer: 'bone', name: 'Left ventricle', zangfu: null })).toBe(false);
  });
  test('主体的选中项原样带回来', () => {
    expect(rootSelection(soloTargetOf(xinbao)!)).toEqual(xinbao);
    expect(rootSelection(soloTargetOf(lv)!)).toEqual(lv);
  });
  test('主体的标识各不相同', () => {
    expect(soloKey(soloTargetOf(gan))).toBe('z:gan');
    expect(soloKey(soloTargetOf(lv))).toBe('s:organ/Left ventricle');
    expect(soloKey(null)).toBe('');
  });
});

describe('退一层', () => {
  test('不在单独查看里：Esc 取消选中，nothing else', () => {
    expect(back(null, gan, false)).toEqual({ solo: null, sel: null, exit: false });
    expect(back(null, gan, true)).toEqual({ solo: null, sel: gan, exit: false });
    expect(back(null, null, false)).toEqual({ solo: null, sel: null, exit: false });
  });
  test('选中的是部件：回到主体，不退出', () => {
    const t = soloTargetOf(xin)!;
    expect(back(t, lv, false)).toEqual({ solo: t, sel: xin, exit: false });
    expect(back(t, lv, true)).toEqual({ solo: t, sel: xin, exit: false });
    expect(isPart(t, lv)).toBe(true);
  });
  test('选中的就是主体：退出；Esc 取消选中，“返回全身”保留选中', () => {
    const t = soloTargetOf(xin)!;
    expect(back(t, xin, false)).toEqual({ solo: null, sel: null, exit: true });
    expect(back(t, xin, true)).toEqual({ solo: null, sel: xin, exit: true });
    expect(isPart(t, xin)).toBe(false);
  });
  test('主体是一个结构时：选了别的结构算部件，选它自己不算', () => {
    const t = soloTargetOf(lv)!;
    expect(isPart(t, lv)).toBe(false);
    expect(isPart(t, seg)).toBe(true);
    expect(back(t, seg, true)).toEqual({ solo: t, sel: lv, exit: false });
  });
  test('主体是脏腑时：选了别的脏腑不算部件，直接退出', () => {
    const t = soloTargetOf(gan)!;
    expect(isPart(t, { kind: 'zangfu', id: 'shen' })).toBe(false);
    expect(back(t, { kind: 'zangfu', id: 'shen' }, true)).toEqual({ solo: null, sel: { kind: 'zangfu', id: 'shen' }, exit: true });
  });
});

describe('部件的称呼', () => {
  test('左右各一个的加上左右', () => {
    expect(partLabel('Kidney.l', '肾')).toBe('肾 · 左');
    expect(partLabel('Kidney.r', '肾')).toBe('肾 · 右');
  });
  test('其余就是中文名', () => {
    expect(partLabel('Liver', '肝')).toBe('肝');
    expect(partLabel('Left ventricle', '左心室')).toBe('左心室');
  });
  test('没有中文说明的退回原名', () => {
    expect(partLabel('Kidney.l', null)).toBe('Kidney · 左');
    expect(partLabel('Something', undefined)).toBe('Something');
  });
});

describe('肝的归属', () => {
  const z = ZANGFU_BY_ID.get('gan')!;
  test('整块的肝和 8 个分段都算肝', () => {
    expect(belongsTo(z, 'Liver', 'Digestive system')).toBe(true);
    expect(belongsTo(z, 'Left medial segment of liver (IV)', 'Liver')).toBe(true);
    expect(belongsTo(z, 'Pancreas', 'Digestive system')).toBe(false);
  });
  test('整块的肝标成了整体表示，分段默认不画', () => {
    expect(z.whole).toEqual(['Liver']);
    expect(ZANGFU_BY_ID.get('xin')!.whole).toBeUndefined();
  });
});

describe('按包围盒算取景距离', () => {
  const box = { c: [0, 0, 0] as [number, number, number], h: [50, 40, 30] as [number, number, number] };
  const up: [number, number, number] = [0, 1, 0];
  test('正对着看：等于解析解', () => {
    // 半宽 50、半高 40，焦距 1000，可用半宽 500、半高 400：横向要 100、纵向要 100，再加半深 30
    expect(fitBoxDistance(box, [0, 0, 1], up, 1000, 500, 400)).toBeCloseTo(130, 6);
  });
  test('可用区域变窄了就退远', () => {
    expect(fitBoxDistance(box, [0, 0, 1], up, 1000, 250, 400)).toBeCloseTo(230, 6);
    expect(fitBoxDistance(box, [0, 0, 1], up, 1000, 500, 100)).toBeCloseTo(430, 6);
  });
  test('从侧面看：宽度换成深度那一维', () => {
    // 从右边看：横向是 30、纵向还是 40；朝相机那一侧的角点比盒心近 50
    expect(fitBoxDistance(box, [1, 0, 0], up, 1000, 500, 400)).toBeCloseTo(150, 6);
  });
  test('被最小距离和最大距离夹住', () => {
    expect(fitBoxDistance(box, [0, 0, 1], up, 1000, 500, 400, 200)).toBe(200);
    expect(fitBoxDistance(box, [0, 0, 1], up, 1000, 500, 400, 0, 100)).toBe(100);
  });
  test('从正上方看不会算出无效值', () => {
    const d = fitBoxDistance(box, [0, 1, 0], up, 1000, 500, 400);
    expect(Number.isFinite(d)).toBe(true);
    expect(d).toBeGreaterThan(30);
  });
  test('方向不要求是单位向量', () => {
    expect(fitBoxDistance(box, [0, 0, 7], up, 1000, 500, 400)).toBeCloseTo(130, 6);
  });
});

describe('画面的可用区域', () => {
  const W = 1600, H = 900;
  test('左右各挡住一截：中心落在中间，半宽半高各扣掉挡住的和 12 像素', () => {
    expect(viewArea(W, H, { left: 292, right: 320 })).toEqual({ cx: 786, cy: 450, halfW: 482, halfH: 438 });
  });
  test('上面和下面被挡住（标题和底部的拆解条）', () => {
    const a = viewArea(W, H, { top: 58, bottom: 380 });
    expect(a.cx).toBe(800);
    expect(a.cy).toBeCloseTo(289, 6);
    expect(a.halfH).toBeCloseTo(219, 6);
    expect(a.halfW).toBeCloseTo(788, 6);
  });
  test('什么都没挡住：几乎整幅画面', () => {
    const a = viewArea(W, H);
    expect(a).toEqual({ cx: 800, cy: 450, halfW: 788, halfH: 438 });
  });
});
