import { furniture, isItem, normalize } from './furniture.js';
import { alignItem, duplicateItem } from './furniture-actions.js';
import './furniture-actions.css';
const $ = (id) => document.getElementById(id);

// 参照只在编辑面板中使用，不写入户型或撤销快照。
const references = new WeakMap();
const alignmentButtons = [
  ['left', '左对齐', 'M3 3v18M7 7h13M7 17h8'],
  ['midX', '水平居中', 'M12 2v20M4 7h16M7 17h10'],
  ['right', '右对齐', 'M21 3v18M4 7h13M9 17h8'],
  ['top', '顶对齐', 'M3 3h18M7 7v13M17 7v8'],
  ['midY', '垂直居中', 'M2 12h20M7 4v16M17 7v10'],
  ['bottom', '底对齐', 'M3 21h18M7 4v13M17 9v8'],
];

export function duplicateSelection(ed) {
  const source = ed.selected;
  const message = duplicateItem(ed);
  const select = $('itemReference');
  if (select && !message) select.value = String(ed.objects.filter(isItem).indexOf(source));
  const status = $('itemActionStatus');
  if (status) status.textContent = message || '已选中新副本，可拖动调整位置。';
}

function bindActions(ed, items, rows, rotation) {
  const o = ed.selected;
  const select = $('itemReference');
  const toggle = $('itemAlignToggle');
  const status = $('itemActionStatus');
  const candidates = items.filter((item) => item !== o);
  const distance = (item) => Math.hypot(o.x - item.x, o.y - item.y);
  candidates.sort((a, b) => distance(a) - distance(b));
  for (const item of candidates) {
    const index = items.indexOf(item);
    const row = rows[index];
    select.add(new Option(`${index + 1} · ${row.name} · ${row.room}`, index));
  }
  const reference = references.get(o);
  if (candidates.includes(reference)) select.value = String(items.indexOf(reference));
  function showAlignment(show) {
    $('itemAlignment').hidden = !show;
    toggle.setAttribute('aria-expanded', String(show));
    if (show) references.set(o, items[+select.value]);
    else references.delete(o);
    status.textContent = '';
  }
  showAlignment(candidates.includes(reference));
  $('itemDuplicate').onclick = () => duplicateSelection(ed);
  toggle.onclick = () => showAlignment($('itemAlignment').hidden);
  select.onchange = () => showAlignment(true);
  for (const button of $('itemAlignment').querySelectorAll('[data-align]')) {
    button.onclick = () => {
      const message = alignItem(ed, references.get(o), rotation, button.dataset.align);
      // ed.change 会同步重建属性面板。
      $('itemActionStatus').textContent = message || '已' + button.textContent.trim();
    };
  }
}

function warnings(row) {
  return row.warnings.map((s) => `<p class="itemWarning">${s}</p>`).join('');
}
function detail(row, year, showWarnings = true) {
  return `<div class="itemDetail"><p>中心落位　${row.position}</p><p>${row.axis}　${row.direction}</p>
  <p>${year} 年 · 所在宫临${row.annual}</p>${showWarnings ? warnings(row) : ''}</div>`;
}
export function itemProperties(ed, data, rotation, units) {
  const o = ed.selected;
  const items = ed.objects.filter(isItem);
  const info = data.items[items.indexOf(o)];
  const deg = (rotation * 180) / Math.PI;
  const unit = units ? '米' : '图纸单位';
  const size = (v) => (units ? +(v / units).toPrecision(5) : +v.toFixed(2));
  $('properties').innerHTML = `<h3>${info.name}<small>${info.room}</small></h3>${warnings(info)}
 <div class="pair itemActions">
   <button id="itemDuplicate" aria-keyshortcuts="Control+D Meta+D" title="复制选中家具 Ctrl / ⌘ + D">复制家具</button>
   <button id="itemAlignToggle" aria-controls="itemAlignment" ${items.length < 2 ? 'disabled title="至少需要两件家具"' : ''}>对齐家具</button>
 </div>
 <div id="itemAlignment" hidden>
   <label>参照<select id="itemReference"></select></label>
   <div class="alignmentButtons">${alignmentButtons
     .map(
       ([key, label, path]) =>
         `<button data-align="${key}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>${label}</button>`,
     )
     .join('')}</div>
 </div>
 <p id="itemActionStatus" role="status"></p>
 <label>${info.axis} · 正北为 0°<input id="heading" type="number" min="0" max="359" value="${info.degrees}"></label>
 <div class="pair"><button id="ccw">↶ 旋转 45°</button><button id="cw">↷ 旋转 45°</button></div>
 <p>宽 × 进深（${unit}）</p>
 <div class="pair">${['width', 'depth'].map((k) => `<input type="number" aria-label="${k === 'width' ? '家具宽度' : '家具进深'}" id="item-${k}" step="any" min="${size(4)}" max="${size(640)}" value="${size(o[k])}">`).join('')}</div>
 ${detail(info, data.yearFx.year, false)}
 <button id="remove">删除${info.name}</button>`;
  bindActions(ed, items, data.items, rotation);
  $('heading').onchange = (e) => {
    const v = e.target.value;
    if (v === '') {
      e.target.value = info.degrees;
      return;
    }
    ed.change(() => (o.angle = normalize(Math.round(+v - deg))));
  };
  $('cw').onclick = () => ed.change(() => (o.angle = normalize(o.angle + 45)));
  $('ccw').onclick = () => ed.change(() => (o.angle = normalize(o.angle - 45)));
  for (const k of ['width', 'depth']) {
    $('item-' + k).onchange = (e) => {
      if (!e.target.value || !e.target.reportValidity()) {
        e.target.value = size(o[k]);
        return;
      }
      ed.change(() => (o[k] = +e.target.value * (units || 1)));
    };
  }
  $('remove').onclick = ed.remove;
}
export function itemList(ed, data, mode, select) {
  const items = ed.objects.filter(isItem);
  const box = $('items');
  box.hidden = mode === 'orient';
  box.innerHTML =
    `<h3>家具与朝向 <small>${items.length} 件</small></h3>` +
    (items.length
      ? data.items
          .map((row, i) => {
            const active = ed.selected === items[i];
            return `<button class="roomRow ${active ? 'active' : ''}" data-item="${i}">${mode === 'edit' ? i + 1 + ' · ' : ''}${row.name} · ${row.room}<span>${row.warnings.length ? '需核对 · ' : ''}${row.degrees}°</span> ›</button>
     ${active && mode === 'report' ? detail(row, data.yearFx.year) : ''}`;
          })
          .join('') + '<p>箭头表示床头、灶台操作面或就座视线。朝向按八宅方位对照，家具不计入总分。</p>'
      : '<p>进入「建立户型」摆放床、灶台、沙发或书桌。</p>');
  box.querySelectorAll('button').forEach((b) => (b.onclick = () => select(items[+b.dataset.item])));
}
