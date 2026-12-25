// 舞台：中间那一列。一块铺满的画布，上面浮着标题、视图预设、视角工具、名字标签、选中条、底部的拆解条；
// 选中了东西，右边浮出详情。Viewer 在这里创建一次，之后页面状态每次变化都推给它；指针事件（点选、悬停）也在这里接。
// 每帧都在变的悬停状态不进 React，直接改提示框。
import { useEffect, useRef, useState } from 'react';
import { Box, Compass, Expand, Layers3, Maximize2, Minus, Pause, Play, Plus, Rotate3d, RotateCcw, Search, SkipBack, SkipForward, X } from 'lucide-react';
import { loadAtlas } from '../assets';
import { describeStructure, loadCatalog } from '../catalog';
import { loadPointInfo } from '../pointInfo';
import { useNeijing, type TourState } from '../store';
import { useLayers } from '../layersStore';
import { actions, presetOf, sceneStateOf, viewerRef, PRESET_LIST } from '../bridge';
import { LAYER_IDS, MERIDIAN, ZANGFU_BY_ID } from '../core/tables';
import { partLabel, soloTargetOf, type SoloTarget } from '../core/solo';
import { groupOf } from '../core/find';
import type { Vec3 } from '../types';
import { WX_COLOR } from '../palette';
import { Viewer } from '../viewer/Viewer';
import { LAYER_META } from './layerMeta';
import { Range, Switch } from './controls';
import { DemoPlayer } from './OpsPanel';
import { Detail } from './Detail';

interface Status { phase: 'loading' | 'ready' | 'error'; progress: number; msg?: string }
const zhOf = (name: string) => describeStructure(name)?.zh ?? null;

interface Props { onData?: () => void; onReady?: (v: Viewer) => void; onError?: () => void; /** 对照模式：只要画布，不要界面 */ bare?: boolean }

export function Stage({ onData, onReady, onError, bare = false }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stationRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [missing,setMissing] = useState<string[]>([]);
  const retryData = useRef<() => void>(() => {});
  const layers = useNeijing(s => s.layers);
  const load = useLayers(s => s.load);
  const failed = LAYER_IDS.filter(id => layers[id] && load[id].state === 'error');
  const [status, setStatus] = useState<Status>({ phase: 'loading', progress: 0 });
  // Viewer 建好了以后变一次，靠着它刷新的那几个部件（名字标签、可见结构的数目）跟着重来
  const [viewerUp, setUpViewer] = useState(0);
  // 开屏那一回加载完了没有。之后再开别的层，只在左栏那一行上走进度条，不在画面中间转圈挡着
  const [opened, setOpened] = useState(false);
  // 挡在选中的东西前面的器官让路了没有。变了的话左下角“可见结构”的数目要重数
  const [yielded, setYielded] = useState(0);

  useEffect(() => {
    let v: Viewer | null = null;
    let dead = false;
    let ro: ResizeObserver | null = null;
    const narrow = matchMedia('(max-width: 900px), (max-height: 600px)');
    const syncLayout = () => {
      if (!v) return;
      // 取景让开顶上的预设条和底下的拆解条（窄屏的拆解条矮一些）；右边那一条（详情卡）由 Viewer 按详情卡开没开自己加
      const short = window.innerHeight <= 600 && window.innerWidth >= 540;
      v.setInsets(narrow.matches ? { top: short ? 46 : 72, bottom: short ? 50 : 136 } : { top: 36, bottom: 138 });
      v.setDetailSide(narrow.matches ? 'inline' : 'right');
    };

    const tip = (text: string, x: number, y: number) => {
      const el = tipRef.current; if (!el) return;
      el.textContent = text; el.hidden = false;
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    };
    const hideTip = () => { const el = tipRef.current; if (el) el.hidden = true; };

    const resize = () => {
      const host = canvasRef.current; if (!host || !v) return;
      if (!bare) syncLayout();
      v.resize(host.clientWidth, host.clientHeight);
    };

    (async () => {
      try {
        const optional = [
          { name: '结构说明', load: loadCatalog },
          { name: '穴位资料', load: loadPointInfo },
        ];
        const fetchExtra = (items: typeof optional) => {
          setMissing([]);
          const retry: typeof optional = [];
          for (const item of items) void item.load().then(() => {
            if (!dead) onData?.();
          }).catch(() => {
            if (dead) return;
            retry.push(item);
            setMissing(retry.map(x => x.name));
          });
          retryData.current = () => fetchExtra(retry);
        };
        const atlas = await loadAtlas();
        if (dead || !canvasRef.current) return;
        v = new Viewer(canvasRef.current, atlas, sceneStateOf(useNeijing.getState()));
        viewerRef.current = v;
        v.onOcclude = () => setYielded((n) => n + 1);
        // 循行：走到了哪一站、走完了、被用户的拖动打断，都回到页面状态里来。每一站停多久是 Viewer 里的定数
        const syncTour = (patch: Partial<TourState>) => { const t = useNeijing.getState().tour; if (t) useNeijing.getState().setTour({ ...t, ...patch }); };
        v.onTourArrive = (i) => { const t = useNeijing.getState().tour; if (t && t.i !== i) useNeijing.getState().setTour({ ...t, i }); };
        v.onStation = (x,y,label) => {
          const el = stationRef.current;
          if (!el) return;
          el.hidden = !label;
          if (!label) return;
          if (el.textContent !== label) {
            el.textContent = label;
            const code = useNeijing.getState().tour?.meridian;
            el.style.setProperty('--station-color', (code && MERIDIAN.get(code)?.color) || '#e6f3cf');
          }
          el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)-29}px) translate(-50%,-100%)`;
        };
        v.onPhase = (phase) => syncTour({ phase });
        v.onTourEnd = () => { if (useNeijing.getState().tour?.playing) syncTour({ playing: false }); };
        v.onTourPause = () => { if (useNeijing.getState().tour?.playing) syncTour({ playing: false }); };
        v.onLayer = (id, f, state) => {
          if (dead) return;
          useLayers.getState().setLoad(id, { state, f });
          if (state === 'loading') setStatus((s) => ({ ...s, phase: 'loading', progress: 0.05 + f * 0.9 }));
          else if (state === 'error') { setOpened(true); onError?.(); }
          else if (state === 'ready') {
            // 要开的层都到齐了才算就绪
            const want = LAYER_IDS.filter((k) => useNeijing.getState().layers[k]);
            if (want.every((k) => useLayers.getState().load[k].state === 'ready')) { setStatus({ phase: 'ready', progress: 1 }); setOpened(true); }
          }
        };
        fetchExtra(optional);
        const host = canvasRef.current;
        // 手机端画布与详情分区，观察画布实际大小，折叠卡片时同步调整投影。
        if (!bare) { narrow.addEventListener('change', syncLayout); syncLayout(); }
        ro = new ResizeObserver(resize); ro.observe(host);
        resize();
        // 开屏摆在周身视角。相机自己不会动，不摆的话它停在原点，从脚下往上看
        v.setView('home', false);
        setUpViewer((n) => n + 1);
        onReady?.(v);
      } catch (e) {
        setStatus({ phase: 'error', progress: 0, msg: e instanceof Error ? e.message : String(e) });
        onError?.();
      }
    })();

    const unsub = useNeijing.subscribe((s) => { if (v) v.apply(sceneStateOf(s)); });

    // ---- 指针
    const canvas = canvasRef.current!;
    const fingers = new Set<number>();
    let down: { id: number; x: number; y: number; t: number; moved: boolean; long: boolean } | null = null;
    let pending: { x: number; y: number } | null = null;
    let queued = 0;
    let lastStruct = 0;
    // 按住不放半秒钟：找这一点附近的穴。一动手（拖动旋转）就不算了
    let press = 0;
    const cancelPress = () => { if (press) { clearTimeout(press); press = 0; } };
    const onDown = (e: PointerEvent) => {
      fingers.add(e.pointerId);
      pending = null;
      cancelPress();
      if (fingers.size > 1 || !e.isPrimary || e.button !== 0) { down = null; return; }
      down = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: false, long: false };
      hideTip(); v?.setHoverPoint(-1); v?.setHoverStructure(null);
      const at = down;
      if (useNeijing.getState().tour) return;
      press = window.setTimeout(() => {
        press = 0;
        if (down !== at || !v) return;
        at.long = true;
        const r = canvas.getBoundingClientRect();
        const hit = v.surfacePoint(e.clientX - r.left, e.clientY - r.top);
        if (hit) actions.lookAround(hit.toArray() as Vec3);
      }, 450);
    };
    const onUp = (e: PointerEvent) => {
      fingers.delete(e.pointerId);
      if (!down || down.id !== e.pointerId || !v) return;
      cancelPress();
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t;
      const held = down.long || down.moved;
      down = null;
      // 长按已经找过穴了，松手不再当点击
      if (held || e.target !== canvas || moved > 6 || dt > 600) return;
      if (e.pointerType === 'touch' && useNeijing.getState().tour) return;
      if (useNeijing.getState().autoRotate) useNeijing.getState().setAutoRotate(false);
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      // 单独查看时不拾穴位：pickPoint 不管穴位显不显示都会去找，点器官旁边的空白可能碰到一个看不见的穴位，镜头就被带走了。
      // 点空白也不动：单独查看的画面九成是空白，转视角时手一抖就算点击。
      if (v.solo) { const st = v.pickStructure(x, y); if (st) actions.selectStructure(st); return; }
      // 单指轻触比鼠标更难瞄准，在同一批可见穴位中就近选取。
      const id = v.pointsHidden ? -1 : v.pickPoint(x, y, e.pointerType === 'touch' ? 6 : 3);
      if (id >= 0) { actions.selectPoint(v.atlas.points[id].id, true); return; }
      const st = v.pickStructure(x, y);
      if (st) actions.selectStructure(st); else actions.clear();
    };
    const onMove = (e: PointerEvent) => {
      if (!v) return;
      // 按着的时候动了手：是在拖动旋转，不算长按
      if (down && down.id === e.pointerId && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) {
        down.moved = true;
        cancelPress();
      }
      if (fingers.size || e.pointerType === 'touch') return;
      const r = canvas.getBoundingClientRect();
      pending = { x: e.clientX - r.left, y: e.clientY - r.top };
      if (queued) return;
      queued = requestAnimationFrame(() => {
        queued = 0;
        if (!pending || !v) return;
        const q = pending; pending = null;
        const id = v.solo || v.pointsHidden ? -1 : v.pickPoint(q.x, q.y, 2);
        v.setHoverPoint(id);
        if (id >= 0) {
          const p = v.atlas.points[id], m = MERIDIAN.get(p.meridian);
          tip(`${p.code} ${p.name_zh} · ${m?.en ?? ''}`, q.x, q.y - 14);
          canvas.style.cursor = 'pointer';
          return;
        }
        // 不在穴位上：看看是不是悬在某个结构上。读显卡的像素不便宜，节流一下
        const now = performance.now();
        if (now - lastStruct < 140) return;
        lastStruct = now;
        const st = v.pickStructure(q.x, q.y);
        v.setHoverStructure(st);
        if (st) { tip(partLabel(st.name, describeStructure(st.name)?.zh), q.x, q.y - 14); canvas.style.cursor = 'pointer'; }
        else { hideTip(); canvas.style.cursor = ''; }
      });
    };
    const onLeave = () => { pending = null; cancelPress(); hideTip(); v?.setHoverPoint(-1); v?.setHoverStructure(null); canvas.style.cursor = ''; };
    const onKey = (e: KeyboardEvent) => {
      // 焦点在文本框里时，按键是给文本框的。滑块、开关不挡：拖完滑块直接按 Esc 应该管用
      const t = e.target as HTMLElement;
      const typing = t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT'
        || (t.tagName === 'INPUT' && !['range', 'checkbox', 'button'].includes((t as HTMLInputElement).type));
      if (typing) return;
      const s = useNeijing.getState();
      // “关于”开着的时候只管把它关上
      if (s.about) { if (e.key === 'Escape') s.setAbout(false); return; }
      // 侧面的抽屉开着也一样
      if (s.drawer) { if (e.key === 'Escape') s.setDrawer(null); return; }
      if (s.demo && e.key === 'Escape') { s.setDemo(null); return; }
      // 循行里：空格播放暂停，左右键上一站下一站，上下键调倍速，Esc 结束循行。别的键先不管：镜头正跟着光珠走，按视角键会把它拽走
      if (s.tour) {
        if (e.key !== 'Escape' && (t.tagName === 'INPUT' || (e.key === ' ' && t.closest('button')))) return;
        if (e.key === ' ') { actions.tourPlaying(!s.tour.playing); e.preventDefault(); }
        else if (e.key === 'ArrowLeft') { actions.tourStep(-1); e.preventDefault(); }
        else if (e.key === 'ArrowRight') { actions.tourStep(1); e.preventDefault(); }
        else if (e.key === 'ArrowUp') { actions.tourSpeed(1); e.preventDefault(); }
        else if (e.key === 'ArrowDown') { actions.tourSpeed(-1); e.preventDefault(); }
        else if (e.key === 'Escape') actions.stopTour();
        return;
      }
      const map: Record<string, 'front' | 'back' | 'left' | 'right' | 'home'> = { f: 'front', b: 'back', l: 'left', r: 'right', h: 'home' };
      if (map[e.key]) { actions.view(map[e.key]); e.preventDefault(); }
      // 平时是取消选中；单独查看里退一层：选中的是部件就回到主体，选中的的就是主体就退出
      else if (e.key === 'Escape') actions.clear();
    };
    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerleave', onLeave);
    const cancelPointer = () => { fingers.clear(); down = null; onLeave(); };
    window.addEventListener('pointercancel', cancelPointer);
    window.addEventListener('blur', cancelPointer);
    window.addEventListener('keydown', onKey);

    return () => {
      dead = true; unsub(); ro?.disconnect(); narrow.removeEventListener('change', syncLayout);
      cancelAnimationFrame(queued); cancelPress();
      canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('pointercancel', cancelPointer);
      window.removeEventListener('blur', cancelPointer);
      window.removeEventListener('keydown', onKey);
      v?.dispose(); viewerRef.current = null;
    };
  }, [bare]);

  return (
    <div className="stage">
      <canvas ref={canvasRef} className="stage-canvas" aria-label="三维人身。拖动旋转，滚轮缩放，点击穴位或结构查看详情，按住不放找这一点附近的穴。" />
      {!bare && (
        <>
          <header className="stage-head">
            <div><div className="eyebrow">人身 · 五行<span> / 001</span></div><h2>人身，自有秩序。</h2></div>
            <span className="stage-badge"><i className="dot" />3D 实时视图</span>
          </header>
          <DrawerButtons />
          <Presets />
          <Tools />
          <Labels up={viewerUp} />
          <div className="tour-station" ref={stationRef} aria-hidden="true" hidden />
          <div className="stage-axis"><span>Y ↑</span><span>← X · Z ↗</span></div>
          <StageFoot up={viewerUp} tick={yielded} />
          <Pill />
          <Dock />
          <DemoPlayer />
          <Detail />
        </>
      )}
      <div ref={tipRef} className="stage-tip" role="status" hidden />
      {status.phase === 'loading' && !opened && (
        <div className="stage-loading" role="status">
          <span className="loading-orbit" />
          <p>正在加载人身{status.progress > 0.08 ? ` ${Math.round(status.progress * 100)}%` : ''}</p>
        </div>
      )}
      {status.phase === 'error' && <div className="stage-error" role="alert">人身没能加载出来：{status.msg}
        <button onClick={() => location.reload()}>重新加载</button></div>}
      {(failed.length > 0 || missing.length > 0) && <div className="stage-retry" role="status">
        {[...failed.map(id => LAYER_META[id].zh),...missing].join('、')}加载失败
        <button type="button" onClick={() => {
          if (missing.length) retryData.current();
          for (const id of failed) void viewerRef.current?.body.load(id).catch(() => {});
        }}>重试</button>
      </div>}
    </div>
  );
}

// ---------------------------------------------------------------- 视图预设
function Presets() {
  const layers = useNeijing((s) => s.layers);
  // 自己动过开关之后哪个预设都对不上，这时一个都不亮
  const cur = presetOf(layers);
  return (
    <div className="stage-presets" role="tablist" aria-label="视图预设">
      {PRESET_LIST.map((p) => (
        <button key={p.id} type="button" role="tab" aria-selected={cur === p.id} onClick={() => actions.setPreset(p.id)}>{p.zh}</button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- 窄屏：把收起来的两栏拉出来
/** 窗口不够宽的时候左栏和五行操作台收成了侧面抽屉，这两个按钮把它们拉出来。宽屏下不显示 */
function DrawerButtons() {
  // 拖动后浏览器可能省略下一次 click。正常点击优先，只有没有收到 click 才补开抽屉。
  const pending = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(pending.current), []);
  const trigger = (drawer: 'explorer' | 'search' | 'ops') => {
    const open = () => {
      clearTimeout(pending.current);
      if (!useNeijing.getState().drawer) useNeijing.getState().setDrawer(drawer);
    };
    return {
      onClick: open,
      onPointerUp(e: React.PointerEvent<HTMLButtonElement>) {
        if (e.pointerType !== 'touch' || !e.isPrimary) return;
        const hit = document.elementFromPoint(e.clientX, e.clientY);
        clearTimeout(pending.current);
        if (e.currentTarget.contains(hit)) pending.current = window.setTimeout(open, 120);
      },
    };
  };
  return (
    <div className="stage-drawers">
      <button type="button" className="drawer-btn search" aria-label="搜索穴位与结构" {...trigger('search')}><Search size={15} />查穴</button>
      <button type="button" className="drawer-btn layers" aria-label="打开图层与结构" {...trigger('explorer')}><Layers3 size={15} /><span>图层</span></button>
      <button type="button" className="drawer-btn wuxing" aria-label="打开五行操作台" {...trigger('ops')}><Compass size={15} /><span>五行</span></button>
    </div>
  );
}

// ---------------------------------------------------------------- 视角工具
const VIEWS: [string, 'front' | 'back' | 'left' | 'right'][] = [['正', 'front'], ['背', 'back'], ['左', 'left'], ['右', 'right']];
function Tools() {
  const rotate = useNeijing((s) => s.autoRotate);
  return (
    <div className="stage-tools" role="toolbar" aria-label="视角工具">
      <button type="button" aria-label="放大" title="放大" onClick={() => actions.zoom(0.8)}><Plus size={17} /></button>
      <button type="button" aria-label="缩小" title="缩小" onClick={() => actions.zoom(1.25)}><Minus size={17} /></button>
      <span />
      {VIEWS.map(([zh, v]) => <button key={v} type="button" className="txt" aria-label={`${zh}面视角`} title={`${zh}面视角`} onClick={() => actions.view(v)}>{zh}</button>)}
      <span />
      <button type="button" aria-label="自动旋转" title="自动旋转" aria-pressed={rotate} className={rotate ? 'active' : ''} onClick={actions.toggleRotate}><Rotate3d size={16} /></button>
      <button type="button" aria-label="适应画面" title="适应画面" onClick={actions.fit}><Maximize2 size={15} /></button>
      <button type="button" aria-label="重置所有设置" title="重置所有设置" onClick={actions.resetAll}><RotateCcw size={16} /></button>
    </div>
  );
}

// ---------------------------------------------------------------- 名字标签
/** 钉在哪几个结构上：匹配结构名的正则，和它的中文名。层没加载的时候不显示 */
const ANCHORS: [RegExp, string, ('front' | 'back')?][] = [
  [/^frontal bone$/i, '额骨', 'front'], [/^humerus\.r$/i, '肱骨 · 右'], [/^body of sternum$/i, '胸骨体', 'front'], [/^left ventricle$/i, '左心室', 'front'],
  [/^liver$/i, '肝', 'front'], [/^stomach$/i, '胃', 'front'],
  [/^kidney\.l$/i, '左肾', 'back'], [/^kidney\.r$/i, '右肾', 'back'], [/^femur\.l$/i, '股骨 · 左'], [/^tibia\.r$/i, '胫骨 · 右'],
];
function Labels({ up }: { up: number }) {
  const on = useNeijing((s) => s.labels && s.solo === null && s.explode < 82);
  const sel = useNeijing((s) => s.sel);
  const load = useLayers((s) => s.load);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const buttons = ref.current ? (Array.from(ref.current.children) as HTMLButtonElement[]) : [];
    let timer: number | undefined, dirty = false;
    const hide = () => { for (const b of buttons) b.hidden = true; };
    const place = () => {
      const v = viewerRef.current;
      // 凑近了看局部的时候标签不挂：近处只看得见一块皮肉，标签指的肝、胃在画面里根本看不见，挂在半空误导人
      const near = !!v && v.camera.position.distanceTo(v.controls.target) < 2600;
      if (!v || !on || near) { hide(); return; }
      const W = v.width, H = v.height;
      const taken: { x: number; y: number }[] = [];
      const facing = (v.camera.position.z - v.controls.target.z) / v.camera.position.distanceTo(v.controls.target);
      ANCHORS.forEach(([re, , side], i) => {
        const btn = buttons[i]; if (!btn) return;
        if ((side === 'front' && facing < 0.34) || (side === 'back' && facing > -0.45)) {
          btn.hidden = true; return;
        }
        const st = v.body.structures.find((s) => re.test(s.name));
        if (!st || !st.mesh.visible || !v.body.layers.get(st.layer)!.group.visible || (v.body.skinMesh?.visible && v.body.skinOpacity > 0.94)) { btn.hidden = true; return; }
        const at = v.project(st.center.clone().add(st.pivot.position));
        if (!at) { btn.hidden = true; return; }
        // 沿投影位置向外排，转到背面时左右自动交换。
        const x = at.x + (at.x > W / 2 ? 85 : -85);
        // 快顶到预设条的（额骨）往下贴着它挂：额骨有巴掌大，标签还在骨头身上
        const y = Math.max(at.y, 118);
        if (at.y < 60 || x < 58 || x > W - 58 || at.y > H - 192 || taken.some((o) => Math.abs(o.x - x) < 124 && Math.abs(o.y - y) < 34)) { btn.hidden = true; return; }
        taken.push({ x, y });
        btn.hidden = false;
        btn.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -50%)`;
      });
    };
    // 画完一帧就标一下“该重新摆了”，65 毫秒内只摆一次
    const schedule = () => {
      dirty = true;
      if (timer === undefined) timer = window.setTimeout(() => { timer = undefined; if (dirty) { dirty = false; place(); } }, 65);
    };
    if (viewerRef.current) viewerRef.current.onFrame = schedule;
    schedule();
    return () => { if (timer !== undefined) clearTimeout(timer); if (viewerRef.current) viewerRef.current.onFrame = () => {}; };
  }, [on, sel, load, up]);
  return (
    <div className="stage-labels" ref={ref}>
      {ANCHORS.map(([re, text]) => (
        <button key={text} type="button" className="scene-label" hidden
          onClick={() => { const st = viewerRef.current?.body.structures.find((s) => re.test(s.name)); if (st) actions.pick(st); }}>{text}</button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- 左下、右下的小字
function StageFoot({ up, tick }: { up: number; tick: number }) {
  // Viewer 建好了、或者下面这几样变了的时候才重新数
  void up; void tick;
  useNeijing((s) => `${Object.values(s.layers).join()}|${s.extraOrgans}|${s.solo !== null}|${s.explode > 0}|${s.sel?.kind ?? ''}`);
  useLayers((s) => LAYER_IDS.map((id) => s.load[id].state).join());
  const n = viewerRef.current?.body.visibleCount() ?? 0;
  return (
    <div className="stage-foot">
      <div className="stage-meta"><strong>{String(n).padStart(3, '0')}</strong><span>可见结构<small>拖动旋转 · 滚轮缩放 · 点击结构 · 按住找穴</small></span></div>
      <div className="stage-spec">HOMO SAPIENS<br /><span>成年男性 · 解剖模型</span></div>
    </div>
  );
}

// ---------------------------------------------------------------- 选中条
/** 一个选中项（或者单独查看的主体）的名字和标出来的颜色 */
function nameOf(t: SoloTarget): [string, string] {
  if (t.kind === 'zangfu') {
    const z = ZANGFU_BY_ID.get(t.id);
    return [z?.zh ?? t.id, z ? WX_COLOR[z.wx] : '#ffffff'];
  }
  return [partLabel(t.name, zhOf(t.name)), LAYER_META[t.layer].tint];
}
/**
 * 挂在拆解条上面的那一条。三种样子：
 *   单独查看里：主体、部件、回到主体、返回全身；
 *   平时选中了能单独查看的东西：名字、“单独查看”、关闭；
 *   选中了经或者穴位：名字和关闭。
 */
function Pill() {
  const solo = useNeijing((s) => s.solo);
  const sel = useNeijing((s) => s.sel);
  const tour = useNeijing((s) => s.tour);
  if (solo) {
    const [root, color] = nameOf(solo);
    // 选中的是主体里的一个部件
    const part = sel?.kind === 'structure' && solo.kind !== 'structure' ? partLabel(sel.name, zhOf(sel.name)) : null;
    return (
      <div className="stage-pill solo" role="status">
        <i style={{ background: color }} /><strong>{root}</strong>
        {part && <><span className="sep">·</span><strong className="part">{part}</strong><button type="button" className="pill-btn" onClick={actions.exitSolo}>回到{root}</button></>}
        <button type="button" className="pill-btn primary" onClick={actions.backToBody}>返回全身</button>
        <button type="button" className="icon-button" aria-label="退出并取消选中" title="退出 (Esc)" onClick={actions.exitSolo}><X size={14} /></button>
      </div>
    );
  }
  // 循行：这条经、走到的那一站、播放暂停和步进。镜头正凑在光珠跟前，卡片又在右边，画面底下这一条是顺手够得着的
  if (tour) {
    const m = MERIDIAN.get(tour.meridian);
    const p = viewerRef.current?.atlas.byId.get(`${tour.meridian}${tour.i}_${tour.side}`);
    const prog = viewerRef.current?.tourProgress ?? 0;
    return (
      <div className="stage-pill tour" role="status">
        <i style={{ background: m?.color }} /><strong>{m?.zh ?? tour.meridian}</strong><span className="sep">循行</span>
        {tour.phase ? <strong className="part">内行示意</strong> : p && <><strong className="part">{p.name_zh}</strong><small>{p.code}</small></>}
        <button type="button" className="pill-btn" aria-label="上一站" title="上一站 (←)" disabled={!!tour.phase || prog <= 0} onClick={() => actions.tourStep(-1)}><SkipBack size={14} /></button>
        <button type="button" className="pill-btn primary" aria-label={tour.playing ? '暂停' : '播放'} title={tour.playing ? '暂停 (空格)' : '播放 (空格)'} onClick={() => actions.tourPlaying(!tour.playing)}>{tour.playing ? <Pause size={14} /> : <Play size={14} />}</button>
        <button type="button" className="pill-btn" aria-label="下一站" title="下一站 (→)" disabled={!!tour.phase || prog >= 1} onClick={() => actions.tourStep(1)}><SkipForward size={14} /></button>
        <button type="button" className="pill-btn speed" aria-label={`倍速 ${tour.speed} 倍，点一下换一档`} title="倍速 (↑ ↓)" onClick={() => actions.tourSpeed(1, true)}>{tour.speed}×</button>
        <button type="button" className="icon-button" aria-label="结束循行" title="结束循行 (Esc)" onClick={actions.stopTour}><X size={14} /></button>
      </div>
    );
  }
  const target = soloTargetOf(sel);
  if (target) {
    const [name, color] = nameOf(target);
    return (
      <div className="stage-pill" role="status">
        <i style={{ background: color }} /><strong>{name}</strong>
        <button type="button" className="pill-btn primary" onClick={actions.enterSolo}>单独查看</button>
        <button type="button" className="icon-button" aria-label="取消选中" title="取消选中 (Esc)" onClick={actions.clear}><X size={14} /></button>
      </div>
    );
  }
  if (sel?.kind === 'group') {
    const g = groupOf(sel.q);
    return (
      <div className="stage-pill" role="status"><i style={{ background: 'var(--primary)' }} /><strong>{g?.title ?? '穴位'}</strong>
        {g && !g.around && <small>{g.codes.length} 穴</small>}
        <button type="button" className="pill-btn primary" title="把这组穴位全装进画面" onClick={actions.focusSelection}>拉近观察</button>
        <button type="button" className="icon-button" aria-label="取消选中" title="取消选中 (Esc)" onClick={actions.clear}><X size={14} /></button></div>
    );
  }
  if (sel?.kind === 'meridian') {
    const m = MERIDIAN.get(sel.id);
    return (
      <div className="stage-pill" role="status"><i style={{ background: m?.color }} /><strong>{m?.zh ?? sel.id}</strong>
        <button type="button" className="icon-button" aria-label="取消选中" title="取消选中 (Esc)" onClick={actions.clear}><X size={14} /></button></div>
    );
  }
  if (sel?.kind === 'point') {
    const p = viewerRef.current?.atlas.byId.get(sel.id), m = p ? MERIDIAN.get(p.meridian) : undefined;
    return (
      <div className="stage-pill" role="status"><i style={{ background: m?.color }} /><strong>{p?.name_zh ?? sel.id}</strong>
        <button type="button" className="icon-button" aria-label="取消选中" title="取消选中 (Esc)" onClick={actions.clear}><X size={14} /></button></div>
    );
  }
  return null;
}

// ---------------------------------------------------------------- 底部的拆解条
function Dock() {
  const explode = useNeijing((s) => s.explode);
  const labels = useNeijing((s) => s.labels);
  // 单独查看时结构都回到原位，循行要结构都在原位，拆解条先停用
  const off = useNeijing((s) => s.solo !== null || s.tour !== null);
  return (
    <div className={`stage-dock${off ? ' off' : ''}`}>
      <button type="button" className={`dock-end${explode === 0 ? ' active' : ''}`} disabled={off} onClick={() => { actions.setExplode(0); actions.view('home'); }}>
        <Box size={19} /><span>完整人体</span>
      </button>
      <div className="dock-slider">
        <div className="dock-head"><span id="explode-label">结构拆解<span>EXPLODE</span></span><output>{explode}<small>%</small></output></div>
        <Range value={explode} label="结构拆解" disabled={off} onChange={actions.setExplode} onRelease={() => actions.fit()} />
        <div className="dock-ticks"><span>整体</span><span>分层</span><span>独立结构</span></div>
      </div>
      <button type="button" className={`dock-end${explode === 100 ? ' active' : ''}`} disabled={off} onClick={actions.explodeAll}>
        <Expand size={18} /><span>全部展开</span>
      </button>
      <span className="dock-sep" />
      <label className="dock-labels"><Switch on={labels} label="显示结构标签" onChange={(v) => useNeijing.getState().setLabels(v)} /><span>标签</span></label>
    </div>
  );
}
