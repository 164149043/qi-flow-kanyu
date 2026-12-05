// 子午流注：十二时辰与当令的经。纯函数。

export interface ShichenInfo {
  /** 地支 */
  zhi: string;
  name: string;
  /** 起止小时，[23, 1] 表示 23 点到次日 1 点 */
  range: [number, number];
  /** 当令的经 */
  meridian: string;
}

export const SHICHEN: ShichenInfo[] = [
  { zhi: '子', name: '子时', range: [23, 1], meridian: 'GB' },
  { zhi: '丑', name: '丑时', range: [1, 3], meridian: 'LR' },
  { zhi: '寅', name: '寅时', range: [3, 5], meridian: 'LU' },
  { zhi: '卯', name: '卯时', range: [5, 7], meridian: 'LI' },
  { zhi: '辰', name: '辰时', range: [7, 9], meridian: 'ST' },
  { zhi: '巳', name: '巳时', range: [9, 11], meridian: 'SP' },
  { zhi: '午', name: '午时', range: [11, 13], meridian: 'HT' },
  { zhi: '未', name: '未时', range: [13, 15], meridian: 'SI' },
  { zhi: '申', name: '申时', range: [15, 17], meridian: 'BL' },
  { zhi: '酉', name: '酉时', range: [17, 19], meridian: 'KI' },
  { zhi: '戌', name: '戌时', range: [19, 21], meridian: 'PC' },
  { zhi: '亥', name: '亥时', range: [21, 23], meridian: 'TE' },
];

/** 某一时刻当令的时辰序号（0 是子时） */
export function shichenIndexAt(d: Date): number {
  const h = d.getHours() + d.getMinutes() / 60;
  if (h >= 23 || h < 1) return 0;
  return Math.floor((h - 1) / 2) + 1;
}

export function shichenAt(d: Date): ShichenInfo {
  return SHICHEN[shichenIndexAt(d)];
}

/** 时辰的显示文字，例如“亥时 21–23 点” */
export function shichenHours(s: ShichenInfo): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(s.range[0])}–${pad(s.range[1])} 点`;
}

export function hourLabel(h: number): string {
  return String(h).padStart(2, '0');
}
