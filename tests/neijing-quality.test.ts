import { afterEach, describe, expect, it } from 'vitest';
import { QualityControl, renderScale } from '../src/neijing/core/quality';
import { useNeijing } from '../src/neijing/store';
import { wxInputs } from '../src/neijing/bridge';
import { NEUTRAL } from '../src/neijing/core/wuxing';

describe('内景画质', () => {
  it('只在连续慢帧时降档，恢复后重新采样', () => {
    const control = new QualityControl();
    for (let i = 0; i <= 6; i++) control.sample(i * 16);
    for (let i = 0; i < 6; i++) control.sample(1000 + i * 40);
    expect(control.reduced).toBe(false);
    control.sample(1240);
    expect(control.reduced).toBe(true);
    control.reset();
    expect(control.reduced).toBe(false);
  });

  it('自动降档不影响手动画质的像素比', () => {
    expect(renderScale('high', 3, true)).toBe(2);
    expect(renderScale('balanced', 2, true)).toBe(1.5);
    expect(renderScale('smooth', 1, false)).toBe(0.8);
    expect(renderScale('auto', 2, false)).toBe(2);
    expect(renderScale('auto', 2, true)).toBe(1);
  });
});

describe('五行演示', () => {
  const state = useNeijing.getState;
  afterEach(() => useNeijing.setState(useNeijing.getInitialState(), true));

  it('演示与手动值隔离，退出后恢复手动联动', () => {
    state().setManual('木', 77);
    state().setDemo('火');
    expect(wxInputs(state())).toEqual({ ...NEUTRAL, 火: 95 });
    state().setDemo(null);
    expect(wxInputs(state())).toEqual({ ...NEUTRAL, 木: 77 });
    expect(state().wxSource).toBe('木');
  });

  it('当前滑块归平后转到仍有调整的五行', () => {
    state().setManual('水', 15);
    state().setManual('金', 85);
    expect(state().wxSource).toBe('金');
    state().setManual('金', 50);
    expect(state().wxSource).toBe('水');
    state().resetManual();
    expect(state().wxSource).toBeNull();
  });

  it('关闭脏腑、选取或拆解时结束演示', () => {
    state().setDemo('土');
    state().setLayerRaw('organ', false);
    expect(state().demo).toBeNull();
    state().setLayerRaw('organ', true);
    state().setDemo('水');
    state().select(null);
    expect(state().demo).toBeNull();
    state().setDemo('金');
    state().setExplode(50);
    expect(state().demo).toBeNull();
  });
});
