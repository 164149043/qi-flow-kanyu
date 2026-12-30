import { templates, uniqueName, compareGroups, summarize } from './plans.js';
import { bounds } from './model.js';
import { paintPlan } from './paint.js';
import { drawFinding } from './layout-panel.js';

const $ = (id) => document.getElementById(id);
export function thumbnail(canvas, state, scale) {
  const c = canvas.getContext('2d'),
    objects = state.objects;
  const b = bounds(objects);
  const s = scale || Math.min((canvas.width - 56) / (b.w || 1), (canvas.height - 45) / (b.h || 1), 4);
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.save();
  c.translate(canvas.width / 2, canvas.height / 2);
  c.scale(s, s);
  c.translate(-b.x, -b.y);
  paintPlan(c, objects, null, 0, false, 1, s);
  c.restore();
  return b;
}
function compareView(base, current) {
  const a = summarize(base),
    b = summarize(current);
  const metric = base.unitsPerMeter > 0 && current.unitsPerMeter > 0;
  const relative = metric ? base.unitsPerMeter / current.unitsPerMeter : 1;
  const scale = Math.min(
    560 / Math.max(1, a.box.w, b.box.w * relative),
    340 / Math.max(1, a.box.h, b.box.h * relative),
  );
  const results = compareGroups(a, b);
  const panel = $('comparison');
  const col = (s, id) => `<div><canvas id="${id}" width="620" height="390"></canvas>
    <div class="planStats"><strong>${s.score.missing.length === 3 ? '—' : s.score.score}</strong> 参考分 <span>${s.flags} 处关注 · 已查 ${s.layout.filter((g) => !g.missing).length}/${s.layout.length} 项</span></div>
    <p>${s.rooms} 个房间 · ${s.items.length} 件家具${s.items.some((t) => t.warnings.length) ? ' · ' + s.items.filter((t) => t.warnings.length).length + ' 件需核对' : ''}</p>
    <p>${s.score.missing.length ? '缺少 ' + s.score.missing.join('、') : '门位、主卧、厨房齐全'}</p></div>`;
  const different =
    ['doorDir', 'buildYear', 'rotation', 'size'].some((k) => (base[k] ?? null) !== (current[k] ?? null)) ||
    ['x', 'y'].some((axis) => (base.center?.[axis] ?? 0) !== (current.center?.[axis] ?? 0));
  panel.innerHTML = `<div class="planPair">${col(a, 'beforePlan')}${col(b, 'afterPlan')}</div>
  <p>${different ? '定盘参数或中心点不同，请分别核对。' : ''}${metric ? '按实际比例对照' : '按图纸单位对照，实际尺寸待校准'}，隐藏底图和盘面。形势检查不计入参考分。点击检查项可对照标记。</p>
  <div class="diffRow diffHeader"><span>形势检查</span><span>原方案</span><span>当前方案</span></div>
  ${results
    .map(
      (
        r,
        i,
      ) => `<button class="diffRow" data-diff="${i}" aria-pressed="false"><b>${r.name}</b><span>${r.from}</span><span>${r.to}</span></button>
    ${r.missing ? `<p>资料不足 · ${r.missing}</p>` : r.changes.map((t) => `<p class="diffText"><b>${t.status}</b>　${t.label}</p>`).join('')}`,
    )
    .join('')}
  <details><summary>家具位置、朝向与冲突</summary><div class="planPair">${[a, b].map((s) => `<div>${s.items.map((t) => `<p>${t.room} · ${t.name}　${t.degrees}°<br>${t.position}　${t.warnings.join('、')}</p>`).join('') || '未摆放家具'}</div>`).join('')}</div></details>`;
  function paint(i) {
    for (const [id, state, report] of [
      ['beforePlan', base, a],
      ['afterPlan', current, b],
    ]) {
      const cv = $(id);
      const center = thumbnail(cv, state, id === 'beforePlan' ? scale : scale * relative);
      if (i == null) continue;
      for (const row of report.layout[i].rows)
        drawFinding(
          cv.getContext('2d'),
          row,
          {
            w: cv.width,
            h: cv.height,
            scale: id === 'beforePlan' ? scale : scale * relative,
            offsetX: 0,
            offsetY: 0,
            rotation: 0,
          },
          center,
        );
    }
    panel
      .querySelectorAll('[data-diff]')
      .forEach((t) => t.setAttribute('aria-pressed', String(+t.dataset.diff === i)));
  }
  panel.querySelectorAll('[data-diff]').forEach(
    (btn) =>
      (btn.onclick = () => {
        paint(btn.getAttribute('aria-pressed') === 'true' ? null : +btn.dataset.diff);
        panel.scrollIntoView({ block: 'start' });
      }),
  );
  const first = results.findIndex((r) => r.changes.length);
  paint(first < 0 ? null : first);
}
export function installPlans({ plans, current, create, rename, remove, save }) {
  const dialog = document.createElement('dialog');
  dialog.id = 'planDialog';
  dialog.setAttribute('aria-labelledby', 'planHeading');
  document.body.appendChild(dialog);
  function show(heading, html) {
    dialog.innerHTML = `<header><h2 id="planHeading">${heading}</h2><button id="closePlan" aria-label="关闭">×</button></header><div class="planBody">${html}</div>`;
    $('closePlan').onclick = () => dialog.close();
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }
  function naming(kind, name, source) {
    const entries = plans();
    const active = current();
    show(
      kind,
      `<form id="nameForm"><label>方案名称<input id="planName" maxlength="40" required autocomplete="off"></label>
      <p>${kind === '重命名' ? '保留原有图纸与底图。' : '保存在本机浏览器，当前图纸会保留。'}</p>
      <button class="primary">${kind === '重命名' ? '保存名称' : '创建并编辑'}</button></form>`,
    );
    const input = $('planName');
    input.value = kind === '重命名' ? name : uniqueName(entries, name.slice(0, 36));
    input.select();
    input.oninput = () => input.setCustomValidity('');
    $('nameForm').onsubmit = (e) => {
      e.preventDefault();
      const n = input.value.trim();
      if (!n || entries.some((p) => p.name === n && (kind !== '重命名' || p.id !== active.id))) {
        input.setCustomValidity('请填写未使用的方案名称');
        input.reportValidity();
        return;
      }
      if (kind === '重命名' ? rename(n) : create(n, source)) dialog.close();
    };
  }
  $('newPlan').onclick = () => {
    if (!save()) return;
    show(
      '新建户型',
      `<p>选择一个起点，创建后可自行调整房间与家具。</p><div class="templates">
    <button id="blank"><strong>＋　空白图纸</strong><small>自由绘制或上传底图</small></button>
    ${templates.map((t, i) => `<button data-template="${i}"><canvas width="440" height="248"></canvas><strong>${t.name}</strong><small>${t.note}</small></button>`).join('')}</div>`,
    );
    $('blank').onclick = () => naming('新建空白户型', '新户型', { objects: [] });
    dialog.querySelectorAll('[data-template]').forEach((btn) => {
      const t = templates[+btn.dataset.template],
        state = { objects: t.build() };
      thumbnail(btn.querySelector('canvas'), state);
      btn.onclick = () => naming('使用模板', t.name, state);
    });
  };
  $('copyPlan').onclick = () => {
    if (!save()) return;
    const p = current();
    naming('复制方案', p.name.slice(0, 30) + ' · 调整版', { ...p.state, source: p.id });
  };
  $('renamePlan').onclick = () => {
    if (save()) naming('重命名', current().name);
  };
  $('deletePlan').onclick = () => {
    if (!save()) return;
    const p = current();
    if (confirm('删除方案「' + p.name + '」和它的全部历史版本？此操作无法撤销，其他方案将保留。')) remove(p.id);
  };
  $('comparePlan').onclick = () => {
    if (!save()) return;
    const p = current(),
      candidates = plans().filter((q) => q.id !== p.id && q.state?.objects);
    show(
      '方案对比',
      `<div class="planPair"><label>原方案<select id="basePlan"></select></label>
      <label>当前方案<strong id="currentPlan"></strong></label></div><div id="comparison"></div>`,
    );
    $('currentPlan').textContent = p.name;
    if (!candidates.length) {
      $('comparison').innerHTML =
        '<p>还没有其他已保存的方案。复制当前图纸，在副本里调整后即可对比。</p><button class="primary" id="startCopy">复制当前方案</button>';
      $('startCopy').onclick = () => $('copyPlan').click();
      return;
    }
    const sel = $('basePlan');
    candidates.forEach((q) => sel.add(new Option(q.name, q.id)));
    if (candidates.some((q) => q.id === p.state.source)) sel.value = p.state.source;
    sel.onchange = () => compareView(candidates.find((q) => q.id === sel.value).state, p.state);
    sel.onchange();
  };
}
