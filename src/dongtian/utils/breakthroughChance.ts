import type { PlayerStats } from '../types';
import { calculateSpiritualRootBreakthroughBonus } from '../constants/spiritualRoots';

export function breakthroughChance(player: PlayerStats, failures = player.breakthroughFailCount ?? 0) {
  const major = player.realmLevel >= 9;
  const roots = player.spiritualRoots ? calculateSpiritualRootBreakthroughBonus(player.spiritualRoots) : 0;
  const talents = player.talentIds ?? [];
  const firm = failures > 0 && (talents.includes('talent-firm-dao') || talents.includes('talent-firm-heart'));
  return Math.min(0.95, (major ? 0.6 : 0.9) + Math.min(0.3, failures * (major ? 0.05 : 0.03))
    + (firm ? 0.15 : 0) + (talents.includes('talent-prodigy') ? 0.1 : 0) + roots);
}
