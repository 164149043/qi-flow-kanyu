import { installRoomUse, revealRoom } from './editor/room-use.js';
import { drawingFrame, editView, zoomFocus } from './editor/viewport.js';
import { selectionHint } from './editor/selection.js';
import { wallGap } from './editor/wall-gap.js';
import { installSplitPanel } from './editor/split-panel.js';
import { installVersions } from './editor/versions.js';
import { clearPlanVersions } from '../plan/storage.js';
import { installPrecision } from './editor/precision.js';
import { createTracing, traceSettings } from './editor/tracing.js';
import { paintGrid,paintGuide,lengthLabel,distance } from './editor/drafting.js';
import { updateFloor } from '../plan/floors.js';
import { homeLink } from '../ui/HomeLink.js';
import { doorSwingSide } from '../plan/schema.js';
// 堪舆工作台。户型使用固定逻辑坐标，视口缩放与盘面校准分离。
import { renderNav } from './nav.js';
import { inject } from '@vercel/analytics';
import { degToGua } from './core/fengshui/bazhai.js';

import { BAGUA_BY_NAME } from './core/index.js';
import { getJiuxingDetail } from './core/fengshui/feixing-detail.js';
import { classifyMountain } from './core/fengshui/twentyfour.js';
import { getBazhaiDetail, DAYOUNIAN_SONG } from './core/fengshui/bazhai-detail.js';

import { KanyuStage } from './render/canvas2d/KanyuStage.js';
import {
  drawBazhaiRoundLayer,
  drawXuankongLayer,
  drawM24Layer,
  drawFeixingYearLayer,
  drawTaijiBaguaLayer,
} from './render/canvas2d/layers.js';
import { drawCompass, drawMoonPhase } from './render/canvas2d/compass.js';
import { shichenNow } from './core/fengshui/compass-plates.js';
import { getGanZhi, shichenLabel } from './core/calendar/ganzhi.js';
import { moonAgeDays, moonPhaseName } from './core/calendar/moonphase.js';
import { getHuangLi } from './core/calendar/huangli.js';
import { ROOM_TYPES, judgeRoom } from './core/fengshui/geju.js';
import { getYunFeature } from './core/fengshui/yun-feature.js';
import { exportKanyuPDF } from './export-pdf.js';
import { starColor } from './palette.js';
import { beginEdit, setLength, binding, fitOpening, openingIssue, paintDimensions } from './editor/constraints.js';
import {
  layerSize,
  analyzeState,
  planKey, saveIfCurrent,
  newId,
  uniqueName,
  imageOf,
  releaseImage,
} from './editor/plans.js';
import {availablePlans} from '../plan/storage.js';
import { installPlans } from './editor/plan-panel.js';
import { createEditor } from './editor/editor.js';
import { furniture, isItem, normalize } from './editor/furniture.js';
import { installReshapePanel } from './editor/reshape-panel.js';
import { installOutlineRecovery } from './editor/outline-recovery.js';
import { outlineIcon, outlineProperties, paintOutline } from './editor/outline-view.js';
import { installPositionPanel } from './editor/position-panel.js';
import { directions, movable, positionLines } from './editor/positioning.js';
import { itemProperties, itemList, duplicateSelection } from './editor/furniture-panel.js';
import { checkLayout } from './editor/layout.js';
import { drawFinding, renderLayout } from './editor/layout-panel.js';
import { freeEnds, openingSpan, isOpening, sample, title, pick, bounds } from './editor/model.js';
import { areaOf, order } from './editor/geometry.js';
import { paintPlan, paintRing, paintCoverage, sectorColors } from './editor/paint.js';
import { posToGong } from './core/fengshui/geju.js';
import './workbench.css';
const $ = (id) => document.getElementById(id);
const app = document.getElementById('app');

// Initialize Vercel Analytics
inject();
app.appendChild(renderNav());

const data = {}; // { bazhai, yearFx, xuankong, score }
let floorplanImg = null; // 户型图底图（上传后赋值）
let taijiMode = '后天'; // 动态九宫盘式：'后天'(默认) / '先天'
let baguaRot = 0; // 动态九宫手动旋转（度，原站 baguaRot，独立·不随朝向）
let driftPhase = 0; // 太极阴阳消长漂浮相位（弧度，rAF 累加）
let taijiRafId = null; // 动态九宫 rAF 句柄（仅「动态九宫」标签开时跑）
let taijiLastT = 0; // rAF 上一帧时间戳（算 dt 用）
let shichenIdx = shichenNow(); // 当下时辰序号(0~11，子=0)：自动模式跟随系统时间，手动模式随滑块
let shichenAuto = true; // 时辰自动跟随系统时间
let rooms = []; // 格局标注房间 [{id,type,elem,x,y}]（x,y 为盘式坐标）

const innerR = layerSize * 0.16;
const types = Object.entries(ROOM_TYPES)
  .map(([k, v]) => `<option value="${k}">${v.name}</option>`)
  .join('');
const tools = {
  select: ['选择', 'M5 3l15 10-7 1-3 7z'],
  pan: ['平移', 'M12 2v20M2 12h20M8 6l4-4 4 4M8 18l4 4 4-4M6 8l-4 4 4 4M18 8l4 4-4 4'],
  measure: ['测距', 'M2 15L15 2l7 7L9 22zM6 11l3 3m1-7 2 2m2-6 3 3'],
  room: ['房间', 'M3 3h18v18H3zM3 12h10v9M13 3v4'],
  wall: ['墙体', 'M3 16L16 3l5 5L8 21zM7 12l5 5M12 7l5 5'],
  divider: ['分区线', 'M3 21l4-4m3-3 4-4m3-3 4-4'],
  entry: ['入户门', 'M5 21V3h14v18M2 21h20M11 12h10m-4-4 4 4-4 4'],
  door: ['内门', 'M3 21V3a18 18 0 0 1 18 18H3'],
  window: ['窗户', 'M3 4h18v16H3zM12 4v16M3 10h18'],
  mark: ['标注', 'M12 22S4 14 4 10a8 8 0 0 1 16 0c0 4-8 12-8 12M9 10a3 3 0 1 1 6 0 3 3 0 1 1-6 0'],
  pen: ['画笔', 'M4 15L16 3l5 5L9 20l-6 1zM13 6l5 5'],
  erase: ['橡皮', 'M10 20l-7-7L14 2l8 8-10 10H10m-4-10 8 8M10 20h11'],
};
const nav = document.querySelector('.nav');
nav.innerHTML = `${homeLink}<a href="index.html" title="返回门户" class="logo">炁</a><strong>堪舆</strong>
  <select id="plan" aria-label="户型方案"><option value="demo">两室一厅 · 示例</option><option value="mine">我的户型</option></select>
  <div id="steps"><button data-mode="edit">01　建立户型</button><button data-mode="orient">02　校准坐向</button><button data-mode="report">03　堪舆分析</button></div>
  <small id="status"></small><small id="outlineStatus" hidden>草稿待闭合</small><button id="export">导出 PDF</button>`;
const wrap = document.createElement('div');
wrap.innerHTML = `
<div class="workspace">
<aside class="left">
<section class="planStart">
<h3>户型方案</h3>
<button id="newPlan">＋　新建 / 户型模板</button>
<label class="upload">↑　上传户型底图<input id="floorInput" hidden type="file" accept="image/*"></label>
<div id="imageTools" hidden><button id="removeImage">移除底图</button></div>
<button id="simulatePlan">在炁流中模拟 →</button>
</section>
<section class="planMore">
<button id="planVersions">版本历史</button>
<div class="pair planButtons"><button id="copyPlan">复制方案</button><button id="comparePlan">方案对比</button></div>
<div class="planActions"><button id="renamePlan">重命名</button><button id="deletePlan">删除方案</button></div>
<button id="restore">恢复示例</button>
</section>
<section class="edit draftPanel"><h3>绘图工具</h3><div id="tools">
${Object.entries(tools)
  .map(
    ([key, [name, d]]) =>
      `<button data-tool="${key}"><svg viewBox="0 0 24 24"><path d="${d}"/></svg>${name}</button>`,
  )
  .join('')}
</div>
<button id="outlineTool" data-tool="outline"><svg viewBox="0 0 24 24"><path d="${outlineIcon}"/></svg>异形房间<small>逐点围合 · 自动补角</small></button>
<div id="outlineRecovery" hidden><button id="resumeOutline"></button><button id="discardOutline" aria-label="丢弃轮廓草稿">丢弃</button></div>
<label class="roomKind">房间类型<select id="type">${types}</select></label>
<button id="wallCheck" title="依次查看未连接的墙端，开放隔墙可忽略" hidden></button>
<button id="sharedWalls">转换为共用墙</button>
<p id="wallGuide">隔墙分出新房间时自动转换相连房间。转换后可用橡皮局部拆墙。</p>
<h3 class="furnitureTitle">家具摆放</h3>
<div id="furnitureTools">${Object.entries(furniture)
  .map(
    ([key, t]) =>
      `<button data-tool="${key}"><svg viewBox="0 0 24 24"><path d="${t.icon}"/></svg>${t.name}</button>`,
  )
  .join('')}</div>
<p>按住 Shift 锁定水平或垂直方向，按住 Alt 暂停吸附。画笔只用于描图。</p></section>
<section class="orient">
<h3>住宅中心</h3><button id="center">在图上指定中心</button><button id="autoCenter">使用外接矩形中心</button>
<p>上方为正北。旋转整张户型对齐实际方位，再单独填写住宅朝向。</p>
</section>
<section class="settings">
<h3>定盘参数</h3>
        <div class="label" style="display:flex;justify-content:space-between;margin-bottom:6px;">
          <span>住宅朝向</span><b id="doorInfo" style="color:var(--gold);"></b>
        </div>
        <input id="doorSlider" type="range" min="0" max="359" step="1" value="180">
        <div class="label" style="margin-top:12px;">建造年份</div>
        <input id="yearInput" type="number" min="1864" max="2223" value="2010" style="width:100%;margin-top:4px;">
        <div class="label" style="display:flex;justify-content:space-between;margin-top:12px;"><span>户型旋转</span><b id="rotVal" style="color:var(--gold);">0°</b></div>
        <input id="rotSlider" type="range" min="0" max="359" step="1" value="0" style="width:100%;margin-top:4px;">
        <div class="label" style="display:flex;justify-content:space-between;margin-top:12px;"><span>盘式大小</span><b id="sizeVal" style="color:var(--gold);">100%</b></div>
        <input id="sizeSlider" type="range" min="0.5" max="2.5" step="0.1" value="1" style="width:100%;margin-top:4px;">
<p>盘式大小会改变中宫范围。房间按各宫覆盖面积加权，点位按位置判宫。</p>
</section>
<section class="report">
<h3>分析图层</h3>
        <div id="layerToggles" style="display:flex;flex-wrap:wrap;gap:8px;"></div>
<label><input id="full" type="checkbox"> 完整八宅盘</label>
<label>盘面透明度<input type="range" id="alpha" min=".1" max="1" step=".05" value=".65"></label>
      <div class="panel" id="taijiPanel" style="display:none;">
        <div class="label" style="margin-bottom:8px;">动态九宫 · 盘式切换</div>
        <div style="display:flex;gap:8px;">
          <button data-mode="后天" class="seg-btn" style="flex:1;padding:8px;border-radius:6px;cursor:pointer;font-size:13px;border:1px solid var(--line);">后天八卦</button>
          <button data-mode="先天" class="seg-btn" style="flex:1;padding:8px;border-radius:6px;cursor:pointer;font-size:13px;border:1px solid var(--line);">先天八卦</button>
        </div>
        <div id="taijiDesc" style="font-size:11px;color:var(--muted);margin-top:8px;line-height:1.6;"></div>
        <div class="label" style="display:flex;justify-content:space-between;margin-top:12px;"><span>盘式旋转</span><b id="baguaRotVal" style="color:var(--gold);">0°</b></div>
        <input id="baguaRotSlider" type="range" min="0" max="359" step="1" value="0" style="width:100%;margin-top:4px;">
        <div style="font-size:11px;color:var(--muted2);margin-top:6px;line-height:1.5;">手动旋转八卦盘 · 中心太极随阴阳消长自动漂浮</div>
      </div>
</section>
<details><summary>辅助工具</summary>
      <div class="panel" id="luopanPanel">
        <div class="label" style="display:flex;justify-content:space-between;margin-bottom:8px;">
          <span>罗盘 · 盘式切换</span><b id="lpModeName" style="color:var(--gold);">罗盘</b>
        </div>
        <canvas id="compass" width="284" height="284" style="display:block;width:100%;max-width:260px;height:auto;margin:0 auto;cursor:pointer;"></canvas>
        <div id="lpSwitch" style="display:flex;gap:4px;margin-top:8px;">
          <button data-m="luopan" class="lp-btn" style="flex:1;padding:7px 0;border-radius:6px;cursor:pointer;font-size:13px;border:1px solid var(--line);">罗盘</button>
          <button data-m="hetu" class="lp-btn" style="flex:1;padding:7px 0;border-radius:6px;cursor:pointer;font-size:13px;border:1px solid var(--line);">河图</button>
          <button data-m="luoshu" class="lp-btn" style="flex:1;padding:7px 0;border-radius:6px;cursor:pointer;font-size:13px;border:1px solid var(--line);">洛书</button>
          <button data-m="xiantian" class="lp-btn" style="flex:1;padding:7px 0;border-radius:6px;cursor:pointer;font-size:13px;border:1px solid var(--line);">先天</button>
          <button data-m="houtian" class="lp-btn" style="flex:1;padding:7px 0;border-radius:6px;cursor:pointer;font-size:13px;border:1px solid var(--line);">后天</button>
        </div>
        <div id="lpDesc" style="font-size:11px;color:var(--muted);margin-top:8px;line-height:1.6;"></div>
      </div>
      <div class="panel" id="skyPanel">
        <div class="label" style="margin-bottom:6px;">当下时辰</div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin:5px 0;font-size:12.5px;">
          <span style="color:var(--muted2);font-size:11px;">时辰</span>
          <b id="shichenName" style="color:var(--text);">--</b>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin:5px 0;font-size:12.5px;">
          <span style="color:var(--muted2);font-size:11px;">干支</span>
          <b id="ganzhiAll" style="color:var(--gold);font-size:11.5px;">--</b>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin:5px 0;font-size:12.5px;">
          <span style="color:var(--muted2);font-size:11px;">月相</span>
          <span style="display:flex;align-items:center;gap:6px;"><b id="moonPhase" style="color:var(--text);">--</b><canvas id="moonIcon" width="20" height="20"></canvas></span>
        </div>
        <div style="display:flex;align-items:center;gap:8px;margin-top:8px;">
          <input id="shichen" type="range" min="0" max="11" step="1" style="flex:1;accent-color:var(--gold);">
          <label style="display:flex;align-items:center;gap:4px;font-size:11px;color:var(--muted);cursor:pointer;"><input type="checkbox" id="shichenAuto" checked style="accent-color:var(--gold);"> 自动</label>
        </div>
        <button id="huangliBtn" style="margin-top:8px;width:100%;padding:8px;border-radius:8px;border:1px solid var(--gold);background:rgba(255,176,32,0.15);color:var(--gold);font-size:13px;font-weight:600;cursor:pointer;">📜 黄历</button>
      </div>
</details></aside>
<main>
<div class="bar"><b id="modeTitle"></b><span id="hint" role="status"></span><button id="finishPath" hidden>结束</button><button id="pendingNav" hidden></button><button id="undo" aria-label="撤销" title="撤销 Ctrl+Z">↶</button><button id="redo" aria-label="重做" title="重做 Ctrl+Shift+Z">↷</button></div>
<div id="stageWrap"><canvas id="stage"></canvas>
<div class="north">N<i></i></div>
<div id="roomUse" role="group" hidden></div>
<form id="precise" hidden aria-label="按尺寸绘制"></form>
<form id="measureForm" hidden>
  <label>实际长度<input id="measuredMeters" type="number" step="any" min="0.01" max="10000" required placeholder="输入米数" inputmode="decimal">米</label>
  <button type="submit">校准全图</button>
</form>
<div class="zoom"><button id="minus" aria-label="缩小" title="缩小">−</button><span id="zoom"></span><button id="plus" aria-label="放大" title="放大">＋</button><button id="fit" title="居中显示全图">适应画布</button><button id="expand" title="切换大画布" aria-label="切换大画布">⛶</button></div></div>
<footer>
<div class="edit draftOptions">
<label title="按住 Alt 临时关闭"><input type="checkbox" id="snap" checked>吸附</label>
<label title="锁定横向或纵向，也可按住 Shift"><input type="checkbox" id="ortho">正交</label>
<button id="jumpPanel">属性</button><button id="scaleStatus" title="测量已知长度，校准全图比例尺"></button>
</div>
<span id="stats"></span><span class="zoomTip">滚轮 / 双指缩放</span></footer>
</main>
<aside class="right">
<section id="properties" class="edit"></section>
<section id="orientation" class="orient"></section>
<section class="report" id="scorePanel"></section>
<section class="report" id="layoutPanel"></section>
<section><h3 id="listTitle"></h3><div id="list"></div></section>
<section id="items"></section>
<section class="report" id="annual"></section>
<details class="report" id="grids"><summary>九宫与盘局详解</summary>
<div id="bazhaiGridPanel"></div><div id="jiuxingGridPanel" style="display:none"></div><div id="infoPanel"></div>
      <div id="descPanels" style="display:flex;flex-direction:column;gap:12px;"></div>
</details>
</aside></div>`;
app.appendChild(wrap);
const exportBtn = $('export');
exportBtn.addEventListener('click', async () => {
  if (!data.score) return; // data 未就绪不导
  const old = exportBtn.textContent;
  if (mode !== 'report') setMode('report');
  exportBtn.textContent = '⏳ 生成中…';
  exportBtn.disabled = true;
  try {
    await exportKanyuPDF({ data, rooms, stage, floorplanImg, innerR: Math.max(12, (layerSize / 2) * 0.32) });
  } catch (e) {
    console.error('导出 PDF 失败', e);
    alert('导出失败：' + (e && e.message ? e.message : e));
  } finally {
    exportBtn.textContent = old;
    exportBtn.disabled = false;
  }
});
const stage = new KanyuStage($('stage'), 560, 560);
stage.bgColor = null;
let toolHint = '', warningTimer;
function refreshEditor({outlineCommitted} = {}) {
  clearTimeout(warningTimer);
  $('hint').classList.remove('warning');
  const saved = rerender();
  // 正式图纸保存失败时保留草稿，便于重新打开后继续绘制。
  if (saved && outlineCommitted) recovery.clear();
}
function warnEditor(message) {
  clearTimeout(warningTimer);
  $('hint').classList.add('warning');
  $('hint').textContent = message;
  warningTimer=setTimeout(() => {
    $('hint').classList.remove('warning');
    if ($('hint').textContent === message) draftControls();
  }, 2800);
}
const ed = createEditor(stage, refreshEditor, () => $('type').value, () => unitsPerMeter, warnEditor,
  units => { unitsPerMeter=units; });
let mode = 'report',
  fitScale = 1,
  ready = false;
const year = new Date().getFullYear();
let flowYear = year,
  unitsPerMeter = null;
function selectPending(room) {
  if (ed.busy()) return;
  ed.selected = room;
  setTool('select');
  if (room) roomUse.reveal(room);
  stage.render();
  properties();
  report();
}
const roomUse = installRoomUse(ed,stage,selectPending);
const openSplit = installSplitPanel(ed, () => unitsPerMeter, () => {
  setTool('select');
  $('hint').textContent = selectedHint();
});
const openReshape = installReshapePanel(ed, () => unitsPerMeter, () => stage.rotation, kind => {
  setTool('select');
  $('hint').textContent = kind === 'point' ? '已添加折点 · 拖动新圆点调整墙角' : '已修改墙体 · 可撤销';
});
const recovery = installOutlineRecovery(ed, () => unitsPerMeter, () => setTool('outline'),
  () => setTool('select'), warnEditor);
const trace = createTracing($('imageTools'), ed, stage, layerSize);
const precise = installPrecision($('precise'),ed,stage,()=>unitsPerMeter,()=>!!floorplanImg || !!meta.imageKey);
let finding = null;
stage.addOverlay('形势定位', (ctx) => {
  if (mode === 'report' && finding) drawFinding(ctx, finding, stage, ed.center);
});
const canvasControls = [...$('stageWrap').querySelectorAll('.north, .zoom, form, #roomUse')];
function keepControlsClear(labels) {
  for (const control of canvasControls) {
    const box=control.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    const p=stage.screenToRotateLayer(box.left+box.width/2,box.top+box.height/2);
    labels.push({
      x:p.x+ed.center.x,y:p.y+ed.center.y,width:box.width/stage.scale,height:box.height/stage.scale,
    });
  }
}
let looseEnds = [];
let activeId = 'demo',
  meta = {};
const isDemo = () => activeId === 'demo';
stage.addLayer(
  '户型图',
  (ctx) => {
    ctx.translate(-ed.center.x, -ed.center.y);
    const showImage = trace.paint(ctx,floorplanImg);
    if (mode === 'edit' && ed.snap && !showImage && !stage.bgColor) paintGrid(ctx,stage,ed.center);
    const editing = mode === 'edit' && !stage.bgColor;
    const labels = [];
    paintPlan(
      ctx,
      ed.objects,
      stage.bgColor && mode === 'edit' ? null : ed.selected,
      stage.rotation,
      mode === 'edit',
      showImage ? 0.28 : 1,
      stage.scale,
      mode === 'report' && ed.selected
        ? () => paintCoverage(ctx, ed.selected, ed.center, stage.rotation, stage.plateScale * innerR)
        : null,
      { hover:ed.hover, interactive:editing && ed.tool==='select', labels:editing ? labels : undefined },
    );
    if (editing) {
      ctx.save();
      ctx.strokeStyle = '#cf7023';
      ctx.lineWidth = 2/stage.scale;
      for (const p of looseEnds) {
        ctx.beginPath();
        const selectedEnd = ed.tool === 'select' && ed.selected?.uid === p.uid;
        ctx.arc(p.x,p.y,(selectedEnd ? 8.5 : 6)/stage.scale,0,Math.PI*2);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (editing && ed.erasePreview) {
      const p = ed.erasePreview;
      ctx.save();
      ctx.lineCap = 'butt';
      ctx.lineWidth = p.thickness + 3 / stage.scale;
      ctx.strokeStyle = '#db503fdb';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x2, p.y2);
      ctx.stroke();
      ctx.restore();
    } else if (editing && ed.selected && (ed.selected.w || ed.selected.type==='wall' || isOpening(ed.selected))) {
      keepControlsClear(labels);
      paintDimensions(ctx, ed.selected, stage.scale, stage.rotation, unitsPerMeter, {
        stage, objects:ed.objects, center:ed.center, labels,
        positionLines: canPositionSelection() ? positionLines(ed.objects,ed.selected,stage.rotation) : [],
      });
    }
    if (editing && ed.tool === 'outline') paintOutline(ctx,stage,ed,unitsPerMeter);
    if (editing) paintGuide(ctx,stage,ed,unitsPerMeter);
    if (editing && ed.anchor && ed.tool !== 'outline') {
      ctx.fillStyle = '#157862';
      ctx.beginPath();
      ctx.arc(ed.anchor.x, ed.anchor.y, 5 / stage.scale, 0, 2 * Math.PI);
      ctx.fill();
    }
  },
  true,
  true,
);
stage.addLayer(
  '定向',
  (ctx) => paintRing(ctx, data.bazhai, layerSize / 2, false, stage.scale * stage.plateScale),
  false,
);
stage.addLayer('二十四山', (ctx) => data.xuankong && drawM24Layer(ctx, layerSize / 2), false);
stage.addLayer(
  '大玄空',
  (ctx) => data.xuankong && drawXuankongLayer(ctx, data.xuankong, layerSize / 3),
  false,
);
stage.addLayer(
  '八宅',
  (ctx) => {
    if (!data.bazhai) return;
    const d = +$('doorSlider').value;
    if ($('full').checked || (!ed.objects.length && !floorplanImg))
      drawBazhaiRoundLayer(ctx, data.bazhai, degToGua(d), d, layerSize / 2);
    else paintRing(ctx, data.bazhai, layerSize / 2, true, stage.scale * stage.plateScale);
  },
  true,
);
stage.addLayer('九星', (ctx) => data.yearFx && drawFeixingYearLayer(ctx, data.yearFx, layerSize / 3), false);
stage.addLayer(
  '动态九宫',
  (ctx) => drawTaijiBaguaLayer(ctx, layerSize / 2, taijiMode, (baguaRot * Math.PI) / 180, driftPhase),
  false,
);
for (const layer of stage.layers.filter((l) => !l.rotate && l.name !== '定向')) {
  const render = layer.render;
  layer.render = (ctx) => {
    if (mode !== 'report') return;
    ctx.globalAlpha = layer.name === '八宅' && !$('full').checked ? 1 : +$('alpha').value;
    render(ctx);
  };
}
function toolbarHeight() {
  const bar = canvasControls.find(el => !el.classList.contains('north') && el.offsetHeight);
  return bar ? $('stageWrap').clientHeight - bar.offsetTop : 0;
}
function zoom(s) {
  if (ed.busy()) return;
  const rect = stage.canvas.getBoundingClientRect();
  const editing = mode === 'edit';
  const focus = zoomFocus(stage, ed.center, editing && ed.tool === 'select' && ed.selected, editing ? toolbarHeight() : 0);
  stage.zoomAt(s, rect.left + focus.x, rect.top + focus.y);
}
stage.onScaleChange = (s) => {
  $('zoom').textContent = Math.round((s / fitScale) * 100) + '%';
  $('plus').disabled = s >= 6;
  $('minus').disabled = s <= stage.minScale;
};
function defaultView(w, h) {
  if (mode === 'edit') {
    const draft = ed.outline.points.length ? ed.outline.points : ed.anchor ? [ed.anchor] : [];
    const frame = drawingFrame(ed.objects, ed.center, stage.rotation, trace.frame(floorplanImg), draft);
    return editView(w, h, frame, toolbarHeight());
  }
  const b = bounds(ed.objects),
    rad = Math.hypot(b.w / 2 + Math.abs(b.x - ed.center.x), b.h / 2 + Math.abs(b.y - ed.center.y));
  const span = Math.max(760 * stage.plateScale, rad * 2 + 48, trace.extent(floorplanImg,ed.center));
  return { scale: Math.max(0.25, Math.min(w, h - 58) / span), offsetX: 0, offsetY: -22 };
}
function fit(preserveView = false) {
  const box = $('stageWrap'), w = box.clientWidth, h = box.clientHeight;
  if (!w || !h) return;
  const view = defaultView(w, h);
  fitScale = view.scale;
  // 超长图纸的全图倍率可能低于常用缩放下限，首次滚轮不应跳到 25%。
  stage.minScale = Math.min(0.25, fitScale * 0.75);
  if (!preserveView) {
    Object.assign(stage, view);
    stage.viewAdjusted = false;
  } else {
    stage.minScale = Math.min(stage.scale, stage.minScale);
  }
  stage.onScaleChange(stage.scale);
  stage.resize(w, h);
}
new ResizeObserver(() => {
  const box = $('stageWrap');
  if (stage.w === box.clientWidth && stage.h === box.clientHeight) return;
  fit(stage.viewAdjusted || ed.busy());
}).observe($('stageWrap'));
const LAYER_DEFS = [
  {
    key: '八宅',
    def: true,
    title: '八宅吉凶',
    logic:
      '以住宅朝向定坐山，按大游年布八星：<b style="color:var(--luck-ji)">生气·天医·延年·伏位=四吉</b>，<b style="color:var(--luck-xiong)">绝命·五鬼·六煞·祸害=四凶</b>。',
  },
  {
    key: '九星',
    def: false,
    title: '九星飞布',
    logic:
      '年紫白飞星——值年星入中宫顺飞（中→乾→兑→艮→离→坎→坤→震→巽）。宫位为<b>地理绝对方位</b>（坎北离南，不随住宅朝向）。',
  },
  {
    key: '动态九宫',
    def: false,
    title: '动态九宫',
    logic:
      '太极示阴阳消长，八卦定位八方。<b style="color:var(--gold)">后天</b>主方位之用配洛书数，<b style="color:var(--gold)">先天</b>主对待之体配先天序数。',
  },
  {
    key: '二十四山',
    def: false,
    title: '二十四山',
    logic:
      '阳宅只论方位：<b style="color:var(--gold)">三吉(甲巳庚)</b>·<b style="color:var(--luck-ji)">六秀(辰亥丑丙丁酉)</b>·<b style="color:var(--luck-xiong)">三恶(卯申戌)</b>·<b style="color:#e88250">六害(寅乙未辛壬癸)</b>。',
  },
  {
    key: '大玄空',
    def: false,
    title: '大玄空 · 宅命盘',
    logic:
      '按建造年份定元运，坐山/朝向起星入中，<b>阳顺阴逆</b>布山盘向盘。每宫三数：上=山星(人丁)·下=向星(财)·中=运星。<b style="color:var(--gold)">正神宜高宜实，零神宜水宜空</b>。',
  },
];
const togWrap = document.getElementById('layerToggles');
const descWrap = document.getElementById('descPanels');
for (const ld of LAYER_DEFS) {
  const lbl = document.createElement('label');
  lbl.style.cssText =
    'display:flex;align-items:center;gap:4px;color:var(--muted);font-size:13px;cursor:pointer;background:var(--panel2);padding:4px 10px;border-radius:6px;';
  lbl.innerHTML = `<input type="checkbox" ${ld.def ? 'checked' : ''} style="accent-color:var(--gold);"> ${ld.key}`;
  const dp = document.createElement('div');
  dp.className = 'panel';
  dp.dataset.key = ld.key;
  dp.style.display = ld.def ? 'block' : 'none';
  dp.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:6px;">
      <b style="color:var(--gold);font-size:14px;">${ld.title}</b>
      <span class="dp-sub" style="color:var(--muted);font-size:11px;"></span>
    </div>
    <div style="font-size:12px;color:var(--muted);line-height:1.7;">${ld.logic}</div>
    <div class="dp-data" style="margin-top:8px;font-size:12px;line-height:1.8;"></div>`;
  descWrap.appendChild(dp);
  lbl.querySelector('input').addEventListener('change', (e) => {
    stage.setLayerVisible(ld.key, e.target.checked);
    dp.style.display = e.target.checked ? 'block' : 'none';
    // 八宅/九星图层开关 → 对应右侧栏九宫卡同步显隐（点标签才出九宫图）
    const gridMap = {
      八宅: ['bazhaiGridPanel', renderBazhaiGrid],
      九星: ['jiuxingGridPanel', renderJiuxingGrid],
    };
    const gm = gridMap[ld.key];
    if (gm) {
      const gp = document.getElementById(gm[0]);
      if (gp) {
        gp.style.display = e.target.checked ? '' : 'none';
        if (e.target.checked) gm[1]();
      }
    }
    // 动态九宫开关 → 盘式切换卡显隐 + 太极漂浮 rAF 启停（仅可见时跑，关掉立即停）
    if (ld.key === '动态九宫') {
      const tp = document.getElementById('taijiPanel');
      if (tp) tp.style.display = e.target.checked ? '' : 'none';
      if (e.target.checked) startTaijiAnim();
      else stopTaijiAnim();
    }
    stage.render();
  });
  togWrap.appendChild(lbl);
}

function renderInfoPanel() {
  const x = data.xuankong;
  const pColor =
    x.pattern.level === '大吉'
      ? 'var(--luck-ji)'
      : x.pattern.level === '凶'
        ? 'var(--luck-xiong)'
        : 'var(--muted)';
  document.getElementById('infoPanel').innerHTML = `
    <b style="color:var(--gold);">盘局</b>
    <div style="font-size:13px;margin-top:8px;line-height:2;">
      <div>坐向：${x.zuoshan}（${x.zuoshanMeta.gua}） → ${x.chaoxiang}（${x.chaoxiangMeta.gua}）</div>
      <div>元运：${x.yunLabel}</div>
      <div>山盘：${x.shanEnter}${x.shanFlyDir} ｜ 向盘：${x.xiangEnter}${x.xiangFlyDir}</div>
      <div>格局：<span style="color:${pColor};">${x.pattern.name}（${x.pattern.level}）</span></div>
      <div style="color:var(--muted);font-size:12px;margin-top:4px;">${data.yearFx.desc} · ${x.pattern.detail}</div>
    </div>
  `;
}

function renderDescPanels() {
  if (!data.bazhai || !data.yearFx || !data.xuankong) return; // data 未就绪时不画（防初始化崩溃）

  const set = (key, sub, dataHtml) => {
    const dp = descWrap.querySelector(`.panel[data-key="${key}"]`);
    if (!dp) return;
    dp.querySelector('.dp-sub').innerHTML = sub || '';
    dp.querySelector('.dp-data').innerHTML = dataHtml || '';
  };

  const jiF = data.bazhai.palaces.filter((p) => p.info.ji === '吉').map((p) => `${p.gong}·${p.info.name}`);
  const xiongF = data.bazhai.palaces.filter((p) => p.info.ji === '凶').map((p) => `${p.gong}·${p.info.name}`);
  set(
    '八宅',
    `${data.bazhai.zuoGua}宅 · 坐${data.xuankong.zuoshan}朝${data.xuankong.chaoxiang}`,
    `四吉方：<span style="color:var(--luck-ji)">${jiF.join('　')}</span><br>四凶方：<span style="color:var(--luck-xiong)">${xiongF.join('　')}</span>`,
  );
  const c = data.yearFx.centerInfo;
  set(
    '九星',
    data.yearFx.desc,
    `中宫 <b style="color:var(--gold)">${c.star}</b> · ${c.wuxing} · ${c.ji}<br>主<b style="color:var(--text)">${c.meaning}</b>`,
  );
  set(
    '动态九宫',
    `${taijiMode}八卦`,
    taijiMode === '先天' ? '乾南·坤北·离东·坎西，配先天序 1~8' : '离南·坎北·震东·兑西，配洛书数 1~9',
  );
  const m = classifyMountain(data.xuankong.zuoshan);
  const mColor = m.luck === '吉' ? 'var(--luck-ji)' : m.luck === '凶' ? 'var(--luck-xiong)' : 'var(--gold)';
  set(
    '二十四山',
    `坐${data.xuankong.zuoshan}·向${data.xuankong.chaoxiang}`,
    `<b style="color:${mColor}">${m.tag}</b>（${m.luck}）<br><span style="color:var(--text);font-size:11px;line-height:1.6;">${m.desc}</span>`,
  );
  const x = data.xuankong;
  const pColor =
    x.pattern.level === '大吉'
      ? 'var(--luck-ji)'
      : x.pattern.level === '凶'
        ? 'var(--luck-xiong)'
        : 'var(--gold)';
  const yf = getYunFeature(x.yun); // 当运特点（随建造年份）
  set(
    '大玄空',
    `${x.yunLabel} · ${x.zuoshan}山${x.chaoxiang}向`,
    (yf
      ? `<div style="margin-bottom:8px;padding:7px 9px;border-left:3px solid var(--gold);background:var(--gold-a07);border-radius:0 4px 4px 0;font-size:12px;line-height:1.7;"><b style="color:var(--gold)">${yf.title}</b><span style="color:var(--muted2);font-size:10px;margin-left:6px;">${yf.years}</span><br><span style="color:var(--text)">${yf.desc}</span></div>`
      : '') +
      `格局：<b style="color:${pColor}">${x.pattern.name}</b>（${x.pattern.level}）<br><span style="color:var(--muted);font-size:11px">${x.pattern.detail}</span>`,
  );
}
// ── 动态九宫：先天/后天盘式切换 ──
const TAIJI_DESC = {
  后天: '后天八卦（文王）：离南·坎北·震东·兑西，配洛书九数，主方位之用——堪舆罗盘所用。',
  先天: '先天八卦（伏羲）：乾南·坤北·离东·坎西，配先天序 1~8，主对待之体——天地定位·水火不相射·雷风相薄·山泽通气。',
};
function setTaijiMode(m) {
  taijiMode = m;
  document.querySelectorAll('#taijiPanel .seg-btn').forEach((b) => {
    const on = b.dataset.mode === m;
    b.style.background = on ? 'var(--gold)' : 'var(--panel2)';
    b.style.color = on ? '#ffffff' : 'var(--gold)';
    b.style.borderColor = on ? 'var(--gold)' : 'var(--line)';
  });
  document.getElementById('taijiDesc').textContent = TAIJI_DESC[m];
  renderDescPanels();
  stage.render();
  saveKanyuState(); // 盘式切换也落盘
}
document.querySelectorAll('#taijiPanel .seg-btn').forEach((b) => {
  b.addEventListener('click', () => setTaijiMode(b.dataset.mode));
});

// ── 动态九宫：盘式手动旋转（baguaRot 滑轨）+ 太极阴阳消长漂浮（rAF，仅可见时跑）──
// 十二消息卦阴阳消长：子(0)一阳生→巳(5)阳极→午(6)一阴生→亥(11)阴极。返回阳.level 0~1（驱动漂浮节奏）
function yangLevel(idx) {
  return idx <= 5 ? idx / 5 : (11 - idx) / 5;
}
function taijiAnimLoop(ts) {
  if (!taijiLastT) taijiLastT = ts;
  const dt = ts - taijiLastT;
  taijiLastT = ts;
  const yang = yangLevel(shichenIdx); // 当前时辰阳 level
  const speed = 0.05 * (0.6 + 0.8 * yang); // rad/秒：阳时快·阴时慢（阴阳消长驱动漂浮节奏，非匀速装饰）
  driftPhase += (speed * dt) / 1000;
  stage.render();
  taijiRafId = requestAnimationFrame(taijiAnimLoop);
}
function startTaijiAnim() {
  if (taijiRafId) return;
  taijiLastT = 0;
  taijiRafId = requestAnimationFrame(taijiAnimLoop);
}
function stopTaijiAnim() {
  if (taijiRafId) {
    cancelAnimationFrame(taijiRafId);
    taijiRafId = null;
  }
}
document.getElementById('baguaRotSlider').addEventListener('input', (e) => {
  baguaRot = +e.target.value;
  document.getElementById('baguaRotVal').textContent = baguaRot + '°';
  saveKanyuState();
  if (!taijiRafId) stage.render(); // rAF 没跑时手动重画即时响应；跑着则每帧自动反映
});

// ── 罗盘（右侧栏独立小 canvas，5 模式：罗盘/河图/洛书/先天/后天）── 原站 #compass 同款
let compassMode = 'luopan';
const COMPASS_S = 284;
const COMPASS_NAME = { luopan: '罗盘', hetu: '河图', luoshu: '洛书', xiantian: '先天', houtian: '后天' };
const COMPASS_DESC = {
  luopan:
    '专业罗盘：外圈二十四山（子=0°每山15°顺时针）→ 中圈后天八卦 → 内圈时辰扇区 → 天池月相。红针随朝向指。',
  hetu: '河图：天一生水地六成之（北）·地二生火天七成之（南）·天三生木地八成之（东）·地四生金天九成之（西）。白点=生数，黑点=成数，中五·十。',
  luoshu: '洛书：戴九履一·左三右七·二四为肩·六八为足·中五。2/4/9 三吉数金框，随朝向旋转（住宅朝向）。',
  xiantian: '先天八卦（伏羲）：乾南坤北·离东坎西，天地定位·水火不相射·雷风相薄·山泽通气，主对待之体。',
  houtian: '后天八卦（文王）：坎北离南·震东兑西，配洛书九数，主方位之用——堪舆罗盘所用。',
};
const compassCanvas = document.getElementById('compass');
const compassCtx = compassCanvas.getContext('2d');
// DPR 高清：逻辑 284×284，物理像素 ×dpr
const _cdpr = window.devicePixelRatio || 1;
compassCanvas.width = COMPASS_S * _cdpr;
compassCanvas.height = COMPASS_S * _cdpr;
compassCtx.scale(_cdpr, _cdpr);

function renderCompass() {
  const facing = +document.getElementById('doorSlider').value;
  drawCompass(compassCtx, COMPASS_S, facing, shichenIdx, compassMode); // shichenIdx：自动跟随系统 / 手动随滑块
}
function setCompassMode(m) {
  compassMode = m;
  document.querySelectorAll('#lpSwitch .lp-btn').forEach((b) => {
    const on = b.dataset.m === m;
    b.style.background = on ? 'var(--gold)' : 'var(--panel2)';
    b.style.color = on ? '#ffffff' : 'var(--gold)';
    b.style.borderColor = on ? 'var(--gold)' : 'var(--line)';
  });
  document.getElementById('lpModeName').textContent = COMPASS_NAME[m];
  document.getElementById('lpDesc').textContent = COMPASS_DESC[m];
  renderCompass();
}
document.querySelectorAll('#lpSwitch .lp-btn').forEach((b) => {
  b.addEventListener('click', () => setCompassMode(b.dataset.m));
});

// ── 当下时辰面板（时辰/干支/月相）：自动跟随系统时间，滑块手动覆盖 → 联动罗盘 luopan 时辰扇区
function updateSky() {
  const now = new Date();
  if (shichenAuto) {
    shichenIdx = shichenNow(now);
    document.getElementById('shichen').value = shichenIdx;
  } else {
    shichenIdx = +document.getElementById('shichen').value;
  }
  document.getElementById('ganzhiAll').textContent = getGanZhi(now).str;
  document.getElementById('shichenName').textContent = shichenLabel(shichenIdx);
  const age = moonAgeDays(Date.now());
  document.getElementById('moonPhase').textContent = moonPhaseName(age);
  const mi = document.getElementById('moonIcon').getContext('2d');
  mi.clearRect(0, 0, 20, 20);
  drawMoonPhase(mi, 10, 10, 9, age);
  renderCompass(); // luopan 时辰扇区随 shichenIdx 联动重画
}
document.getElementById('shichen').addEventListener('input', () => {
  shichenAuto = false; // 手动拖滑块 → 关自动
  document.getElementById('shichenAuto').checked = false;
  updateSky();
});
document.getElementById('shichenAuto').addEventListener('change', (e) => {
  shichenAuto = e.target.checked;
  updateSky();
});
setInterval(updateSky, 30000); // 每 30s 刷新（时辰/干支随系统时间推进）

// ── 黄历弹窗（宜忌/彭祖/值神/星宿/时辰吉凶）：lunar-javascript 取数 ──
const huangliOverlay = document.createElement('div');
huangliOverlay.id = 'huangliOverlay';
huangliOverlay.style.cssText =
  'display:none;position:fixed;inset:0;z-index:50;background:rgba(42,50,66,0.32);backdrop-filter:blur(3px);';
huangliOverlay.innerHTML = `
  <div class="panel" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(460px,93vw);max-height:88vh;overflow-y:auto;padding:18px 20px;">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
      <b style="color:var(--gold);font-size:19px;">📜 黄历</b>
      <span id="hlClose" style="cursor:pointer;color:var(--muted);font-size:22px;line-height:1;">×</span>
    </div>
    <div style="display:flex;gap:10px;align-items:center;margin-bottom:10px;">
      <input type="date" id="hlDate" style="flex:1;background:var(--panel2);border:1px solid var(--line);color:var(--text);padding:7px 10px;border-radius:6px;font-size:13.5px;">
      <div id="hlLunar" style="color:var(--gold);font-size:15.5px;white-space:nowrap;"></div>
    </div>
    <div id="hlGZ" style="font-size:13.5px;color:var(--gold);text-align:center;margin-bottom:12px;letter-spacing:1px;"></div>
    <div id="hlBody"></div>
  </div>`;
wrap.appendChild(huangliOverlay);
huangliOverlay.addEventListener('click', (e) => {
  if (e.target === huangliOverlay) closeHuangli();
});

const _hlField = (label, val, color) =>
  `<div style="padding:9px 11px;background:var(--panel2);border-radius:6px;"><div style="font-size:11.5px;color:var(--muted2);margin-bottom:4px;">${label}</div><div style="font-size:13.5px;color:${color};font-weight:bold;line-height:1.5;">${val}</div></div>`;
const _luckColor = (t) => (t === '吉' ? 'var(--luck-ji)' : t === '凶' ? 'var(--luck-xiong)' : 'var(--text)');
const _toDateStr = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function fillHuangli(date) {
  const h = getHuangLi(date);
  document.getElementById('hlDate').value = _toDateStr(date);
  document.getElementById('hlLunar').textContent = h.lunar + (h.jieQi ? ' · ' + h.jieQi : '');
  document.getElementById('hlGZ').textContent = `${h.ganzhi} · ${h.nayin}`;
  document.getElementById('hlBody').innerHTML = `
    <div style="display:flex;gap:10px;margin-bottom:10px;padding:10px 12px;background:var(--panel2);border-radius:8px;">
      <span style="background:var(--luck-ji);color:#ffffff;padding:3px 9px;border-radius:4px;font-size:13px;font-weight:bold;flex-shrink:0;height:fit-content;">宜</span>
      <span style="font-size:13.5px;color:var(--luck-ji);line-height:1.7;">${h.yi.join(' ')}</span>
    </div>
    <div style="display:flex;gap:10px;margin-bottom:10px;padding:10px 12px;background:var(--panel2);border-radius:8px;">
      <span style="background:var(--luck-xiong);color:#ffffff;padding:3px 9px;border-radius:4px;font-size:13px;font-weight:bold;flex-shrink:0;height:fit-content;">忌</span>
      <span style="font-size:13.5px;color:var(--luck-xiong);line-height:1.7;">${h.ji.join(' ')}</span>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
      ${_hlField('值神', `${h.zhiShen}·${h.zhiShenType}(${h.zhiShenLuck})`, _luckColor(h.zhiShenLuck))}
      ${_hlField('建除十二神', `${h.jianChu}日`, 'var(--gold)')}
      ${_hlField('冲煞', h.chong, 'var(--text)')}
      ${_hlField('二十八宿', `${h.xiu}(${h.xiuLuck})`, _luckColor(h.xiuLuck))}
    </div>
    <div style="margin-bottom:10px;">
      <div style="font-size:12.5px;color:var(--muted2);margin-bottom:6px;">时辰吉凶 · 黄黑道</div>
      <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:4px;">
        ${h.hours
          .map(
            (hr) => `
          <div style="text-align:center;padding:6px 2px;border-radius:4px;background:${hr.luck === '吉' ? 'var(--ji-bg)' : 'var(--xiong-bg)'};border:1px solid ${hr.luck === '吉' ? 'var(--ji-a40)' : 'var(--xiong-a40)'};">
            <div style="font-size:12.5px;color:var(--text);font-weight:bold;">${hr.gz}</div>
            <div style="font-size:10.5px;color:var(--muted);margin-top:1px;">${hr.god}</div>
            <div style="font-size:10.5px;color:${_luckColor(hr.luck)};">${hr.luck}</div>
          </div>`,
          )
          .join('')}
      </div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
      ${_hlField('吉神宜趋', h.jiShen.join(' '), 'var(--luck-ji)')}
      ${_hlField('凶神宜忌', h.xiongSha.join(' '), 'var(--luck-xiong)')}
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
      ${_hlField('今日胎神', h.taiShen, 'var(--text)')}
      ${_hlField('日纳音', h.nayin, 'var(--gold)')}
    </div>
    <div style="padding:10px 12px;background:var(--gold-a07);border-left:3px solid var(--gold);border-radius:4px;">
      <div style="font-size:12.5px;color:var(--muted2);margin-bottom:4px;">彭祖百忌</div>
      <div style="font-size:13.5px;color:var(--gold-dim);line-height:1.8;">${h.pengZu}</div>
    </div>`;
}
function showHuangli(date = new Date()) {
  fillHuangli(date);
  huangliOverlay.style.display = 'block';
}
function closeHuangli() {
  huangliOverlay.style.display = 'none';
}
document.getElementById('huangliBtn').addEventListener('click', () => showHuangli());
document.getElementById('hlClose').addEventListener('click', closeHuangli);
document.getElementById('hlDate').addEventListener('change', (e) => {
  const [y, m, d] = e.target.value.split('-').map(Number);
  if (y) fillHuangli(new Date(y, m - 1, d));
});
// ── A-4b 右侧栏「八宅吉凶」九宫全盘卡：点画布八宅方位/中宫 → 此卡高亮 + 展开详情 ──
let bzSelGong = null; // 当前选中宫（null=仅全盘概览）
const BZ_GRID = ['乾', '坎', '艮', '兑', null, '震', '坤', '离', '巽']; // 上北下南·左西右东（同画布方位）
function palaceOf(gong) {
  return data.bazhai && data.bazhai.palaces.find((p) => p.gong === gong);
}
// 八星五行描述（图示"火次凶星/木第一吉"样式）：五行 + nature，生气"第一吉星"省"星"作"第一吉"
function elemDesc(info) {
  const nat = getBazhaiDetail(info.name).nature;
  return info.wuxing + (nat === '第一吉星' ? '第一吉' : nat);
}
function renderBazhaiGrid(selGong) {
  const panel = document.getElementById('bazhaiGridPanel');
  if (!panel || !data.bazhai) return;
  if (selGong !== undefined) bzSelGong = selGong;
  const b = data.bazhai;
  const zuoDir = palaceOf(b.zuoGua).dir,
    xiangDir = palaceOf(b.xiangGua).dir;

  const cells = BZ_GRID.map((gong) => {
    if (!gong) {
      // 中宫：宅名 + 坐向 + 歌诀入口
      const sel = bzSelGong === '中';
      return `<div class="bzc bzc-c" data-gong="中" style="background:var(--gold-a12);border-color:${sel ? 'var(--gold)' : 'var(--gold-a45)'};${sel ? 'box-shadow:0 0 0 2px var(--gold) inset;' : ''}">
        <div style="font-size:16px;color:var(--gold);font-weight:bold;">${b.zuoGua}宅</div>
        <div style="font-size:10.5px;color:var(--muted);margin-top:2px;">坐${zuoDir}朝${xiangDir}</div>
        <div style="font-size:9.5px;color:var(--gold-dim);margin-top:3px;opacity:.8;">扇形数诀</div>
      </div>`;
    }
    const p = palaceOf(gong);
    const ji = p.info.ji;
    const hc = ji === '吉' ? 'var(--luck-ji)' : 'var(--luck-xiong)';
    const bg = ji === '吉' ? 'var(--ji-bg)' : 'var(--xiong-bg)';
    const bd = ji === '吉' ? 'var(--ji-a40)' : 'var(--xiong-a40)';
    const sel = gong === bzSelGong;
    return `<div class="bzc" data-gong="${gong}" style="background:${bg};border-color:${sel ? 'var(--gold)' : bd};${sel ? 'box-shadow:0 0 0 2px var(--gold) inset;' : ''}">
      <div style="font-size:11px;color:var(--muted);">${gong}${p.dir}</div>
      <div style="font-size:15px;font-weight:bold;color:${hc};margin-top:1px;">${p.info.name}</div>
      <div style="font-size:9.5px;color:${hc};opacity:.85;margin-top:1px;">${ji} · ${elemDesc(p.info)}</div>
    </div>`;
  }).join('');

  let detail = '';
  if (bzSelGong === '中') {
    detail = `<div class="bzc-d">
      <b style="color:var(--gold);font-size:14px;">大游年歌诀<span style="font-size:11px;color:var(--muted);font-weight:normal;margin-left:6px;">${b.zuoGua}宅</span></b>
      <div style="font-size:11px;color:var(--muted);margin-top:3px;">以坐山为伏位顺时针布八星 · 《八宅明镜》</div>
      <div style="margin-top:8px;padding:9px 11px;border-left:3px solid var(--gold);background:var(--gold-a07);color:var(--gold);line-height:2;letter-spacing:.5px;font-size:12.5px;">${DAYOUNIAN_SONG}</div>
    </div>`;
  } else if (bzSelGong) {
    const p = palaceOf(bzSelGong);
    const d = getBazhaiDetail(p.info.name);
    const hc = d.luck === '吉' ? 'var(--luck-ji)' : 'var(--luck-xiong)';
    detail = `<div class="bzc-d">
      <b style="font-size:15px;color:${hc};">${p.info.name}<span style="font-size:11px;color:var(--muted);font-weight:normal;margin-left:6px;">${bzSelGong}宫·${p.dir}</span></b>
      <div style="font-size:11px;color:var(--muted);margin-top:3px;">五行${d.elem} · ${d.beidou}星 · ${d.nature} · <b style="color:${hc}">${d.luck}</b></div>
      <div style="margin-top:6px;">${d.desc}</div>
      <div style="margin-top:6px;"><b style="color:var(--luck-ji);">宜　</b>${d.suit}</div>
      <div style="margin-top:3px;"><b style="color:var(--luck-xiong);">忌　</b>${d.avoid}</div>
      <div style="margin-top:3px;"><b style="color:var(--gold);">解　</b>${d.resolve}</div>
      <div style="margin-top:8px;padding:8px 10px;border-left:3px solid var(--gold);background:var(--gold-a07);color:var(--gold);line-height:1.8;">「${d.classic}」<div style="font-size:10px;color:var(--muted2);margin-top:3px;">——《八宅明镜》（通行传本）</div></div>
    </div>`;
  } else {
    detail = `<div style="font-size:10.5px;color:var(--muted2);text-align:center;padding:9px 0 2px;line-height:1.6;">点任一方位看星曜宜忌 · 点中宫看大游年歌诀</div>`;
  }

  panel.innerHTML = `<style>
.bzc-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:5px;}
.bzc{min-height:64px;padding:6px 3px;border:1px solid;border-radius:6px;display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:pointer;text-align:center;line-height:1.25;transition:filter .15s;}
.bzc:hover{filter:brightness(1.18);}
.bzc-d{margin-top:10px;padding-top:10px;border-top:1px solid var(--line);font-size:12px;line-height:1.8;color:var(--text);}
</style>
    <div style="display:flex;justify-content:space-between;align-items:baseline;">
      <b style="color:var(--gold);">八宅吉凶</b>
      <span style="font-size:11px;color:var(--muted);">${b.zuoGua}宅 · 坐${zuoDir}朝${xiangDir}</span>
    </div>
    <div style="font-size:10.5px;color:var(--muted2);margin:5px 0 9px;line-height:1.6;">以住宅朝向定坐山，按大游年布八星：生气/天医/延年/伏位=四吉（绿），绝命/五鬼/六煞/祸害=四凶（红）。</div>
    <div class="bzc-grid">${cells}</div>
    ${detail}`;
  panel.querySelectorAll('.bzc[data-gong]').forEach((el) => {
    el.addEventListener('click', () => renderBazhaiGrid(el.dataset.gong));
  });
}

// ── A-4c 右侧栏「九星飞布」九宫全盘卡：勾「九星」图层标签出现，点宫格出飞星详情 ──
let jxSelGong = null; // 当前选中宫（null=仅全盘概览）
const JX_GRID = ['乾', '坎', '艮', '兑', null, '震', '坤', '离', '巽']; // 上北下南·左西右东（同八宅卡·参考图地理方位）
function jxPalaceOf(gong) {
  return data.yearFx && data.yearFx.palaces.find((p) => p.gong === gong);
}
function jxDir(gong) {
  const b = BAGUA_BY_NAME[gong];
  return b ? b.dir : '中';
}
// 九星本色（按星数 1~9，移植 layers.js starColor）：一/六/八白近白，二黑灰，三碧青，四绿绿，五黄金，七赤红，九紫紫
function jxStarColor(n) {
  return starColor(n); // 素绢霁青版九星色，palette.js 统一
}
function jxLuckColor(ji) {
  return ji === '大吉' || ji === '吉'
    ? 'var(--luck-ji)'
    : ji === '大凶' || ji === '凶'
      ? 'var(--luck-xiong)'
      : 'var(--muted)';
}
function jxCellBg(ji) {
  if (ji === '大吉') return 'var(--ji-bg-da)';
  if (ji === '吉') return 'var(--ji-bg)';
  if (ji === '大凶') return 'var(--xiong-bg-da)';
  if (ji === '凶') return 'var(--xiong-bg)';
  return 'var(--ping-bg)'; // 平
}
function renderJiuxingGrid(selGong) {
  const panel = document.getElementById('jiuxingGridPanel');
  if (!panel || !data.yearFx) return;
  if (selGong !== undefined) jxSelGong = selGong;
  const fx = data.yearFx;

  const cells = JX_GRID.map((gong) => {
    const isCenter = !gong;
    const p = isCenter ? null : jxPalaceOf(gong);
    const info = isCenter ? fx.centerInfo : p.info;
    const star = isCenter ? fx.centerStar : p.star;
    const sel = isCenter ? jxSelGong === '中' : gong === jxSelGong;
    const dirTxt = isCenter ? '中宫' : gong + jxDir(gong);
    const bg = isCenter ? 'var(--gold-a12)' : jxCellBg(info.ji);
    const bd = isCenter ? 'var(--gold-a45)' : 'var(--line)';
    return `<div class="jxc" data-gong="${isCenter ? '中' : gong}" style="background:${bg};border-color:${sel ? 'var(--gold)' : bd};${sel ? 'box-shadow:0 0 0 2px var(--gold) inset;' : ''}">
      <div style="font-size:11px;color:var(--muted);">${dirTxt}</div>
      <div style="font-size:15px;font-weight:bold;color:${jxStarColor(star)};margin-top:1px;">${info.star}</div>
      <div style="font-size:9.5px;color:${jxLuckColor(info.ji)};opacity:.9;margin-top:1px;">${info.wuxing}${info.ji} ${info.meaning.replace(/·/g, '')}</div>
    </div>`;
  }).join('');

  let detail = '';
  if (jxSelGong) {
    const isCenter = jxSelGong === '中';
    const p = isCenter ? null : jxPalaceOf(jxSelGong);
    const info = isCenter ? fx.centerInfo : p.info;
    const star = isCenter ? fx.centerStar : p.star;
    const dd = getJiuxingDetail(info.star);
    const hc = jxLuckColor(info.ji);
    const dirTxt = isCenter ? '中宫' : jxSelGong + jxDir(jxSelGong);
    detail = `<div class="jxc-d">
      <b style="font-size:15px;color:${jxStarColor(star)};">${info.star}<span style="font-size:11px;color:var(--muted);font-weight:normal;margin-left:6px;">${dirTxt}${isCenter ? ' · 入中' : ''}</span></b>
      <div style="font-size:11px;color:var(--muted);margin-top:3px;">${info.beidou}星 · 五行${info.wuxing} · <b style="color:${hc}">${info.ji}</b> · ${info.meaning}</div>
      ${
        dd
          ? `<div style="margin-top:6px;">${dd.desc}</div>
      <div style="margin-top:6px;"><b style="color:var(--luck-ji);">宜　</b>${dd.suit}</div>
      <div style="margin-top:3px;"><b style="color:var(--luck-xiong);">忌　</b>${dd.avoid}</div>
      <div style="margin-top:3px;"><b style="color:var(--gold);">解　</b>${dd.resolve}</div>`
          : ''
      }
    </div>`;
  } else {
    detail = `<div style="font-size:10.5px;color:var(--muted2);text-align:center;padding:9px 0 2px;line-height:1.6;">${fx.desc} · 点任一宫看飞星星曜详情</div>`;
  }

  panel.innerHTML = `<style>
.jxc-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:5px;}
.jxc{min-height:64px;padding:6px 3px;border:1px solid;border-radius:6px;display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:pointer;text-align:center;line-height:1.25;transition:filter .15s;}
.jxc:hover{filter:brightness(1.18);}
.jxc-d{margin-top:10px;padding-top:10px;border-top:1px solid var(--line);font-size:12px;line-height:1.8;color:var(--text);}
</style>
    <div style="display:flex;justify-content:space-between;align-items:baseline;">
      <b style="color:var(--gold);">九星飞布</b>
      <span style="font-size:11px;color:var(--muted);">${fx.desc}</span>
    </div>
    <div style="font-size:10.5px;color:var(--muted2);margin:5px 0 9px;line-height:1.6;">年紫白飞星——值年星入中宫顺飞（中→乾→兑→艮→离→坎→坤→震→巽）。宫位为地理绝对方位，不随住宅朝向。</div>
    <div class="jxc-grid">${cells}</div>
    ${detail}`;
  panel.querySelectorAll('.jxc[data-gong]').forEach((el) => {
    el.addEventListener('click', () => renderJiuxingGrid(el.dataset.gong));
  });
}

let savedSnapshot, building;
const conflict = document.createElement('dialog');
conflict.id = 'saveConflict';
conflict.setAttribute('aria-labelledby','conflictTitle');
conflict.innerHTML = `<h3 id="conflictTitle">图纸已在其他页面更新或删除</h3>
<p>已暂停保存，避免覆盖其他页面的修改。载入最新数据会放弃本页未保存的修改。若要保留本页，请另存副本。</p>
<button id="loadLatest">载入最新数据</button> <button id="keepCopy">另存副本</button>`;
document.body.append(conflict);
conflict.oncancel = e => e.preventDefault();
$('loadLatest').onclick = () => {
  conflict.close();
  openPlan(activeId);
};
$('keepCopy').onclick = () => {
  if (createPlan(uniqueName(planList(),meta.name+' · 冲突副本'), {...currentState(),source:activeId})) conflict.close();
};
function showConflict() {
  $('outlineStatus').hidden = true;
  $('status').textContent = '版本冲突 · 暂停保存';
  if ($('planDialog').open) $('planDialog').close();
  if ($('versionsDialog').open) $('versionsDialog').close();
  if (!conflict.open) conflict.showModal();
  return false;
}
window.addEventListener('storage', e => {
  if (ready && (e.key === planKey(activeId) || e.key === null) && localStorage.getItem(planKey(activeId)) !== savedSnapshot) {
    $('outlineStatus').hidden = true;
    $('status').textContent = '其他页面已更新';
  }
});
function currentState() {
  return {
    version: 4,
    ...meta,
    unitsPerMeter,
    objects: ed.objects,
    center: ed.center,
    doorDir: +$('doorSlider').value,
    buildYear: +$('yearInput').value || 2010,
    rooms,
    rotation: +$('rotSlider').value,
    size: stage.plateScale,
    taijiMode,
    baguaRot,
    flowYear: flowYear === year ? null : flowYear,
    mode,
    layers: [...togWrap.querySelectorAll('input')].map((i) => i.checked),
    alpha: $('alpha').value,
    full: $('full').checked,
    tracing: ed.tracing,
    opacity: String(ed.tracing.opacity),
  };
}
function saveKanyuState() {
  if (!ready) return;
  try {
    const state = updateFloor(building, currentState());
    let backupFailed = false;
    const next = saveIfCurrent(localStorage, activeId, savedSnapshot, state, () => {
      backupFailed = true;
    });
    if (next === null) return showConflict();
    savedSnapshot = next;
    localStorage.setItem('kanyu:active', JSON.stringify(activeId));
    $('status').textContent = backupFailed ? '已保存 · 自动备份失败' : isDemo() ? '示例独立保存' : '已保存到本机';
    return true;
  } catch {
    $('status').textContent = '本机保存失败';
    return false;
  }
}
function read(key) {
  if (!key) return null;
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}
function openPlan(id, reset = false) {
  ready = false;
  const entry = refreshPlans(id);
  endIndex=0;
  savedSnapshot = entry.snapshot;
  building = reset ? undefined : entry.building;
  recovery.attach(activeId,building);
  if (new URL(location.href).searchParams.has('plan')) {
    const url = new URL(location.href);
    url.searchParams.set('plan', activeId);
    history.replaceState(null,'',url);
  }
  const state = reset ? {} : entry.state || {};
  meta = { name: entry.name, source: state.source, imageKey: imageOf(activeId, state) };
  if (meta.imageKey === 'kanyu:image' && !read(meta.imageKey)) meta.imageKey = null;
  unitsPerMeter = state.unitsPerMeter || null;
  const objects = state.objects ?? (isDemo() ? sample() : []);
  $('doorSlider').value = state.doorDir ?? 180;
  $('yearInput').value = state.buildYear || 2010;
  $('rotSlider').value = state.rotation || 0;
  $('sizeSlider').value = state.size || 1;
  $('alpha').value = state.alpha || 0.65;
  $('full').checked = !!state.full;
  flowYear = state.flowYear && Math.abs(state.flowYear - year) <= 10 ? state.flowYear : year;
  baguaRot = state.baguaRot || 0;
  $('baguaRotSlider').value = baguaRot;
  $('baguaRotVal').textContent = baguaRot + '°';
  floorplanImg = null;
  $('restore').hidden = !isDemo();
  $('imageTools').hidden = true;
  ed.load({ objects, center: state.center || { x: 0, y: 0 }, tracing: traceSettings(state.tracing,state.opacity) });
  const saved = state.layers;
  togWrap.querySelectorAll('input').forEach((i, n) => {
    i.checked = Array.isArray(saved) ? saved[n] : (saved?.[LAYER_DEFS[n].key] ?? LAYER_DEFS[n].def);
    i.dispatchEvent(new Event('change'));
  });
  setTaijiMode(state.taijiMode || '后天');
  setMode(state.mode || (objects.length ? 'report' : 'edit'));
  ready = true;
  if (reset || entry.snapshot === null) saveKanyuState();
  else {
    try {
      localStorage.setItem('kanyu:active',JSON.stringify(activeId));
      $('status').textContent = isDemo() ? '示例独立保存' : '已保存到本机';
    } catch { $('status').textContent = '本机存储不可用'; }
  }
  if (!isDemo() && !reset) {
    const src = read(meta.imageKey);
    if (src) loadImage(src);
  }
}
ed.onHoverChange = (hit) => {
  if (mode !== 'edit' || ed.tool !== 'select' || $('hint').classList.contains('warning')) return;
  $('hint').textContent = hit?.object === ed.selected && roomUse.active()
    ? selectedHint()
    : selectionHint(hit, ed.selected) || selectedHint();
};
function canPositionSelection() {
  return movable(ed.selected) && (ed.tool === 'select' || (isOpening(ed.selected) && ed.tool === ed.selected.type));
}
function selectedHint() {
  if (ed.tool === 'select') {
    if (ed.selected?.type === 'wall') return '拖圆点改墙角，拖墙身或用方向键平移';
    if (isItem(ed.selected)) return '拖动贴墙 · Alt 暂停吸附 · 方向键微调';
    if (ed.selected && isOpening(ed.selected)) return '拖动定位 · 方向键微调 · Shift 加快';
    if (ed.selected?.w) return '拖动圆点改宽深，拖动边线调共墙';
    if (ed.selected?.type === 'unassigned') return (unitsPerMeter ? area(ed.selected)+' · ' : '')+'请选择用途';
  }
  return toolHint;
}
ed.onOutlineChange = () => {
  clearTimeout(warningTimer);
  $('hint').classList.remove('warning');
  recovery.save();
  draftControls();
  properties();
  stage.render();
};
function setTool(name) {
  const outlineChanged = name === 'outline' || ed.tool === 'outline';
  clearTimeout(warningTimer);
  $('hint').classList.remove('warning');
  stage.onDraw.cancel();
  ed.tool = name;
  ed.finish();
  if (name === 'outline') ed.selected = null;
  stage.setDrawMode(name !== 'pan');
  if(name === 'select') stage.canvas.style.cursor='default';
  stage.render();
  document
    .querySelectorAll('[data-tool]')
    .forEach((b) => {
      const active=b.dataset.tool === name;
      b.classList.toggle('active',active);
      b.setAttribute('aria-pressed',String(active));
    });
  $('hint').textContent = toolHint =
    mode === 'report'
      ? '点击房间或家具查看分析'
      : mode === 'orient'
        ? name === 'center'
          ? '点击住宅中心'
          : '正北朝上 · 顺时针校准'
        : furniture[name]
          ? '点击放置' + furniture[name].name + ' · R 旋转'
          : {
              select: '点选查看属性，拖动空白处平移',
              measure: '点击两点或拖动，输入已知长度校尺',
              outline: '依次点击墙角，闭合后生成房间',
              room: '拖出矩形，或点左上角输入宽度和进深',
              mark: '点击标注房间中心',
              divider: '沿墙内画虚线，围合后指定用途 · 不阻挡炁流',
              wall: '拖动或逐点连画，点起点后可输入墙长',
              entry: '点击外墙放置唯一入户门',
              door: '点击墙体放置门',
              window: '点击墙体放置窗户',
              erase: '点擦整段 · 沿墙拖动局部拆除 · 红色为拆除范围',
              pen: '拖动自由绘制',
              pan: '拖动画布',
            }[name];
  draftControls();
  if(outlineChanged) { recovery.sync(); properties(); }
}
function draftControls() {
  precise.sync();
  const pendingTitle = roomUse.sync(mode === 'edit');
  $('plus').title = mode === 'edit' && ed.tool === 'select' && ed.selected ? '围绕选中对象放大' : '放大';
  const { undo, redo } = ed.history();
  $('undo').disabled = !undo;
  $('redo').disabled = !redo;
  const outline = ed.tool === 'outline';
  $('outlineStatus').hidden = !(outline && ed.anchor && ['已保存到本机', '示例独立保存'].includes($('status').textContent));
  $('finishPath').hidden = !(ed.anchor || ed.measurement || outline);
  $('finishPath').textContent = outline ? '取消' : '结束';
  $('measureForm').hidden = !ed.measurement;
  $('scaleStatus').textContent = unitsPerMeter ? '已校尺 · 测距' : '未校尺 · 去校准';
  if (mode !== 'edit' || $('hint').classList.contains('warning')) return;
  $('modeTitle').textContent = outline ? '异形房间' : pendingTitle || tools[ed.tool]?.[0] || furniture[ed.tool]?.name || '编辑';
  if(outline) {
    const count=ed.outline.points.length;
    $('hint').textContent = count ? count+' 个角 · '+(recovery.error() ? '草稿未保存' : ed.outline.chosen() ? '暂存中，待闭合' : '点击下一墙角') : toolHint;
    return;
  }
  if (ed.measurement) {
    const len = distance(ed.measurement.a, ed.measurement.b);
    $('hint').textContent='测得 ' + lengthLabel(len,unitsPerMeter);
    $('measuredMeters').value=unitsPerMeter ? +(len/unitsPerMeter).toFixed(4) : '';
  } else {
    $('hint').textContent = ed.anchor
      ? (ed.tool === 'measure' ? '点击终点完成测距' : ed.tool==='room' ? '点击对角或输入宽度和进深' : '点击下一墙角或输入长度')
      : selectedHint();
  }
}
function setMode(next) {
  finding = null;
  stage.onDraw.cancel();
  mode = next;
  wrap.querySelectorAll('aside').forEach((el) => (el.scrollTop = 0));
  if (matchMedia('(max-width:880px)').matches) window.scrollTo(0, 0);
  $('undo').hidden = $('redo').hidden = mode !== 'edit';
  wrap.dataset.view = mode;
  nav.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  $('modeTitle').textContent = { edit: '户型编辑', orient: '坐向校准', report: '宅局总览' }[mode];
  stage.setLayerVisible('定向', mode === 'orient');
  setTool(mode === 'edit' ? 'select' : 'pan');
  rerender();
  fit();
}
function area(o) {
  return ((o.rings ? areaOf(o.rings) : o.w * o.h) / unitsPerMeter ** 2).toFixed(1) + ' ㎡';
}
function properties() {
  if (ed.tool === 'outline' && mode === 'edit') {
    outlineProperties($('properties'),ed.outline,unitsPerMeter,$('type').selectedOptions[0].textContent);
    return;
  }
  const o = ed.selected;
  const unit = unitsPerMeter ? '米' : '图纸单位';
  const bound = o && isOpening(o) && binding(ed.objects, o);
  if (isItem(o)) {
    itemProperties(ed, data, stage.rotation, unitsPerMeter);
    if (mode === 'edit') installPositionPanel($('properties'), ed, stage.rotation, unitsPerMeter);
    return;
  }
  $('properties').innerHTML =
    '<h3>对象属性</h3>' +
    (o
      ? `
    <b>${title(o)}</b>
    ${o.rings ? '<p>墙体围合 · ' + (unitsPerMeter ? area(o) + ' · ' : '') + '拖动已选墙的端点可调整相连墙角。分割或合并后请重新确认用途。</p>' : ''}
    ${ROOM_TYPES[o.type] || o.rings ? '<select aria-label="指定房间用途" id="changeType">' + (o.rings ? '<option value="unassigned">待定 · 选择用途</option>' : '') + types + '</select>' : ''}
    ${mode === 'edit' && (o.w || o.rings) ? '<button id="splitRoom">分割房间</button>' : ''}
    ${o.w ? '<p>宽 × 高（' + unit + '）</p><div class="pair"><input type="number" id="width" step="any" min="0"><input type="number" id="height" step="any" min="0"></div>' : ''}
    ${isOpening(o) ? '<label>开口宽度（' + (unitsPerMeter ? '米' : '图纸单位') + '）<input id="spanInput" type="number" step="any" min="0" value="' + +(openingSpan(o) / (unitsPerMeter || 1)).toFixed(4) + '"></label>' : ''}
    ${o.type === 'wall' ? '<label>墙长（' + unit + '）<input type="number" id="wallLength" step="any" min="0" value="' + +(Math.hypot(o.x2 - o.x, o.y2 - o.y) / (unitsPerMeter || 1)).toFixed(4) + '"></label><p>改长度时固定起点。拖墙身会平移相连的同一直线墙段，按住 Alt 再拖可单独移动。</p>' : ''}
    ${mode === 'edit' && o.type === 'wall' && !o.virtual ? '<button id="reshapeWall">局部改墙 · 折点与凹凸</button>' : ''}
    ${o.w ? '<p>拖边线可联动相邻房间。需要折点或凹凸时，先点击「转换为共用墙」，再选中墙段。</p>' : ''}
    ${isOpening(o) ? '<p>' + (bound ? '已绑定墙边，移动墙体时保持相对位置。' : '未绑定，拖到墙线上即可吸附。') + '按住 Alt 拖动可解除绑定。</p>' : ''}
    ${o.type === 'door' || o.type === 'entry' ? '<div class="pair"><button id="swing">反向开启</button><button id="flip">换铰链侧</button></div><p>圆点标出铰链，虚线弧表示开启范围。开向不影响宅向。</p>' : ''}
    ${bound ? '<button id="detach">解除绑定</button>' : ''}
    ${o.angle != null && !bound ? '<button id="turn">旋转 90°</button>' : ''}
    ${o.type === 'wall' ? '<button id="switchBoundary">' + (o.virtual ? '转为实体墙' : '拆墙并保留分区') + '</button>' : ''}
    ${o.type === 'wall' && !o.virtual ? '<label>墙厚<input id="thickness" type="number" min="1" max="24" value="' + (o.thickness || 5) + '"></label>' : ''}
    <button id="remove">${o.rings ? '清除用途' : '删除对象'}</button>`
      : '<p>点选房间、墙或门窗后可修改属性。</p>');
  if (o?.w || o?.type === 'wall') {
    const length = o.w || Math.hypot(o.x2 - o.x, o.y2 - o.y);
    $('remove').insertAdjacentHTML(
      'beforebegin',
      `
      <details id="scalePanel"><summary>比例尺 · ${unitsPerMeter ? '已校准' : '未校准'}</summary>
      <p>输入此${o.w ? '房间宽度' : '墙段长度'}的实测值，校准整张图纸。</p>
      <label>实际长度（米）<input id="meters" type="number" min="0.01" max="10000" step="0.01" value="${unitsPerMeter ? (length / unitsPerMeter).toFixed(2) : ''}"></label>
      <button id="calibrate">校准全图</button> <button id="clearScale">清除</button></details>
      ${unitsPerMeter && o.w ? '<p>矩形面积约 ' + area(o) + '，未扣墙厚。</p>' : ''}`,
    );
    $('calibrate').onclick = () => {
      const input = $('meters');
      if (!input.value || !input.reportValidity() || !length) return;
      ed.calibrate(length / +input.value);
    };
    $('clearScale').onclick = () => {
      ed.calibrate(null);
    };
  }
  if (!o) return;
  if (mode === 'edit') installPositionPanel($('properties'), ed, stage.rotation, unitsPerMeter);
  $('remove').onclick = ed.remove;
  if ($('splitRoom')) $('splitRoom').onclick = openSplit;
  if ($('reshapeWall')) $('reshapeWall').onclick = openReshape;
  const gap = mode === 'edit' && wallGap(ed.objects, o, unitsPerMeter, looseEnds);
  if (gap) {
    const join = document.createElement('button');
    join.id = 'closeWallGap';
    join.textContent = '补齐墙角 · ' + lengthLabel(gap.total, unitsPerMeter);
    join.title = '沿墙延伸到交点，补齐后可撤销';
    join.onmouseenter = join.onfocus = () => {
      if (ed.busy()) return;
      ed.guide = {a:gap.patches[0].from, b:{...gap.b,kind:'接到邻墙'},preview:true,join:true};
      stage.render();
    };
    join.onmouseleave = join.onblur = () => {
      if (ed.guide?.join) {ed.guide = null; stage.render();}
    };
    join.onclick = ed.closeGap;
    $('switchBoundary').before(join);
  }
  if ($('switchBoundary')) $('switchBoundary').onclick = ed.toggleDivider;
  if ($('spanInput'))
    $('spanInput').onchange = (e) => {
      const span = +e.target.value * (unitsPerMeter || 1);
      const max = bound
        ? Math.min(1280, Math.hypot(bound.line[2] - bound.line[0], bound.line[3] - bound.line[1]))
        : 1280;
      if (!Number.isFinite(span) || span < 1 || span > max + 1e-6) {
        e.target.value = openingSpan(o) / (unitsPerMeter || 1);
        e.target.setCustomValidity(
          '开口宽度需在 ' + +(1 / (unitsPerMeter || 1)).toFixed(4) + ' 至 ' + +(max / (unitsPerMeter || 1)).toFixed(4) + unit + '之间，且不能超过绑定墙长',
        );
        e.target.reportValidity();
        e.target.oninput = () => e.target.setCustomValidity('');
        return;
      }
      const resized = { ...o, span };
      fitOpening(ed.objects, resized);
      const issue = openingIssue(ed.objects, resized, o);
      if (issue) {
        e.target.value = openingSpan(o) / (unitsPerMeter || 1);
        e.target.setCustomValidity(issue + '，请先移动门窗或减小宽度');
        e.target.reportValidity();
        e.target.oninput = () => e.target.setCustomValidity('');
        return;
      }
      ed.change(() => Object.assign(o, resized));
    };
  if ($('wallLength'))
    $('wallLength').onchange = (e) => {
      const n = +e.target.value * (unitsPerMeter || 1);
      if (n >= 4 && Number.isFinite(n)) setLength(ed, o, n);
      else properties();
    };
  if ($('detach')) $('detach').onclick = () => ed.change(() => (o.detached = true));
  if ($('swing')) {
    const changeSwing = (hinge) => ed.change(() => {
      o.reverseSwing = !doorSwingSide(o, ed.objects);
      if (hinge) o.angle = normalize(o.angle + 180);
    });
    $('swing').onclick = () => changeSwing(false);
    $('flip').onclick = () => changeSwing(true);
  }
  if ($('turn')) $('turn').onclick = () => ed.change(() => (o.angle = (o.angle + 90) % 360));
  if ($('thickness'))
    $('thickness').onchange = (e) =>
      ed.change(() => (o.thickness = Math.min(24, Math.max(1, +e.target.value))));
  if ($('changeType')) {
    $('changeType').value = o.type;
    $('changeType').onchange = (e) => {
      if (ed.selected === o) ed.assignRoom(e.target.value);
    };
  }
  if (o.w)
    for (const [id, key] of [
      ['width', 'w'],
      ['height', 'h'],
    ]) {
      $(id).value = +(o[key] / (unitsPerMeter || 1)).toFixed(4);
      $(id).onchange = (e) => {
        const n = +e.target.value * (unitsPerMeter || 1);
        if (!Number.isFinite(n) || n < 15) {
          properties();
          return;
        }
        ed.change(() =>
          beginEdit(ed.objects, o).resize(key === 'w' ? 1 : 2, (key === 'w' ? o.x : o.y) - o[key] / 2 + n),
        );
      };
    }
}
function breakdown(j) {
  if (!j.parts)
    return (
      '<p class="reason">点位标注 · ' +
      j.baseReasons.join('，') +
      '<br>' +
      flowYear +
      ' 年 · ' +
      (j.annualReasons.join('、') || '无额外提示') +
      '</p>'
    );
  const color = (p) => sectorColors[order.indexOf(p.gong)];
  return `<div class="coverage">
    <b>面积分布 · ${j.parts.length} 宫</b>
    <div class="shares">${j.parts.map((p) => `<i style="flex:${p.share};background:${color(p)}"></i>`).join('')}</div>
    ${j.parts
      .map(
        (
          p,
        ) => `<details><summary><i style="background:${color(p)}"></i>${p.gong}宫 · ${palaceOf(p.gong)?.info.name || '中央'} <strong>${p.percent}</strong></summary>
    <p>${p.baseReasons.join('<br>')}<br>${flowYear} 年 · ${p.annualReasons.join('、') || '无额外提示'}</p></details>`,
      )
      .join('')}
    <p>按面积加权的原始分　${j.basePts.toFixed(1)}<br>展开各宫查看依据与流年提示。</p>
  </div>`;
}

function selectItem(item) {
  finding = null;
  ed.selected = item;
  if (mode === 'edit') {
    setTool('select');
    if (item) revealRoom(stage, ed.center, item);
  }
  properties();
  report();
  stage.render();
  const target = mode === 'edit' ? $('properties') : $('items').querySelector('.itemDetail');
  target?.scrollIntoView({ block: 'nearest' });
}
function report() {
  if (mode === 'report')
    renderLayout($('layoutPanel'), data.layout, finding, (row) => {
      ed.selected = null;
      finding = row;
      if (row) fit();
      stage.render();
      report();
      if (row) $('layoutPanel').querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
    });
  itemList(ed, data, mode, (item) => selectItem(item === ed.selected ? null : item));
  const s = data.score,
    [base, layout] = s.groups.basePans;
  const door = data.bazhai.doorGua;
  const direction = door ? door + '宫 · ' + palaceOf(door).info.name : '未定位';
  $('orientation').innerHTML =
    `<h3>坐向核对</h3><b>${data.bazhai.zuoGua}宅 · ${$('doorInfo').textContent}</b><p>入户门　${direction}</p><p>请在建立户型中放置入户门。门位由门与中心的相对位置判定。</p>`;
  $('scorePanel').innerHTML =
    `<h3>${s.missing.length ? '基础参考' : '宅局参考指数'}<small>${data.bazhai.zuoGua}宅 · ${data.xuankong.yun}运</small></h3>
  <div class="score"><strong>${s.missing.length === 3 ? '—' : s.score}</strong> / 100 <em>${s.missing.length === 3 ? '尚未评估' : s.level}</em></div>
  <p>${s.missing.length ? '待标注或校准　' + s.missing.join('、') : '门位、主卧、厨房已纳入'}</p>
  ${[base, layout].map((l) => `<div class="meter">${l.name}<progress max="100" value="${l.score ?? 0}"></progress><b>${l.score ?? '—'}</b></div>`).join('')}
  <details><summary>计分依据</summary><p>${base.note} · ${base.weight}%<br>布局 ${layout.weight}% · ${layout.note}<br>入户门、主卧、厨房按 1 ∶ 0.75 ∶ 0.75 加权，缺项不计。房间先按各宫面积加权，原始分按 −25 到 +25 换算为百分制。其余房间单独解读。流年不影响总分。</p></details>
  <p>传统文化规则参考，不能衡量住宅质量。</p>`;
  $('annual').innerHTML = `<h3>流年提示 <select id="flow">${Array.from(
    { length: 21 },
    (_, i) => year - 10 + i,
  )
    .map((y) => '<option>' + y + '</option>')
    .join(
      '',
    )}</select></h3><b>${data.yearFx.desc}</b><p>${door ? s.groups.flowYear[0].note : '门位待确认'} · 不计入总分</p>`;
  $('flow').value = flowYear;
  $('flow').onchange = (e) => {
    flowYear = +e.target.value;
    rerender();
  };
  const pending = ed.pendingRooms();
  const objects = [...ed.objects.filter((o) => ROOM_TYPES[o.type]), ...pending];
  $('listTitle').textContent = (mode === 'report' ? '空间解读' : '房间列表') + '　' + objects.length;
  $('list').innerHTML =
    (mode === 'report' ? '<p>入户门　' + direction + '</p>' : '') +
      (pending.length ? '<p>已识别 ' + pending.length + ' 个待定区域，指定用途后参与分析。</p>' : '') +
      pending
        .map(
          (o, i) =>
            `<button class="roomRow ${ed.selected === o ? 'active' : ''}" data-i="${rooms.length + i}">待定区域 ${i + 1}<span>指定用途</span> ›</button>`,
        )
        .join('') +
      rooms
        .map((r, i) => {
          const j = judgeRoom(r, data.bazhai, data.yearFx, innerR),
            active = objects[i] === ed.selected;
          return `<button class="roomRow ${active ? 'active' : ''}" data-i="${i}">${title(r)}<span>${mode === 'edit' ? (r.w || r.rings ? (unitsPerMeter ? area(r) : '区域') : '点位') : j.gong + '宫 · ' + (palaceOf(j.gong)?.info.name || '中央') + (j.parts ? '　' + j.parts[0].percent : '')}</span> ›</button>
    ${active && mode === 'report' ? breakdown(j) : ''}`;
        })
        .join('') || '<p>用房间工具框选区域，或直接标注中心点。</p>';
  $('list')
    .querySelectorAll('button')
    .forEach(
      (b) =>
        (b.onclick = () => {
          const o = objects[+b.dataset.i];
          finding = null;
          if (o.type === 'unassigned') {
            if (mode !== 'edit') setMode('edit');
            selectPending(o);
            return;
          }
          ed.selected = o === ed.selected ? null : o;
          if (mode === 'edit') {
            setTool('select');
            if (ed.selected) revealRoom(stage, ed.center, ed.selected);
          }
          stage.render();
          properties();
          report();
          if (mode === 'report')
            $('list').querySelector('.coverage')?.scrollIntoView({ block: 'nearest' });
        }),
    );
}
let lastSelection = null;
function rerender() {
  trace.sync();
  for (const o of ed.objects) if (!o.uid) o.uid = newId();
  looseEnds = mode === 'edit' ? freeEnds(ed.objects) : [];
  $('wallCheck').hidden = !looseEnds.length;
  $('wallCheck').textContent = looseEnds.length + ' 个自由墙端 · 逐个定位 ›';
  $('sharedWalls').hidden = !ed.objects.some(o => o.w);
  $('wallGuide').hidden = $('sharedWalls').hidden;
  const deg = +$('doorSlider').value,
    build = +$('yearInput').value || 2010;
  stage.rotation = (+$('rotSlider').value * Math.PI) / 180;
  draftControls();
  stage.plateScale = +$('sizeSlider').value;
  $('sizeVal').textContent = Math.round(stage.plateScale * 100) + '%';
  $('rotVal').textContent = $('rotSlider').value + '°';
  const analysis = analyzeState({
    objects: ed.objects,
    center: ed.center,
    doorDir: deg,
    buildYear: build,
    rotation: +$('rotSlider').value,
    size: stage.plateScale,
    flowYear,
  });
  rooms = analysis.rooms;
  Object.assign(data, analysis);
  if (ed.tool === 'outline' && ed.selected?.rings) setTool('select');
  if (isItem(ed.selected) && Object.hasOwn(furniture, ed.tool)) setTool('select');
  if (mode === 'edit' && ed.selected?.type==='unassigned' && (ed.tool==='wall'||ed.tool==='divider')) {
    setTool('select');
    $('hint').textContent = selectedHint();
  }
  if (mode === 'edit' && ed.selected && lastSelection !== ed.selected) {
    if (roomUse.active()) roomUse.reveal(ed.selected);
    if (isItem(ed.selected) || isOpening(ed.selected) || (ed.tool === 'select' && ed.selected.type === 'wall'))
      requestAnimationFrame(() => $('properties').scrollIntoView({ block: 'start' }));
  }
  lastSelection = ed.selected;
  if (mode === 'report') {
    const index = finding ? data.layout?.map((g) => g.rows.indexOf(finding)) : [];
    data.layout = checkLayout(ed.objects, unitsPerMeter);
    const group = index?.findIndex((i) => i >= 0);
    finding = group >= 0 ? data.layout[group].rows[index[group]] : null;
  }

  $('doorInfo').textContent = deg + '° · ' + data.xuankong.zuoshan + '山' + data.xuankong.chaoxiang + '向';
  $('stats').textContent =
    (rooms.length + ed.objects.filter(o=>o.rings && o.type==='unassigned').length) + (ed.objects.some(o=>o.virtual) ? ' 个功能区　·　' : ' 个房间　·　') + data.bazhai.zuoGua + '宅　·　' + $('doorInfo').textContent;
  stage.render();
  renderInfoPanel();
  renderDescPanels();
  renderCompass();
  renderBazhaiGrid();
  renderJiuxingGrid();
  properties();
  report();
  return saveKanyuState();
}

function loadImage(src) {
  const img = new Image();
  img.onload = () => {
    if (isDemo() || read(meta.imageKey) !== src) return;
    floorplanImg = img;
    $('imageTools').hidden = false;
    fit();
  };
  img.onerror = () => alert('无法读取图片，请更换底图');
  img.src = src;
}
function planList() {
  let storage;
  try {
    storage = localStorage;
  } catch {}
  return availablePlans(storage);
}
function refreshPlans(id) {
  const rows = planList();
  $('plan').replaceChildren(...rows.map((p) => new Option(p.name, p.id)));
  const plan = rows.find((p) => p.id === id) || rows[0];
  activeId = plan.id;
  $('plan').value = activeId;
  $('plan').title = plan.name;
  $('deletePlan').hidden = activeId === 'demo' || activeId === 'mine';
  $('renamePlan').hidden = activeId === 'demo';
  return plan;
}
function requireSave() {
  if (saveKanyuState()) return true;
  if (conflict.open) return false;
  alert('未能保存当前方案，请检查本机存储空间。图纸仍在当前页面。');
  return false;
}
function createPlan(name, source, restoring=false) {
  const id = newId();
  try {
    const record = restoring || source?.floors ? source : updateFloor(source?.source === activeId ? building : null, source || {});
    localStorage.setItem(planKey(id), JSON.stringify({...record, name, mode:'edit'}));
  } catch {
    alert('存储空间不足，未创建方案。原方案仍保留。');
    return false;
  }
  openPlan(id);
  return true;
}
function setImage(key) {
  const previous = meta.imageKey;
  const settings = ed.tracing;
  meta.imageKey = key;
  ed.tracing = traceSettings();
  if (!requireSave()) {
    meta.imageKey = previous;
    ed.tracing = settings;
    return false;
  }
  ed.resetHistory();
  trace.sync();
  draftControls();
  releaseImage(localStorage, previous);
  return true;
}
$('floorInput').onchange = (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const id = activeId;
  const reader = new FileReader();
  reader.onload = async () => {
    const img = new Image();
    img.src = reader.result;
    try {
      await img.decode();
    } catch {
      alert('无法读取图片，请更换底图');
      return;
    }
    if (id !== activeId) return;
    if (!requireSave()) return;
    if (!isDemo() && read(meta.imageKey) && !confirm('替换当前方案的底图？已有标注将保留。')) return;
    const key = 'kanyu:img:' + newId();
    try {
      localStorage.setItem(key, JSON.stringify(reader.result));
    } catch {
      alert('存储空间不足，请压缩图片后重试');
      return;
    }
    if (isDemo()) {
      if (
        !createPlan(uniqueName(planList(), file.name.replace(/\.[^.]+$/, '').slice(0, 32) || '新户型'), {
          objects: [],
          imageKey: key,
        })
      )
        localStorage.removeItem(key);
    } else if (setImage(key)) {
      loadImage(reader.result);
      setMode('edit');
    } else localStorage.removeItem(key);
  };
  reader.readAsDataURL(file);
};
$('removeImage').onclick = () => {
  if (!confirm('移除当前方案的底图并保留绘制内容？') || !setImage(null)) return;
  floorplanImg = null;
  $('imageTools').hidden = true;
  fit();
};
$('plan').onchange = (e) => {
  const id = e.target.value;
  if (requireSave()) openPlan(id);
  else $('plan').value = activeId;
};
$('restore').onclick = () => {
  if (confirm('恢复示例的初始布局？') && requireSave()) openPlan('demo', true);
};
$('simulatePlan').onclick = () => {
  if (!requireSave()) return;
  const target=new URL('qiliu.html',location.href);
  target.searchParams.set('kanyu',activeId);
  location.assign(target.href);
};
installVersions({
  current: () => ({id:activeId,name:meta.name,snapshot:savedSnapshot}),
  save: requireSave,
  create: (name,state) => createPlan(name,state,true),
});
installPlans({
  plans: planList,
  current: () => planList().find((p) => p.id === activeId),
  save: requireSave,
  create: createPlan,
  rename: (name) => {
    const old = meta.name;
    meta.name = name;
    if (!requireSave()) {
      meta.name = old;
      return false;
    }
    refreshPlans(activeId);
    return true;
  },
  remove: (id) => {
    if (id === 'mine' || id === 'demo') return;
    const key = meta.imageKey,
      source = meta.source;
    if (id !== activeId || localStorage.getItem(planKey(id)) !== savedSnapshot) return showConflict();
    localStorage.removeItem(planKey(id));
    clearPlanVersions(localStorage,id,building);
    recovery.remove(id);
    releaseImage(localStorage, key);
    openPlan(source || 'demo');
  },
});
nav.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
function focusObject(o,p=bounds([o])) {
  ed.selected=o;
  setTool('select');
  const x=p.x-ed.center.x,y=p.y-ed.center.y,r=stage.rotation;
  stage.offsetX=-(x*Math.cos(r)-y*Math.sin(r))*stage.scale;
  stage.offsetY=-(x*Math.sin(r)+y*Math.cos(r))*stage.scale;
  stage.viewAdjusted=true;
  properties();
  stage.render();
}
let endIndex=0;
$('wallCheck').onclick=()=>{
  if (!looseEnds.length) return;
  const i=endIndex++ % looseEnds.length, p=looseEnds[i];
  const wall=ed.objects.find(o=>o.uid===p.uid);
  if (!wall) return;
  focusObject(wall,p);
  $('hint').textContent=(i+1)+' / '+looseEnds.length+' · 拖动橙圈处的端点连接墙体，开放隔墙可忽略';
};
$('sharedWalls').onclick = () => {
  if (!confirm('将当前图纸的所有矩形房间转为墙线，合并重合边。转换后请拖动墙体调整房间，分割或合并的空间需重新指定用途。可撤销。')) return;
  if (ed.convertRooms()) setTool('select');
};
document.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => {
  if (b.dataset.tool === 'outline') return recovery.open();
  if (b.dataset.tool === 'divider' && ed.objects.some(o=>o.w)) {
    if (!confirm('绘制分区线需要先将矩形房间转换为共用墙。转换后可拖动墙体调整房间，操作可撤销。') || !ed.convertRooms()) return;
  }
  setTool(b.dataset.tool);
});
$('type').value = 'living';
$('type').onchange = () => {
  if (ed.tool === 'outline') ed.onOutlineChange();
  // 已在画房间时只切换新房间的用途，保留首个角点和已输入的宽深。
  else if (ed.tool !== 'mark' && ed.tool !== 'room') setTool('room');
};
$('jumpPanel').onclick=()=>{
  if (window.scrollY>80) window.scrollTo(0,0);
  else $('properties').scrollIntoView({block:'start'});
};
window.addEventListener('scroll',()=>{ $('jumpPanel').textContent=window.scrollY>80?'工具':'属性'; }, {passive:true});
$('snap').onchange = e => {ed.snap=e.target.checked; trace.sync(); stage.render();};
$('ortho').onchange = e => {ed.ortho=e.target.checked;};
$('finishPath').onclick = () => {
  const cancelOutline = ed.tool === 'outline';
  setTool('select');
  if (cancelOutline) recovery.clear();
};
$('scaleStatus').onclick = () => setTool('measure');
$('measureForm').onsubmit = e => {
  e.preventDefault();
  if (!ed.measurement || !e.target.reportValidity()) return;
  const units=distance(ed.measurement.a,ed.measurement.b)/Number($('measuredMeters').value);
  setTool('select');
  ed.calibrate(units);
};
$('autoCenter').onclick = () => {
  ed.recenter();
  fit();
};
$('center').onclick = () => setTool('center');
$('undo').onclick = ed.undo;
$('redo').onclick = ed.redo;
$('fit').onclick = () => { if (!ed.busy()) fit(); };
$('plus').onclick = () => zoom(stage.scale * 1.15);
$('minus').onclick = () => zoom(stage.scale / 1.15);
$('expand').onclick = () => wrap.classList.toggle('expanded');
for (const id of ['rotSlider', 'sizeSlider', 'doorSlider', 'full', 'alpha'])
  $(id).oninput = rerender;
$('yearInput').onchange = (e) => {
  e.target.value = Math.min(2223, Math.max(1864, Math.round(+e.target.value || 2010)));
  rerender();
};
togWrap.onchange = saveKanyuState;
window.addEventListener('keydown', (e) => {
  if ($('versionsDialog').open || $('splitDialog').open || $('reshapeDialog').open) return;
  if (e.key === 'Escape' && roomUse.active() && !conflict.open && !$('planDialog').open && !ed.busy()) {
    e.preventDefault();
    roomUse.dismiss();
    return;
  }
  if (e.key === 'Escape' && ed.tool === 'outline' && !document.querySelector('dialog[open]')) {
    $('finishPath').click();
    return;
  }
  if (e.key === 'Escape' && ed.measurement && !conflict.open) {setTool('select');return;}
  if (conflict.open || $('planDialog').open || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  if (e.key === 'Escape') {
    if (ed.busy() || ed.anchor) {
      stage.onDraw.cancel();
      setTool('select');
      return;
    }
    stage.onDraw.cancel();
    if (finding) {
      finding = null;
      report();
    }
    wrap.classList.remove('expanded');
    setTool(mode === 'edit' ? 'select' : 'pan');
  }
  if (mode !== 'edit' || ed.busy() || precise.type(e)) return;
  if (ed.tool === 'outline' && ed.anchor && !e.isComposing && !e.target.isContentEditable) {
    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      if (!e.repeat) ed.undo();
      return;
    }
    if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') {
      e.preventDefault();
      ed.outline.close();
      return;
    }
  }
  if (canPositionSelection() && Object.hasOwn(directions, e.key) &&
      !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && !e.target.isContentEditable && !e.defaultPrevented) {
    e.preventDefault();
    ed.moveSelected({ kind: 'nudge', key: e.key, fast: e.shiftKey, repeat: e.repeat });
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='d' && isItem(ed.selected)) {
    e.preventDefault();
    if (!e.repeat) duplicateSelection(ed);
    return;
  }
  if (e.key === 'Enter' && ed.anchor && e.target.tagName!=='BUTTON') {
    setTool('select');
    return;
  }
  if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey && isItem(ed.selected)) {
    ed.change(() => (ed.selected.angle = normalize(ed.selected.angle + 45)));
  }
  if (e.key === 'Delete') ed.remove();
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    e.shiftKey ? ed.redo() : ed.undo();
  }
});
$('stage').onclick = (e) => {
  if (stage._didDrag || mode !== 'report') return;
  const p = stage.screenToRotateLayer(e.clientX, e.clientY);
  finding = null;
  ed.selected = pick(ed.objects, { x: p.x + ed.center.x, y: p.y + ed.center.y }, 1);
  if (isItem(ed.selected)) {
    selectItem(ed.selected);
    return;
  }
  if (ed.selected?.type === 'unassigned') {
    setMode('edit');
    roomUse.reveal(ed.selected);
    stage.render();
    return;
  }
  if (ed.selected && ROOM_TYPES[ed.selected.type]) {
    stage.render();
    report();
    ($('list').querySelector('.coverage') || $('list').querySelector('.active'))?.scrollIntoView({
      block: 'nearest',
    });
    return;
  }
  const { x, y } = stage.screenToDisk(e.clientX, e.clientY);
  if (stage.layers.find((l) => l.name === '八宅').visible && Math.hypot(x, y) < layerSize / 2 + 42) {
    $('grids').open = true;
    renderBazhaiGrid(posToGong(x, y, innerR));
    $('grids').scrollIntoView({ block: 'nearest' });
  }
  stage.render();
  report();
};
const requestedPlan = new URLSearchParams(location.search).get('plan');
openPlan(requestedPlan && planList().some(p=>p.id===requestedPlan)?requestedPlan:read('kanyu:active') || (read('kanyu:state') ? 'mine' : 'demo'));
const returnQuery = new URLSearchParams(location.search);
if (returnQuery.get('edit') === '1' && activeId === requestedPlan) {
  setMode('edit');
  if (returnQuery.get('calibrate') === '1') setTool('measure');
  else {
    const uid = returnQuery.get('focus');
    const target = uid && ed.objects.find(o => o.uid === uid);
    if (target) {
      focusObject(target, looseEnds.find(p=>p.uid===target.uid));
      $('hint').textContent = '已定位' + title(target) + '，拖动或修改属性后重新模拟';
    }
  }
  const url = new URL(location.href);
  for (const key of ['edit','focus','calibrate']) url.searchParams.delete(key);
  history.replaceState(null,'',url);
}
setCompassMode('luopan');
updateSky();

// 点火屏退场：盘面首渲染完成（双 rAF 确保像素已上屏）后淡出移除；#boot 由 kanyu.html 提供，零 JS 也能显示慢网提示
const _boot = document.getElementById('boot');
if (_boot)
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      _boot.classList.add('hide');
      setTimeout(() => _boot.remove(), 600);
    }),
  );
