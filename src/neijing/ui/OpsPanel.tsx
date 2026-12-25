// 右栏，操作台：五行环（一直都在）、五个旺衰滑块，下面按标签页切换内容（五行、时辰）。
import { useEffect, type CSSProperties } from 'react';
import { TABS } from '../store';
import { useNeijing } from '../store';
import { actions, dutyIndex, finalWuxing, wxInputs } from '../bridge';
import { relations, tone, TONE_LABEL, WX, SHENG, KE, type Wx } from '../core/wuxing';
import { MERIDIAN, WX_NAMES, ZANGFU } from '../core/tables';
import { SHICHEN, shichenHours } from '../core/shichen';
import { WX_COLOR } from '../palette';
import { X } from 'lucide-react';
import { WuxingRing } from './WuxingRing';

const zangOf = (w: Wx) => ZANGFU.find((z) => z.kind === '脏' && z.wx === w)!;

function Sliders() {
  const manual = useNeijing(wxInputs);
  const demo = useNeijing(s => s.demo);
  const unavailable = useNeijing(s => !!s.tour || !!s.solo || s.explode > 0);
  const setManual = useNeijing((s) => s.setManual);
  const resetManual = useNeijing((s) => s.resetManual);
  const wuxing = finalWuxing(manual);
  return (
    <div className="wx-sliders">
      {WX.map((w) => {
        const z = zangOf(w), v = wuxing[w], t = tone(v);
        return (
          <label key={w} className={`wx-row is-${t}`} style={{ '--c': WX_COLOR[w], '--p': `${manual[w]}%` } as CSSProperties}>
            <span className="wx-dot" />
            <span className="wx-label">{w}<small>{z.zh}</small></span>
            <input disabled={!!demo} className="rg" type="range" min={0} max={100} step={1} value={Math.round(manual[w])}
              onChange={(e) => setManual(w, +e.target.value)} aria-label={`${w}的旺衰`} />
            <output>{Math.round(v)}<small>{TONE_LABEL[t]}</small></output>
          </label>
        );
      })}
      <div className="wx-foot">
        <button type="button" className="mini" disabled={unavailable && !demo}
          title={unavailable ? '请先返回完整人体并结束循行' : '依次演示木火土金水'}
          onClick={() => {
            const s = useNeijing.getState();
            if (demo) { s.setDemo(null); return; }
            s.setTab('wuxing'); s.setHoverMer(null);
            s.setGroup(null); s.select(null);
            if (!s.layers.organ) actions.setLayer('organ',true);
            s.setDemo('木');
          }}>{demo ? '结束演示' : '演示五行生克'}</button>
        <button type="button" className="mini" onClick={resetManual}>归平</button>
      </div>
    </div>
  );
}

/** 一次最多列几条生克结论，多的折起 */
const REL_MAX = 10;

function Relations() {
  const manual = useNeijing(wxInputs);
  const rel = relations(finalWuxing(manual), WX_NAMES);
  if (!rel.length) return <p className="op-empty">五行持平，没有偏旺偏衰。</p>;
  return (
    <ul className="wx-rel">
      {rel.slice(0, REL_MAX).map((r) => (
        <li key={`${r.kind}:${r.from}>${r.to}`}>
          <i style={{ background: WX_COLOR[r.from] }} /><i style={{ background: WX_COLOR[r.to] }} />
          <span>{r.text}<small>{r.note}</small></span>
        </li>
      ))}
      {rel.length > REL_MAX && <li className="more">另有 {rel.length - REL_MAX} 条</li>}
    </ul>
  );
}

function Shichen() {
  const now = useNeijing((s) => s.now);
  const override = useNeijing((s) => s.dutyOverride);
  const setDuty = useNeijing((s) => s.setDutyOverride);
  const idx = dutyIndex(now, override);
  const cur = SHICHEN[idx];
  return (
    <div className="sc">
      <p className="sc-now">
        {override === null ? '现在' : '选定'}是 <b>{cur.name}</b>（{shichenHours(cur)}），<b style={{ color: MERIDIAN.get(cur.meridian)?.color }}>{MERIDIAN.get(cur.meridian)?.en}</b> 当令
        {override !== null && <button type="button" className="mini" onClick={() => setDuty(null)}>回到现在</button>}
      </p>
      <ol className="sc-list">
        {SHICHEN.map((s, i) => {
          const m = MERIDIAN.get(s.meridian)!;
          return (
            <li key={s.zhi}>
              <button type="button" className={i === idx ? 'on' : ''} aria-pressed={i === idx} onClick={() => setDuty(i === idx ? null : i)}>
                <b>{s.zhi}</b><span>{shichenHours(s).replace(' 点', '')}</span><em style={{ color: m.color }}>{m.en}</em>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="op-note">点一个时辰看那条经当令；再点一次回到跟随当前时间。</p>
    </div>
  );
}

const SOON_TEXT: Record<string, string> = {
  bazi: '输入生辰，用命理页现成的五行打分当推演器的初值，再拖大运、流年看身体怎么变。',
  yinshi: '五味滑块和食物归经，往同一个五行状态里叠加。',
  yundong: '八段锦、六字诀，每一式同时亮脏腑和肌肉，配呼吸节拍。',
};

export function OpsPanel() {
  const source = useNeijing(s => s.tab === 'wuxing' ? s.demo ?? s.wxSource : null);
  const tab = useNeijing((s) => s.tab);
  const manual = useNeijing(wxInputs);
  const sel = useNeijing((s) => s.sel);
  const now = useNeijing((s) => s.now);
  const override = useNeijing((s) => s.dutyOverride);
  const setHoverMer = useNeijing((s) => s.setHoverMer);
  const solo = useNeijing((s) => s.solo);
  const wuxing = finalWuxing(manual);
  const duty = SHICHEN[dutyIndex(now, override)].meridian;
  // 单独查看里选中的可能是这个脏腑的一个部件，环上亮着的还是那个脏腑
  const zfSel = solo?.kind === 'zangfu' ? solo.id : sel?.kind === 'zangfu' ? sel.id : null;
  return (
    <aside className="ops" aria-label="五行操作台">
      <div className="sec-head"><span>五行操作台</span><span className="mono code">WUXING</span>
        <button type="button" className="icon-button drawer-close" aria-label="收起五行操作台" onClick={() => useNeijing.getState().setDrawer(null)}><X size={16} /></button>
      </div>
      <WuxingRing
        wuxing={wuxing}
        sel={zfSel}
        source={source}
        duty={zfSel || source ? null : duty}
        onPick={(id) => { setHoverMer(null); actions.selectZangfu(id === zfSel ? null : id); }}
        onHover={(id) => setHoverMer(id ? (ZANGFU.find((z) => z.id === id)?.meridian ?? null) : null)}
      />
      <p className="op-cap">{source ? <LinkSummary w={source}/> : '滑块调节输入，右侧显示传导结果'}</p>
      <Sliders />
      <nav className="op-tabs" role="tablist" aria-label="内容">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} disabled={t.soon} title={t.soon ? '营造中' : undefined}
            onClick={() => useNeijing.getState().setTab(t.id)}>
            {t.zh}{t.soon && <i>营</i>}
          </button>
        ))}
      </nav>
      <section className="op-body">
        {tab === 'wuxing' && (
          <>
            <h3 className="op-h3">生克推演</h3>
            <p className="op-note">传统理论教学模拟，数值不代表身体检测结果。</p>
            <Relations />
          </>
        )}
        {tab === 'shichen' && (
          <>
            <h3 className="op-h3">子午流注</h3>
            <Shichen />
          </>
        )}
        {tab !== 'wuxing' && tab !== 'shichen' && (
          <>
            <h3 className="op-h3">营造中</h3>
            <p className="op-empty">{SOON_TEXT[tab]}</p>
          </>
        )}
      </section>
    </aside>
  );
}

function LinkSummary({ w }: { w: Wx }) {
  const z = zangOf(w);
  const pair = ZANGFU.find(item => item.id === z.paired)!;
  return <><b style={{ color: WX_COLOR[w] }}>{w} · {z.zh}与{pair.zh}</b>　{w}生{SHENG[w]}　{w}克{KE[w]}</>;
}

export function DemoPlayer() {
  const w = useNeijing(s => s.demo);
  const stop = useNeijing(s => s.setDemo);
  const paused = useNeijing(s => s.about || s.drawer !== null);
  useEffect(() => {
    if (!w || paused) return;
    const timer = window.setTimeout(() => stop(WX[WX.indexOf(w)+1] ?? null), 3800);
    return () => clearTimeout(timer);
  },[w,paused,stop]);
  if (!w) return null;
  return <div className="demo-player">
    <span role="status"><small>生克演示　{WX.indexOf(w)+1} / 5</small><LinkSummary w={w}/></span>
    <button type="button" className="mini" onClick={() => stop(null)}>结束演示</button>
  </div>;
}
