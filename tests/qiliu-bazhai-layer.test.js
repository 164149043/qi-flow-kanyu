import { describe, expect, test } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three-next';
import { bazhaiCompute } from '../src/fengshui/Bazhai.js';
import { bazhaiLayout, frameBazhai, releaseBazhaiFrame } from '../src/ui/BazhaiLayer.js';

const normal = {
  offset: 0,
  scale: 1,
  half: new Vector3(5.5, 0.98, 4.25),
  innerRadius: 1.8,
  bottom: 72,
  side: 22,
};
function cameraAt(w, h, x = 0.04, y = 0.91, z = 0.55) {
  const camera = new PerspectiveCamera(50, w / h, 0.1, 200);
  camera.position.set(x, y, z).normalize().multiplyScalar(16);
  camera.lookAt(0, 0.97, 0);
  return camera;
}

describe('炁流八宅外圈', () => {
  test('手动缩放后关掉八宅，焦平面上的位置与缩放比例保持一致', () => {
    const camera = cameraAt(840, 720);
    const target = new Vector3(0, 0.97, 0);
    frameBazhai(camera, 840, 720, normal);
    camera.position.lerp(target, 0.2);
    camera.updateMatrixWorld();
    const point = new Vector3(2, 1, 0).applyQuaternion(camera.quaternion).add(target);
    const before = point.clone().project(camera);
    releaseBazhaiFrame(camera, target);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const after = point.clone().project(camera);
    expect(before.x).toBeCloseTo(after.x, 6);
    expect(before.y).toBeCloseTo(after.y, 6);
    expect(camera.zoom).toBe(1);
    expect(camera.view.enabled).toBe(false);
  });

  test('正北为坎宫中心，八方按顺时针排列，扇区边界不能被误作星名位置', () => {
    const { sectors } = bazhaiCompute(180);
    expect(sectors.map((s) => s.gong).join('')).toBe('坎艮震巽离坤兑乾');
    expect(sectors.map((s) => s.bearing)).toEqual([0, 45, 90, 135, 180, 225, 270, 315]);
    const camera = cameraAt(840, 720, 0, 1, 0.00001);
    const ring = bazhaiLayout(camera, 840, 720, normal);
    for (const s of sectors) {
      const { x, y } = ring.outer(s.bearing);
      const a = (s.bearing * Math.PI) / 180;
      expect((x - ring.x) / ring.radius).toBeCloseTo(Math.sin(a), 6);
      expect((y - ring.y) / ring.radius).toBeCloseTo(-Math.cos(a), 6);
    }
  });

  test.each([0, 90, 137, 270])('俯斜视角和图上方向 %i° 共同决定宫界，内圈服从源图半径', (offset) => {
    const camera = cameraAt(840, 720, 0.53, 1, 0.23);
    const options = { ...normal, offset };
    const ring = bazhaiLayout(camera, 840, 720, options);
    for (let bearing = -22.5; bearing < 360; bearing += 22.5) {
      const a = ((bearing - offset) * Math.PI) / 180;
      const floor = new Vector3(Math.sin(a), 0, -Math.cos(a)).multiplyScalar(options.innerRadius);
      floor.project(camera);
      const p = ring.inner(bearing);
      expect(p.x).toBeCloseTo((1 + floor.x) * 420);
      expect(p.y).toBeCloseTo((1 - floor.y) * 360);
      const q = ring.outer(bearing);
      expect((p.x - ring.x) * (q.y - ring.y) - (p.y - ring.y) * (q.x - ring.x)).toBeCloseTo(0, 6);
    }
  });

  test.each([
    [878, 780, 72, 22],
    [390, 730, 100, 6],
    [390, 368, 6, 6],
    [320, 218, 6, 6],
    [844, 296, 6, 85],
  ])('%i × %i 自动取景时八方文字避开工具栏，保留镜头位置', (width, height, bottom, side) => {
    for (const scale of [0.5, 1, 2]) {
      const camera = cameraAt(width, height);
      const position = camera.position.clone();
      const options = { ...normal, scale, bottom, side };
      frameBazhai(camera, width, height, options);
      expect(camera.position.equals(position)).toBe(true);
      const ring = bazhaiLayout(camera, width, height, options);
      const r = ring.label / 2;
      const positions = [];
      for (const { bearing } of bazhaiCompute(180).sectors) {
        const { x, y } = ring.outer(bearing, ring.radius + ring.gap);
        expect(x - r).toBeGreaterThanOrEqual(side);
        expect(x + r).toBeLessThanOrEqual(width - side);
        expect(y - r).toBeGreaterThanOrEqual(0);
        expect(y + r).toBeLessThanOrEqual(height - bottom);
        for (const p of positions)
          expect(Math.max(Math.abs(x - p.x), Math.abs(y - p.y))).toBeGreaterThan(r * 2);
        positions.push({ x, y });
      }
    }
  });
});
