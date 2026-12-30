import { arrowVector, directions, locationInfo } from './positioning.js';
import { positionLabel, positionValue } from './drafting.js';
import { isItem } from './furniture.js';
import './position-panel.css';

const arrows = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' };

export function installPositionPanel(panel, ed, rotation, units) {
  const info = locationInfo(ed.objects, ed.selected, rotation);
  if (!info) return;
  const { axis, gaps, position } = info;
  const box = document.createElement('div');
  box.className = 'positionPanel';
  const unit = units ? '米' : '图纸单位';
  const field = (label, value, attr, caption = '') => `<label>${label}
     <input type="number" inputmode="decimal" step="any" min="0" ${attr} value="${positionValue(value, units)}">
     ${caption ? `<small>${caption}</small>` : ''}</label>`;
  const fields = [];
  if (gaps?.length) {
    for (const gap of gaps)
      fields.push(
        field(
          gap.label,
          gap.clearance,
          `data-clearance="${gap.label}"`,
          '中线 ' + positionLabel(gap.distance, units),
        ),
      );
  } else if (position) {
    fields.push(
      field('距' + position.startLabel, position.start, 'id="openingStart"'),
      field('距' + position.endLabel, position.end, 'id="openingEnd"'),
    );
  }
  const hint = position
    ? '从开口边缘量到最近的墙端或交点。'
    : gaps?.length
      ? '净距已扣除墙厚，修改后平移所选墙。'
      : isItem(ed.selected)
        ? '开启吸附后拖动贴墙，按住 Alt 暂停。'
        : '';
  const keys = Object.keys(directions).filter((key) => arrowVector(axis, key, rotation));
  box.innerHTML = `
    ${
      fields.length
        ? `<div class="positionTitle">${position ? '沿墙定位' : '墙间净距'}（${unit}）${position ? '<button id="centerOpening">沿墙段居中</button>' : ''}</div>
    <div class="positionFields">${fields.join('')}</div>`
        : ''
    }
    <div class="nudgeControls">
      <span>微调 ${units ? '1 cm' : '1 单位'}<small>Shift × 10</small></span>
      ${keys.map((key) => `<button data-nudge="${key}" aria-keyshortcuts="${key}" aria-label="向${directions[key][2]}微调" title="向${directions[key][2]}微调，按住 Shift 移动十倍距离">${arrows[key]}</button>`).join('')}
    </div>
    ${hint ? `<p>${hint}</p>` : ''}`;
  const after =
    panel.querySelector('#spanInput, #wallLength')?.closest('label') ||
    panel.querySelector('#itemActionStatus');
  after.after(box);
  for (const input of box.querySelectorAll('input')) {
    input.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') input.value = input.defaultValue;
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        input.blur();
      }
    };
    input.onchange = () => {
      if (input.value === input.defaultValue) return;
      const value = input.valueAsNumber * (units || 1);
      const side = input.dataset.clearance;
      const ok = ed.moveSelected(
        side
          ? { kind: 'clearance', side, value }
          : { kind: 'offset', fromEnd: input.id === 'openingEnd', value },
      );
      if (!ok) input.value = input.defaultValue;
    };
  }
  if (position) box.querySelector('#centerOpening').onclick = () => ed.moveSelected({ kind: 'center' });
  for (const button of box.querySelectorAll('[data-nudge]')) {
    const key = button.dataset.nudge;
    button.onclick = (e) => {
      const focused = document.activeElement === button;
      ed.moveSelected({ kind: 'nudge', key, fast: e.shiftKey });
      if (focused) panel.querySelector(`[data-nudge="${key}"]`)?.focus({ preventScroll: true });
    };
  }
}
