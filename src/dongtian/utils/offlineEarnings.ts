/**
 * 离线收益计算
 * 计算玩家离线期间的修行收益，在上线时结算展示
 */

import { type PlayerStats } from '../types';
import { REALM_ORDER } from '../constants/realms';


export interface OfflineEarnings {
  elapsedSeconds: number;
  elapsedText: string;
  meditationExp: number;
  spiritStoneIncome: number;
  lifespanSpent: number;
}

/**
 * 计算离线收益
 * @param player 玩家当前状态
 * @param elapsedMs 离线时长（毫秒）
 */
export function calculateOfflineEarnings(
  player: PlayerStats,
  elapsedMs: number
): OfflineEarnings {
  const elapsedSeconds = Math.floor(elapsedMs / 1000);
  const elapsedHours = elapsedSeconds / 3600;

  // 限制最大离线收益：24 小时
  const cappedHours = Math.min(elapsedHours, 24);

  // 格式化离线时间文本
  let elapsedText: string;
  if (elapsedSeconds < 60) {
    elapsedText = `${elapsedSeconds} 秒`;
  } else if (elapsedSeconds < 3600) {
    elapsedText = `${Math.floor(elapsedSeconds / 60)} 分钟`;
  } else if (elapsedSeconds < 86400) {
    const h = Math.floor(elapsedSeconds / 3600);
    const m = Math.floor((elapsedSeconds % 3600) / 60);
    elapsedText = `${h} 小时${m > 0 ? ` ${m} 分钟` : ''}`;
  } else {
    const d = Math.floor(elapsedSeconds / 86400);
    const h = Math.floor((elapsedSeconds % 86400) / 3600);
    elapsedText = `${d} 天${h > 0 ? ` ${h} 小时` : ''}`;
  }

  // 修行经验收益：基础打坐收益 × 离线系数(0.2) × 小时数
  const realmIdx = REALM_ORDER.indexOf(player.realm);
  const baseMeditationExp = (player.maxExp || 100) * 0.004; // 离线修炼约为当前进阶需求的 4.8% / 小时
  const meditationExp = Math.floor(baseMeditationExp * 0.2 * cappedHours * 60); // 0.2倍效率，按分钟计

  // 灵石收入：基于境界的固定时薪
  const hourlyStoneRate = Math.floor(50 * Math.pow(1.5, realmIdx));
  const spiritStoneIncome = Math.floor(hourlyStoneRate * cappedHours);

  // 单季作物由 useAutoGrottoHarvest 挂载时统一采收，含图鉴和变异收益。
  // 寿命消耗：离线时间按秒折算为年
  const lifespanSpent = cappedHours / (365 * 24) * 365; // 简化计算：按实际时间流逝

  return {
    elapsedSeconds,
    elapsedText,
    meditationExp,
    spiritStoneIncome,
    lifespanSpent,
  };
}

/**
 * 应用离线收益到玩家数据
 */
export function applyOfflineEarnings(
  player: PlayerStats,
  earnings: OfflineEarnings
): PlayerStats {
  const updated = { ...player };

  // 添加经验和灵石
  updated.exp = Math.min(
    (updated.exp || 0) + earnings.meditationExp,
    (updated.maxExp || 100) * 2
  );
  updated.spiritStones = (updated.spiritStones || 0) + earnings.spiritStoneIncome;

  // 消耗寿命
  updated.lifespan = Math.max(0, (updated.lifespan ?? 100) - earnings.lifespanSpent);

  return updated;
}

/**
 * 生成离线收益日志文本
 */
export function getOfflineEarningsLog(earnings: OfflineEarnings): string {
  const parts: string[] = [];
  parts.push(`你离线修炼了 ${earnings.elapsedText}`);

  if (earnings.meditationExp > 0) {
    parts.push(`获得 ${earnings.meditationExp} 修为`);
  }
  if (earnings.spiritStoneIncome > 0) {
    parts.push(`自动吸纳 ${earnings.spiritStoneIncome} 灵石`);
  }
  if (earnings.elapsedSeconds > 86400) parts.push('收益按 24 小时结算');
  if (earnings.lifespanSpent >= 0.01) parts.push(`消耗寿命 ${earnings.lifespanSpent.toFixed(2)} 年`);

  return parts.join(' · ');
}
