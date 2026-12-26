/**
 * main.js —— 命理页交互层（无框架，直接 DOM）
 * ============================================================
 * 形态（自研原创，与参考站形态无关）：
 *   投帖输入卡 → 四柱立轴（右→左）→ 五行环+强弱 → 大运长河 → 释义抽屉
 * 计算全部走 core/chart.js（本地，无任何网络请求）。
 */
import { landscape } from './landscape.js';
import { buildChart } from './core/chart.js';
import {
  GAN_WUXING, ZHI_WUXING, GAN_YINYANG, SHI_SHEN_DESC,
} from './core/data.js';
import { chartHash, parseHash } from './core/share.js';
import { CITY_LON } from './core/truesolar.js';
import { hePan } from './core/hepan.js';
import { sourceBlock } from './core/classics.js';
import { buildAiPrompt, buildHePanPrompt, AI_TOPICS, HE_TOPICS } from './core/aiprompt.js';
import { previewText, previewImage } from './export.js';
import { reading } from './core/reading.js';
import { openArchive, recordHistory } from './archive.js';
import { yearBounds } from './core/visuals.js';
import { relationPicker, cyclePanel, timeline, comparison, bindVisuals } from './visuals.js';

/* 神煞 id → 典籍条目（classics.js 键）；未收录者不显出处块 */
const SS_CLASSICS = {
  tianyi: 'tianyi', taohua: 'taohua', yima: 'yima', huagai: 'huagai', jiangxing: 'jiangxing',
  jiesha: 'jiesha', yangren: 'yangren', lushen: 'lushen',
};

const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');

/* ---------- 释义文案（自写，M2 扩充为典籍档） ---------- */
const XINGYUN_DESC = {
  '长生': '初生萌发之位，主生机、开端与新途。',
  '沐浴': '初长未定之位，主变动、反复，古称桃花之地。',
  '冠带': '渐成仪容之位，主进取、渐入佳境。',
  '临官': '临官近贵之位，主自立成家、禄到身边。',
  '帝旺': '盛极之位，主巅峰刚健，物极则惕。',
  '衰': '由盛转敛之位，主收束、守成。',
  '病': '失养之位，主辛劳、须调息。',
  '死': '气归沉静之位，主静守，非凶言之死。',
  '墓': '收藏入库之位，主积蓄、厚积薄发。',
  '绝': '气尽待生之位，主转折、绝处逢生。',
  '胎': '受气成胎之位，主孕育与希望。',
  '养': '待出之位，主培养、涵养待时。',
};
const STRENGTH_DESC = {
  'weak': '帮扶日主的五行不足四成，日主偏弱难以担财官，行印、比劫之运得扶。',
  'slightly_weak': '帮扶日主的五行略少于克泄者，宜印、比劫帮扶，忌再克泄。',
  'balanced': '帮扶与克泄两方相当，五行中和，取流通、调候为要。',
  'slightly_strong': '帮扶日主的五行略占上风，能担财官，宜食伤、财官泄其秀气。',
  'strong': '帮扶日主的五行超过六成，身强过旺，喜克、泄、耗平衡其势。',
};
const STRENGTH_FULL = {
  'title': '身强身弱怎么判',
  'body': `
    <p>「日主」＝出生日的天干，代表命主本人；其余干支都与它论生克关系。</p>
    <p>「同党」指<b>帮扶日主的两组十神</b>：</p>
    <p>· <b>比肩/劫财</b>——与日主同五行的干支，好比手上多几个自己；<br>
    · <b>正印/偏印</b>——生日主的五行，如母亲护身。</p>
    <p>其余十神（食伤、财、官杀）都在消耗或约束日主，属「异党」。</p>
    <p>同党分数 ÷ 五行总分（90）＝ 同党占比：<b>&gt;62% 身强</b>、46~54% 中和、<b>&lt;38% 身弱</b>，中间为偏强/偏弱。</p>
    <p>身强者能担财官、喜克泄耗；身弱者需印比帮扶。此为「扶抑」一路的看法，另有调候、病药等参法。</p>`,
};

/* ---------- 状态 ---------- */
const state = {
  chart: null,
  heResult: null,        // 合盘结果 { A, B, he }
  mode: 'pan',           // 'pan' 排盘 | 'he' 合盘
  viewPerson: 'A',       // 合盘模式下当前细看的单盘（A 甲 / B 乙）
  calendar: 'solar',
  advOpen: false,
  composeOpen: true,
  expert: false,
  demo: false, error: '',
};

/* ---------- 提示映射（喜用五行 → 方位/颜色/旺季） ---------- */
const WX_HINT = {
  '木': { fang: '东', se: '青绿', ji: '春', ye: '文教、出版、木业、园艺、纺织' },
  '火': { fang: '南', se: '赤红', ji: '夏', ye: '能源、传媒、演艺、餐饮、光电' },
  '土': { fang: '中央', se: '黄棕', ji: '四季之末', ye: '地产、农业、建筑、仓储、中介' },
  '金': { fang: '西', se: '白金银', ji: '秋', ye: '金融、五金、机械、司法、精密制造' },
  '水': { fang: '北', se: '黑蓝', ji: '冬', ye: '航运、外贸、信息、流动、咨询' },
};

/* ---------- 工具 ---------- */
const WX_CLASS = { '木': 'wx-mu', '火': 'wx-huo', '土': 'wx-tu', '金': 'wx-jin', '水': 'wx-shui' };
const wxCls = (gz) => WX_CLASS[GAN_WUXING[gz[0]]] || '';
const zhiCls = (z) => WX_CLASS[ZHI_WUXING[z]] || '';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SHICHEN = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];

/* ---------- 输入卡 ---------- */
function renderCompose() {
  const folded = state.chart && !state.composeOpen;
  return `
  <section class="compose" id="compose">
    ${state.error ? `<p role="alert" class="form-error">${esc(state.error)}</p>` : ''}
    ${folded ? `
    <button class="compose-folded" id="composeFold">
      <b>${state.demo ? '示例盘 · ' : state.heResult ? (state.viewPerson === 'A' ? '甲方 · ' : '乙方 · ') : ''}公历 ${curChart().info.rawText}</b>
      <span style="margin-left:auto">${state.heResult ? '重新合盘 ▾' : '修改生辰 ▾'}</span>
    </button>` : composeForm()}
  </section>`;
}

function composeForm() {
  const c = state.chart?.input || { year: 1990, month: 1, day: 1, hour: 12, minute: 0, gender: 1 };
  const b = state.heResult?.B.input || { year: 1992, month: 6, day: 15, hour: 10, minute: 0, gender: 0 };
  const pad = n => String(n).padStart(2,'0');
  const person = (p, cc) => `
      <div class="fld"><label>${p} · 年</label><input type="number" id="in${p}Year" value="${cc.year}" min="1900" max="2100"></div>
      <div class="fld"><label>月</label><input type="number" id="in${p}Month" value="${Math.abs(cc.month)}" min="1" max="12" step="1"></div>
      <div class="fld"><label>日</label><input type="number" id="in${p}Day" value="${cc.day}" min="1" max="31"></div>
      <label class="leap-field" ${state.calendar === 'solar' ? 'hidden' : ''}><input type="checkbox" id="in${p}Leap" ${cc.month<0?'checked':''}> 闰月</label>
      <div class="fld"><label for="in${p}Time">出生时间</label>
        <input type="time" id="in${p}Time" value="${pad(cc.hour)}:${pad(cc.minute)}" required>
      </div>
      <div class="fld"><label for="in${p}Hour">时辰速填（估算）</label>
        <select id="in${p}Hour">
          <option value="">按钟表时间</option>
          <option value="23">晚子 23点</option><option value="0">早子 00点</option>
          ${SHICHEN.slice(1).map((name,i)=>`<option value="${2*i+2}">${name}时 ${pad(2*i+1)}~${pad(2*i+3)}点</option>`).join('')}
        </select>
      </div>
      <div class="fld"><label>性别</label>
        <div class="seg" id="seg${p}Gender">
          <button data-g="1" class="${cc.gender === 1 ? 'on' : ''}" title="男命（乾造）">男</button>
          <button data-g="0" class="${cc.gender === 0 ? 'on' : ''}" title="女命（坤造）">女</button>
        </div>
      </div>`;
  return `
    <div class="compose-row settings"><h2>生辰信息</h2>
      <div class="fld">
        <div class="seg" id="segMode">
          <button data-m="pan" class="${state.mode === 'pan' ? 'on' : ''}">单人排盘</button>
          <button data-m="he" class="${state.mode === 'he' ? 'on' : ''}">双人合盘</button>
        </div>
      </div>
      <div class="fld">
        <div class="seg" id="segCal">
          <button data-cal="solar" class="${state.calendar === 'solar' ? 'on' : ''}">公历</button>
          <button data-cal="lunar" class="${state.calendar === 'lunar' ? 'on' : ''}">农历</button>
        </div>
      </div>
    </div>
    <div class="compose-row birth-row">${person('甲', c)}</div>
    <div class="only-pair" ${state.mode==='he'?'':'hidden'}><div class="compose-row birth-row">${person('乙', b)}</div></div>
    <button class="adv-toggle" id="advToggle" aria-expanded="${state.advOpen}">换日与真太阳时</button>
    <div class="adv ${state.advOpen ? 'open' : ''}" id="advBox">
      <div class="fld"><label>换日派别</label>
        <div class="seg" id="segSect">
          <button data-s="2" class="${(c.sect ?? 2) === 2 ? 'on' : ''}">00:00 换日</button>
          <button data-s="1" class="${+c.sect === 1 ? 'on' : ''}">23:00 换日</button>
        </div>
      </div>
      ${[c,b].map((v,i) => {
        const k = i ? 'B':'A';
        const who = i ? '乙方':'甲方';
        return `<div class="${i?'only-pair':''}" ${i && state.mode!=='he'?'hidden':''}>
          <div class="compose-row">
            <div class="fld"><label for="inCity${k}">${who}城市（真太阳时）</label>
              <select id="inCity${k}"><option value="">不选城市</option>
                ${Object.keys(CITY_LON).map(city=>`<option ${v.city===city?'selected':''}>${city}</option>`).join('')}
              </select>
            </div>
            <div class="fld"><label for="inTst${k}">或手动偏移（分）</label>
              <input type="number" id="inTst${k}" step="any" min="-1440" max="1440" value="${v.city?0:v.tstOffsetMin||0}" ${v.city?'disabled':''}>
            </div>
          </div>
        </div>`;
      }).join('')}
    </div>
    <p id="inputError" class="form-error" role="alert"></p>
    <div class="go-row">
      <button class="btn-go" id="btnGo">${state.mode === 'pan' ? '开始排盘' : '开始合盘'}</button>
      ${state.chart ? '<button class="cancel" id="cancelEdit">收起</button>' : ''}
      <span class="privacy">本机排盘 · 地址含生辰</span>
    </div>`;
}

/* ---------- 干支关系汇总（点徽章看讲法） ---------- */
const REL_DESC = {
  '干合': '天干五合，两干相合化出化神。合者亲也——此二柱所主之事互相牵系，逢岁运引动则应。日主参与者为「合身」，情缘牵绊尤深。「合而化」严格说须月令辅成，此处按通行直标化神。',
  '六合': '地支六合，两支暗合化出化神，主此二柱宫位和睦相济、事有牵连。',
  '三合': '三支会局，化神成党，其力专一而强——整局之力最大。',
  '半合': '三合局得其半（含旺支），化神之气已聚，力量弱于整局，逢第三支会齐则成整局。',
  '六冲': '两支对冲，主动荡、变迁、聚散；逢六合或三合可解冲。',
  '相刑': '相刑主纠缠刑伤：无恩之刑主恩中生怨、恃势之刑主倚势相害、无礼之刑主尊卑失序——刑非必凶，多应人事纠葛。',
  '相害': '六害之地，暗中损耗、彼此妨碍，宜坦诚相待。',
  '自刑': '同支自见为自刑——自寻烦恼、内耗拉扯，宜疏解不自苦。',
};
/* ---------- 四柱立轴 ---------- */
function renderPillars(chart) {
  return `${chart.relations.length ? '<svg class="links" aria-hidden="true" viewBox="0 0 400 34" preserveAspectRatio="none"></svg>' : ''}<div class="pillars">${chart.pillars.map((p, pi) => `
    <div class="pillar ${pi===2?'day-pillar':''}" data-pillar="${p.name}">
      ${p.kongDay ? '<span class="p-kong day" data-kong="day">空</span>' : p.kongYear ? '<span class="p-kong" data-kong="year">空</span>' : ''}
      <div class="p-name">${p.name}</div>
      <div class="p-shishen ${p.shiShen === '日主' ? 'dayg' : ''}" data-ss="${p.shiShen}">${p.shiShen}</div>
      <div class="p-gan ${wxCls(p.gz)}" data-gan="${p.gan}" data-pi="${pi}">${p.gan}</div>
      <div class="p-zhi ${zhiCls(p.zhi)}" data-zhi="${p.zhi}" data-pi="${pi}">${p.zhi}</div>
      <div class="p-hide"><small class="p-hide-cap">藏干</small>${p.hideGans.map((h) => `<div><b data-hide="${h.gan}">${h.gan}<small>${h.shiShen}</small></b></div>`).join('')}</div>
      <div class="p-xing">星运 <em data-xy="${p.xingYun}">${p.xingYun}</em></div>
      <div class="p-shensha">${p.shensha.map((s, si) => `<span class="ss-badge ss-${s.luck}" data-pi="${pi}" data-si="${si}">${s.name}</span>`).join('')}</div>
      <div class="p-nayin ${p.naYin.length <= 3 ? 'short' : ''}" data-ny="${p.naYin}">${p.naYin}</div>
    </div>`).join('')}</div>`;
}

/* ---------- 细盘（格局 / 用神 / 通根） ---------- */
function renderDetail(chart) {
  const ys = chart.yongshen, gj = chart.geju;
  return `
  <section class="detail-sec">
    <div class="detail-head"><h2>细盘</h2><span class="detail-sub">格局 · 用神 · 通根（点条目看讲法）</span></div>
    <div class="detail-grid">
      <div class="d-card" data-detail="geju">
        <div class="d-cap">格局</div>
        <div class="d-main">${esc(gj.main)}</div>
        <div class="d-note">${esc(gj.via)}</div>
        ${gj.special.length ? `<div class="d-note zhu">${gj.special.map(esc).join('<br>')}</div>` : ''}
      </div>
      <div class="d-card" data-detail="fuyi">
        <div class="d-cap">用神 · 扶抑</div>
        <div class="d-main">${esc(ys.fuyi.yong.join('、'))}</div>
        <div class="d-note">${esc(ys.fuyi.text)}</div>
      </div>
      ${ys.bingyao ? `
      <div class="d-card" data-detail="bingyao">
        <div class="d-cap">用神 · 病药</div>
        <div class="d-main">病 ${esc(ys.bingyao.bing)} · 药 ${esc(ys.bingyao.yao)}</div>
        <div class="d-note">${esc(ys.bingyao.text)}</div>
      </div>` : ''}
      ${ys.tiaohou ? `
      <div class="d-card" data-detail="tiaohou">
        <div class="d-cap">用神 · 调候</div>
        <div class="d-main">${esc(ys.tiaohou.yong.join('、'))}</div>
        <div class="d-note">${esc(ys.tiaohou.text)}</div>
      </div>` : ''}
      <div class="d-card" data-detail="tonggen">
        <div class="d-cap">通根</div>
        <div class="d-main">${esc(ys.tonggen.label)} <small>${ys.tonggen.total}分</small></div>
        <div class="d-note">${esc(ys.tonggen.text)}</div>
      </div>
    </div>
  </section>`;
}

/* ---------- 五行环（SVG 五段弧） ---------- */
function renderWxRing(chart) {
  const R = 52, C = 2 * Math.PI * R, cx = 66, cy = 66;
  const total = chart.wuxing.total || 90;
  const order = Object.keys(WX_CLASS);
  let acc = 0;
  const segs = order.map((w) => {
    const frac = chart.wuxing.scores[w] / total;
    if (frac <= 0) return '';
    const dash = (frac * C - Math.min(3, frac * C / 2)).toFixed(1);
    const off = (-acc * C + C / 4).toFixed(1); // 起点转正上方
    acc += frac;
    const wk = WX_CLASS[w];
    return `<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="var(--${wk})" stroke-width="13"
      stroke-dasharray="${dash} ${C - dash}" stroke-dashoffset="${off}" data-wx="${w}"/>`;
  }).join('');
  return `
  <section class="strength-sec">
    <div class="section-title"><h2>五行分布</h2><button class="cycle-toggle" aria-expanded="false">五行生克图</button></div>
    ${cyclePanel()}
    <div class="distribution">
    <div class="wxring"><svg width="132" height="132" viewBox="0 0 132 132" role="img" aria-label="五行分数环">
      ${segs}
      <text x="${cx}" y="${cy - 6}" text-anchor="middle" font-size="13" fill="var(--ink-faint)">日主</text>
      <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="22" font-weight="700" fill="var(--ink)" font-family="KaiTi,STKaiti,serif">${chart.dayGan}</text>
    </svg></div>
    <div class="score-bars">${order.map(w => {
      const score = chart.wuxing.scores[w];
      return `<button data-wx="${w}" style="--element:var(--${WX_CLASS[w]})">
        <b>${w}</b><span><i style="width:${score/total*100}%"></i></span><em>${score} 分</em>
      </button>`;
    }).join('')}<small>加权计分 · 共 ${total} 分</small></div></div>
    <div class="reading">
      <button data-st="${chart.strength.code}">日主 ${chart.dayGan}${chart.dayWuxing} · ${chart.strength.label}<span>查看依据 ↗</span></button>
      <p class="plain-only">按本页算法，${chart.dayWuxing}和${chart.strength.yinWuxing}是支持日主的两类五行，共占 ${chart.strength.pct}%。这里的强弱描述五行分布，与体质无关。</p>
      <p class="expert-only">${STRENGTH_DESC[chart.strength.code]} 同党 ${chart.strength.sameSide} 分，占 ${chart.strength.pct}%。</p>
    </div>
  </section>`;
}

/* ---------- 大运长河 ---------- */
function renderDayun(chart) {
  const nowYear = new Date().getFullYear();
  const {min,max} = yearBounds(chart);
  // 顺逆由「年干阴阳 × 性别」定：阳年男/阴年女顺行，阴年男/阳年女逆行
  const yearYang = GAN_YINYANG[chart.pillars[0].gan] === '阳';
  const male = chart.input.gender === 1;
  const direction = (yearYang && male) || (!yearYang && !male) ? '顺行' : '逆行';
  const steps = chart.dayun.list.map((d, i) => {
    const cur = d.ganZhi && nowYear >= d.startYear && nowYear <= d.endYear;
    return `
    <div class="dy-step ${cur ? 'cur' : ''}" data-dy="${i}" ${d.endYear<d.startYear?'hidden':''}>
      ${cur ? '<span class="dy-flag">现在</span>' : ''}
      <div class="dy-age">${i === 0 ? '起运前' : d.startAge + '岁'}${i === 0 ? '' : '～' + d.endAge}</div>
      <div class="dy-gz ${d.ganZhi ? wxCls(d.ganZhi) : ''}">${d.ganZhi ? d.ganZhi.split('').join('<br>') : '—'}</div>
      <div class="dy-ss">${d.shiShen || ''}</div>
      <div class="dy-year">${d.ganZhi ? d.startYear + '起' : ''}</div>
    </div>`;
  }).join('');
  return `
  <section class="dayun-sec" id="years">
    <div class="dayun-head">
      <h2>大运流年</h2>
      <span class="dy-start">${chart.dayun.startYear} 年 ${chart.dayun.startMonth} 月起运 · ${male ? '男命' : '女命'}${direction}（${yearYang ? '阳' : '阴'}年生）</span>
      <div class="dy-lookup" id="dyLookup">
        <label for="inLnYear">查流年</label>
        <input type="number" id="inLnYear" value="${Math.max(nowYear,min)}" min="${min}" max="${max}">
        <button id="btnLn">详查</button>
      </div>
    </div>
    <div class="dayun-river">${steps}</div>
    ${timeline(chart)}
  </section>`;
}

/* ---------- 合盘结果 ---------- */
function renderHePan(hr) {
  const row = (label, chart) => `
    <div class="he-person">
      <div class="he-tag">${label} · ${chart.input.gender === 1 ? '男' : '女'}</div>
      <div class="he-gzs">${chart.pillars.map((p, index) => `<span data-side="${chart===hr.A?'A':'B'}" data-index="${index}" class="he-gz ${wxCls(p.gz)}" data-gz="${p.gz}">${p.gz}</span>`).join('')}</div>
      <div class="he-sub">${chart.info.solarText.slice(0, 10)} · 日主${chart.dayGan}${chart.dayWuxing} · ${chart.strength.label}</div>
    </div>`;
  return `
  <section class="hepan-sec">
    <div class="detail-head">
      <h2>合盘</h2><span class="detail-sub">双人对照 · 参考分 ${hr.he.score}</span>
    </div>
    <div class="he-pair">
      ${row('甲方', hr.A)}
      <div class="he-vs">⇄</div>
      ${row('乙方', hr.B)}
    </div>
    ${comparison(hr)}
    <div class="he-summary">${esc(hr.he.summary)}</div>
    <div class="he-items">${hr.he.items.map((it, i) => `
      <div class="he-item he-${it.luck}" data-he="${i}">
        <span class="he-cap">${esc(it.cap)}</span>
        <span class="he-main">${esc(it.main)}</span>
        <span class="he-note">${esc(it.note)}</span>
      </div>`).join('')}</div>
  </section>`;
}

/* ---------- 十神盘点（知识库式提示：命盘中有哪些十神、几处、在哪、缺哪些） ---------- */
const SS_KNOWLEDGE = {
  '比肩': { kin: '兄弟、朋友、同辈', img: '主自立、合伙、劳而有获；过旺则固执争财' },
  '劫财': { kin: '竞争者、手足', img: '主豪爽行动力；亦主破耗竞争，守财为要' },
  '食神': { kin: '口福、才华、晚辈（女命为子女）', img: '主温和厚道、艺术饮食之才，福气之源' },
  '伤官': { kin: '技艺、才华之外显', img: '主聪明锋芒、创意出众；傲气伤官，须配印驾驭' },
  '偏财': { kin: '父亲、意外之财', img: '主慷慨机变、善抓机遇；众人之财，忌比劫争夺' },
  '正财': { kin: '妻（男命）、正当收入', img: '主勤俭务实、财自有方；身弱则财多身累' },
  '七杀': { kin: '小人、强权、压力', img: '主魄力果决、乱世成名；有制为权，无制为祸' },
  '正官': { kin: '丈夫（女命）、上司、名誉', img: '主自律名分、贵气官途；官多反为束缚' },
  '偏印': { kin: '继母、偏门师承', img: '主悟性玄学、专技在身；孤僻多疑，喜财制之' },
  '正印': { kin: '母亲、学业、庇荫', img: '主仁慈书香、得长辈提携；过旺则安逸依赖' },
};

function renderSsTally(chart) {
  const on = chart.ssTally.filter((t) => t.count > 0);
  const off = chart.ssTally.filter((t) => t.count === 0);
  return `
  <section class="detail-sec sstally-sec">
    <div class="detail-head"><h2>十神</h2><span class="detail-sub">本盘实有（点看含义与落点）· 干＝天干明见，支＝地支暗藏</span></div>
    <div class="ss-tally">
      ${on.map((t) => `
      <button class="sst-badge" data-ssname="${t.name}">
        ${t.name}<i>${t.count}</i>
        <small>干${t.tou.length} 支${t.cang.length}</small>
      </button>`).join('')}
    </div>
    ${off.length ? `<div class="sst-off">未现：${off.map((t) => t.name).join('、')}——古法谓其所主六亲缘分偏淡，参看即可</div>` : ''}
  </section>`;
}

/* ---------- 提示（喜用五行 → 方位颜色行业；从势盘改推旺势） ---------- */
function renderTishi(chart) {
  const ys = chart.yongshen;
  const yong = ys.tishiYong || ys.fuyi.yong.slice(0, 2);
  const cong = ys.congGe;
  return `
  <section class="detail-sec tishi-sec">
    <div class="detail-head"><h2>提示</h2><span class="detail-sub">${cong ? '从势之局，喜顺旺势（点卡看讲法）' : '喜用五行的生活参照（点卡看讲法）'}</span></div>
    <div class="detail-grid">
      ${yong.map((w, i) => {
    const h = WX_HINT[w];
    return `
      <div class="d-card" data-tishi="${w}">
        <div class="d-cap">${cong ? (i === 0 ? '从势顺旺' : '次旺') : (i === 0 ? '首选喜用' : '次选')} · ${w}</div>
        <div class="d-main">${h.fang}方 · ${h.se}</div>
        <div class="d-note">利${h.ji}；行业缘：${h.ye}。</div>
      </div>`;
  }).join('')}
    </div>
  </section>`;
}

/* ---------- 问 AI（文本/图片/链接三出口，AI 只解读不排盘） ---------- */
function renderAiAsk() {
  if (!state.chart) return '';
  const he = !!state.heResult;
  const topics = he ? HE_TOPICS : AI_TOPICS;
  return `
  <section class="detail-sec ai-sec" id="share">
    <div class="detail-head"><h2>解读与分享</h2><span class="detail-sub">沿用时间轴所选年份</span></div>
    <div class="ai-card">
      <details class="local-reading"><summary>本地规则解读 · <span id="readingYear"></span> 年</summary><div id="readingBody"></div></details>
      <div class="ai-tip">选择关注方向，生成可粘贴到 AI 对话的提问。不选则全面解读。</div>
      <div class="ai-chips">${topics.map(t=>`<button class="ai-chip" data-topic="${t}">${t}</button>`).join('')}</div>
      <textarea class="ai-q" id="aiQuestion" aria-label="补充问题" placeholder="还想特别问什么？仅加入提问文本" maxlength="500" rows="2"></textarea>
      <div class="share-options">
        <label><input type="checkbox" id="deepPrompt" checked> 深入解读</label>
        <label><input type="checkbox" id="privateMode" checked> 文本与图片隐藏出生日期和具体时间</label>
      </div>
      <div class="ai-btns">
        <button class="btn-go" id="btnAi">预览 AI 提问</button>
        <button class="btn-go ghost" id="btnAiImg">高清分享卡</button>
        <button class="btn-go ghost" id="btnAiLink">分享完整链接</button>
      </div>
      <p class="privacy">本页不会自动发送资料。四柱仍可能透露生辰，自填问题原样保留。完整链接含生辰与所选城市。</p>
    </div>
  </section>`;
}

function aiToast(msg) {
  let t = document.getElementById('aiToast');
  if (!t) { t = document.createElement('div'); t.id = 'aiToast'; document.body.appendChild(t); }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._tm);
  t._tm = setTimeout(() => t.classList.remove('show'), 2400);
}

/* ---------- URL 分享：生辰编进 hash，开链即见此盘 ---------- */
function currentHash() {
  return chartHash(state.chart.input, state.heResult?.B.input);
}

function writeHash() {
  history.replaceState(null, '', location.pathname + location.search + currentHash());
}

function restoreArchive(hash) {
  const p = parseHash(hash);
  setResults(buildChart(p.A), p.B ? buildChart(p.B) : null);
  writeHash();
  render();
  window.scrollTo(0,0);
}

function refreshReading() {
  const year = $('#yearSlider')?.valueAsNumber;
  if (!year) return;
  $('#readingYear').textContent = year;
  const body = $('#readingBody');
  if (!body.parentElement.open) return;
  body.innerHTML = reading(state.chart,state.heResult,year).map(([label,text])=>
    `<h3>${esc(label)}</h3><p>${esc(text)}</p>`).join('')+
    '<p class="subtle">此处根据排盘规则在本机生成，仅作传统文化参考。</p>';
}

function liuNianBody(d, chart) {
  const dyTxt = d.dy
    ? `此年行 <b>${d.dy.ganZhi}</b> 大运（天干${d.dy.shiShen}，${d.dy.startYear}–${d.dy.endYear}）`
    : d.year < chart.dayun.list[1].startYear ? '此年尚未起运' : '此年已超出所排大运范围';
  const acts = d.acts.length
    ? d.acts.map((a) => `<b>${a.text}</b>（落${a.pillar}，${a.luck}）——${a.note}。`).join('<br>')
    : '流年与四柱无明显冲合刑害，平稳之象。';
  const dyActs = d.dyActs.length
    ? d.dyActs.map((a) => `<b>${a.text}</b>（${a.luck}）`).join('、')
    : d.dy ? '与大运无明显冲合' : '此年没有可对照的大运';
  // 喜忌合参：流年干五行对照用神
  const wxOf = GAN_WUXING[d.gz[0]];
  const xi = chart.yongshen.congGe ? (chart.yongshen.tishiYong || []) : chart.yongshen.fuyi.yong;
  const ji = chart.yongshen.fuyi.ji || [];
  const xiNote = xi.includes(wxOf)
    ? `流年干属<b>${wxOf}</b>，为<b>喜用</b>之神，顺境之年，谋事可进`
    : ji.includes(wxOf) ? `流年干属<b>${wxOf}</b>，为<b>忌神</b>，逆境须守，投资扩张宜慎`
    : `流年干属<b>${wxOf}</b>，五行中性，吉凶再看支上冲合`;
  return `
    <p>${dyTxt}。流年天干<b>${d.gz[0]}</b>对日主为<b>${d.ss}</b>（${SHI_SHEN_DESC[d.ss] || ''}），地支<b>${d.gz[1]}</b>（藏干本气）对日主为<b>${d.zhiSS}</b>。</p>
    <p><b>喜忌</b>：${xiNote}。</p>
    <p><b>与四柱作用</b>：<br>${acts}</p>
    <p><b>与大运作用</b>：${dyActs}。</p>
    ${d.notes.length ? `<p><b>断语提示</b>：<br>${d.notes.map(esc).join('<br>')}</p>` : ''}
    <p style="color:var(--ink-faint)">断语只标「象」，吉凶以喜忌为准；岁运引动之应期，古法参《三命通会·论流年》。</p>`;
}

/* ---------- 释义抽屉 ---------- */
let drawerCtx = null;
let returnFocus;
function closeDrawer(restore = true) {
  const drawer = $('#drawer');
  drawer.classList.remove('open');
  drawer.inert = true;
  if (restore && returnFocus?.isConnected) returnFocus.focus({preventScroll:true});
  returnFocus = null;
}
function openDrawer(title, tag, bodyHtml) {
  const drawer = $('#drawer');
  if (!drawer.contains(document.activeElement)) returnFocus = document.activeElement;
  drawer.inert = false;
  drawerCtx = { title, tag, bodyHtml };
  renderDrawer();
  $('#drawer').scrollTop = 0;
  drawer.classList.add('open');
  $('.d-close',drawer).focus({preventScroll:true});
}
function renderDrawer() {
  const d = $('#drawer');
  if (!d || !drawerCtx) return;
  $('.drawer-in', d).innerHTML = `
    <button class="d-close" aria-label="关闭">✕</button>
    <h3 id="drawerTitle">${esc(drawerCtx.title)}<span class="tag">${esc(drawerCtx.tag || '')}</span></h3>
    <div class="d-body">${drawerCtx.bodyHtml}</div>`;
}
function drawerHtmlFor(target) {
  const chart = target.dataset.side ? state.heResult[target.dataset.side] : curChart();
  const gz = target.dataset.gz, ss = target.dataset.ss, xy = target.dataset.xy, ny = target.dataset.ny, wx = target.dataset.wx, hide = target.dataset.hide;
  const st = target.dataset.st, kong = target.dataset.kong;
  const dyIdx = target.dataset.dy;
  // 神煞徽标
  const pi = target.dataset.pi, si = target.dataset.si;
  if (si !== undefined && pi !== undefined) {
    const s = chart.pillars[pi]?.shensha?.[si];
    if (s) return [s.name, `${['年', '月', '日', '时'][pi]}柱 · ${s.luck === '吉' ? '吉星' : s.luck === '凶' ? '凶煞' : '中性'} · ${s.src}`,
      `<b>${s.name}</b>（${s.luck}）：${s.desc}<br><br>本盘落点：${esc(s.note)}。${sourceBlock(SS_CLASSICS[s.id])}`];
  }
  // 天干粒度
  const ganC = target.dataset.gan;
  if (ganC && GAN_WUXING[ganC]) {
    const p = chart.pillars[+target.dataset.pi || 0];
    const ss = p.shiShen === '日主' ? '日主本人' : `对日主为<b>${p.shiShen}</b>`;
    return [`${ganC} · 天干`, `${GAN_WUXING[ganC]} · ${chart.pillars[+target.dataset.pi || 0].name}`,
      `<b>${ganC}</b>属${GAN_WUXING[ganC]}，居${p.name}天干，${ss}。${p.shiShen !== '日主' && SHI_SHEN_DESC[p.shiShen] ? SHI_SHEN_DESC[p.shiShen] + '。' : '「日主」即命主自身，其余干支都与它论生克。'}`];
  }
  // 地支粒度
  const zhiC = target.dataset.zhi;
  if (zhiC && ZHI_WUXING[zhiC]) {
    const p = chart.pillars[+target.dataset.pi || 0];
    return [`${zhiC} · 地支`, `${ZHI_WUXING[zhiC]} · ${p.name}`,
      `<b>${zhiC}</b>属${ZHI_WUXING[zhiC]}，居${p.name}地支。所藏天干：${p.hideGans.map((h) => `<b>${h.gan}</b>(${h.shiShen})`).join('、')}——地支是「屋子」，藏干是屋里住的人，透出到天干者才直接管事。日主在此支为<b>${p.xingYun}</b>。`];
  }
  // 细盘条目
  const dt = target.dataset.detail;
  // 合盘条目：展开完整讲法
  const heI = target.dataset.he;
  if (heI !== undefined && state.heResult) {
    const it = state.heResult.he.items[heI];
    if (it) return [it.cap + ' · 讲法', it.main,
      `${esc(it.note)}<br><br>合盘看「宫」重于看「星」：日支为婚姻宫、年支为根基宫，两宫相合相冲最切；日主生克只论相处姿态。<b>参考分只是条目计数</b>，不作吉凶定论。${sourceBlock('hepan')}`];
  }
  // 提示卡：喜用五行讲法
  const ts = target.dataset.tishi;
  if (ts && WX_HINT[ts]) {
    const h = WX_HINT[ts];
    const cong = chart.yongshen.congGe;
    return [`${ts} · ${cong ? '从势顺旺' : '喜用'}讲法`, '生活参照',
      `${cong ? '本盘日主同党不足四分之三成，属<b>从势之局</b>——不以扶弱为用，顺其旺势者吉，故取旺势五行「' + ts + '」作参照。' : '本盘喜用五行取「' + ts + '」，古法以方位、颜色、时令作参照：'}利<b>${h.fang}方</b>（居所、发展方位可参照）、喜<b>${h.se}</b>系、<b>${h.ji}</b>当令；行业缘起${h.ye}。<br><br>此为「取象比类」的传统参照法，当作文化参考即可，现实决策不必拘泥。`];
  }
  if (dt === 'geju') return ['格局 · 讲法', chart.geju.main,
    `定格以<b>月令</b>为准：月支藏干透出到年/月/时干者，按其十神定名（如正官格、七杀格）；本气优先。比劫当月则另论：比肩临官为<b>建禄格</b>，阳日主劫财为<b>阳刃格</b>（五阴干无阳刃），其余为月劫格。<br><br>本盘：${esc(chart.geju.via)}。${chart.geju.special.length ? chart.geju.special.map(esc).join('<br>') : ''}${sourceBlock('geju')}`];
  if (dt === 'fuyi') return ['用神 · 扶抑法', '看强弱',
    `扶抑是「缺什么补什么、多什么泄什么」：身弱（帮扶日主的五行不足）用印、比劫帮扶；身强用食伤泄秀、财耗、官杀制约；中和取流通。<br><br>本盘：${esc(chart.yongshen.fuyi.text)}${sourceBlock('fuyi')}`];
  if (dt === 'bingyao') return ['用神 · 病药法', '《神峰通考》',
    `张神峰之法：命局最碍用神者即「病」，能去病者即「药」。药到之年，应吉最速。<br><br>本盘：${esc(chart.yongshen.bingyao?.text || '')}${sourceBlock('bingyao')}`];
  if (dt === 'tiaohou') return ['用神 · 调候法', '《穷通宝鉴》',
    `调候看「寒暖燥湿」：冬生宜火暖、夏生宜水润，如种庄稼先看天时。命局五行再平衡，过寒过热也难发力，故调候优先于扶抑参看。<br><br>本盘：${esc(chart.yongshen.tiaohou?.text || '')}${sourceBlock('tiaohou')}`];
  if (dt === 'tonggen') return ['通根 · 讲法', '得地评分',
    `天干如树梢、地支如树根：日主在四支中有同五行藏干（尤其临官、帝旺之支）即「有根」，有根才经得起克泄。<br><br>评分＝得令(50) + 得地(30) + 得势(20)。<br><br>本盘：${esc(chart.yongshen.tonggen.text)}（得令得地得势为通行教学口径）`];
  if (kong) {
    const p = target.closest('.pillar');
    const pn = p ? p.dataset.pillar : '';
    return ['空亡', pn + (kong === 'day' ? ' · 逢日空' : ' · 逢年空'),
      `「空亡」＝旬空：以${kong === 'day' ? '日' : '年'}柱干支所在旬推算，一旬十天、地支十二，必有两支轮空。此柱地支正逢轮空之支，古法谓其气「虚而不实」——吉凶入此减半，待逢「填实」「冲空」之岁而动。<b>非凶煞</b>，多主牵延、心性疏淡之感。${sourceBlock('kongwang')}`];
  }
  if (st && STRENGTH_DESC[st]) {
    const sameSide = chart.wuxing.scores[chart.strength.dayWuxing] + chart.wuxing.scores[chart.strength.yinWuxing];
    return [chart.strength.label + ' · 判法', '扶抑',
      `${STRENGTH_FULL.body}<p>本盘：比劫（${chart.strength.dayWuxing}）${chart.wuxing.scores[chart.strength.dayWuxing]}分 + 印（${chart.strength.yinWuxing}）${chart.wuxing.scores[chart.strength.yinWuxing]}分 = ${sameSide}分，占 90 分的 <b>${chart.strength.pct}%</b> → <b>${chart.strength.label}</b>。</p>${sourceBlock('fuyi')}`];
  }
  if (gz) {
    const p = chart.pillars[target.dataset.index];
    if (p && p.name) {
      return [`${gz} · ${p.name}`, GAN_WUXING[gz[0]] + '·' + ZHI_WUXING[gz[1]],
        `<b>${gz}</b>，纳音「${p.naYin}」。天干属${GAN_WUXING[gz[0]]}，地支属${ZHI_WUXING[gz[1]]}，藏干：${p.hideGans.map((h) => h.gan + '(' + h.shiShen + ')').join('、')||'—'}。星运 <b>${p.xingYun}</b>（日主在此支之势），自坐 ${p.ziZuo}。${p.kongDay ? '此支逢日空，主虚待实。' : ''}`];
    }
  }
  if (dyIdx === '0') return ['起运前', '', '首步大运始于' + chart.dayun.list[1].startYear + '年，可在「查流年」中输入出生后的年份。'];
  if (dyIdx !== undefined && chart.dayun.list[dyIdx]?.ganZhi) {
    const d = chart.dayun.list[dyIdx];
    const rows = (d.liuNian || []).map((l) => `
      <tr${l.chongRi ? ' style="color:var(--zhu);font-weight:600"' : ''}>
        <td><button class="ln-open" data-year="${l.year}">${l.year}</button></td><td class="ln-gz">${l.ganZhi}</td><td>${l.age}岁</td><td>${l.shiShen}</td>
        <td class="ln-flag">${l.chongRi ? '⚡冲日柱' : l.chongYue ? '⚡冲月柱' : l.heRi ? '⊙合日柱' : ''}</td>
      </tr>`).join('');
    return [`${d.ganZhi} · 大运`, d.startAge + '～' + d.endAge + '岁',
      `${d.startYear}–${d.endYear} 年行 <b>${d.ganZhi}</b>（天干${d.shiShen}·地支藏${d.zhiShiShen}·纳音${d.naYin}·星运${d.xingYun}）。<br><br>这十年的流年（点击年份详查）：<table class="ln-table"><tr><th>年</th><th>干支</th><th>岁</th><th>十神</th><th>标记</th></tr>${rows}</table><br>⚡冲日柱/月柱之年多动象，⊙合日柱之年多缘至——标记只是提示应期，吉凶还看喜忌。`];
  }
  // 命宫 / 胎元
  const mg = target.dataset.mg, ty = target.dataset.ty;
  // 干支关系徽章
  const relI = target.dataset.rel;
  if (relI !== undefined && chart.relations?.[relI]) {
    const r = chart.relations[relI];
    return [r.text + ' · 讲法', `${r.type} · ${r.luck} · 落${r.pillars.join('、')}柱`,
      `<b>${r.text}</b>（落于${r.pillars.join('、')}柱之间）。${REL_DESC[r.type] || ''}`];
  }
  if (mg) return ['命宫 · ' + mg, '神栖之宫',
    `命宫 <b>${mg}</b>（纳音${chart.mGong.naYin}，宫干对日主为${chart.mGong.shiShen}）。古法以「神栖之宫」论：性向、心之所安与此宫气息相关，命宫得贵人禄马者心定神闲。算法：月数按节气（过中气进一月），十四减月减时落宫，五虎遁起宫干。${sourceBlock('minggong')}`];
  if (ty) return ['胎元 · ' + ty, '受胎之月',
    `胎元 <b>${ty}</b>（纳音${chart.tYuan.naYin}，对日主为${chart.tYuan.shiShen}）。受胎之月的干支——月干进一、月支进三。古以胎元补四柱之不足，与命宫、四柱合参。${sourceBlock('taiyuan')}`];
  if (ss === '日主') return ['日主', chart.dayGan + chart.dayWuxing, '日柱的天干代表自己，是判断其他干支与自己关系的基准。'];
  if (ss && SHI_SHEN_DESC[ss]) return [ss, '十神', `<b>${ss}</b>：${SHI_SHEN_DESC[ss]}。`];
  // 十神盘点徽章：知识 + 命盘中分布
  const ssn = target.dataset.ssname;
  if (ssn && SS_KNOWLEDGE[ssn]) {
    const t = chart.ssTally.find((x) => x.name === ssn);
    const k = SS_KNOWLEDGE[ssn];
    return [ssn + ' · 十神知识', `本盘共 ${t.count} 处`,
      `<b>${ssn}</b>：${SHI_SHEN_DESC[ssn] || ''}<br>六亲物象：${k.kin}；${k.img}。<br><br><b>命盘中共 ${t.count} 处</b>（天干明见 ${t.tou.length} 处、地支暗藏 ${t.cang.length} 处）——<br>${t.count ? [...t.tou.map((p) => `${p}（在天干上，明处管事，力量显）`), ...t.cang.map((p) => `${p}（藏在地支里，伏而待用，力量隐）`)].map((l) => '· ' + l).join('<br>') : '本盘未现。'}<br><br>天干如明处当值，直接管事；地支藏干如屋里住的人，要等大运流年引出（行话叫「透出」）才发力。`];
  }
  if (xy && XINGYUN_DESC[xy]) return [xy, '星运', `<b>${xy}</b>：${XINGYUN_DESC[xy]}（十二宫以此察日主在支之气势消长）。${sourceBlock('xingyun')}`];
  if (ny) return [ny, '纳音', `此柱纳音 <b>${ny}</b>。六十甲子配三十音，古以年命纳音论命，后世多参看。`];
  if (wx && chart.wuxing.scores[wx] !== undefined) {
    const items = chart.wuxing.detail.filter((d0) => d0.wuxing === wx).map((d0) => `${d0.label}${d0.from} ${d0.score}分`).join('、');
    return [wx, '五行', `<b>${wx}</b> 共 ${chart.wuxing.scores[wx]} 分（满分 ${chart.wuxing.total}）：${items}。`];
  }
  if (hide && GAN_WUXING[hide]) {
    const col = chart.pillars.flatMap((p) => p.hideGans).find((h) => h.gan === hide);
    if (col) return [hide, '藏干', `藏干 <b>${hide}</b>，属${GAN_WUXING[hide]}，对日主为<b>${col.shiShen}</b>。`];
  }
  return null;
}

/* ---------- 主渲染 ---------- */
/* 合盘时单盘细节跟随 viewPerson 切换（甲/乙任选其一细看），合盘对照区不受影响 */
const curChart = () => (state.heResult ? (state.viewPerson === 'B' ? state.heResult.B : state.heResult.A) : state.chart);
function render() {
  const chart = curChart();
  app.innerHTML = `
  <header class="topbar">
    ${landscape}
    <div class="mast"><a class="back" href="index.html">← 返回首页</a>
      <h1>命理</h1><span class="seal">四柱<br>排盘</span>
      <button id="archiveBtn">${!state.demo && chart?'收藏与档案':'命盘档案'}</button>
    </div>
  </header>
  <main class="wrap" data-view="${state.expert?'expert':'plain'}">
    ${renderCompose()}
    ${chart ? `
      <div class="reader">
        <div class="read-mode" role="group" aria-label="阅读模式">
          <button data-mode="plain" aria-pressed="${!state.expert}">白话概览</button>
          <button data-mode="expert" aria-pressed="${state.expert}">专业细盘</button>
        </div>
        <button data-jump="years">大运流年</button><button data-jump="share">解读与分享</button>
      </div>
      ${state.heResult ? `<div class="pair-switch"><b>双人合盘</b>
      <div class="seg he-view-seg" id="segHeView" style="margin-left:auto">
        <button data-v="A" class="${state.viewPerson === 'A' ? 'on' : ''}">细看甲盘</button>
        <button data-v="B" class="${state.viewPerson === 'B' ? 'on' : ''}">细看乙盘</button>
      </div>
      </div>` : ''}
      <div class="spread"><section class="chart-sheet">
      <div class="section-title"><h2>四柱命盘</h2>
        <span>${state.demo ? '示例盘 · 当前时间' : state.composeOpen ? '上次排盘结果' : '点击干支查看释义'}</span>
      </div>
      <div class="meta-line">
        ${state.composeOpen || chart.input.tstOffsetMin ? `<span>${chart.input.tstOffsetMin?'校正后公历':'公历'} <b>${esc(chart.info.solarText)}</b></span>` : ''}
        <span>农历 <b>${esc(chart.info.lunarText)}</b></span>
        <span>属<b>${esc(chart.info.shengXiao)}</b></span>
        ${chart.info.jieQi ? `<span>节气 <b>${esc(chart.info.jieQi)}</b></span>` : ''}
        <span>${chart.input.gender === 1 ? '乾造（男）' : '坤造（女）'}</span>
        <span class="expert-only" data-mg="${chart.mGong.gz}" style="cursor:pointer">命宫 <b>${chart.mGong.gz}</b></span>
        <span class="expert-only" data-ty="${chart.tYuan.gz}" style="cursor:pointer">胎元 <b>${chart.tYuan.gz}</b></span>
        ${chart.info.correctionNote ? `<span>☀ ${esc(chart.info.correctionNote)}</span>` : ''}
      </div>
      ${renderPillars(chart)}
      <p class="plain-only guide">从左到右依次是出生年、月、日、时。日柱顶部的「${chart.dayGan}」代表自己，称为日主。</p>
      ${relationPicker(chart)}
      </section>
      <aside>${renderWxRing(chart)}
        <section class="expert-only basis">
          <h2>取用依据</h2>
          <button data-detail="geju">格局<b>${esc(chart.geju.main)}</b></button>
          <button data-detail="fuyi">扶抑用神<b>${esc(chart.yongshen.fuyi.yong.join('、'))}</b></button>
          ${chart.yongshen.tiaohou ? `<button data-detail="tiaohou">调候用神<b>${esc(chart.yongshen.tiaohou.yong.join('、'))}</b></button>` : ''}
        </section>
      </aside></div>
      ${state.heResult ? renderHePan(state.heResult) : ''}
      <div class="expert-only">
        ${renderSsTally(chart)}
        ${renderDetail(chart)}
        ${renderTishi(chart)}
      </div>
      ${renderDayun(chart)}
      ${renderAiAsk()}
      <div class="foot">传统命理文化 · 仅供研究参考</div>
    ` : `
      <div class="empty">
        <div class="e-glyphs">年 月 日 时</div>
        <p>填好出生时间，点「排盘」即出四柱</p>
      </div>
      <div class="foot">传统命理文化 · 仅供研究参考</div>
    `}
  </main>
  <div class="drawer" id="drawer" role="dialog" aria-labelledby="drawerTitle" inert><div class="drawer-in"></div></div>`;
  bind();
}

/* ---------- 事件 ---------- */
const detailTargets = '[data-gz],[data-gan],[data-zhi],[data-ss],[data-ssname],[data-xy],[data-ny],[data-wx],[data-hide],[data-dy],[data-st],[data-kong],[data-si],[data-detail],[data-he],[data-tishi],[data-mg],[data-ty],[data-rel]';
app.addEventListener('keydown', event => {
  if (event.key === 'Escape' && $('#drawer.open')) closeDrawer();
  if ((event.key === ' ' || event.key === 'Enter') && event.target.matches('[role="button"]')) {
    event.preventDefault();
    event.target.click();
  }
});
function bind() {
  app.querySelectorAll(detailTargets).forEach(el => {
    if (el.matches('button,svg *')) return;
    el.setAttribute('role','button');
    el.tabIndex = 0;
  });
  app.querySelectorAll('.seg button,.ai-chip').forEach(btn => {
    btn.setAttribute('aria-pressed',btn.classList.contains('on'));
    btn.addEventListener('click', () => queueMicrotask(() => {
      btn.parentElement.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.classList.contains('on')));
    }));
  });
  $('#archiveBtn').onclick = () => openArchive({
    current:state.chart && !state.demo ? currentHash() : null, restore:restoreArchive, notify:aiToast,
  });
  $('#cancelEdit')?.addEventListener('click', () => {
    state.composeOpen = false;
    state.calendar = state.chart.input.calendar;
    state.mode = state.heResult ? 'he' : 'pan';
    render();
  });
  app.querySelectorAll('[data-mode]').forEach(btn => btn.addEventListener('click', () => {
    state.expert = btn.dataset.mode === 'expert';
    $('.wrap').dataset.view = btn.dataset.mode;
    app.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed', b===btn));
  }));
  app.querySelectorAll('[data-jump]').forEach(btn => btn.addEventListener('click', () => {
    const section = document.getElementById(btn.dataset.jump);
    section.scrollIntoView({block:'start'});
    section.tabIndex = -1;
    section.focus({preventScroll:true});
  }));
  function bindSwitch(id, key, change) {
    $(id)?.addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (!btn) return;
      $(id).querySelectorAll('button').forEach(b=>b.classList.toggle('on',b===btn));
      change(btn.dataset[key]);
    });
  }
  bindSwitch('#segMode','m',mode=>{
    state.mode = mode;
    document.querySelectorAll('.only-pair').forEach(el=>el.hidden=mode!=='he');
    $('#btnGo').textContent = mode==='he'?'开始合盘':'开始排盘';
  });
  bindSwitch('#segCal','cal',cal=>{
    state.calendar = cal;
    document.querySelectorAll('.leap-field').forEach(el=>el.hidden=cal!=='lunar');
  });
  for (const [p,k] of [['甲','A'],['乙','B']]) {
    const quick = $('#in'+p+'Hour'), clock = $('#in'+p+'Time');
    quick?.addEventListener('change',()=>{
      if (quick.value !== '') clock.value = quick.value.padStart(2,'0')+':00';
    });
    clock?.addEventListener('input',()=>{quick.value='';});
    $('#inCity'+k)?.addEventListener('change',e=>{$('#inTst'+k).disabled=!!e.target.value;});
    for (const field of ['Year','Month','Day']) {
      const input = $('#in'+p+field);
      if (input) input.previousElementSibling.htmlFor = input.id;
    }
  }
  // 性别 seg（甲/乙通用：按 id 前缀绑定，只切样式不改 state，提交时读取）
  for (const p of ['甲', '乙']) {
    const seg = $(`#seg${p}Gender`);
    if (seg) seg.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      b.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    });
  }
  const segSect = $('#segSect');
  if (segSect) segSect.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    b.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  });
  const advToggle = $('#advToggle');
  if (advToggle) advToggle.addEventListener('click', () => {
    state.advOpen = !state.advOpen; advToggle.setAttribute('aria-expanded', state.advOpen); $('#advBox').classList.toggle('open', state.advOpen);
  });
  const btnGo = $('#btnGo');
  if (btnGo) btnGo.addEventListener('click', () => {
    try { go(); } catch (err) { $('#inputError').textContent = err.message; }
  });
  const fold = $('#composeFold');
  if (fold) fold.addEventListener('click', () => { state.composeOpen = true; render(); });

  // 抽屉：点击关闭
  const drawer = $('#drawer');
  if (drawer) drawer.addEventListener('click', (e) => {
    if (e.target.closest('.d-close') || !e.target.closest('.drawer-in')) closeDrawer();
  });
  // 合盘：甲/乙单盘切换（上方立轴、五行环、细盘、大运随切）
  const segHeView = $('#segHeView');
  if (segHeView) segHeView.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    // 复用原表单节点，保留未提交的输入与已绑定事件。
    const draft = state.composeOpen ? $('#compose') : null;
    const prompt = $('.ai-sec');
    state.viewPerson = b.dataset.v;
    render();
    if (draft) $('#compose').replaceWith(draft);
    if (prompt) $('.ai-sec').replaceWith(prompt);
    refreshReading();
  });
  // 大运长河：滚到底撤渐隐
  const river = $('.dayun-river');
  if (river) {
    const maskCheck = () => river.classList.toggle('no-mask', river.scrollLeft + river.clientWidth >= river.scrollWidth - 4);
    maskCheck();
    river.addEventListener('scroll', maskCheck, { passive: true });
  }
  // 流年详查：输入年份 → 抽屉出叠盘作用
  const btnLn = $('#btnLn');
  if (btnLn) {
    const updateYear = bindVisuals(app,curChart(),state.heResult,refreshReading);
    const lookup = (y = +$('#inLnYear').value) => {
      const chart = curChart();
      const {min,max} = yearBounds(chart);
      if (!Number.isInteger(y) || y > max) { aiToast('请输入 ' + min + '–' + max + ' 之间的年份'); return; }
      if (y < min) { aiToast('所查年份早于出生年份'); return; }
      const d = updateYear(y);
      openDrawer(`${d.gz} · ${d.year}流年`, `${d.ss} · ${d.age}岁（虚）`, liuNianBody(d, chart));
    };
    drawer.addEventListener('click', e => {
      const row = e.target.closest('[data-year]');
      if (!row) return;
      e.stopPropagation();
      $('#inLnYear').value = row.dataset.year;
      lookup();
    });
    btnLn.addEventListener('click', e => { e.stopPropagation(); lookup(); });
    $('#inLnYear')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); lookup(); } });
  }
  const aiSec = $('.ai-sec');
  if (!aiSec) return;
  $('.local-reading').addEventListener('toggle',refreshReading);
  aiSec.addEventListener('click', e => {
    const chip = e.target.closest('.ai-chip');
    if (chip) { chip.classList.toggle('on'); return; }
    const privateMode = $('#privateMode').checked;
    if (e.target.closest('#btnAiImg')) previewImage(state.chart,state.heResult,privateMode,$('#yearSlider').valueAsNumber);
    if (e.target.closest('#btnAiLink')) previewText(location.href.split('#')[0] + currentHash(),true);
    if (e.target.closest('#btnAi')) {
      const options = {
        topics:[...aiSec.querySelectorAll('.ai-chip.on')].map(b=>b.dataset.topic),
        question:$('#aiQuestion').value.trim(),
        deep:$('#deepPrompt').checked, privateMode, year:$('#yearSlider').valueAsNumber,
      };
      previewText(state.heResult ? buildHePanPrompt(state.heResult,options) : buildAiPrompt(state.chart,options));
    }
  });
}

/* 读表单 → 起盘/合盘 */
function readPerson(p, k) {
  const val = field => $('#in'+p+field).valueAsNumber;
  const [hour,minute] = $('#in'+p+'Time').value.split(':').map(Number);
  const month = val('Month');
  const city = $('#inCity'+k).value;
  const manual = $('#inTst'+k);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || !(month>0)) throw new RangeError(p+'方请填写月份和出生时间');
  const input = {
    year:val('Year'), month:state.calendar==='lunar' && $('#in'+p+'Leap').checked ? -month : month,
    day:val('Day'), hour, minute, calendar:state.calendar, city,
    gender:Number($('#seg'+p+'Gender button.on').dataset.g),
    sect:Number($('#segSect button.on').dataset.s),
    tstOffsetMin:city ? 0 : manual.valueAsNumber,
  };
  try { return buildChart(input); }
  catch (err) { throw new RangeError(p+'方 · '+err.message); }
}
function setResults(A,B) {
  const heResult = B ? {A,B,he:hePan(A,B)} : null;
  Object.assign(state,{chart:A,heResult,viewPerson:'A',calendar:A.input.calendar,
    mode:B?'he':'pan',composeOpen:false,demo:false,error:''});
}
function go() {
  setResults(readPerson('甲','A'),state.mode==='he'?readPerson('乙','B'):null);
  writeHash();
  recordHistory(currentHash(),aiToast);
  render();
  $('#composeFold').scrollIntoView({block:'nearest'});
}

/* ---------- 启动 ---------- */
// 优先解析分享链接（#ay=…）；无链接再默认起一盘演示（今天此刻，男命）
function bootFromHashOrDefault() {
  try {
    const p = parseHash(location.hash);
    if (p) {
      setResults(buildChart(p.A),p.B ? buildChart(p.B) : null);
    } else {
      const n = new Date();
      setResults(buildChart({year:n.getFullYear(),month:n.getMonth()+1,day:n.getDate(),hour:n.getHours(),minute:n.getMinutes(),gender:1}));
      state.demo = true;
      state.composeOpen = true;
    }
  } catch {
    Object.assign(state,{chart:null,heResult:null,composeOpen:true,mode:'pan',calendar:'solar',
      error:'无法还原这条分享链接，请核对出生信息后重新排盘。'});
  }
  render();
}
bootFromHashOrDefault();
window.addEventListener('hashchange', bootFromHashOrDefault);
// 抽屉点选委托只挂一次（render 会重写 app 内部，委托在 app 上不受影响）
app.addEventListener('click', (e) => {
  const t = e.target.closest(detailTargets);
  if (!t) return;
  const hit = drawerHtmlFor(t);
  if (hit) {
    openDrawer(hit[0], hit[1], hit[2]);
    e.stopPropagation(); // 拦住这次点击冒泡到 document，避免刚打开就被「点外关闭」收起
  }
});
// 点外关闭：抽屉开着时，落点不在抽屉内容里的任意点击都收起（一次性挂载，不随 render 重建）
document.addEventListener('click', (e) => {
  const d = document.getElementById('drawer');
  if (!d || !d.classList.contains('open')) return;
  if (!e.target.closest('.drawer-in')) closeDrawer(false);
});
const boot = document.getElementById('boot');
if (boot) { boot.classList.add('hide'); setTimeout(() => boot.remove(), 600); }
