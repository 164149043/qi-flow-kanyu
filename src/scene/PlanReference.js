import * as THREE from 'three-next';
import { furniture } from '../plan/schema.js';

// 家具显隐只控制模型，平面阻力由模拟器单独处理。
function furnishing(item) {
  const group = new THREE.Group();
  const { width: w, depth: d } = item;
  function box(width, height, depth, x, y, z, color) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      new THREE.MeshStandardMaterial({ color, roughness: 0.9 }),
    );
    mesh.position.set(x, y, z);
    group.add(mesh);
  }
  const oak = 0xb29977,
    ivory = 0xe9e0cc,
    linen = 0x648d90;
  if (item.type === 'bed') {
    box(w, 0.3, d, 0, 0.15, 0, oak);
    box(w * 0.96, 0.17, d * 0.96, 0, 0.385, 0, ivory);
    box(w, 0.76, 0.075, 0, 0.38, -d * 0.48, oak);
    box(w * 0.96, 0.08, d * 0.64, 0, 0.51, d * 0.16, linen);
    for (const side of [-1, 1]) box(w * 0.39, 0.09, d * 0.18, w * 0.22 * side, 0.52, -d * 0.33, 0xfff8e8);
  } else if (item.type === 'sofa') {
    box(w, 0.39, d, 0, 0.225, 0, linen);
    box(w, 0.48, d * 0.21, 0, 0.59, d * 0.39, 0x446e71);
    for (const side of [-1, 1]) {
      box(w * 0.095, 0.28, d * 0.83, w * 0.45 * side, 0.53, -0.07 * d, 0x446e71);
      box(w * 0.385, 0.12, d * 0.69, w * 0.2 * side, 0.47, -0.1 * d, 0x84a6a5);
    }
  } else if (item.type === 'stove') {
    box(w, 0.81, d, 0, 0.405, 0, 0xbcbbac);
    box(w, 0.05, d, 0, 0.83, 0, 0x52636a);
    for (const side of [-1, 1]) {
      const burner = new THREE.Mesh(
        new THREE.CylinderGeometry(d * 0.24, d * 0.24, 0.024, 20),
        new THREE.MeshStandardMaterial({ color: 0x26363e }),
      );
      burner.position.set(side * w * 0.23, 0.87, 0);
      group.add(burner);
    }
  } else {
    box(w, 0.07, d, 0, 0.73, 0, oak);
    for (const side of [-1, 1]) box(0.065, 0.7, d * 0.87, side * w * 0.43, 0.35, 0, 0x89725b);
    box(w * 0.38, 0.02, d * 0.36, 0, 0.78, 0, ivory);
  }
  group.rotation.y = -THREE.MathUtils.degToRad(item.angle);
  return group;
}
function label(name) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 88;
  const ctx = c.getContext('2d');
  ctx.font = '600 46px "Microsoft YaHei", sans-serif';
  const w = Math.min(252, ctx.measureText(name).width + 54);
  ctx.fillStyle = 'rgba(250,253,252,.92)';
  ctx.beginPath();
  ctx.roundRect((256 - w) / 2, 6, w, 76, 18);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#173c42';
  ctx.fillText(name, 128, 46, 217);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, depthTest: false }),
  );
  sprite.renderOrder = 98;
  return sprite;
}
export function createReference(scene) {
  const rooms = new THREE.Group(),
    items = new THREE.Group();
  scene.scene.add(rooms, items);
  function update(source) {
    for (const layer of [rooms, items]) {
      layer.traverse((m) => {
        m.material?.map?.dispose();
        m.material?.dispose();
        if (m.isMesh) m.geometry.dispose();
      });
      layer.clear();
    }
    const scale = Math.min(1.65, Math.max(0.72, Math.max(source?.width || 0, source?.depth || 0) / 10));
    for (const room of source?.rooms || []) {
      const [x, z] = scene.gridToWorld(room.i, room.j);
      const sprite = label(room.name);
      sprite.scale.set(1.96 * scale, 0.674 * scale, 1);
      sprite.position.set(x, 0.64, z);
      rooms.add(sprite);
    }
    for (const item of source?.items || []) {
      if (!Object.hasOwn(furniture, item.type)) continue;
      const [x, z] = scene.gridToWorld(item.i, item.j);
      const group = furnishing(item);
      group.position.set(x, 0, z);
      items.add(group);
    }
  }
  return { rooms, items, update };
}
