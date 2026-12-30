import { FOUNDATION_TREASURES } from '../constants/advanced';
import { ItemType, RealmType, type PlayerStats } from '../types';
import { addItemToInventory } from '../utils/inventoryUtils';

export const cliffPaths = {
  wood: { name: '守泉养木', action: '打坐', count: 12, treasure: FOUNDATION_TREASURES.ft_001 },
  fire: { name: '循火探山', action: '历练', count: 3, treasure: FOUNDATION_TREASURES.ft_002 },
};
export type CliffRoute = keyof typeof cliffPaths;

function count(player: PlayerStats, route: CliffRoute) {
  return (route === 'wood' ? player.statistics?.meditateCount : player.statistics?.adventureCount) ?? 0;
}

export function canVisitCliff(player: PlayerStats) {
  return player.realm === RealmType.QiRefining && !player.foundationTreasure
    && !player.cliffQuest?.claimed && count(player, 'fire') > 0;
}

export function cliffProgress(player: PlayerStats) {
  const quest = player.cliffQuest;
  if (!quest) return 0;
  return Math.max(0, Math.min(cliffPaths[quest.route].count, count(player, quest.route) - quest.startCount));
}

export function visitCliff(player: PlayerStats, route: CliffRoute): PlayerStats {
  if (!canVisitCliff(player)) return player;
  const quest = player.cliffQuest;
  if (!quest) return { ...player, cliffQuest: { route, startCount: count(player, route) } };
  const path = cliffPaths[route];
  if (quest.route !== route || cliffProgress(player) < path.count || player.realmLevel < 5) return player;
  const { id, name, description, rarity, advancedItemType } = path.treasure;
  return {
    ...player,
    cliffQuest: { ...quest, claimed: true },
    inventory: addItemToInventory(player.inventory, {
      name, description, rarity, type: ItemType.AdvancedItem, advancedItemType, advancedItemId: id,
    }),
  };
}
