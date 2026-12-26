import { elements, edges, relationPositions, yearBounds, yearColumns, compareElements } from './core/visuals.js';
import { liuNianDetail } from './core/liunian.js';

const color = w => 'var(--wx-' + ['mu','huo','tu','jin','shui'][elements.indexOf(w)] + ')';
const selector = (root, name) => root.querySelector(name);

export function relationPicker(chart) {
  if (!chart.relations.length) return '<p class="guide">本盘未查到所列干支关系。</p>';
  return `<div class="rel-line">
    <span class="rel-cap">干支关系</span>
    ${chart.relations.map((r,i)=>`<button class="rel-badge rel-${r.luck}" data-arc="${i}">
      <small>${r.pillars.join('·')}</small> ${r.text}</button>`).join('')}
    <button class="rel-note" data-rel="0">看释义 ↗</button>
  </div>`;
}

function bindArcs(root, chart) {
  if (!chart.relations.length) return;
  const svg = selector(root,'.links');
  const chips = root.querySelectorAll('[data-arc]');
  function select(index) {
    const r = chart.relations[index];
    const ink = r.luck==='吉' ? 'var(--wx-mu)' : r.luck==='凶' ? 'var(--zhu)' : 'var(--jin)';
    const pos = relationPositions(chart,r);
    const centers = pos.map(i=>50+100*i);
    const active = r.type === '干合' ? '.p-gan' : '.p-zhi';
    root.querySelectorAll('.pillar').forEach((el,i)=>{
      el.querySelectorAll('.p-gan,.p-zhi').forEach(node=>{
        node.classList.toggle('connected',pos.includes(i) && node.matches(active));
      });
    });
    svg.style.color = ink;
    selector(root,'.pillars').style.setProperty('--link-ink', ink);
    svg.innerHTML = centers.slice(1).map((x,i)=>{
      const a=centers[i];
      return `<path d="M${a} 31 C${a} 0 ${x} 0 ${x} 31" fill="none" stroke="currentColor" stroke-width="1.7" vector-effect="non-scaling-stroke"/>`;
    }).join('') + centers.map(x=>`<circle cx="${x}" cy="30" r="3" fill="currentColor"/>`).join('');
    chips.forEach((btn,i)=>btn.setAttribute('aria-pressed', i===index));
    selector(root,'.rel-note').dataset.rel = index;
  }
  chips.forEach((btn,i)=>btn.addEventListener('click',()=>select(i)));
  select(0);
}

const position = Object.fromEntries(elements.map((w,i)=>{
  const angle = i*2*Math.PI/5;
  return [w, [110+83*Math.sin(angle),110-83*Math.cos(angle)]];
}));

function edgePath({from,to,type}) {
  const [x,y] = position[from], [a,b] = position[to];
  const length = Math.hypot(a-x,b-y);
  const dx=(a-x)/length, dy=(b-y)/length;
  const line = type==='生' ? 'sheng' : 'ke';
  return `<path class="${line}" d="M${x+dx*23} ${y+dy*23} L${a-dx*25} ${b-dy*25}" marker-end="url(#${line}End)"/>`;
}

export function cyclePanel() {
  return `<div class="cycle-panel" hidden>
    <div class="cycle-map">
      <svg viewBox="0 0 220 220" aria-hidden="true">
        <defs>${['sheng','ke'].map(k=>`<marker id="${k}End" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
          <path d="M0 0L6 3L0 6Z" class="${k}"/></marker>`).join('')}</defs>
        <g>${edges.map(edgePath).join('')}</g>
      </svg>
      ${elements.map(w=>`<button data-element="${w}" style="left:${position[w][0]/2.2}%;top:${position[w][1]/2.2}%;--element:${color(w)}">${w}</button>`).join('')}
    </div>
    <div class="cycle-info" aria-live="polite"></div>
  </div>`;
}

function bindCycle(root, chart) {
  const toggle = selector(root,'.cycle-toggle');
  const panel = selector(root,'.cycle-panel');
  const mapButtons = panel.querySelectorAll('button');
  const paths = panel.querySelectorAll('g path');
  function select(w) {
    mapButtons.forEach(btn=>btn.setAttribute('aria-pressed',btn.dataset.element===w));
    const labels = [];
    edges.forEach(({from,to,type},i)=>{
      const active = from===w || to===w;
      paths[i].classList.toggle('lit',active);
      if (active) labels.push(`<span class="${type==='生'?'sheng':'ke'}">${from} ${type} ${to}</span>`);
    });
    selector(panel,'.cycle-info').innerHTML = `<b>${w} · ${chart.wuxing.scores[w]} 分</b>${labels.join('')}`;
  }
  mapButtons.forEach(btn=>btn.addEventListener('click',()=>select(btn.dataset.element)));
  toggle.addEventListener('click',()=>{
    panel.hidden = !panel.hidden;
    selector(root,'.distribution').hidden = !panel.hidden;
    toggle.textContent = panel.hidden ? '五行生克图' : '返回分布图';
    toggle.setAttribute('aria-expanded',!panel.hidden);
    selector(root,'.strength-sec h2').textContent = panel.hidden ? '五行分布' : '五行生克';
  });
  select(chart.dayWuxing);
}

export function comparison({A,B}) {
  const rows = compareElements(A,B);
  const scale = Math.max(...rows.flatMap(r=>[r.a,r.b]));
  const bar = (score,likes)=>`<span class="compare-track"><i style="width:${score/scale*100}%"></i></span>
    <span class="compare-num">${score}${likes?'<small>喜</small>':''}</span>`;
  return `<div class="compare">
    <div class="compare-title"><b>甲方</b><span>五行对照 · 同一刻度</span><b>乙方</b></div>
    ${rows.map(({element,a,b,aLikes,bLikes})=>`<button data-compare="${element}" style="--element:${color(element)}">
      <span class="compare-half left">${bar(a,aLikes)}</span>
      <b>${element}</b>
      <span class="compare-half">${bar(b,bLikes)}</span>
    </button>`).join('')}
    <p class="comparison-note" aria-live="polite"></p>
    <small>每盘共 90 分。「喜」按扶抑法标记，点击五行查看双方差异。</small>
  </div>`;
}

function bindComparison(root, {A,B}) {
  const rows = compareElements(A,B);
  const buttons = root.querySelectorAll('[data-compare]');
  function select(row) {
    const {element,diff,aLikes,bLikes} = row;
    buttons.forEach(btn=>btn.setAttribute('aria-pressed',btn.dataset.compare===element));
    const amount = diff===0?'双方相同':(diff>0?'甲方':'乙方')+'多 '+Math.abs(diff)+' 分';
    const label = aLikes && bLikes ? '双方均喜' : aLikes ? '甲方喜' : bLikes ? '乙方喜' : '双方均未将此项列为喜用';
    selector(root,'.comparison-note').textContent = element+' · '+amount+'，'+label+(aLikes||bLikes?element:'')+'。';
  }
  buttons.forEach((btn,i)=>btn.addEventListener('click',()=>select(rows[i])));
  select(rows.reduce((a,b)=>Math.abs(b.diff)>Math.abs(a.diff)?b:a));
}

const selectedYears = new WeakMap();

export function timeline(chart) {
  const {min,max} = yearBounds(chart);
  return `<div class="timeline">
    <div class="year-controls">
      <button data-step="-1" aria-label="上一年">‹</button>
      <output for="yearSlider"></output>
      <button data-step="1" aria-label="下一年">›</button>
      <button class="year-today">回到今年</button>
    </div>
    <div class="year-scale">${min}<input type="range" id="yearSlider" min="${min}" max="${max}" step="1" aria-label="选择流年">${max}</div>
    <div class="annual"></div>
  </div>`;
}

function bindYears(root,chart,onYear) {
  const {min,max} = yearBounds(chart);
  const today = new Date().getFullYear();
  const slider = selector(root,'#yearSlider');
  const field = selector(root,'#inLnYear');
  const river = selector(root,'.dayun-river');
  const steps = river.querySelectorAll('.dy-step');
  const back = selector(root,'.year-today');
  back.hidden = today<min || today>max;
  let detail;
  function update(year) {
    const y = Math.min(max,Math.max(min,year));
    if (field.valueAsNumber !== y) field.value = y;
    slider.value = y;
    if (detail?.year===y) return detail;
    selectedYears.set(chart,y);
    const d = liuNianDetail(chart,y);
    detail = d;
    const index = chart.dayun.list.findIndex(step=>y>=step.startYear && y<=step.endYear);
    const stage = d.dy ? d.dy.ganZhi+'大运' : y<chart.dayun.list[1].startYear ? '起运前' : '超出已排大运';
    const columns = yearColumns(chart,d);
    const caption = y+' 年 · '+d.gz+' · 虚岁 '+d.age;
    selector(root,'.timeline output').textContent = caption;
    slider.setAttribute('aria-valuetext',caption);
    root.querySelectorAll('[data-step]').forEach(btn=>{
      btn.disabled = Number(btn.dataset.step)<0 ? y===min : y===max;
    });
    steps.forEach((el,i)=>{
      if (i===index && !el.classList.contains('selected')) {
        river.scrollLeft = el.offsetLeft - (river.clientWidth-el.offsetWidth)/2;
      }
      el.classList.toggle('selected',i===index);
    });
    selector(root,'.annual').innerHTML = `
      <p>${stage}　·　流年天干 ${d.ss}　·　地支本气 ${d.zhiSS}</p>
      <div class="year-columns">${columns.map(c=>`
        <div class="${c.actions.length?'hit':''}"><b>${c.name} · ${c.gz}</b>
          <span>${c.actions.join('、') || '—'}</span></div>`).join('')}
      </div>
      <p>与大运　${d.dy ? d.dyActs.map(a=>a.text).join('、') || '无明显冲合' : '暂无对应大运'}</p>`;
    onYear();
    return d;
  }
  field.addEventListener('input',()=>{
    const y = field.valueAsNumber;
    if (Number.isInteger(y) && y>=min && y<=max) update(y);
  });
  slider.addEventListener('input',()=>update(slider.valueAsNumber));
  back.addEventListener('click',()=>update(today));
  root.querySelectorAll('[data-step]').forEach(btn=>{
    btn.addEventListener('click',()=>update(detail.year+Number(btn.dataset.step)));
  });
  steps.forEach((el,i)=>el.addEventListener('click',()=>{
    const step = chart.dayun.list[i];
    if (detail.year<step.startYear || detail.year>step.endYear) update(step.startYear);
  }));
  update(selectedYears.get(chart) ?? today);
  return update;
}

export function bindVisuals(root,chart,pair,onYear = () => {}) {
  bindArcs(root,chart);
  bindCycle(root,chart);
  if (pair) bindComparison(root,pair);
  return bindYears(root,chart,onYear);
}
