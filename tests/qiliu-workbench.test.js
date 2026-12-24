import { describe, expect, test } from 'vitest';
import { Vector3, PerspectiveCamera } from 'three-next';
import { frameDistance, planBounds } from '../src/scene/Framing.js';
import { palaceDir, buildPalaceDrain } from '../src/fengshui/Jiuxing.js';

describe('炁流视口', () => {
  test('忽略模拟域外圈，按图纸墙体取中心', () => {
    const mask = new Uint8Array(102 * 82);
    mask[0] = 1;
    mask[11 + 21 * 102] = 1;
    mask[50 + 80 * 102] = 1;
    const { center, half } = planBounds(mask, 100, 80, 0.2, 2);
    expect(center.toArray()).toEqual([-4, 1, 2]);
    expect(half.toArray()).toEqual([4, 1, 6]);
    expect(planBounds(new Uint8Array(102 * 82), 100, 80, 0.2, 2).half.toArray()).toEqual([10, 1, 8]);
  });
  test.each([
    [390, 730],
    [390, 369],
    [875, 780],
    [670, 315],
    [320, 456],
  ])('在 %i × %i 可用空间中包含整个户型', (width, height) => {
    for (const back of [new Vector3(0.02, 1, -0.8), new Vector3(0.5, 1, 0.6), new Vector3(0, 1, 0.001)]) {
      const camera = new PerspectiveCamera(50, width / height, 0.1, 200);
      const half = new Vector3(6.4, 1, 6.8);
      const distance = frameDistance(half, back, 50, camera.aspect, 0.82);
      camera.position.copy(back).normalize().multiplyScalar(distance);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      for (const x of [-half.x, half.x])
        for (const y of [-half.y, half.y])
          for (const z of [-half.z, half.z]) {
            const point = new Vector3(x, y, z).project(camera);
            expect(Math.max(Math.abs(point.x), Math.abs(point.y))).toBeLessThanOrEqual(0.820001);
          }
    }
  });
});
describe('炁流九宫', () => {
  test('图纸上方向与实际地理方位一致', () => {
    const names = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
    names.forEach((name, k) => expect(palaceDir(75, 21, 150, 100, 0.5, k * 45)).toBe(name));
  });
  test('旋转 180 度后作用区域与原图中心对称', () => {
    const before = buildPalaceDrain(150, 100, 152, 2026, 0.5);
    const after = buildPalaceDrain(150, 100, 152, 2026, 0.5, 180);
    for (const [i, j] of [
      [26, 20],
      [70, 83],
      [129, 61],
      [52, 33],
      [43, 55],
    ]) {
      expect(after[i + j * 152]).toEqual(before[151 - i + (101 - j) * 152]);
    }
  });
});
