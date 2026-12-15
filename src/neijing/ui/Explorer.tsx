// 左栏，探索人身：七层的开关、皮肤和肌肉的不透明度、结构目录（带搜索）。
import { useMemo, useState } from 'react';
import { ChevronRight, Search, X } from 'lucide-react';
import { useNeijing } from '../store';
import { useLayers } from '../layersStore';
import { actions, viewerRef } from '../bridge';
import { describeStructure } from '../catalog';
import { LAYERS, MERIDIAN, MERIDIANS, pointLabel } from '../core/tables';
import { partLabel, shownZangfu } from '../core/solo';
import { matchCure, searchRecipes } from '../core/find';
import type { Structure } from '../viewer/Body';
import { LAYER_META } from './layerMeta';
import { Range, Switch } from './controls';

const zhOf = (name: string) => partLabel(name, describeStructure(name)?.zh);
/** 目录一次最多列几项，多的靠搜索找 */
const LIST_MAX = 100;

function Systems() {
  const layers = useNeijing((s) => s.layers);
  const load = useLayers((s) => s.load);
  const skinOpacity = useNeijing((s) => s.skinOpacity);
  const muscleOpacity = useNeijing((s) => s.muscleOpacity);
  const showPoints = useNeijing((s) => s.showPoints);
  const showLines = useNeijing((s) => s.showLines);
  const extra = useNeijing((s) => s.extraOrgans);
  // 单独查看时画面只留目标，图层开关管不着：先禁用，返回全身后照旧
  const solo = useNeijing((s) => s.solo !== null);
  const body = viewerRef.current?.body;
  return (
    <>
      <div className="ex-sub"><span>人体七层</span><span className="mono">{String(LAYERS.length).padStart(2, '0')}</span></div>
      <div className="ex-systems">
        {LAYERS.map((l) => {
          const m = LAYER_META[l.id], on = layers[l.id], ld = load[l.id];
          const loaded = body?.state(l.id) === 'ready';
          // 皮肤是一整张网格，不在结构列表里：它的数目取模型清单里的
          const count = !loaded ? viewerRef.current?.atlas.body.layers[l.id]?.nodes
            : l.id === 'skin' ? viewerRef.current?.atlas.body.layers.skin?.nodes : body!.byLayer[l.id].length;
          return (
            <div key={l.id} className={`ex-row${on ? ' on' : ''}${ld.state === 'loading' ? ' loading' : ''}`}>
              <button type="button" className="ex-pick" disabled={solo} onClick={() => actions.setLayer(l.id, !on)} title={l.zh}>
                <span className="ex-ico"><m.Icon size={18} strokeWidth={1.5} /></span>
                <span className="ex-name">{m.zh}<small>{m.en}<span>{count ?? '—'}</span></small></span>
              </button>
              <Switch on={on} disabled={solo} label={`显示${m.zh}`} onChange={(v) => actions.setLayer(l.id, v)} />
              {ld.state === 'loading' && <span className="ex-bar"><span style={{ width: `${Math.round(ld.f * 100)}%` }} /></span>}
              {ld.state === 'error' && <em className="ex-fail">加载失败</em>}
            </div>
          );
        })}
      </div>
      {/* 经络穴位不在七层里，跟着脏腑层走；淋巴结、腺体在器官层里但不归任何脏腑。三个都只占一行 */}
      <div className="ex-toggles">
        <label><span>穴位</span><Switch on={showPoints} disabled={solo} label="显示穴位" onChange={(v) => useNeijing.getState().setShow('points', v)} /></label>
        <label><span>经线</span><Switch on={showLines} disabled={solo} label="显示经线" onChange={(v) => useNeijing.getState().setShow('lines', v)} /></label>
        <label title={layers.organ ? '器官层里不归任何脏腑的结构：淋巴结、腺体之类' : '先打开脏腑层'}
          ><span>淋巴</span><Switch on={extra} disabled={solo || !layers.organ} label="显示淋巴结和腺体" onChange={(v) => useNeijing.getState().setExtraOrgans(v)} /></label>
      </div>
      {layers.skin && (
        <div className="ex-opacity">
          <div><span>皮肤不透明度</span><output>{Math.round(skinOpacity * 100)}%</output></div>
          <Range value={Math.round(skinOpacity * 100)} label="皮肤不透明度" disabled={solo} onChange={(v) => useNeijing.getState().setSkinOpacity(v / 100)} />
        </div>
      )}
      {layers.muscle && (
        <div className="ex-opacity">
          <div><span>肌肉不透明度</span><output>{Math.round(muscleOpacity * 100)}%</output></div>
          <Range value={Math.round(muscleOpacity * 100)} label="肌肉不透明度" disabled={solo} onChange={(v) => useNeijing.getState().setMuscleOpacity(v / 100)} />
        </div>
      )}
      {solo && <p className="ex-off">单独查看时图层不生效，返回全身后照旧。</p>}
    </>
  );
}

/** 目录、标签上的一项：色点、名字、右侧的小字 */
export function Row({ tint, text, note, selected = false, onClick }: { tint?: string; text: string; note?: string; selected?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`row${selected ? ' selected' : ''}`} onClick={onClick}>
      <i style={{ background: tint ?? 'var(--muted-foreground)' }} />
      <span>{text}</span>
      {note ? <small>{note}</small> : <ChevronRight size={14} />}
    </button>
  );
}

function Catalog({ tick }: { tick: number }) {
  const [q, setQ] = useState('');
  const layers = useNeijing((s) => s.layers);
  const sel = useNeijing((s) => s.sel);
  const solo = useNeijing((s) => s.solo);
  // 层加载完、或者穴位数据到了，目录要刷新
  const load = useLayers((s) => s.load);
  const list = useMemo(() => {
    void tick;
    const body = viewerRef.current?.body;
    if (!body) return [];
    const out: Structure[] = [];
    for (const l of LAYERS) if (layers[l.id] && body.state(l.id) === 'ready') out.push(...body.byLayer[l.id]);
    // 从头到脚
    out.sort((a, b) => b.center.y - a.center.y);
    return out;
  }, [layers, load, tick]);
  const s = q.trim(), low = s.toLowerCase();
  const filtered = useMemo(
    () => (s ? list.filter((st) => `${zhOf(st.name)} ${st.name}`.toLowerCase().includes(low)) : list),
    [list, s, low],
  );
  // 穴位和经不在结构目录里，搜的时候另外找出来列在最前面
  const extra = useMemo(() => {
    if (!s) return null;
    const atlas = viewerRef.current?.atlas;
    const mer = MERIDIANS.filter((m) => m.zh.includes(s) || m.en.includes(s) || m.code.toLowerCase().startsWith(low)).slice(0, 5);
    // 穴位只列左侧和中线，右侧是对称的
    // 按病名找穴：讲义处方，和按各穴的主治找到的（要点的、讲义上常用的排前面，见 core/find）
    const recipes = searchRecipes(s);
    const cure = matchCure(s);
    const pts = (atlas?.points ?? []).filter((p) => p.side !== 'R' && (p.name_zh.includes(s) || p.code.toLowerCase().startsWith(low) || p.name_pinyin.toLowerCase().startsWith(low))).slice(0, 6);
    // 单列出来的几个穴，和卡片上同一个顺序
    const curePts = cure ? cure.codes.slice(0, 5).flatMap((c) => { const p = atlas?.byId.get(`${c}_L`) ?? atlas?.byId.get(`${c}_M`); return p && !pts.includes(p) ? [p] : []; }) : [];
    return { mer, pts, recipes, cure, curePts };
  }, [s, low, tick]);
  const extraN = extra ? extra.mer.length + extra.pts.length + extra.recipes.length + extra.curePts.length + (extra.cure ? 1 : 0) : 0;
  const focus = solo?.kind === 'zangfu' ? shownZangfu(solo.id) : null;
  const isSel = (st: Structure) =>
    (sel?.kind === 'structure' && sel.layer === st.layer && sel.name === st.name)
    || ((sel?.kind === 'zangfu' || solo?.kind === 'zangfu') && !!st.zangfu && st.zangfu === (sel?.kind === 'zangfu' ? shownZangfu(sel.id) : focus));
  return (
    <div className="ex-catalog">
      <div className="ex-sub"><span>结构目录</span><span className="mono">{s ? filtered.length + extraN : list.length}</span></div>
      <label className="ex-search">
        <Search size={15} />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索肝、股骨、合谷、失眠…" aria-label="搜索结构、穴位、经、症状" />
        {q && <button type="button" aria-label="清除搜索" onClick={() => setQ('')}><X size={13} /></button>}
      </label>
      <div className="ex-list">
        {extra && (extra.mer.length > 0 || extra.pts.length > 0 || extra.recipes.length > 0 || extra.cure) && (
          <div className="ex-group">
            {/* 按病名找穴：先是讲义处方（有出处），再是按主治找到的那一组 */}
            {extra.recipes.map((r) => <Row key={'r' + r.id} tint="var(--primary)" text={r.symptom} note={`处方 · ${r.points.length} 穴`} selected={sel?.kind === 'group' && sel.q === `r:${r.id}`} onClick={() => actions.selectGroup(`r:${r.id}`)} />)}
            {extra.cure && <Row key="cure" tint="var(--primary)" text={`主治有「${extra.cure.term}」的穴`} note={`${extra.cure.codes.length} 个`} selected={sel?.kind === 'group' && sel.q === `m:${extra.cure.term}`} onClick={() => actions.selectGroup(`m:${extra.cure!.term}`)} />}
            {/* 点了之后搜索词留着：结果列表不散，选中的那一项还看得到 */}
            {extra.mer.map((m) => <Row key={'m' + m.code} tint={m.color} text={m.zh} note={m.code} selected={sel?.kind === 'meridian' && sel.id === m.code} onClick={() => actions.selectMeridian(m.code)} />)}
            {extra.pts.map((p) => <Row key={'p' + p.id} tint={MERIDIAN.get(p.meridian)?.color} text={p.name_zh} note={pointLabel(p.meridian, p.index)} selected={sel?.kind === 'point' && sel.id === p.id} onClick={() => actions.selectPoint(p.id, true)} />)}
            {extra.curePts.map((p) => <Row key={'c' + p.id} tint={MERIDIAN.get(p.meridian)?.color} text={p.name_zh} note={`主治有${extra.cure!.term}`} selected={sel?.kind === 'point' && sel.id === p.id} onClick={() => actions.selectPoint(p.id, true)} />)}
          </div>
        )}
        {filtered.slice(0, LIST_MAX).map((st) => (
          <Row key={st.index} tint={LAYER_META[st.layer].tint} text={zhOf(st.name)} selected={isSel(st)} onClick={() => actions.pick(st)} />
        ))}
        {/* 只搜到穴位或经的时候不算落空，上面已经列出来了 */}
        {!filtered.length && !extraN && <p className="ex-empty">{list.length ? '没有找到，试试中文名或英文名。' : '打开上面的一层，开始探索。'}</p>}
        {filtered.length > LIST_MAX && <p className="ex-more">显示前 {LIST_MAX} 项 · 搜索可以找到全部</p>}
      </div>
    </div>
  );
}

export function Explorer({ tick }: { tick: number }) {
  return (
    <aside className="explorer" aria-label="探索人身">
      <div className="sec-head"><span>探索人身</span><span className="mono code">EXPLORER</span>
        <button type="button" className="icon-button drawer-close" aria-label="收起图层" onClick={() => useNeijing.getState().setDrawer(null)}><X size={16} /></button>
      </div>
      <div className="ex-intro">
        <h1>从整体，<br />到每一处细节。</h1>
        <p>点击结构，查看名称、部位与功能。</p>
      </div>
      <Systems />
      <Catalog tick={tick} />
      <div className="ex-foot"><i className="dot" />开放解剖模型<span>Z-ANATOMY · ACU361</span></div>
    </aside>
  );
}
