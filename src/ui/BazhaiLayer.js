import { Vector3 } from 'three-next';
import './bazhai-layer.css';

const RAD = Math.PI / 180;
const TAU = Math.PI * 2;
const GREEN = '#116454',
  CLAY = '#a54f34',
  GOLD = '#886b33';

// 近处墙角在透视下会向外扩展，桌面视图多留一点余量。
function planRadius(half, small) {
  return Math.hypot(half.x, half.z) * (small ? 1.1 : 1.23);
}

function ringSpace(space) {
  const small = space < 205;
  const label = small ? 42 : 52;
  const gap = small ? 30 : 42;
  return { small, label, gap, limit: space - label / 2 - gap };
}

// 自动取景时给外圈、文字和底部工具栏留白。只调整投影，不改变相机位置或存档。
// 拖动镜头后尊重手动取景，直到用户按“复位”。
export function frameBazhai(camera, width, height, { half, bottom, side, scale }) {
  camera.zoom = 1;
  camera.clearViewOffset();
  camera.updateMatrixWorld();
  const center = new Vector3().project(camera);
  const depth = -new Vector3().applyMatrix4(camera.matrixWorldInverse).z;
  const px = (camera.projectionMatrix.elements[5] * height) / (2 * depth);
  const { limit, small } = ringSpace(Math.min(width / 2 - side, (height - bottom - 6) / 2));
  const ideal = planRadius(half, small) * px * Math.max(1, scale);
  camera.zoom = Math.min(1, Math.max(0.35, (limit - 5) / ideal));
  const dx = (center.x * width * camera.zoom) / 2;
  const dy = (bottom - 6 - center.y * height * camera.zoom) / 2;
  camera.setViewOffset(width, height, dx, dy, width, height);
}

// 有过手动操作时，把临时投影换算为轨道控制器的距离和焦点，关闭图层时不突然放大。
export function releaseBazhaiFrame(camera, manualTarget) {
  if (manualTarget && camera.view?.enabled) {
    const { offsetX, offsetY, fullHeight } = camera.view;
    const back = camera.position.clone().sub(manualTarget).divideScalar(camera.zoom);
    const units = (2 * back.length() * Math.tan((camera.fov * RAD) / 2)) / fullHeight;
    const shift = new Vector3(offsetX, -offsetY, 0).multiplyScalar(units).applyQuaternion(camera.quaternion);
    manualTarget.add(shift);
    camera.position.copy(manualTarget).add(back);
  }
  camera.zoom = 1;
  camera.clearViewOffset();
}

// 方向和中宫边界从地面投影到屏幕，文字只移动、不旋转。
export function bazhaiLayout(camera, width, height, { offset, scale, bottom, side, half, innerRadius }) {
  camera.updateMatrixWorld();
  const world = new Vector3();
  const floor = (x, z) => {
    world.set(x, 0, z).project(camera);
    return { x: ((1 + world.x) * width) / 2, y: ((1 - world.y) * height) / 2 };
  };
  const project = (deg, meters) => {
    const angle = (deg - offset) * RAD;
    return floor(Math.sin(angle) * meters, -Math.cos(angle) * meters);
  };
  const center = floor(0, 0);
  if (world.z < -1 || world.z > 1) return null;
  const { x, y } = center;
  const space = Math.min(x - side, width - x - side, y - 6, height - y - bottom);
  const { small, label, gap, limit } = ringSpace(space);
  if (limit < 46) return null;

  const depth = -world.set(0, 0, 0).applyMatrix4(camera.matrixWorldInverse).z;
  const px = (camera.projectionMatrix.elements[5] * height) / (2 * depth);
  const radius = Math.max(46, Math.min(limit, planRadius(half, small) * px * scale));
  const azimuth = Math.atan2(camera.matrixWorld.elements[8], camera.matrixWorld.elements[10]);
  const start = azimuth - offset * RAD - Math.PI / 2;
  // 贴近地平线时多个方向投影接近重合，逐渐过渡到等分罗盘。
  const weight = Math.min(1, Math.max(0, (camera.matrixWorld.elements[9] - 0.3) / 0.35), (radius - 46) / 40);
  const angleOf = (deg) => {
    const a = start + deg * RAD;
    const p = project(deg, 0.1);
    const diff = Math.atan2(p.y - y, p.x - x) - a;
    return a + Math.atan2(Math.sin(diff), Math.cos(diff)) * weight;
  };
  const outer = (deg, r = radius) => {
    const angle = angleOf(deg);
    return { x: x + Math.cos(angle) * r, y: y + Math.sin(angle) * r };
  };
  const inner = (deg) => project(deg, innerRadius ?? Math.hypot(half.x, half.z) * 0.26);
  return { x, y, radius, angleOf, outer, inner, floor, small, label, gap };
}

function outline(ctx, color) {
  ctx.strokeStyle = 'rgba(255,255,255,.88)';
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1.7;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawSelection(ctx, layout, selected, color) {
  const { inner, outer } = layout;
  const middle = selected === '中';
  const from = middle ? 0 : selected.bearing - 22.5;
  const to = middle ? 360 : selected.bearing + 22.5;
  ctx.beginPath();
  const first = middle ? inner(0) : outer(from);
  ctx.moveTo(first.x, first.y);
  for (let i = from; i <= to; i += 2.5) {
    const p = inner(i);
    ctx.lineTo(p.x, p.y);
  }
  if (!middle) {
    const end = outer(to);
    ctx.lineTo(end.x, end.y);
  }
  outline(ctx, color);
}

function drawRoom(ctx, layout, rings) {
  ctx.beginPath();
  for (const ring of rings) {
    ring.forEach(([x, z], index) => {
      const p = layout.floor(x, z);
      if (index === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
  }
  outline(ctx, GOLD);
}

function drawRing(ctx, layout) {
  const { x, y, radius, outer, small } = layout;
  const rim = radius + (small ? 8 : 13);
  ctx.beginPath();
  ctx.arc(x, y, rim, 0, TAU);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(124,112,73,.48)';
  ctx.stroke();
  ctx.beginPath();
  for (let deg = 0; deg < 360; deg += small ? 5 : 2.5) {
    const long = deg % 15 === 0;
    const a = outer(deg, rim - 1);
    const b = outer(deg, rim - (long ? (small ? 5 : 8) : 3));
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }
  ctx.stroke();
}

function drawSector(ctx, layout, sector, active, color) {
  const { x, y, angleOf, radius, outer, small } = layout;
  ctx.beginPath();
  ctx.arc(x, y, radius, angleOf(sector.bearing - 21.6), angleOf(sector.bearing + 21.6));
  ctx.strokeStyle = color;
  ctx.lineWidth = active ? 5 : 2;
  ctx.globalAlpha = active ? 1 : 0.66;
  ctx.stroke();
  ctx.globalAlpha = 1;
  const p = outer(sector.bearing, radius + (small ? 4 : 5));
  ctx.beginPath();
  if (sector.ji > 0) ctx.arc(p.x, p.y, 2.5, 0, TAU);
  else {
    ctx.moveTo(p.x, p.y - 3.5);
    ctx.lineTo(p.x + 3, p.y);
    ctx.lineTo(p.x, p.y + 3.5);
    ctx.lineTo(p.x - 3, p.y);
  }
  ctx.fillStyle = color;
  ctx.fill();
}

// 文字与圆环只画一次，屏幕和报告截图使用同一张透明画布。
function drawLabel(ctx, layout, sector, pos, active, color) {
  const { small, label } = layout;
  const { x, y } = pos;
  ctx.beginPath();
  ctx.roundRect(x - label / 2, y - label / 2, label, label, 8);
  ctx.fillStyle = active ? color : 'rgba(255,254,250,.66)';
  ctx.fill();
  ctx.fillStyle = active ? '#fff' : color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `500 ${small ? 11 : 12}px "Microsoft YaHei", sans-serif`;
  ctx.fillText(sector.dir.length === 1 ? '正' + sector.dir : sector.dir, x, y - (small ? 8 : 10));
  ctx.font = `700 ${small ? 15 : 18}px "Songti SC", SimSun, serif`;
  ctx.fillText(sector.name, x, y + (small ? 7 : 9));
}

export class BazhaiLayer {
  constructor(scene, dock, onSelect) {
    this.scene = scene;
    this.dock = dock;
    this.el = document.createElement('div');
    this.el.className = 'bz-layer';
    this.el.hidden = true;
    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    this.el.append(this.canvas);
    // 只让星名接收点击，其余区域留给原有的镜头、门窗、炁口操作。
    this.buttons = Array.from({ length: 8 }, () => {
      const button = document.createElement('button');
      button.type = 'button';
      button.onclick = () => onSelect(this.selected === button.dataset.gong ? null : button.dataset.gong);
      this.el.append(button);
      return button;
    });
    scene.container.append(this.el);
    this.observer = new ResizeObserver(() => this.draw());
    this.observer.observe(scene.container);
    this.observer.observe(dock);
  }

  show(sectors, scale, offset) {
    this.sectors = sectors;
    this.el.hidden = false;
    for (const [i, s] of sectors.entries()) {
      const button = this.buttons[i];
      button.dataset.gong = s.gong;
      button.title = `${s.dir} · ${s.gong}宫 · ${s.name}（${s.ji > 0 ? '吉' : '凶'}）`;
      button.setAttribute('aria-label', button.title);
    }
    this.update(scale, offset);
  }

  hide() {
    this.el.hidden = true;
    this.selected = null;
    this.room = null;
    releaseBazhaiFrame(this.scene.camera, this.scene.framed ? null : this.scene.controls.target);
  }

  setSource(source) {
    this.innerRadius = source?.bazhaiRadius;
    this.select(null);
  }

  select(gong, room = null) {
    this.selected = gong;
    this.room = room;
    this.draw();
  }

  update(scale, offset) {
    this.scale = scale;
    this.offset = offset;
    this.draw();
  }

  draw() {
    if (this.el.hidden) return;
    const { camera, bounds, container, renderer } = this.scene;
    const { width, height, bottom } = container.getBoundingClientRect();
    if (!width || !height) return;
    const dock = this.dock.getBoundingClientRect();
    const vertical = dock.height > dock.width;
    const options = {
      offset: this.offset,
      scale: this.scale,
      half: bounds.half,
      innerRadius: this.innerRadius,
      side: vertical ? dock.width + 12 : width < 600 ? 6 : 22,
      bottom: dock.width && !vertical ? bottom - dock.top + 6 : 6,
    };
    if (this.scene.framed) frameBazhai(camera, width, height, options);
    const layout = bazhaiLayout(camera, width, height, options);
    this.el.style.visibility = layout ? '' : 'hidden';
    if (!layout) return;
    const dpr = renderer.getPixelRatio();
    const canvas = this.canvas;
    if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr);
    if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    drawRing(ctx, layout);
    if (this.room?.rings) drawRoom(ctx, layout, this.room.rings);
    if (this.selected === '中') drawSelection(ctx, layout, '中', GOLD);
    this.sectors.forEach((sector, i) => {
      const active = this.selected === sector.gong;
      const color = sector.ji > 0 ? GREEN : CLAY;
      if (active) drawSelection(ctx, layout, sector, color);
      const related = this.room?.coverage.some((part) => part.gong === sector.gong);
      drawSector(ctx, layout, sector, active || related, color);
      const { label, gap, radius } = layout;
      const pos = layout.outer(sector.bearing, radius + gap);
      drawLabel(ctx, layout, sector, pos, active, color);
      const button = this.buttons[i];
      button.style.cssText = `left:${pos.x}px;top:${pos.y}px;width:${label}px;height:${label}px`;
      button.setAttribute('aria-pressed', String(active));
    });
  }

  snapshot(frame) {
    if (this.el.hidden || this.el.style.visibility === 'hidden') return frame;
    const image = document.createElement('canvas');
    image.width = frame.width;
    image.height = frame.height;
    const ctx = image.getContext('2d');
    ctx.drawImage(frame, 0, 0);
    ctx.drawImage(this.canvas, 0, 0, frame.width, frame.height);
    return image;
  }
}
