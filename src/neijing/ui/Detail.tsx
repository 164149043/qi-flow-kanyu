// 详情：选中一个东西之后，从舞台右边浮出来的那一块。脏腑、经、穴位、结构各有一张卡。
// 每张卡分三段：抬头的名号（不动）、正文（长了在自己里面滚）、最底下的一排按钮（始终看得见）。
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowLeftRight, MoveUpRight, Pause, Play, SkipBack, SkipForward, Waypoints, X } from 'lucide-react';
import { useLayers } from '../layersStore';
import { useNeijing, type Selection, type TourState } from '../store';
import { actions, finalWuxing, viewerRef, wxInputs } from '../bridge';
import { describeStructure } from '../catalog';
import { describePoint } from '../pointInfo';
import type { Atlas, Point } from '../types';
import { MERIDIAN, ZANGFU_BY_ID, shuXue, type LayerId, type ShuXue } from '../core/tables';
import { INNER } from '../core/tour';
import { groupOf, nearPoints } from '../core/find';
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
  /** 最底下那一排换成别的（循行卡放的是循行的控制）。不传就是“单独查看”“拉近观察” */
  foot?: ReactNode;
  children: ReactNode;
}
function Frame({ eyebrow, title, sub, tag, color, head, canSolo = true, why = '', foot, children }: FrameProps) {
  const [folded, setFolded] = useState(false);
  const style = color ? { color, borderColor: `${color}55`, background: `${color}14` } : undefined;
  const solo = useNeijing((s) => s.solo !== null);
  return (
    <>
      <div className="dt-head">
        <button type="button" className="dt-fold" aria-expanded={!folded}
          onClick={() => setFolded(!folded)}>{folded ? '展开详情' : '收起详情'}</button>
        <div className="dt-eyebrow"><span>{eyebrow}</span>
          <button type="button" className="icon-button" aria-label="关闭" onClick={() => actions.clear()}><X size={16} /></button>
        </div>
        <h2 className="dt-title">{title}{sub && <small>{sub}</small>}</h2>
        {tag && <span className="dt-tag" style={style}>{tag}</span>}
        {head}
      </div>
      <div className="dt-body">{children}</div>
      {/* 单独查看里选中的是部件时，前一个按钮也写着返回全身，点了先回到主体 */}
      {foot ?? (
        <div className="dt-foot">
          <button type="button" className="primary" disabled={!canSolo} title={canSolo ? undefined : why} onClick={() => (solo ? actions.backToBody() : actions.enterSolo())}>
            {solo ? '返回全身' : '单独查看'}
          </button>
          <button type="button" className="secondary" onClick={actions.focusSelection}>拉近观察<MoveUpRight size={14} /></button>
        </div>
      )}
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
  const manual = useNeijing(wxInputs);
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
  const ready = useLayers(s => s.load.organ.state === 'ready');
  const organ = useNeijing(s => s.layers.organ);
  const m = MERIDIAN.get(code); if (!m) return null;
  const atlas = viewerRef.current?.atlas;
  const z = m.zangfu ? ZANGFU_BY_ID.get(m.zangfu) : null;
  const codes = (atlas?.codes ?? []).filter((c) => c.meridian === code);
  const shu = [1, 2, 3, 4, 5, 6].map((i) => ({ i, s: shuXue(code, i) })).filter((x): x is { i: number; s: ShuXue } => !!x.s);
  const hour = SHICHEN.find((s) => s.meridian === code);
  // 这条经在体内的一段：从经入体的地方连到它属、络的脏腑。任督两脉没有
  const inner = INNER[code];
  return (
    <Frame eyebrow="认识这条经" title={m.zh} sub={m.en} tag={`${m.code} · ${codes.length} 穴`} color={m.color} canSolo={false}
      foot={
        <div className="dt-foot">
          <button type="button" className="primary" onClick={() => actions.startTour(code)}><Waypoints size={15} />体表循行</button>
          <button type="button" className="secondary" onClick={actions.focusSelection}>拉近观察<MoveUpRight size={14} /></button>
        </div>
      }>
      <dl className="dt-dl">
        {m.wx && <div><dt>五行</dt><dd><i className="inline" style={{ background: WX_COLOR[m.wx] }} />{m.wx}</dd></div>}
        {z && <div><dt>脏腑</dt><dd>{z.zh}{inner && <Tissue layer="organ" />}</dd></div>}
        {hour && <div><dt>当令</dt><dd>{hour.name} {shichenHours(hour)}</dd></div>}
      </dl>
      {inner && (
        <section className="dt-sec"><h3>内行</h3>
          {ready && organ ? <div className="dt-foot">
            <button type="button" className="secondary" onClick={() => actions.startTour(code,'inner')}>内行示意</button>
            <button type="button" className="secondary" onClick={() => actions.startTour(code,'full')}>完整循行</button>
          </div> : <p className="dt-note">开启并加载脏腑层后可播放内行支。</p>}
          {inner.map((p) => <p key={p.text} className="dt-inner">{p.text}</p>)}
          <p className="dt-note">图上的虚线从这条经入体的地方连到它属、络的脏腑。点按《灵枢·经脉》取，连法是示意。</p>
        </section>
      )}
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
      {/* 这条经上的穴，从头到尾；点了飞到它跟前 */}
      <details className="dt-parts dt-pts">
        <summary>这条经上的穴<span>{codes.length}</span></summary>
        <ul>
          {codes.map((c) => <li key={c.code}><button type="button" onClick={() => actions.selectPoint(c.ids[0], true)}>{c.zh}<small>{c.code}{c.index}</small></button></li>)}
        </ul>
      </details>
      {z && <Links><button type="button" onClick={() => actions.selectZangfu(z.id)}>看{z.zh}</button></Links>}
      {!m.wx && <p className="dt-note">任督两脉不配五行，也没有五输穴。</p>}
    </Frame>
  );
}

/** 穴位卡和循行卡共用的正文：所属、定位、主治、配伍、禁忌。raw 为真时带上收着的体表数据 */
function PointBody({ p, atlas, raw = true }: { p: Point; atlas: Atlas; raw?: boolean }) {
  const m = MERIDIAN.get(p.meridian)!;
  const sx = shuXue(p.meridian, p.index);
  const info = describePoint(p.code);
  // 配伍里写的是经穴代码：换成穴名，点了跳过去。先找和这个穴同一侧的，中线上的穴只有一份
  const mate = (code: string) => atlas.byId.get(`${code}_${p.side}`) ?? atlas.byId.get(`${code}_M`) ?? atlas.byId.get(`${code}_L`);
  return (
    <>
      <Sec h="所属">{m.en}第 {p.index} 穴{sx ? `，${sx.name}穴${sx.wx ? `（属${sx.wx}）` : ''}${sx.yuan && sx.name !== '原' ? '，原穴' : ''}` : ''}</Sec>
      {info ? (
        <>
          <Sec h="定位">{info.locate}</Sec>
          {info.find && <Sec h="取法">{info.find}</Sec>}
          {/* 主治：前几条是要点，做实；其余做淡，一眼看得出哪些要紧 */}
          <section className="dt-sec"><h3>主治</h3><p className="dt-tags">{info.indications.map((x, k) => <span key={x} className={k < info.key ? 'key' : undefined}>{x}</span>)}</p></section>
          {(info.pairs?.length ?? 0) > 0 && (
            <section className="dt-sec"><h3>常用配伍</h3>
              <ul className="dt-pairs">
                {(info.pairs ?? []).map((pr, k) => (
                  <li key={k}><span>配</span>{pr.with.map((c, j) => { const q = mate(c); return <Fragment key={c}>{j > 0 && '、'}<button type="button" disabled={!q} onClick={() => q && actions.selectPoint(q.id, true)}>{q?.name_zh ?? c}</button></Fragment>; })}<span>，治{pr.for}</span></li>
                ))}
              </ul>
              <p className="dt-note">常用配伍按通行教材和歌赋整理，没有逐条出处。</p>
            </section>
          )}
          {info.note && <p className="dt-caution">{info.note}</p>}
        </>
      ) : <p className="dt-note">这个穴位的资料还没有收录，目前只有体表数据。</p>}
      {/* 模型上的数据只在核对坐标时用得上，平时收着 */}
      {raw && (
        <details className="dt-parts dt-raw">
          <summary>体表数据</summary>
          <dl className="dt-dl">
            <div><dt>坐标</dt><dd className="mono">{p.pos.map((v) => v.toFixed(1)).join(', ')} mm</dd></div>
            <div><dt>最近骨</dt><dd>{partLabel(p.nearest_bone, describeStructure(p.nearest_bone)?.zh)}</dd></div>
            <div><dt>离骨</dt><dd>{p.bone_distance_mm.toFixed(1)} mm</dd></div>
          </dl>
        </details>
      )}
    </>
  );
}

function PointCard({ id }: { id: string }) {
  const atlas = viewerRef.current?.atlas;
  const p = atlas?.byId.get(id); if (!p || !atlas) return null;
  const m = MERIDIAN.get(p.meridian)!;
  const same = atlas.points.filter((q) => q.meridian === p.meridian && q.side === p.side).sort((a, b) => a.index - b.index);
  const i = same.findIndex((q) => q.id === id);
  const prev = same[i - 1], next = same[i + 1];
  const mirror = p.side === 'M' ? null : atlas.byId.get(`${p.code}_${p.side === 'L' ? 'R' : 'L'}`);
  // 这个穴是从一组穴位里点出来的：同组的别的穴还亮着，给个入口回去
  const group = useNeijing((s) => s.group);
  const g = group ? groupOf(group) : null;
  return (
    <Frame eyebrow="认识这个穴位" title={p.name_zh} sub={p.name_pinyin}
      tag={`${p.code}${p.side === 'M' ? '' : p.side === 'L' ? ' · 左' : ' · 右'}`} color={m.color} canSolo={false}
      foot={<div className="dt-foot">
        <button type="button" className="primary" onClick={() => actions.startTour(p.meridian, 'surface', p)}>从此穴循行</button>
        <button type="button" className="secondary" onClick={actions.focusSelection}>拉近观察<MoveUpRight size={14} /></button>
      </div>}>
      <PointBody p={p} atlas={atlas} />
      <Links>
        {g && <button type="button" onClick={() => actions.selectGroup(group)}>← 回到{g.around ? '附近的穴' : `「${g.title}」`}</button>}
        {prev && <button type="button" onClick={() => actions.selectPoint(prev.id, true)}>← {prev.code} {prev.name_zh}</button>}
        {mirror && <button type="button" onClick={() => actions.selectPoint(mirror.id, true)}>看另一侧</button>}
        {next && <button type="button" onClick={() => actions.selectPoint(next.id, true)}>{next.code} {next.name_zh} →</button>}
        <button type="button" onClick={() => actions.selectMeridian(p.meridian)}>看整条{m.en}</button>
      </Links>
    </Frame>
  );
}

/**
 * 一组穴位的卡：按病名找到的讲义处方、按主治找到的穴，或者长按处附近的穴。
 * 穴位点得动：点了飞过去看它的资料，同组的别的穴照样亮着，看完能回来。
 */
function GroupCard({ q }: { q: string }) {
  const atlas = viewerRef.current?.atlas;
  const g = groupOf(q);
  if (!g || !atlas) return null;
  // 处方、按主治找的：列左侧和中线的那一份（右侧是对称的）；附近的穴不分左右，按远近
  const one = (code: string) => atlas.byId.get(`${code}_L`) ?? atlas.byId.get(`${code}_M`);
  const rows: { point: Point; dist: number | null }[] = g.around
    ? nearPoints(atlas.points, g.around).map(({ point, dist }) => ({ point, dist }))
    : g.codes.flatMap((code) => { const p = one(code); return p ? [{ point: p, dist: null }] : []; });
  const side = (p: Point) => (p.side === 'M' ? '' : p.side === 'L' ? ' · 左' : ' · 右');
  // 点中的地方几乎就在穴上（穴位画在皮肤外一点点）：说“就在这里”，不报几毫米
  const howFar = (mm: number) => (mm < 5 ? '就在这里' : `${Math.round(mm)} 毫米`);
  return (
    <Frame eyebrow={g.around ? '点在这里，附近有' : '按症状找穴'} title={g.title} tag={g.around ? `${rows.length} 个穴` : g.cat} canSolo={false}
      foot={
        // 附近的穴不是搜出来的，不用“换个说法”
        <div className="dt-foot">
          <button type="button" className="primary" onClick={actions.focusSelection}>拉近观察<MoveUpRight size={14} /></button>
          {!g.around && <button type="button" className="secondary" onClick={() => { actions.clear(); document.querySelector<HTMLInputElement>('.ex-search input')?.focus(); }}>换个说法</button>}
        </div>
      }>
      <p className="dt-note">{g.source}。个人学习参考，不用于治疗。</p>
      {/* 讲义里还有、模型上没有的穴，照实说出来，免得以为处方就这么几个穴 */}
      {!!g.omitted?.length || !!g.ear ? (
        <p className="dt-note">讲义里另有{g.omitted?.join('、')}{g.omitted?.length && g.ear ? '，以及 ' : ''}{g.ear ? `${g.ear} 个耳穴` : ''}，模型上没有它们的位置，没有列出来。</p>
      ) : null}
      {g.around ? (
        <section className="dt-sec"><h3>穴位</h3>
          {rows.length === 0 && <p>这里 9 厘米以内没有穴。</p>}
          <ol className="dt-near">
            {rows.map(({ point, dist }) => (
              <li key={point.id}>
                <div>
                  <button type="button" onClick={() => actions.pickFromGroup(point.id)}>{point.name_zh}</button>
                  <small>{point.code}{side(point)} · {MERIDIAN.get(point.meridian)?.en}</small>
                  <em>{howFar(dist ?? 0)}</em>
                </div>
                <p>{describePoint(point.code)?.indications.slice(0, 2).join('、')}</p>
              </li>
            ))}
          </ol>
        </section>
      ) : (
        <section className="dt-sec"><h3>穴位<span className="n">{rows.length}</span></h3>
          <p className="dt-chips">
            {rows.map(({ point }) => {
              const m = MERIDIAN.get(point.meridian);
              return <button key={point.code} type="button" style={{ '--c': m?.color ?? '#ffffff' } as CSSProperties} title={`${m?.en ?? ''} ${point.index}`} onClick={() => actions.pickFromGroup(point.id)}>{point.name_zh}<small>{point.code}</small></button>;
            })}
          </p>
        </section>
      )}
      {g.note && (
        <section className="dt-sec"><h3>证型与随症加减</h3>{g.note.split('\n').map((line) => <p key={line}>{line}</p>)}</section>
      )}
    </Frame>
  );
}

/** 循行卡：循行的时候顶替经卡。名号和正文是走到的那一站的，最底下一排是循行的控制 */
function TourCard({ tour }: { tour: TourState }) {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => { if (tour.playing) setExpanded(false); }, [tour.playing]);
  const inner = tour.phase ? INNER[tour.meridian]?.[tour.phase - 1] : null;
  const m = MERIDIAN.get(tour.meridian);
  const atlas = viewerRef.current?.atlas;
  const p = m && atlas ? atlas.byId.get(`${m.code}${tour.i}_${tour.side}`) : undefined;
  const total = atlas?.codes.filter((c) => c.meridian === tour.meridian).length ?? 0;
  const prog = viewerRef.current?.tourProgress ?? 0;
  const bar = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const viewer = viewerRef.current, el = bar.current;
    if (!viewer || !el) return;
    viewer.onProgress = value => {
      el.value = String(Math.round(value*1000));
      el.setAttribute('aria-valuetext', Math.round(100*value)+'%');
    };
    viewer.onProgress(viewer.pathProgress);
    return () => { viewer.onProgress = undefined; };
  }, []);
  if (!m) return null;
  return (
    <Frame eyebrow={`循行 · ${m.zh}`} title={inner ? '内行支 · 路径示意' : p?.name_zh ?? '起程'} sub={inner ? undefined : p?.name_pinyin}
      tag={!inner && p ? `${p.code}${tour.side === 'M' ? '' : tour.side === 'L' ? ' · 左' : ' · 右'}　${p.index} / ${total}` : undefined}
      color={m.color} canSolo={false}
      head={<>
        <button className="tour-expand" aria-expanded={expanded}
          onClick={() => { actions.tourPlaying(false); setExpanded(!expanded); }}>
          {expanded ? '收起' : '详情'}
        </button>
        <div className="tour-seek">
          <input ref={bar} type="range" min={0} max={1000} defaultValue={0} aria-label="循行进度"
            style={{ accentColor: m.color }} onPointerDown={() => actions.tourPlaying(false)}
            onChange={e => { actions.tourPlaying(false); viewerRef.current?.seekTour(+e.target.value/1000); }} />
          <button type="button" aria-pressed={!tour.fixed} title="切换镜头跟随"
            onClick={() => useNeijing.getState().setTour({ ...tour, fixed: !tour.fixed })}>
            {tour.fixed ? '固定镜头' : '跟随镜头'}
          </button>
        </div>
      </>}
      foot={
        <div className="dt-foot tour">
          <button type="button" disabled={!!tour.phase || prog <= 0} title="上一站 (←)" aria-label="上一站" onClick={() => actions.tourStep(-1)}><SkipBack size={15} /><span>上一个</span></button>
          <button type="button" className={tour.playing ? 'on' : ''} title={tour.playing ? '暂停 (空格)' : '播放 (空格)'} aria-label={tour.playing ? '暂停' : '播放'} onClick={() => actions.tourPlaying(!tour.playing)}>
            {tour.playing ? <Pause size={15} /> : <Play size={15} />}<span>{tour.playing ? '暂停' : '播放'}</span>
          </button>
          <button type="button" disabled={!!tour.phase || prog >= 1} title="下一站 (→)" aria-label="下一站" onClick={() => actions.tourStep(1)}><SkipForward size={15} /><span>下一个</span></button>
          <button type="button" disabled={tour.side === 'M'} title="换到另一侧的线上" aria-label="换边" onClick={() => actions.tourSide(tour.side === 'L' ? 'R' : 'L')}><ArrowLeftRight size={15} /><span>换边</span></button>
          <button type="button" className="speed" title={`倍速 ${tour.speed} 倍，点一下换一档 (↑ ↓)`} aria-label={`倍速 ${tour.speed} 倍`} onClick={() => actions.tourSpeed(1, true)}><b>{tour.speed}×</b><span>倍速</span></button>
        </div>
      }>
      {inner ? <p>{inner.text}</p> : p && atlas && <PointBody p={p} atlas={atlas} raw={false} />}
      {!inner && <p className="dt-note">光珠与标记为避让模型会向外偏移，仅作循行示意。</p>}
      {!inner && tour.mode === 'full' && INNER[tour.meridian] && <p className="dt-note">穴位走完以后，光珠沿内行支入体：{INNER[tour.meridian].map((x) => x.text).join('；')}。</p>}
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
  // 循行的时候顶替经卡：卡片的容器不动，里面换成了走到的那一站，换站的时候不重放进出的动画
  const tour = useNeijing((s) => s.tour);
  if (!sel) return null;
  const key = tour ? `t:${tour.meridian}` : sel.kind === 'zangfu' ? `z:${sel.id}` : sel.kind === 'meridian' ? `m:${sel.id}` : sel.kind === 'point' ? `p:${sel.id}` : sel.kind === 'group' ? `g:${sel.q}` : `s:${sel.layer}/${sel.name}`;
  return (
    <aside className="detail" role="dialog" aria-label="详情">
      <div className="detail-in" key={key}>
        {tour ? <TourCard tour={tour} /> : sel.kind === 'group' ? <GroupCard q={sel.q} /> : sel.kind === 'zangfu' ? <ZangfuCard id={sel.id} />
          : sel.kind === 'meridian' ? <MeridianCard code={sel.id} />
          : sel.kind === 'point' ? <PointCard id={sel.id} />
          : <StructureCard sel={sel} />}
      </div>
    </aside>
  );
}
