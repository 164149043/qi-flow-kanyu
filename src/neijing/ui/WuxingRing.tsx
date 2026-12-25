// 五行环：左木、上火、右金、下水、土居中。实线带箭头是相生，虚线是相克。
// 五个圆点是五脏，圆能点；腑名和旺衰读数并排写在圆的下面，腑名也能点（选腑），读数点不动。
// 圆上的弧和亮度表示旺衰。
import type { CSSProperties } from 'react';
import type { Wx, WxState } from '../core/wuxing';
import { WX, isShuai, isWang, tone, TONE_LABEL } from '../core/wuxing';
import { WX_POS, ZANGFU, type ZangfuInfo } from '../core/tables';
import { WX_COLOR } from '../palette';

const R = 17;
/** 环本身占的画布尺寸。上下相邻的节点和左右一样隔开，线才露得出来 */
const VB_W = 200, VB_H = 190;
/** 上面压着别的节点的两个（中间的土、下面的水）：五行字放进圆里，不然会和上面那个节点的腑名叠在一起 */
const INNER_EL = new Set<Wx>(['土', '水']);
/**
 * 这两条相克线和一条相生线落在同一条直线上：水克火贴着“火生土”，金克木贴着“土生金”。
 * 把它们往旁边挪开几格，生线和克线才分得清。
 */
const BESIDE: Record<string, number> = { 水火: 4, 金木: 4 };
const SHENG: [Wx, Wx][] = [['木', '火'], ['火', '土'], ['土', '金'], ['金', '水'], ['水', '木']];
const KE: [Wx, Wx][] = [['木', '土'], ['土', '水'], ['水', '火'], ['火', '金'], ['金', '木']];

/** WX_POS 存的是百分比，这里换算成画布坐标 */
const pos = (w: Wx): [number, number] => [WX_POS[w][0] * VB_W / 100, WX_POS[w][1] * VB_H / 100];

/** 两个节点之间的线：两头各离圆心 pad；off 是从 a 看向 b 时往左手边挪多少 */
function seg(a: Wx, b: Wx, pad: number, off = 0) {
  const [ax, ay] = pos(a), [bx, by] = pos(b);
  const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy);
  const ux = dx / l, uy = dy / l, nx = uy, ny = -ux;
  return { x1: ax + ux * pad + nx * off, y1: ay + uy * pad + ny * off, x2: bx - ux * pad + nx * off, y2: by - uy * pad + ny * off };
}
function arrow(a: Wx, b: Wx, pad: number) {
  const s = seg(a, b, pad);
  const ang = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
  const L = 4.5, w = 0.42;
  return `${s.x2 - L * Math.cos(ang - w)},${s.y2 - L * Math.sin(ang - w)} ${s.x2},${s.y2} ${s.x2 - L * Math.cos(ang + w)},${s.y2 - L * Math.sin(ang + w)}`;
}

interface Props {
  wuxing: WxState;
  source: Wx | null;
  /** 环上选中的脏腑：脏或腑的编号，没选中为 null */
  sel: string | null;
  duty: string | null;
  onPick: (id: string) => void;
  onHover: (id: string | null) => void;
}

export function WuxingRing({ wuxing, source, sel, duty, onPick, onHover }: Props) {
  const zangOf = (w: Wx) => ZANGFU.find((z) => z.kind === '脏' && z.wx === w)!;
  const fuOf = (z: ZangfuInfo) => ZANGFU.find((x) => x.id === z.paired);
  return (
    <svg className="wx-ring" viewBox={`0 -14 ${VB_W} ${VB_H + 30}`} role="group" aria-label="五行环">
      <defs>
        <marker id="wx-arrow" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0,0 L6,3 L0,6 z" fill="currentColor" />
        </marker>
      </defs>
      <g className="wx-sheng">
        {SHENG.map(([a, b]) => {
          const s = seg(a, b, R + 4);
          return (
            <g key={a + b} className={source ? (source === a ? 'flow' : '') : isWang(wuxing[a]) || isShuai(wuxing[b]) ? 'on' : ''}>
              <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} />
              <polygon points={arrow(a, b, R + 5.5)} />
            </g>
          );
        })}
      </g>
      <g className="wx-ke">
        {KE.map(([a, b]) => {
          const s = seg(a, b, R + 4, BESIDE[a + b] ?? 0);
          return <line key={a + b} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} className={source ? (source === a ? 'flow' : '') : isWang(wuxing[a]) ? 'on' : ''} />;
        })}
      </g>
      {WX.map((w) => {
        const z = zangOf(w), fu = fuOf(z);
        const [x, y] = pos(w);
        const v = wuxing[w], t = tone(v), c = WX_COLOR[w];
        const selected = sel === z.id;
        // 选中的是这个脏相表里的腑：腑名亮起来，圆的边上描一圈虚线，看得出它挂在哪个脏上
        const fuSel = !!fu && sel === fu.id;
        const C = 2 * Math.PI * (R + 3);
        return (
          <g key={w}>
            <g className={`wx-node${source === w ? ' origin' : ''}${selected ? ' is-sel' : ''}${fuSel ? ' is-fu-sel' : ''} is-${t}`} transform={`translate(${x} ${y})`}
              role="button" tabIndex={0} aria-label={`${z.zh}，属${w}，旺衰 ${Math.round(v)}`}
              onClick={() => onPick(z.id)}
              onMouseEnter={() => onHover(z.id)} onMouseLeave={() => onHover(null)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(z.id); } }}>
              {t === 'kang' && <circle className="wx-pulse" r={R + 6.5} style={{ '--c': c } as CSSProperties} />}
              <circle className="wx-halo" r={R + 7} style={{ fill: c, opacity: 0.05 + (v / 100) * 0.22 + (selected ? 0.14 : 0) }} />
              <circle className="wx-disc" r={R} style={{ fill: c, opacity: t === 'shuai' ? 0.42 : 0.9 }} />
              <circle className="wx-arc" r={R + 3} style={{ stroke: c }} strokeDasharray={`${C * v / 100} ${C}`} transform="rotate(-90)" />
              {duty === z.meridian && !selected && !fuSel && <circle className="wx-duty" r={R + 1.5} />}
              {/* 圆里还放了五行字的，脏名往下让一让 */}
              <text className="wx-name" y={INNER_EL.has(w) ? 9 : 4}>{z.zh}</text>
              {INNER_EL.has(w) ? <text className="wx-el inner" y={-8}>{w}</text> : <text className="wx-el" y={-R - 6}>{w}</text>}
            </g>
            {/* 腑名是单独的一个按钮，不放在圆的按钮里（按钮里不能再套按钮，回车键也会冒泡上去选了脏） */}
            {fu && (
              <text className={`wx-fu is-${t}${fuSel ? ' is-sel' : ''}`} transform={`translate(${x} ${y + R + 12})`}
                role="button" tabIndex={0} aria-label={`${fu.zh}，和${z.zh}相表里，属${w}，旺衰 ${Math.round(v)}`}
                onClick={() => onPick(fu.id)}
                onMouseEnter={() => onHover(fu.id)} onMouseLeave={() => onHover(null)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(fu.id); } }}>
                <title>{`选${fu.zh}`}</title>
                {fu.zh}
                <tspan className="wx-val" dx="5">{Math.round(v)}<tspan className="wx-tone"> {TONE_LABEL[t]}</tspan></tspan>
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
