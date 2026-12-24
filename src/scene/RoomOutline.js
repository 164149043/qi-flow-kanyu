import { lowSpeed } from '../plan/rooms.js';
import * as THREE from 'three-next';

// 在热图上沿实际边界定位，保留房间内的热图和家具。
export function createRoomOutline(scene, stride) {
  const group = new THREE.Group();
  scene.scene.add(group);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x006f76,
    depthWrite: false,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
  });
  const dots = new THREE.Points(
    new THREE.BufferGeometry(),
    new THREE.PointsMaterial({
      color: 0x075589,
      size: 0.07,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    }),
  );
  dots.visible = false;
  dots.frustumCulled = false;
  scene.scene.add(dots);
  function select(room) {
    dots.visible = false;
    for (const m of group.children) m.geometry.dispose();
    group.clear();
    if (!room) return;
    dots.geometry.dispose();
    dots.geometry = new THREE.BufferGeometry();
    dots.geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(room.cells.length * 3), 3).setUsage(THREE.DynamicDrawUsage),
    );
    const cells = new Set(room.cells),
      vertices = [];
    for (const c of cells) {
      const i = c % stride,
        j = Math.floor(c / stride);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        if (cells.has(c + dx + dy * stride)) continue;
        const pt = (k, t) => {
          const [x, z] = scene.gridToWorld(i + dx * k + dy * t, j + dy * k - dx * t);
          return [x, 0.052, z];
        };
        const a = pt(0.48, -0.5),
          b = pt(0.48, 0.5),
          d = pt(0.1, -0.5),
          e = pt(0.1, 0.5);
        vertices.push(...a, ...b, ...d, ...d, ...e, ...b);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    group.add(new THREE.Mesh(geo, mat));
  }
  function mark(room, frame) {
    dots.visible = false;
    if (!room || !frame) return;
    const pos = dots.geometry.attributes.position;
    let count = 0;
    for (const c of room.cells) {
      if (frame.solid[c] || Math.hypot(frame.u[c], frame.v[c]) >= lowSpeed) continue;
      const [x, z] = scene.gridToWorld(c % stride, Math.floor(c / stride));
      pos.setXYZ(count++, x, 0.065, z);
    }
    pos.needsUpdate = true;
    dots.geometry.setDrawRange(0, count);
    dots.visible = count > 0;
  }
  return { select, mark };
}
