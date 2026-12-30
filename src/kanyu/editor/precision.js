import { templateScale } from '../../plan/schema.js';
import { outlineArea } from './outline-view.js';
import './precision.css';

const headings = [
  ['right', '向右', '→', 1, 0],
  ['down', '向下', '↓', 0, 1],
  ['left', '向左', '←', -1, 0],
  ['up', '向上', '↑', 0, -1],
];

export function installPrecision(form, ed, stage, getUnits, hasImage) {
  form.innerHTML = `
    <label><span id="sizeName">墙长</span><input id="drawLength" inputmode="decimal" type="number" step="any" required></label>
    <label id="roomDepth">×<input id="drawDepth" aria-label="房间进深" inputmode="decimal" type="number" step="any" placeholder="进深"></label>
    <span id="drawUnit"></span>
    <div id="directions">${headings.map(([id, name, symbol]) => `<button type="button" data-dir="${id}" title="${name}绘制" aria-label="${name}绘制"><span>${symbol}</span></button>`).join('')}</div>
    <button id="makeRoom" type="submit" title="从起点沿图纸的宽度和进深方向绘制房间">绘制 <span>↘</span></button>
    <div id="closeOptions" hidden>
      <select id="outlineRoute" aria-label="轮廓闭合方式"></select>
      <output id="outlineArea"></output>
      <button id="closeOutline" type="button" title="按金色虚线闭合并生成房间">闭合房间</button>
    </div>
    <small id="drawNote"></small>`;
  const find = (id) => form.querySelector('#' + id);
  const length = find('drawLength'),
    depth = find('drawDepth');
  const buttons = [...form.querySelectorAll('[data-dir]')];
  const route = find('outlineRoute');
  route.onchange = () => ed.outline.choose(+route.value);
  find('closeOutline').onclick = () => ed.outline.close();
  let room, scale, initialUnits, previousTool, lastOrigin, lastUnits;
  // 方向键取最接近屏幕方向的图纸轴，既顺手又保持墙线与原图平行。
  const quarter = Math.PI / 2;
  const turns = () => Math.round(stage.rotation / quarter);
  let leadingDot = false;
  length.onblur = length.onpointerdown = () => {
    leadingDot = false;
  };
  function delta(i) {
    const x = length.valueAsNumber * scale,
      y = depth.valueAsNumber * scale;
    if (!length.validity.valid || (room && !depth.validity.valid)) return;
    const axis = headings[(i - (turns() % 4) + 4) % 4];
    return room ? [x, y] : [x * axis[3], x * axis[4]];
  }
  function preview(i = 0) {
    const a = ed.anchor,
      d = delta(i);
    if (!a || form.hidden || ed.busy()) return;
    ed.guide = d ? ed.previewEdge(a, { x: a.x + d[0], y: a.y + d[1] }, room) : null;
    if (ed.guide) ed.guide.units = scale === 1 && !getUnits() ? null : scale;
    stage.render();
  }
  function place(i = 0) {
    if (form.hidden || !form.reportValidity()) return;
    const d = delta(i);
    if (d && ed.drawExact(...d, initialUnits) && !form.hidden) {
      if (document.activeElement === length) length.select();
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    place();
  };
  buttons.forEach((b, i) => {
    b.onmouseenter = () => preview(i);
    b.onfocus = () => preview(i);
    b.onclick = () => place(i);
  });
  form.oninput = () => preview();
  form.onmouseleave = () => {
    if (!ed.busy() && ed.guide?.preview) {
      ed.guide = null;
      stage.render();
    }
  };
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      document.getElementById('finishPath').click();
      return;
    }
    if (e.target === route || e.target.tagName === 'BUTTON') return;
    if (leadingDot) {
      leadingDot = false;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        length.value = '0.' + e.key;
        preview();
        return;
      }
    }
    if (room || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const i = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].indexOf(e.key);
    if (i >= 0) {
      e.preventDefault();
      place(i);
    }
  });
  return {
    // 起点在画布时可以直接键入数字，手机上不主动弹出键盘。
    type(e) {
      if (form.hidden || !/^[0-9.]$/.test(e.key) || e.ctrlKey || e.metaKey || e.altKey || e.isComposing)
        return false;
      e.preventDefault();
      length.focus({ preventScroll: true });
      leadingDot = e.key === '.';
      length.value = leadingDot ? '0' : e.key;
      preview();
      return true;
    },
    sync() {
      const show = ed.anchor && ['room', 'wall', 'divider', 'outline'].includes(ed.tool);
      form.hidden = !show;
      if (!show) {
        previousTool = null;
        return;
      }
      const outline = ed.tool === 'outline';
      const units = getUnits() || (outline ? ed.outline.units : null);
      room = ed.tool === 'room';
      initialUnits = !units && !hasImage() && !ed.objects.length ? templateScale : null;
      scale = units || initialUnits || 1;
      const choice = outline && ed.outline.chosen();
      find('closeOptions').hidden = !choice;
      if (choice) {
        route.replaceChildren(...ed.outline.choices.map((c, i) => new Option(c.label, i)));
        route.value = String(ed.outline.index);
        find('outlineArea').textContent = outlineArea(choice.area, units);
      }
      find('drawNote').hidden = !!choice;
      const metric = !!(units || initialUnits);
      if (ed.tool !== previousTool || lastUnits !== scale || (room && ed.anchor !== lastOrigin)) form.reset();
      previousTool = ed.tool;
      lastOrigin = ed.anchor;
      lastUnits = scale;
      length.placeholder = room ? '宽度' : '输入长度';
      length.min = depth.min = String((room ? 15 : 4) / scale);
      length.max = depth.max = String(10000 / scale);
      depth.disabled = !room;
      depth.required = room;
      find('roomDepth').hidden = !room;
      find('directions').hidden = room;
      find('makeRoom').hidden = !room;
      form.style.setProperty(
        '--draw-angle',
        (room ? stage.rotation : stage.rotation - turns() * quarter) + 'rad',
      );
      find('sizeName').textContent = room ? '房间' : ed.tool === 'divider' ? '线长' : '墙长';
      find('drawUnit').textContent = metric ? '米' : '单位';
      find('drawNote').classList.toggle('drawIssue', outline && !!ed.outline.closeError);
      const note =
        outline && ed.outline.closeError
          ? ed.outline.closeError
          : outline && ed.outline.points.length >= 3
            ? '暂时无法闭合，可继续标角或撤销上一步'
            : initialUnits
              ? '按米绘制将设为 ' + templateScale + ' 单位/米'
              : !units
                ? '未校尺，按图纸单位绘制'
                : room
                  ? '以起点为图纸左上角'
                  : '点箭头或按方向键沿图纸轴线绘制';
      find('drawNote').textContent = note;
    },
  };
}
