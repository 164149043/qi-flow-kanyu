import { furniture, isItem, normalize } from './furniture.js';
const $ = (id) => document.getElementById(id);

function warnings(row) {
  return row.warnings.map((s) => `<p class="itemWarning">${s}</p>`).join('');
}
function detail(row, year, showWarnings = true) {
  return `<div class="itemDetail"><p>中心落位　${row.position}</p><p>${row.axis}　${row.direction}</p>
  <p>${year} 年 · 所在宫临${row.annual}</p>${showWarnings ? warnings(row) : ''}</div>`;
}
export function itemProperties(ed, data, rotation, units) {
  const o = ed.selected;
  const info = data.items[ed.objects.filter(isItem).indexOf(o)];
  const deg = (rotation * 180) / Math.PI;
  const unit = units ? '米' : '图纸单位';
  const size = (v) => (units ? +(v / units).toPrecision(5) : +v.toFixed(2));
  $('properties').innerHTML = `<h3>${info.name}<small>${info.room}</small></h3>${warnings(info)}
 <label>${info.axis} · 正北为 0°<input id="heading" type="number" min="0" max="359" value="${info.degrees}"></label>
 <div class="pair"><button id="ccw">↶ 旋转 45°</button><button id="cw">↷ 旋转 45°</button></div>
 <p>宽 × 进深（${unit}）</p>
 <div class="pair">${['width', 'depth'].map((k) => `<input type="number" aria-label="${k === 'width' ? '家具宽度' : '家具进深'}" id="item-${k}" step="any" min="${size(4)}" max="${size(640)}" value="${size(o[k])}">`).join('')}</div>
 ${detail(info, data.yearFx.year, false)}
 <button id="remove">删除${info.name}</button>`;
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
            return `<button class="roomRow ${active ? 'active' : ''}" data-item="${i}">${row.name} · ${row.room}<span>${row.warnings.length ? '需核对 · ' : ''}${row.degrees}°</span> ›</button>
     ${active && mode === 'report' ? detail(row, data.yearFx.year) : ''}`;
          })
          .join('') + '<p>箭头表示床头、灶台操作面或就座视线。朝向按八宅方位对照，家具不计入总分。</p>'
      : '<p>进入「建立户型」摆放床、灶台、沙发或书桌。</p>');
  box.querySelectorAll('button').forEach((b) => (b.onclick = () => select(items[+b.dataset.item])));
}
