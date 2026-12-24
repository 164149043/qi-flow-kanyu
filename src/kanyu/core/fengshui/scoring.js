import { classifyMountain } from './twentyfour.js';
import { judgeRoom } from './geju.js';

const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
// judgeRoom pts(-25~25) → 0~100：pts=25→100、pts=0→50、pts=-25→0
const ptsToScore = (p) => clamp(Math.round(((p + 25) / 50) * 100), 0, 100);

export function comprehensiveScore({ bazhai, yearFx, xuankong, rooms = [], innerR = 30 }) {
  // ① 八宅层（宅本盘）：门主灶三方九星 —— 阳宅三要
  const xiang = bazhai.palaces.find((p) => p.gong === bazhai.doorGua);
  let bScore = 50;
  if (xiang) bScore += xiang.info.ji === '吉' ? 22 : xiang.info.ji === '凶' ? -18 : 0;
  // 未标门位时不以宅向代替门位。主卧须显式指定，同类多间按均值计入。
  const parts = [];
  if (xiang) parts.push({ name: '门位' + xiang.info.name, weight: 1, value: bScore });
  for (const [type, name] of [
    ['master', '主卧'],
    ['kitchen', '厨房'],
  ]) {
    const matches = rooms.filter((r) => r.type === type);
    if (!matches.length) continue;
    const sum = matches.reduce((n, r) => n + judgeRoom(r, bazhai, yearFx, innerR).basePts, 0);
    parts.push({ name, weight: 0.75, value: ptsToScore(sum / matches.length) });
  }
  const weight = parts.reduce((n, p) => n + p.weight, 0);
  const bazhaiLayer = {
    key: 'bazhai',
    name: '空间布局',
    weight: weight ? 40 : 0,
    score: weight ? Math.round(parts.reduce((n, p) => n + p.weight * p.value, 0) / weight) : null,
    note: parts.map((p) => p.name + ' ' + p.value).join(' · ') || '待标注',
  };
  const missing = [
    !xiang && '入户门',
    !rooms.some((r) => r.type === 'master') && '主卧',
    !rooms.some((r) => r.type === 'kitchen') && '厨房',
  ].filter(Boolean);
  const doorPalace = yearFx.palaces.find((p) => p.gong === bazhai.doorGua);
  const jiuxingLayer = {
    key: 'jiuxing',
    name: '流年九星',
    weight: 0,
    score: null,
    note: doorPalace ? '门位临' + doorPalace.info.star : yearFx.centerInfo.star + '入中',
  };
  const m = classifyMountain(xuankong.zuoshan);
  const reference = { text: `坐${xuankong.zuoshan}·${m.tag}（${m.luck}）` };

  // ④ 格局层（宅本盘）：玄空 到山到向/上山下水/平和
  const lv = xuankong.pattern.level;
  const gScore = lv === '大吉' ? 88 : lv === '凶' ? 32 : 60;
  const gejuLayer = {
    key: 'geju',
    name: '玄空格局',
    weight: weight ? 60 : 100,
    score: gScore,
    note: xuankong.pattern.name,
  };

  // 沿用原固定项 45:30 的比例。流年只作提示，不重复计分。
  const groups = { basePans: [gejuLayer, bazhaiLayer], flowYear: [jiuxingLayer] };
  const total = Math.round(weight ? gScore * 0.6 + bazhaiLayer.score * 0.4 : gScore);
  return {
    missing,
    score: total,
    level: total >= 75 ? '大吉' : total >= 60 ? '吉' : total >= 45 ? '平' : total >= 30 ? '凶' : '大凶',
    groups,
    reference,
  };
}
