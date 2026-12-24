import { Vector3 } from 'three-next';

// 模拟域通常大于住宅。按有墙体的实际范围取景，保留足够的室外操作空间。
export function planBounds(mask, width, height, cell, wallHeight) {
  let left = width,
    right = 0,
    top = height,
    bottom = 0;
  for (let j = 1; j <= height; j++)
    for (let i = 1; i <= width; i++) {
      if (!mask[i + j * (width + 2)]) continue;
      left = Math.min(left, i - 1);
      top = Math.min(top, j - 1);
      right = Math.max(right, i);
      bottom = Math.max(bottom, j);
    }
  if (right <= left || bottom <= top) {
    left = top = 0;
    right = width;
    bottom = height;
  }
  return {
    center: new Vector3(
      ((left + right - width) * cell) / 2,
      wallHeight / 2,
      ((top + bottom - height) * cell) / 2,
    ),
    half: new Vector3(
      Math.max(2, ((right - left) * cell) / 2),
      wallHeight / 2,
      Math.max(2, ((bottom - top) * cell) / 2),
    ),
  };
}

// 逐角点计算透视视锥需要的距离，把近处墙顶和远处地面都纳入画面。
export function frameDistance(half, direction, fov, aspect, available = 0.86) {
  const back = direction.clone().normalize();
  const right = new Vector3().crossVectors(new Vector3(0, 1, 0), back).normalize();
  const up = new Vector3().crossVectors(back, right);
  const slope = Math.tan((fov * Math.PI) / 360) * available;
  let distance = 0;
  for (const x of [-half.x, half.x])
    for (const y of [-half.y, half.y])
      for (const z of [-half.z, half.z]) {
        const corner = new Vector3(x, y, z);
        const span = Math.max(Math.abs(right.dot(corner)) / aspect, Math.abs(up.dot(corner)));
        distance = Math.max(distance, back.dot(corner) + span / slope);
      }
  return distance;
}
