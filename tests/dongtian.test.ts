import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialPlayer } from '../src/dongtian/utils/playerUtils';
import { ItemType } from '../src/dongtian/types';
import { STORAGE_KEYS } from '../src/dongtian/constants/storageKeys';
import { createPlayerListing, settleListings } from '../src/dongtian/services/auctionService';
import { cliffProgress, visitCliff } from '../src/dongtian/services/cliffQuest';
import { breakthroughChance } from '../src/dongtian/utils/breakthroughChance';
import { applyOfflineEarnings, calculateOfflineEarnings } from '../src/dongtian/utils/offlineEarnings';
import { exportSave, importSave, loadBackupSaveData, loadGameData, restoreFromBackup, saveGameData } from '../src/dongtian/utils/saveManagerUtils';

const player = () => createInitialPlayer('云岫', ['talent-smart']);
beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
    removeItem: (k: string) => storage.delete(k),
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('洞天存档', () => {
  it('保留挂单、难度与上一份快照，损坏时可恢复', () => {
    const p = player();
    const item = p.inventory.pop()!;
    const listing = createPlayerListing(item, 100);
    expect(saveGameData(p, [], [listing], 'hard')).toBe(true);
    const first = loadGameData()!;
    expect(first.marketItems?.[0].sourceItemId).toEqual(item.id);
    expect(first.difficulty).toBe('hard');
    expect(importSave(exportSave(first))).toEqual(first);
    saveGameData({ ...p, exp: 300 }, []);
    expect(loadBackupSaveData()).toEqual(first);
    localStorage.setItem(STORAGE_KEYS.SAVE, '{}');
    expect(loadGameData()).toBeNull();
    expect(restoreFromBackup()).toBe(true);
    expect(loadGameData()).toEqual(first);
  });

  it('只合并旧版同轮保存的挂单', () => {
    const p = player();
    const listing = createPlayerListing(p.inventory.pop()!, 100);
    const data = { player: p, timestamp: 42, logs: [] };
    localStorage.setItem(STORAGE_KEYS.SAVE, JSON.stringify(data));
    localStorage.setItem(STORAGE_KEYS.SAVE_BACKUP, JSON.stringify({ ...data, marketItems: [listing] }));
    expect(loadGameData()?.marketItems).toHaveLength(1);
    localStorage.setItem(STORAGE_KEYS.SAVE, JSON.stringify({ ...data, timestamp: 85 }));
    expect(loadGameData()?.marketItems).toBeUndefined();
  });

  it('拒绝残缺数据', () => {
    expect(importSave('{"player":{},"logs":[]}')).toBeNull();
  });

  it('持续操作也落盘，导入后旧计时器不能覆盖新存档', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('document', { addEventListener: vi.fn() });
    vi.stubGlobal('window', { addEventListener: vi.fn() });
    const { useGameStore, importSnapshot } = await import('../src/dongtian/store/gameStore');
    const p = player();
    useGameStore.setState({ player: p, gameStarted: true, hasSave: true });
    for (let n = 1; n <= 17; n++) {
      useGameStore.getState().setPlayer({ ...p, exp: n });
      vi.advanceTimersByTime(1000);
    }
    expect(loadGameData()?.player.exp).toBeGreaterThanOrEqual(9);
    expect(importSnapshot({ player: { ...p, name: '青云' }, logs: [], timestamp: 1 })).toBe(true);
    useGameStore.getState().saveGame();
    vi.advanceTimersByTime(20000);
    expect(loadGameData()?.player.name).toBe('青云');
  });
});

it('整单计价，满 90 秒才结算，未售与天价挂单都保留', () => {
  const p = player();
  const item = { ...p.inventory[0], quantity: 3, rarity: '稀有' as const };
  const sale = { ...createPlayerListing(item, 120, 3), listedAt: 1000 };
  const young = { ...sale, id: 'young', listedAt: 1001 };
  const costly = { ...sale, id: 'costly', price: 999999999 };
  expect(settleListings([sale, young, costly], 91000, () => 0)).toEqual({
    sold: [sale], kept: [young, costly], earnings: 120,
  });
  expect(settleListings([sale], 91000, () => 1).kept).toEqual([sale]);
});

it('离线 48 小时按一天算，灵草留给上线收获一次', () => {
  const p = player();
  p.grotto = { ...p.grotto!, level: 4, autoHarvest: true, plantedHerbs: [
    { herbId: 'spirit-grass', herbName: '聚灵草', quantity: 2, plantTime: Date.now() - 3600000, harvestTime: Date.now() - 1800000 },
  ] };
  const after = (h: number) => applyOfflineEarnings(p, calculateOfflineEarnings(p, h * 3600000));
  expect(after(48)).toEqual(after(24));
  expect(after(48).inventory).toEqual(p.inventory);
  expect(after(48).grotto?.plantedHerbs).toHaveLength(1);
});

it.each(['wood', 'fire'] as const)('旧居路线 %s 不追计、不提前领、不可重复领取', route => {
  const p = player();
  p.statistics.adventureCount = 20;
  const start = visitCliff(p, route);
  expect(cliffProgress(start)).toBe(0);
  const other = route === 'wood' ? 'fire' : 'wood';
  expect(visitCliff(start, other)).toBe(start);
  start.statistics.adventureCount += 3;
  start.statistics.meditateCount += 12;
  expect(visitCliff(start, route)).toBe(start);
  const final = visitCliff({ ...start, realmLevel: 5 }, route);
  expect(final.inventory.at(-1)).toMatchObject({ type: ItemType.AdvancedItem, advancedItemType: 'foundationTreasure', advancedItemId: route === 'wood' ? 'ft_001' : 'ft_002' });
  expect(visitCliff(final, route)).toBe(final);
});

it('道心坚定在突破失败后生效，实际成功率封顶 95%', () => {
  const p = { ...player(), talentIds: ['talent-firm-dao'], realmLevel: 9 };
  expect(breakthroughChance(p, 1) - breakthroughChance(p, 0)).toBeCloseTo(0.2);
  expect(breakthroughChance(p, 12)).toBe(0.95);
});
