// 详情：选中一个东西之后，从舞台右边浮出来的那一块。脏腑、经、穴位、结构各有一张卡。
// 每张卡分三段：抬头的名号（不动）、正文（长了在自己里面滚）、最底下的一排按钮（始终看得见）。
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MoveUpRight, X } from 'lucide-react';
import { useLayers } from '../layersStore';
import { useNeijing, type Selection } from '../store';
import { actions, finalWuxing, viewerRef } from '../bridge';
import { describeStructure } from '../catalog';
import { MERIDIAN, ZANGFU_BY_ID, shuXue, type LayerId, type ShuXue } from '../core/tables';
import { partLabel, shownZangfu, soloTargetOf } from '../core/solo';
import { SHICHEN, shichenHours } from '../core/shichen';
import { tone, TONE_LABEL } from '../core/wuxing';
import { WX_COLOR } from '../palette';
import { LAYER_META } from './layerMeta';

// ---------------------------------------------------------------- 卡片的骨架
interface FrameProps {
  eyebrow: string; title: string; sub?: string; tag?: ReactNode; color?: string;
  /** 名号底下跟着的一两行（比如脏腑的旺衰） */
  head?: ReactNode;
  /** 能不能单独查看；不能的话 why 说明原因 */
  canSolo?: boolean; why?: string;
  children: ReactNode;
}
function Frame({ eyebrow, title, sub, tag, color, head, canSolo = true, why = '', children }: FrameProps) {
  const style = color ? { color, borderColor: `${color}55`, background: `${color}14` } : undefined;
  const solo = useNeijing((s) => s.solo !== null);
  return (
    <>
      <div className="dt-head">
        <div className="dt-eyebrow"><span>{eyebrow}</span>
          <button type="button" className="icon-button" aria-label="关闭" onClick={() => actions.clear()}><X size={16} /></button>
        </div>
        <h2 className="dt-title">{title}{sub && <small>{sub}</small>}</h2>
        {tag && <span className="dt-tag" style={style}>{tag}</span>}
        {head}
      </div>
      <div className="dt-body">{children}</div>
      {/* 单独查看里选中的是部件时，前一个按钮也写着返回全身，点了先回到主体 */}
      <div className="dt-foot">
        <button type="button" className="primary" disabled={!canSolo} title={canSolo ? undefined : why} onClick={() => (solo ? actions.backToBody() : actions.enterSolo())}>
          {solo ? '返回全身' : '单独查看'}
        </button>
        <button type="button" className="secondary" onClick={actions.focusSelection}>拉近观察<MoveUpRight size={14} /></button>
      </div>
    </>
  );
}
function Sec({ h, fn, children }: { h: string; fn?: boolean; children: ReactNode }) {
  return <section className={`dt-sec${fn ? ' fn' : ''}`}><h3>{h}</h3><p>{children}</p></section>;
}
function Links({ children }: { children: ReactNode }) { return <p className="dt-links">{children}</p>; }

/** “在体合筋”后面的小按钮：把这个脏腑所主的那一层打开或者关掉。单独查看时图层不生效，先禁用 */
function Tissue({ layer }: { layer: LayerId }) {
  const on = useNeijing((s) => s.layers[layer]);
  const solo = useNeijing((s) => s.solo !== null);
  const zh = LAYER_META[layer].zh;
  return (
    <button type="button" className="dt-chip" disabled={solo} aria-pressed={on}
      title={solo ? '单独查看时图层不生效，返回全身后可以打开' : undefined}
      onClick={() => actions.setLayer(layer, !on)}>{on ? `收起${zh}` : `显示${zh}`}</button>
  );
}

/** 一个脏腑在模型里的部件。默认收起，单独查看时展开；点一项选中它 */
function Parts({ id }: { id: string }) {
  const solo = useNeijing((s) => s.solo !== null);
  const sel = useNeijing((s) => s.sel);
  // 器官层后到的话清单要刷新
  const organState = useLayers((s) => s.load.organ.state);
  const [open, setOpen] = useState(solo);
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => { setOpen(solo); }, [solo]);
  // 清单在正文的最底下，刚展开时只露出头一行：展开就滚到看得见的地方
  useEffect(() => { if (open) ref.current?.scrollIntoView({ block: 'nearest' }); }, [open]);
  void organState;
  // 列出这个脏腑的全部成员，只是不列有分段时的那一整块（肝平时画的就是它，不算部件）
  const key = shownZangfu(id);
  const parts = viewerRef.current?.body.byLayer.organ.filter((s) => s.zangfu === key && !s.whole) ?? [];
  if (!parts.length) return null;
  return (
    <details ref={ref} className="dt-parts" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>部件<span>{parts.length}</span></summary>
      <ul>
        {parts.map((st) => {
          const on = sel?.kind === 'structure' && sel.layer === st.layer && sel.name === st.name;
          return <li key={st.name}><button type="button" className={on ? 'on' : ''} onClick={() => actions.selectStructure(st, true)}>{partLabel(st.name, describeStructure(st.name)?.zh)}</button></li>;
        })}
      </ul>
    </details>
  );
}

// ---------------------------------------------------------------- 四张卡
function ZangfuCard({ id }: { id: string }) {
  const manual = useNeijing((s) => s.manual);
  const z = ZANGFU_BY_ID.get(id); if (!z) return null;
  const v = finalWuxing(manual)[z.wx], t = tone(v), c = WX_COLOR[z.wx];
  const paired = z.paired ? ZANGFU_BY_ID.get(z.paired) : null;
  const mer = MERIDIAN.get(z.meridian);
  const hour = SHICHEN.find((s) => s.meridian === z.meridian);
  const all: [string, ReactNode | undefined][] = [
    ['相表里', paired?.zh],
    ['在体', z.tissue ? <>合{z.tissue}{z.tissueLayer && <Tissue layer={z.tissueLayer} />}</> : undefined],
    ['其华', z.manifests ? `在${z.manifests}` : undefined],
    ['开窍', z.opens ? `于${z.opens}` : undefined],
    ['在志', z.emotion ? `为${z.emotion}` : undefined],
    ['在液', z.fluid ? `为${z.fluid}` : undefined],
    ['应时', z.season || undefined],
    ['当令', hour ? `${hour.name} ${shichenHours(hour)}` : undefined],
  ];
  const rows = all.filter((r): r is [string, ReactNode] => !!r[1]);
  return (
    <Frame eyebrow="认识这个脏腑" title={z.zh} sub={z.en} tag={`${z.kind} · 属${z.wx}`} color={c}
      head={<p className="dt-tone"><i style={{ background: c }} />{z.wx}<b className={`is-${t}`}>{TONE_LABEL[t]}</b><span>{v}</span></p>}
      canSolo={soloTargetOf({ kind: 'zangfu', id }) !== null} why="三焦是体腔的三个区段，没有单独的器官">
      <Sec fn h="功能">{z.functions}</Sec>
      <dl className="dt-dl two">
        {rows.map(([k, val]) => <div key={k}><dt>{k}</dt><dd>{val}</dd></div>)}
      </dl>
      {(mer || paired) && <Links>
        {mer && <button type="button" onClick={() => actions.selectMeridian(mer.code)}>看{mer.en}</button>}
        {paired && <button type="button" onClick={() => actions.selectZangfu(paired.id)}>看{paired.zh}</button>}
      </Links>}
      <Parts id={id} />
      {z.note && <p className="dt-note">{z.note}</p>}
    </Frame>
  );
}

function MeridianCard({ code }: { code: string }) {
  const m = MERIDIAN.get(code); if (!m) return null;
  const atlas = viewerRef.current?.atlas;
  const z = m.zangfu ? ZANGFU_BY_ID.get(m.zangfu) : null;
  const codes = (atlas?.codes ?? []).filter((c) => c.meridian === code);
  const shu = [1, 2, 3, 4, 5, 6].map((i) => ({ i, s: shuXue(code, i) })).filter((x): x is { i: number; s: ShuXue } => !!x.s);
  const hour = SHICHEN.find((s) => s.meridian === code);
  return (
    <Frame eyebrow="认识这条经" title={m.zh} sub={m.en} tag={`${m.code} · ${codes.length} 穴`} color={m.color} canSolo={false}>
      <dl className="dt-dl">
        {m.wx && <div><dt>五行</dt><dd><i className="inline" style={{ background: WX_COLOR[m.wx] }} />{m.wx}</dd></div>}
        {z && <div><dt>脏腑</dt><dd>{z.zh}</dd></div>}
        {hour && <div><dt>当令</dt><dd>{hour.name} {shichenHours(hour)}</dd></div>}
      </dl>
      {shu.length > 0 && (
        <section className="dt-sec fn"><h3>五输穴（井荥输经合）</h3>
          <ol className="dt-shu">
            {shu.map(({ i, s }) => {
              const c = codes.find((x) => x.index === i);
              return (
                <li key={i}>
                  <span className="k">{s.name}{s.wx && <i style={{ background: WX_COLOR[s.wx] }} />}</span>
                  <button type="button" disabled={!c} onClick={() => c && actions.selectPoint(c.ids[0], true)}>{c ? c.zh : '—'}</button>
                </li>
              );
            })}
          </ol>
        </section>
      )}
      {z && <Links><button type="button" onClick={() => actions.selectZangfu(z.id)}>看{z.zh}</button></Links>}
      {!m.wx && <p className="dt-note">任督两脉不配五行，也没有五输穴。</p>}
    </Frame>
  );
}

function PointCard({ id }: { id: string }) {
  const atlas = viewerRef.current?.atlas;
  const p = atlas?.byId.get(id); if (!p || !atlas) return null;
  const m = MERIDIAN.get(p.meridian)!;
  const sx = shuXue(p.meridian, p.index);
  const same = atlas.points.filter((q) => q.meridian === p.meridian && q.side === p.side).sort((a, b) => a.index - b.index);
  const i = same.findIndex((q) => q.id === id);
  const prev = same[i - 1], next = same[i + 1];
  const mirror = p.side === 'M' ? null : atlas.byId.get(`${p.code}_${p.side === 'L' ? 'R' : 'L'}`);
  return (
    <Frame eyebrow="认识这个穴位" title={p.name_zh} sub={p.name_pinyin}
      tag={`${p.code}${p.side === 'M' ? '' : p.side === 'L' ? ' · 左' : ' · 右'}`} color={m.color} canSolo={false}>
      <Sec h="所属">{m.en}第 {p.index} 穴{sx ? `，${sx.name}穴${sx.wx ? `（属${sx.wx}）` : ''}${sx.yuan ? '，原穴' : ''}` : ''}</Sec>
      <dl className="dt-dl">
        <div><dt>位置</dt><dd className="mono">{p.pos.map((v) => v.toFixed(1)).join(', ')} mm</dd></div>
        <div><dt>最近骨</dt><dd>{p.nearest_bone}</dd></div>
        <div><dt>离骨</dt><dd>{p.bone_distance_mm.toFixed(1)} mm</dd></div>
      </dl>
      <Links>
        {prev && <button type="button" onClick={() => actions.selectPoint(prev.id, true)}>← {prev.code} {prev.name_zh}</button>}
        {mirror && <button type="button" onClick={() => actions.selectPoint(mirror.id, true)}>看另一侧</button>}
        {next && <button type="button" onClick={() => actions.selectPoint(next.id, true)}>{next.code} {next.name_zh} →</button>}
        <button type="button" onClick={() => actions.selectMeridian(p.meridian)}>看整条{m.en}</button>
      </Links>
    </Frame>
  );
}

function StructureCard({ sel }: { sel: Extract<Selection, { kind: 'structure' }> }) {
  const c = describeStructure(sel.name);
  const meta = LAYER_META[sel.layer];
  const st = viewerRef.current?.body.structures.find((s) => s.layer === sel.layer && s.name === sel.name);
  const z = st?.zangfu ? ZANGFU_BY_ID.get(st.zangfu) : null;
  const solo = useNeijing((s) => s.solo !== null);
  // 名号底下的英文名：说明表里有就用表里的，没有的（只有中文名的那些）用模型里的原名，只当对照看
  const en = c?.en ?? sel.name.replace(/\.[lr]$/, '');
  const documented = !!(c?.description || c?.functions);
  return (
    <Frame eyebrow="认识这个结构" title={partLabel(sel.name, c?.zh)} sub={en} tag={`${meta.zh}${z ? ` · 属${z.zh}` : ''}`} color={meta.tint}>
      {c?.description && <Sec h="简介与部位">{c.description}</Sec>}
      {c?.functions && <Sec fn h="主要功能">{c.functions}</Sec>}
      {z && <Links><button type="button" onClick={() => actions.selectZangfu(z.id)}>{solo ? `回到整个${z.zh}` : `看${z.zh}`}</button></Links>}
      {/* 单独查看里选中的是这个脏腑的一个部件：清单留着，好直接换到别的部件 */}
      {z && solo && <Parts id={z.id} />}
      {!documented && <p className="dt-note">这个结构的说明资料还没有收录，目前只有名字。</p>}
    </Frame>
  );
}

export function Detail() {
  const sel = useNeijing((s) => s.sel);
  if (!sel) return null;
  const key = sel.kind === 'zangfu' ? `z:${sel.id}` : sel.kind === 'meridian' ? `m:${sel.id}` : sel.kind === 'point' ? `p:${sel.id}` : `s:${sel.layer}/${sel.name}`;
  return (
    <aside className="detail" role="dialog" aria-label="详情">
      <div className="detail-in" key={key}>
        {sel.kind === 'zangfu' ? <ZangfuCard id={sel.id} />
          : sel.kind === 'meridian' ? <MeridianCard code={sel.id} />
          : sel.kind === 'point' ? <PointCard id={sel.id} />
          : <StructureCard sel={sel} />}
      </div>
    </aside>
  );
}
