// 循行的光珠：一个白亮的小圆珠，外面包一圈这条经颜色的光晕。大小按毫米算，凑近了看大、离远了看小。
import * as THREE from 'three-next';

export const ORB_RADIUS = 3.6;
export function makeOrb(color: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.SphereGeometry(ORB_RADIUS, 16, 12), new THREE.MeshBasicMaterial({ color: '#fffdf2' }));
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const ctx = cv.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  const tint = color.clone().convertLinearToSRGB();
  const r = Math.round(tint.r * 255), gr = Math.round(tint.g * 255), b = Math.round(tint.b * 255);
  grad.addColorStop(0, 'rgba(255,255,255,0.92)');
  grad.addColorStop(0.2, `rgba(${r},${gr},${b},0.62)`);
  grad.addColorStop(0.42, `rgba(${r},${gr},${b},0.31)`);
  grad.addColorStop(0.55, `rgba(${r},${gr},${b},0.16)`);
  grad.addColorStop(1, `rgba(${r},${gr},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.scale.setScalar(44);
  core.renderOrder = 7;
  glow.renderOrder = 6;
  g.add(glow, core);
  return g;
}
