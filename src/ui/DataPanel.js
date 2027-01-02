// DataPanel.js —— 右侧堪舆数据侧栏（一面板五节，默认全展开可折叠）
// 把引擎层丢弃的场数据（浓度/速度/涡量）+ 纯函数风水算法（八宅/九星/采光）
// 可视化成实时读数，填 PRODUCT.md 标的"数值化解读"缺口。
// 浮层铁律：单一半透明面板 + 雾线分节，非 SaaS 卡片堆叠。
import { bazhaiPan, degToGua } from '../kanyu/core/fengshui/bazhai.js';
import { measure } from '../plan/rooms.js';
import { posToGong } from '../kanyu/core/fengshui/geju.js';
import { coverage, inside } from '../kanyu/editor/geometry.js';
import { installBazhaiPanel } from './BazhaiPanel.js';
import { yearCenterStar, flyStars, JIUXING_STARS } from '../fengshui/Jiuxing.js';
import { sunAltitude } from '../fengshui/Solar.js';

// CFD 数据色带（仅数据填充，禁当品牌色）：炁流谱（energy/light）+ 气动谱（speed），随模式对齐热力图
const QI_STOPS = ['#0a5a24', '#3fae2a', '#a5d400', '#ffe600', '#ff8c00', '#ff1e00'];
const AERO_STOPS = ['#0a1450', '#143cb4', '#1ea0dc', '#78dce6', '#ffdc50', '#ff321e'];
// 环形仪表随模式换含义（表盘小标），与主界面 MODE_SUB 同词
const RING_CAP = { energy: '平均炁浓度', speed: '平均流速', light: '光源输入' };
const WIND8NAME = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
const dirName = d => WIND8NAME[Math.round(d / 45) % 8];
const FONT = 'system-ui,"Microsoft YaHei",sans-serif';

// 按堪舆原始边界取格心，包含虚拟隔断并剔除内孔。模拟每帧再排除当前实墙格。
export function bazhaiRoomCells(rings, W, H, cell) {
  const cells = [];
  const x0 = (W + 1) / 2, y0 = (H + 1) / 2;
  const xs = rings[0].map(([x]) => x / cell + x0);
  const ys = rings[0].map(([,y]) => y / cell + y0);
  const startX = Math.max(1, Math.floor(Math.min(...xs)));
  const endX = Math.min(W, Math.ceil(Math.max(...xs)));
  const startY = Math.max(1, Math.floor(Math.min(...ys)));
  const endY = Math.min(H, Math.ceil(Math.max(...ys)));
  for (let j = startY; j <= endY; j++) {
    for (let i = startX; i <= endX; i++) {
      if (inside(rings, { x:(i - x0) * cell, y:(j - y0) * cell })) cells.push(i + (W + 2) * j);
    }
  }
  return cells;
}

export class DataPanel {
  constructor() {
    this.mode = 'energy';
    this.metricEMA = 0.0001;   // 环形自归一 EMA（照抄 HeatmapRenderer 包络写法，免魔数）
    this.lastFluid = null;
    this.lastSun = null;
    this.windDir = 180; this.windSpd = 0;
    this._buildDOM();
    this._setupCanvases();
    this._bindBazhai();
    this.setMode(this.mode);
  }

  _bindBazhai() {
    this.bazhai = { pan: null, rooms: [], selected: null, selectedRoom: null, layerVisible: false };
    const choose = (gong, index) => {
      this.bazhai = { ...this.bazhai, selected: gong, selectedRoom: index };
      if (index != null) this.onBazhaiSelect?.(null, this.bazhai.rooms[index]);
      else this.onBazhaiSelect?.(gong);
      if (gong || index != null) {
        const detail = this.bazhaiSection.querySelector('.bz-section');
        if (detail && matchMedia('(max-width: 960px)').matches) detail.scrollIntoView({ block: 'start' });
        else detail?.scrollIntoView({ block: 'nearest' });
      }
    };
    this.bazhaiPanel = installBazhaiPanel(this.bazhaiSection.querySelector('[data-k="bazhai"]'), {
      onToggle: () => this.onToggleBazhai?.(),
      onSelect: (gong) => choose(gong, null),
      onRoom: (index) => choose(null, index),
    });
  }

  _buildDOM() {
    const el = document.createElement('div');
    el.className = 'dp-panel';
    el.innerHTML = `
      <div class="dp-head">实时分析</div>
      <details class="dp-sec" open><summary id="metric-title">炁流概况</summary>
        <div class="dp-inst-row">
          <div class="dp-inst"><canvas class="dp-cv" data-k="ring" style="width:92px;height:104px"></canvas><div class="dp-inst-cap" data-k="ringCap">${RING_CAP[this.mode]}</div></div>
          <div class="dp-inst"><canvas class="dp-cv" data-k="rose" style="width:92px;height:104px"></canvas><div class="dp-inst-cap" data-k="windCap">风向</div></div>
        </div>
        <div class="dp-sub" data-k="ringSub">正在计算</div>
        <div class="metric-note"></div>
      </details>
      <details class="dp-sec sun-graph"><summary>日光输入曲线</summary>
        <canvas class="dp-cv" data-k="light" style="width:224px;height:84px"></canvas>
        <div class="dp-sub">太阳高度变化 · 不含室内遮挡</div>
      </details>
      <details class="dp-sec dp-bazhai" open><summary>八宅方位</summary>
        <div data-k="bazhai"></div>
        <div class="dp-sub" data-k="bazhaiNote">从堪舆载入房间后可查看面积占比</div>
      </details>
      <details class="dp-sec" open><summary>九宫飞星</summary>
        <div class="dp-grid" data-k="grid"></div>
        <div class="dp-sub" data-k="starSub"></div>
        <div class="dp-detail" data-k="detail">点宫格查看宜忌</div>
      </details>`;
    document.body.appendChild(el);
    this.el = el;
    this.cvs = {};
    el.querySelectorAll('canvas.dp-cv').forEach(c => { this.cvs[c.dataset.k] = c; });
    this.sub = {
      ringSub: el.querySelector('[data-k="ringSub"]'),
      starSub: el.querySelector('[data-k="starSub"]'),
      bazhaiNote: el.querySelector('[data-k="bazhaiNote"]'),
    };
    this.note=el.querySelector('.metric-note');
    this.ringCap = el.querySelector('[data-k="ringCap"]');
    this.windCap = el.querySelector('[data-k="windCap"]');
    this.gridEl = el.querySelector('[data-k="grid"]');
    this.detailEl = el.querySelector('[data-k="detail"]');
    this.bazhaiSection = el.querySelector('.dp-bazhai');
  }

  _setupCanvases() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this._dpr = dpr;
    this.ctx = {};
    for (const k in this.cvs) {
      const c = this.cvs[k];
      const cssW = parseInt(c.style.width) || 200;
      const cssH = parseInt(c.style.height) || 120;
      c.width = cssW * dpr;
      c.height = cssH * dpr;
      const ctx = c.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.ctx[k] = ctx;
      c._cssW = cssW;
      c._cssH = cssH;
    }
  }

  // ===== 模式切换：只切环形表盘含义与小标，其余节与模式无关全显 =====
  setMode(m) {
    this.mode = m;
    this.bazhaiPanel.updateMetrics(null);
    this.metricEMA=.0001;
    this.el.querySelector('#metric-title').textContent={energy:'炁流概况',speed:'风场概况',light:'采光概况'}[m];
    this.el.querySelector('.sun-graph').open=m==='light';
    this.note.textContent={
      energy:'统计整个模拟范围的非墙体区域，含室外。色带表示相对浓度。',
      speed:'仪表统计全域非墙体区域。热图综合流速与涡量，颜色不代表绝对风速。',
      light:'仪表显示日光与人工光源的输入强度，室内分布请看热图。'
    }[m];
    this.ringCap.textContent = RING_CAP[m];
    if (m === 'light') { if (this.lastSun) this.updateSun(this.lastSun); }
    else {
      this._drawRing(0,0,null);
      this.sub.ringSub.textContent='等待当前模式的数据';
    }
  }

  // ===== 流体环形：8036 格单遍扫描 → 自归一 EMA → score 0-100 + 档位 =====
  updateFluid({ dye, u, v, curl, solid, SW, W, H }) {
    this.lastFluid = { dye, u, v, curl, solid, SW, W, H };
    if (this.mode === 'light') return;   // light 环形由 updateSun 管（采光系数）
    let sum = 0, cnt = 0, maxSpd = 0, maxCurl = 0;
    const energy = this.mode === 'energy';
    for (let j = 1; j <= H; j++) {
      for (let i = 1; i <= W; i++) {
        const c = i + SW * j;
        if (solid && solid[c]) continue;   // 跳墙格
        cnt++;
        if (energy) {
          sum += Math.abs(dye[c] || 0);
        } else {
          const s = Math.hypot(u[c] || 0, v[c] || 0);
          sum += s;
          if (s > maxSpd) maxSpd = s;
          const cr = Math.abs((curl && curl[c]) || 0);
          if (cr > maxCurl) maxCurl = cr;
        }
      }
    }
    const metric = cnt ? sum / cnt : 0;
    this.metricEMA = Math.max(Math.min(metric, this.metricEMA * 1.3), this.metricEMA * 0.92);
    if (this.metricEMA < 0.0001) this.metricEMA = 0.0001;
    const ratio = metric / (this.metricEMA * 1.1);   // 相对活跃度（弧长+档位）；中心显 metric 绝对值，放源可见变化
    this._drawRing(metric, ratio, energy ? null : { maxSpd, maxCurl });
  }

  _drawRing(metric, ratio, extra) {
    const ctx = this.ctx.ring, c = this.cvs.ring, W = c._cssW, H = c._cssH;
    ctx.clearRect(0, 0, W, H);
    const cx = W / 2, cy = H * 0.44, R = Math.min(W, H) * 0.335;
    // track 雾线
    ctx.strokeStyle = '#c8ccd4'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    // 渐变弧（色带随模式对齐热力图：炁流谱/气动谱，弧长 = 相对活跃度 ratio）
    const r = Math.max(0, Math.min(1, ratio));
    if (r > 0.02) {
      const end = -Math.PI / 2 + r * Math.PI * 2;
      const stops = this.mode === 'speed' ? AERO_STOPS : QI_STOPS;
      const grad = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
      stops.forEach((col, i) => grad.addColorStop(i / (stops.length - 1), col));
      ctx.strokeStyle = grad; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(cx, cy, R, -Math.PI / 2, end); ctx.stroke();
      ctx.lineCap = 'butt';
    }
    // 空态：场未起（无源/无风）→ 邀请而非无意义的 0.00
    const idle = metric < 0.00001;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (idle) {
      ctx.fillStyle = '#999'; ctx.font = '600 13px ' + FONT;
      ctx.fillText('静', cx, cy - 6);
      ctx.fillStyle = '#999'; ctx.font = '11px ' + FONT;
      ctx.fillText(this.mode==='light'?'无光源':this.mode==='speed'?'无风':'未起炁', cx, cy + 11);
      this.sub.ringSub.textContent = this.mode==='speed'?'开启环境风或放置风口':'放置炁口或五行元素';
      return;
    }
    // 中心 metric 绝对值（赭金 12/600）——放源后数值明显变化
    ctx.fillStyle = '#996018'; ctx.font = '600 12px ' + FONT;
    ctx.fillText(metric<.01?metric.toFixed(4):metric.toFixed(2), cx, cy - 6);
    // 档位词（基于 ratio 相对活跃度）
    ctx.fillStyle = '#165b6b'; ctx.font = '600 11px ' + FONT;
    ctx.fillText(this.mode==='light'?'输入':'全域均值', cx, cy + 11);
    // 说明走 DOM
    let s = '';
    if (this.mode === 'energy') s='圆弧表示近期相对活跃度';
    else if (this.mode === 'speed') s = extra ? `峰值流速 ${extra.maxSpd.toFixed(1)} · 峰值涡量 ${extra.maxCurl.toFixed(1)}` : '平均风速';
    else s = '相对采光系数';
    this.sub.ringSub.textContent = s;
  }



  // ===== 风向玫瑰：8 径向轴 + 雾线双环 + 沧浪楔指针（楔长=风速，表盘才成仪器）=====
  updateWind({ dir, spd }) {
    this.windDir = dir; this.windSpd = spd;
    this._drawRose();
    this.windCap.textContent = `风向 · ${spd > 0 ? dirName(dir) + ' ' + spd.toFixed(1) + 'm/s' : '无风'}`;
  }

  _drawRose() {
    const ctx = this.ctx.rose, c = this.cvs.rose, W = c._cssW, H = c._cssH;
    ctx.clearRect(0, 0, W, H);
    const cx = W / 2, cy = H * 0.48, R = Math.min(W, H) * 0.34;
    // 8 径向轴（四正霁青、四隅雾线）
    for (let i = 0; i < 8; i++) {
      const rad = (i * 45) * Math.PI / 180;
      ctx.strokeStyle = (i % 2 === 0) ? '#2b6cb0' : '#c8ccd4';
      ctx.lineWidth = (i % 2 === 0) ? 1.2 : 0.8;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + R * Math.sin(rad), cy - R * Math.cos(rad));
      ctx.stroke();
    }
    // 双环
    ctx.strokeStyle = '#c8ccd4'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.5, 0, Math.PI * 2); ctx.stroke();
    // 四正方位标签
    ctx.fillStyle = '#2b6cb0'; ctx.font = '600 11px ' + FONT;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const lbls = ['北', '东', '南', '西'];
    for (let i = 0; i < 4; i++) {
      const rad = (i * 90) * Math.PI / 180;
      ctx.fillText(lbls[i], cx + (R + 9) * Math.sin(rad), cy - (R + 9) * Math.cos(rad));
    }
    // 风向楔指针（沧浪水色=流动语义）；楔尖半径随风速伸缩（0→中心点，15m/s→满环）
    const rad = this.windDir * Math.PI / 180;
    const rw = R * (0.3 + 0.6 * Math.min(this.windSpd / 15, 1));
    if (this.windSpd > 0.05) {
      ctx.fillStyle = 'rgba(74,168,255,.85)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + rw * Math.sin(rad - 0.13), cy - rw * Math.cos(rad - 0.13));
      ctx.lineTo(cx + rw * Math.sin(rad), cy - rw * Math.cos(rad));
      ctx.lineTo(cx + rw * Math.sin(rad + 0.13), cy - rw * Math.cos(rad + 0.13));
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#4aa8ff'; ctx.beginPath(); ctx.arc(cx, cy, 2.6, 0, Math.PI * 2); ctx.fill();
  }

  // 坐向决定星名，图上朝向决定房间落宫。两者都与流体模拟的实时读数独立。
  updateFengshui({ doorFacing, year }) {
    this.bazhai = { ...this.bazhai, pan: { ...bazhaiPan(degToGua(doorFacing)), doorGua: this.bazhai.doorGua } };
    this.bazhaiPanel.update(this.bazhai);
    this._drawGrid(year);
  }

  setBazhaiVisible(visible) {
    this.bazhai = { ...this.bazhai, layerVisible: visible };
    if (!visible) this.selectBazhai(null);
    else this.bazhaiPanel.update(this.bazhai);
  }

  setBazhaiSource(source, planOffset = 0) {
    this.bazhaiSource = source;
    this.bazhai = { ...this.bazhai, selected: null, selectedRoom: null };
    this.setBazhaiOffset(planOffset);
  }

  setBazhaiOffset(planOffset) {
    const { rooms, bazhaiRadius, bazhaiEntry } = this.bazhaiSource ?? {};
    const angle = planOffset * Math.PI / 180;
    const c = Math.cos(angle), s = Math.sin(angle);
    const nextRooms = [];
    let doorGua = null;
    if (bazhaiEntry && bazhaiRadius > 0) {
      const [x, y] = bazhaiEntry;
      if (Math.hypot(x,y) >= bazhaiRadius) doorGua = posToGong(x*c-y*s, x*s+y*c, bazhaiRadius);
    }
    // 旧存档只有房间标注点，无法从一个点推断各宫面积。
    if (Number.isFinite(bazhaiRadius) && bazhaiRadius > 0 && Array.isArray(rooms)) {
      for (const { name, rings } of rooms) {
        if (!Array.isArray(rings) || !rings.length) continue;
        const projected = rings.map((ring) => ring.map(([x, y]) => [x * c - y * s, x * s + y * c]));
        const parts = coverage(projected, bazhaiRadius);
        if (parts.length) nextRooms.push({ name, coverage: parts, rings });
      }
    }
    const pan = this.bazhai.pan && { ...this.bazhai.pan, doorGua };
    this.bazhai = { ...this.bazhai, rooms: nextRooms, pan, doorGua };
    this.sub.bazhaiNote.textContent = nextRooms.length
      ? '面积占比按导入时的房间边界计算'
      : rooms?.length ? '重新载入堪舆户型可查看面积占比' : '从堪舆载入房间后可查看面积占比';
    if (this.bazhai.pan) this.bazhaiPanel.update(this.bazhai);
    if (this.bazhai.selectedRoom != null) this.onBazhaiSelect?.(null, nextRooms[this.bazhai.selectedRoom]);
  }

  updateBazhaiReadings(frame, cell) {
    const {rooms, selected, selectedRoom} = this.bazhai;
    if (!this.bazhaiSection.open || !rooms.length || (!selected && selectedRoom == null)) return;
    const labels = { energy:'相对炁浓度', speed:'流速', light:'相对光强' };
    this.bazhaiPanel.updateMetrics(labels[this.mode] + ' · 房间均值', index => {
      const room = rooms[index];
      room.cells ??= bazhaiRoomCells(room.rings, frame.W, frame.H, cell);
      const value = measure(room.cells, this.mode, frame);
      return value ? value.mean.toFixed(this.mode === 'energy' ? 4 : 3) : '—';
    });
  }

  _revealBazhai() {
    if (typeof matchMedia !== 'undefined' && matchMedia('(max-width: 960px)').matches) {
      this.bazhaiSection.querySelector('.bz-section')?.scrollIntoView({ block:'start' });
    } else {
      this.bazhaiSection.scrollIntoView({ block: 'start' });
    }
  }

  // 来自场景的选择只同步面板，避免再触发图层事件。
  selectBazhai(gong) {
    this.bazhai = { ...this.bazhai, selected: gong, selectedRoom: null };
    this.bazhaiPanel.update(this.bazhai);
    if (gong) {
      this.bazhaiSection.open = true;
      this._revealBazhai();
    }
  }

  _drawGrid(year) {
    const center = yearCenterStar(year);
    this.sub.starSub.textContent = `${year} 年 · ${JIUXING_STARS[center].name}入中`;
    const stars = flyStars(center);
    const layout = [['西北', '北', '东北'], ['西', '中', '东'], ['西南', '南', '东南']];
    this.gridEl.innerHTML = layout.flat().map(dir => {
      const star = JIUXING_STARS[stars[dir]];
      const colCss = `rgb(${star.col[0]},${star.col[1]},${star.col[2]})`;
      const bg = `rgba(${star.col[0]},${star.col[1]},${star.col[2]},${star.ji >= 0 ? 0.20 : 0.36})`;
      const cn = dir === '中' ? '中宫' : dir;
      return `<button class="dp-cell" data-star="${stars[dir]}" data-dir="${dir}" style="border-left-color:${colCss};background:${bg}"><div class="dp-cn">${cn}</div><div class="dp-sn">${star.name}</div></button>`;
    }).join('');
    this.gridEl.querySelectorAll('.dp-cell').forEach(cell => {
      cell.onclick = () => {
        this.gridEl.querySelectorAll('.dp-cell').forEach(c => c.classList.remove('dp-cell-sel'));
        cell.classList.add('dp-cell-sel');
        this._showStarDetail(+cell.dataset.star, cell.dataset.dir);
      };
    });
    const cc = this.gridEl.querySelector('.dp-cell[data-dir="中"]');
    if (cc) { cc.classList.add('dp-cell-sel'); this._showStarDetail(center, '中'); }
  }

  _showStarDetail(n, dir) {
    const star = JIUXING_STARS[n];
    const jx = star.ji > 0 ? '吉' : star.ji < 0 ? '凶' : '平';
    const jxC = star.ji >= 0 ? '#2a8a3a' : '#c0392b';
    this.detailEl.innerHTML = `
      <div class="dp-dt-head"><b style="color:rgb(${star.col[0]},${star.col[1]},${star.col[2]})">${star.name}</b> · ${dir} · ${star.wuxing} · <b style="color:${jxC}">${jx}</b></div>
      <div class="dp-dt-row"><span class="dp-dt-k">宜</span><span class="dp-dt-v">${star.yi}</span></div>
      <div class="dp-dt-row"><span class="dp-dt-k">忌</span><span class="dp-dt-v">${star.avoid}</span></div>
      <div class="dp-dt-row"><span class="dp-dt-k">解</span><span class="dp-dt-v">${star.solve}</span></div>
      <div class="dp-dt-src">据 ${star.source}</div>
      <div class="dp-dt-src">组合克应另参《玄空秘旨》</div>`;
  }

  // ===== 采光折线（sunAltitude 纯函数钟形，三模式全显；light 模式额外驱动环形）=====
  updateSun({ hour, inten, lights = 0 }) {
    this.lastSun = { hour, inten, lights };
    this._drawLight(hour, inten);
    if (this.mode === 'light') {
      const metric = sunAltitude(hour) * inten + lights;   // 采光系数 = 日光(时辰×强度) + 人工光(光源亮度和)
      this._drawRing(metric, metric / 3, null);   // 弧长 = metric/3（上界 ~3）
      this.sub.ringSub.textContent = `相对输入 ${metric.toFixed(2)}${lights > 0 ? '（人工光 ' + lights.toFixed(2) + '）' : ''}`;
    }
  }

  _drawLight(hour, inten) {
    const ctx = this.ctx.light, c = this.cvs.light, W = c._cssW, H = c._cssH;
    ctx.clearRect(0, 0, W, H);
    const padL = 16, padR = 8, padT = 8, padB = 16;
    const x0 = padL, x1 = W - padR, y1 = H - padB, plotW = x1 - x0, plotH = y1 - padT;
    const vmax = inten || 1;
    const px = h => x0 + ((h - 6) / 12) * plotW;
    const py = h => y1 - (sunAltitude(h) * inten / vmax) * plotH;
    // 填充区
    ctx.beginPath(); ctx.moveTo(px(6), y1);
    for (let h = 6; h <= 18; h += 1) ctx.lineTo(px(h), py(h));
    ctx.lineTo(px(18), y1); ctx.closePath();
    ctx.fillStyle = 'rgba(74,140,217,.16)'; ctx.fill();
    // 折线（霁青亮）
    ctx.beginPath(); ctx.moveTo(px(6), py(6));
    for (let h = 6; h <= 18; h += 1) ctx.lineTo(px(h), py(h));
    ctx.strokeStyle = '#4a80d9'; ctx.lineWidth = 1.5; ctx.stroke();
    // 基线
    ctx.strokeStyle = '#e6e9ee'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x0, y1); ctx.lineTo(x1, y1); ctx.stroke();
    // x 刻度 6/12/18
    ctx.fillStyle = '#999'; ctx.font = '11px ' + FONT;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    [6, 12, 18].forEach(h => ctx.fillText(h, px(h), y1 + 2));
    // 当前 hour 高亮（赤金）
    if (hour >= 6 && hour <= 18) {
      ctx.fillStyle = '#d89000'; ctx.beginPath(); ctx.arc(px(hour), py(hour), 3, 0, Math.PI * 2); ctx.fill();
    }
  }

  // srcPanel 已收编进左侧操作台 details 节，不再与本面板抢位——无浮层联动需求
  show() { this.el.style.display = ''; }
  hide() { this.el.style.display = 'none'; }
}
