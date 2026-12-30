import { DISK } from '../palette.js';
import './tracing.css';

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const number = (n, fallback) => (n != null && n !== '' && Number.isFinite(+n) ? +n : fallback);

export function traceSettings(value, legacyOpacity) {
  return {
    visible: value?.visible !== false,
    opacity: clamp(number(value?.opacity, number(legacyOpacity, 0.75)), 0, 1),
    assist: value?.assist === true,
    x: clamp(number(value?.x, 0), -2048, 2048),
    y: clamp(number(value?.y, 0), -2048, 2048),
    scale: clamp(number(value?.scale, 1), 0.25, 4),
  };
}

// 图纸坐标中的外框。显示、适应画布与像素吸附共享同一变换。
export function traceRect(img, size, settings) {
  const ratio = (size * settings.scale) / Math.max(img.width, img.height);
  const width = img.width * ratio,
    height = img.height * ratio;
  return { left: settings.x - width / 2, top: settings.y - height / 2, width, height };
}

function readPixels(img) {
  // 仅首次启用时取一次缩略图。透明 PNG 按白底合成，避免透明区域被当作墙。
  const canvas = document.createElement('canvas');
  const ratio = Math.min(1, 1280 / Math.max(img.width, img.height));
  canvas.width = Math.max(1, Math.round(img.width * ratio));
  canvas.height = Math.max(1, Math.round(img.height * ratio));
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const { width, height, data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    const k = 4 * i;
    gray[i] = (data[k] * 77 + data[k + 1] * 150 + data[k + 2] * 29) >> 8;
  }
  return { width, height, gray };
}

// 搜索相邻像素间的明暗突变。要求至少一侧有一段连续、同方向的高对比边线，
// 兼顾 L 形墙角与 T 形交点，同时忽略孤立噪声。结果只是落点提示，不生成墙。
function edgeAt(map, vertical, pos, along, tolerance) {
  const { width, height, gray } = map;
  const across = vertical ? width : height,
    length = vertical ? height : width;
  const a = vertical ? 1 : width,
    b = vertical ? width : 1;
  const span = clamp(Math.round(Math.max(width, height) * 0.035), 16, 40);
  const from = Math.max(1, Math.ceil(pos - tolerance));
  const to = Math.min(across - 1, Math.floor(pos + tolerance));
  let bestScore = 0,
    best;
  for (let i = from; i <= to; i++) {
    for (const dir of [-1, 1]) {
      const start = Math.floor(along) - (dir < 0 ? 1 : 0);
      let count = 0,
        strength = 0,
        adjacent = false;
      for (let k = 0; k < span; k++) {
        const j = start + dir * k;
        if (j < 0 || j >= length) break;
        const index = i * a + j * b;
        const gradient = gray[index] - gray[index - a];
        if (Math.abs(gradient) < 44) continue;
        if (k <= 3) adjacent = true;
        count += Math.sign(gradient);
        strength += gradient;
      }
      if (!adjacent || Math.abs(count) < 0.78 * span) continue;
      const score = Math.abs(strength) / (1 + 0.22 * Math.abs(i - pos));
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
  }
  return best;
}

export function tracePoint(map, rect, p, base, { snap, range }) {
  if (!snap || !map || base.kind === '端点' || base.kind === '墙线') return base;
  const sx = map.width / rect.width,
    sy = map.height / rect.height;
  const lockX = base.kind === '垂直',
    lockY = base.kind === '水平';
  const x = ((lockX ? base.x : p.x) - rect.left) * sx;
  const y = ((lockY ? base.y : p.y) - rect.top) * sy;
  if (x < 0 || y < 0 || x > map.width || y > map.height) return base;
  const ix = lockX ? undefined : edgeAt(map, true, x, y, Math.min(24, range * sx));
  const iy = lockY ? undefined : edgeAt(map, false, y, x, Math.min(24, range * sy));
  if (ix == null && iy == null) return base;
  return {
    x: ix == null ? base.x : rect.left + ix / sx,
    y: iy == null ? base.y : rect.top + iy / sy,
    kind: '底图边线',
  };
}

const axes = [
  ['x', '横移', -2048, 2048],
  ['y', '纵移', -2048, 2048],
  ['scale', '缩放 %', 25, 400],
];

export function createTracing(panel, ed, stage, size) {
  const root = document.createElement('div');
  root.className = 'traceTools';
  root.innerHTML = `
    <div class="traceHead">
      <label><input type="checkbox" id="traceVisible">显示底图</label>
      <output for="opacity"></output>
    </div>
    <input type="range" id="opacity" min="0" max="1" step=".01" aria-label="底图不透明度">
    <label><input type="checkbox" id="traceAssist">吸附底图边线</label>
    <p role="status" hidden></p>
    <details><summary>微调底图</summary>
      <p>横移向右为正，纵移向下为正。位移按图纸单位计算，仅移动底图。</p>
      ${axes
        .map(
          ([key, label, lo, hi]) => `
        <div class="traceStep">
          <label for="trace-${key}">${label}</label>
          <button type="button" aria-label="减少${label}">−</button>
          <input id="trace-${key}" type="number" min="${lo}" max="${hi}" step="1">
          <button type="button" aria-label="增加${label}">＋</button>
        </div>`,
        )
        .join('')}
      <button type="button" id="traceReset">还原位置和大小</button>
    </details>`;
  panel.prepend(root);
  const find = (selector) => root.querySelector(selector);
  const visible = find('#traceVisible'),
    assist = find('#traceAssist');
  const opacity = find('#opacity'),
    output = find('output'),
    hint = find('[role="status"]');
  const settings = () => traceSettings(ed.tracing);
  let image = null,
    map,
    preview;

  function commit(change) {
    preview = undefined;
    ed.change(() => {
      ed.tracing = traceSettings({ ...settings(), ...change });
    });
  }
  const showPercent = (n) => {
    output.textContent = Math.round(n * 100) + '%';
  };
  const updateHint = () => {
    const t = settings();
    hint.hidden = !t.assist;
    if (!t.assist) return;
    if (!t.visible || !t.opacity) hint.textContent = '底图不可见，已暂停边线吸附。';
    else if (map === null) hint.textContent = '无法读取像素，可以继续手动描图。';
    else if (!ed.snap) hint.textContent = '打开画布下方的吸附后生效。';
    else hint.textContent = '只吸附清晰的横竖边线。按住 Alt 可临时关闭。';
  };
  function sync() {
    const t = settings();
    preview = undefined;
    visible.checked = t.visible;
    assist.checked = t.assist;
    opacity.value = t.opacity;
    opacity.disabled = !t.visible;
    showPercent(t.opacity);
    for (const [key] of axes)
      find('#trace-' + key).value = key === 'scale' ? Math.round(t.scale * 100) : t[key];
    updateHint();
  }
  visible.onchange = () => commit({ visible: visible.checked });
  assist.onchange = () => commit({ assist: assist.checked });
  opacity.oninput = () => {
    preview = Number(opacity.value);
    showPercent(preview);
    stage.render();
  };
  opacity.onchange = () => commit({ opacity: Number(opacity.value) });
  for (const [key, , lo, hi] of axes) {
    const input = find('#trace-' + key);
    const save = (value) => commit({ [key]: clamp(Math.round(value), lo, hi) / (key === 'scale' ? 100 : 1) });
    input.onchange = () => (Number.isFinite(input.valueAsNumber) ? save(input.valueAsNumber) : sync());
    input.onkeydown = (e) => {
      if (e.key === 'Enter') input.blur();
    };
    for (const [button, step] of [
      [input.previousElementSibling, -1],
      [input.nextElementSibling, 1],
    ]) {
      button.onclick = (e) => save(Number(input.value) + step * (e.shiftKey ? 10 : 1));
    }
  }
  find('#traceReset').onclick = () => commit({ x: 0, y: 0, scale: 1 });
  document.getElementById('snap')?.addEventListener('change', updateHint);
  ed.traceSnap = (p, base, options) => {
    const t = settings();
    if (!image || !t.assist || !t.visible || !t.opacity || !options.snap) return base;
    if (map === undefined) {
      try {
        map = readPixels(image);
      } catch {
        map = null;
        updateHint();
      }
    }
    return tracePoint(map, traceRect(image, size, t), p, base, options);
  };
  function paint(ctx, img) {
    if (image !== img) {
      image = img;
      map = undefined;
      updateHint();
    }
    const t = settings(),
      alpha = preview ?? t.opacity;
    if (!img || !t.visible || !alpha) return false;
    const { left, top, width, height } = traceRect(img, size, t);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, left, top, width, height);
    ctx.strokeStyle = DISK.qingMist;
    ctx.lineWidth = 1;
    ctx.strokeRect(left, top, width, height);
    ctx.restore();
    return true;
  }
  function frame(img) {
    const t = settings();
    return img && t.visible && t.opacity ? traceRect(img, size, t) : null;
  }
  function extent(img, center) {
    const rect = frame(img);
    if (!rect) return 0;
    const { width, height } = rect;
    const x = rect.left + width / 2 - center.x,
      y = rect.top + height / 2 - center.y;
    const c = Math.cos(stage.rotation),
      s = Math.sin(stage.rotation);
    const w = 2 * Math.abs(x * c - y * s) + Math.abs(c * width) + Math.abs(s * height);
    const h = 2 * Math.abs(x * s + y * c) + Math.abs(s * width) + Math.abs(c * height);
    return Math.max(w, h) + 40;
  }
  sync();
  return { paint, extent, frame, sync };
}
