/**
 * Game Store - Zustand 游戏核心状态管理
 * 管理玩家数据、日志、设置、存档相关状态
 * 使用 subscribe 订阅状态变化来触发自动保存
 */

import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import { type PlayerStats, type LogEntry, type GameSettings } from '../types';
import { createInitialPlayer } from '../utils/playerUtils';
import { uid } from '../utils/gameUtils';
import { STORAGE_KEYS } from '../constants/storageKeys';
import { TALENTS } from '../constants/index';
import { initializeEventTemplateLibrary } from '../services/adventureTemplateService';
import {
  type SaveData,
  loadGameData,
  saveGameData,
  ensurePlayerStatsCompatibility,
} from '../utils/saveManagerUtils';
import { calculateOfflineEarnings, applyOfflineEarnings, getOfflineEarningsLog } from '../utils/offlineEarnings';
import { useUIStore } from './uiStore';

// 默认游戏设置
const DEFAULT_SETTINGS: GameSettings = {
  soundEnabled: true,
  musicEnabled: true,
  soundVolume: 70,
  musicVolume: 50,
  autoSave: true,
  animationSpeed: 'normal',
  language: 'zh',
  difficulty: 'normal',
};

// 日志条数上限：防止长时间挂机日志无限增长，拖慢渲染与存档序列化
const MAX_LOG_COUNT = 500;

// 加载初始设置
function loadInitialSettings(): GameSettings {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (saved) {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(saved) };
    }
  } catch {
    // 忽略解析错误，降级使用默认设置
  }
  return DEFAULT_SETTINGS;
}

// 检查是否有存档
function checkHasSave(): boolean {
  return !!loadGameData();
}

// Store 状态接口
interface GameState {
  // 状态
  hasSave: boolean;
  saveFailed: boolean;
  gameStarted: boolean;
  player: PlayerStats | null;
  settings: GameSettings;
  logs: LogEntry[];

  // 状态 Setters
  setHasSave: (hasSave: boolean) => void;
  setGameStarted: (started: boolean) => void;
  setPlayer: (
    player:
      | PlayerStats
      | null
      | ((prev: PlayerStats | null) => PlayerStats | null)
  ) => void;
  setSettings: (
    settings: GameSettings | ((prev: GameSettings) => GameSettings)
  ) => void;
  setLogs: (logs: LogEntry[] | ((prev: LogEntry[]) => LogEntry[])) => void;

  // Actions
  addLog: (text: string, type: LogEntry['type']) => void;
  saveGame: () => void;
  loadGame: () => void;
  startNewGame: (
    playerName: string,
    talentIds: string[],
    difficulty: GameSettings['difficulty'],
    spiritualRoots?: PlayerStats['spiritualRoots']
  ) => void;
}

// 使用 subscribeWithSelector 中间件来支持选择性订阅
export const useGameStore = create<GameState>()(
  subscribeWithSelector((set, get) => ({
    // 初始状态
    hasSave: checkHasSave(),
    saveFailed: false,
    gameStarted: false,
    player: null,
    settings: loadInitialSettings(),
    logs: [],

    // 状态 Setters
    setHasSave: (hasSave) => set({ hasSave }),

    setGameStarted: (gameStarted) => set({ gameStarted }),

    setPlayer: (playerOrUpdater) => {
      set((state) => {
        const newPlayer =
          typeof playerOrUpdater === 'function'
            ? playerOrUpdater(state.player)
            : playerOrUpdater;
        return { player: newPlayer };
      });
    },

    setSettings: (settingsOrUpdater) => {
      set((state) => {
        const newSettings =
          typeof settingsOrUpdater === 'function'
            ? settingsOrUpdater(state.settings)
            : settingsOrUpdater;
        // 保存设置到 localStorage
        try {
          localStorage.setItem(
            STORAGE_KEYS.SETTINGS,
            JSON.stringify(newSettings)
          );
        } catch (error) {
          console.error('保存设置失败:', error);
        }
        return { settings: newSettings };
      });
    },

    setLogs: (logsOrUpdater) => {
      set((state) => {
        const newLogs =
          typeof logsOrUpdater === 'function'
            ? logsOrUpdater(state.logs)
            : logsOrUpdater;
        return { logs: newLogs };
      });
    },

    // 添加日志
    addLog: (text, type) => {
      set((state) => {
        const entry: LogEntry = {
          id: uid(),
          text,
          type,
          timestamp: Date.now(),
        };
        // 超出上限时丢弃最早的日志
        const logs =
          state.logs.length >= MAX_LOG_COUNT
            ? [...state.logs.slice(-(MAX_LOG_COUNT - 1)), entry]
            : [...state.logs, entry];
        return { logs };
      });
    },

    // 保存游戏
    saveGame: () => {
      const state = get();
      if (!state.player || !state.gameStarted) return;
      if (state.settings.difficulty === 'hard' && (state.player.hp <= 0 || state.player.lifespan <= 0)) return;
      const ok = saveGameData(state.player, state.logs, useUIStore.getState().marketItems, state.settings.difficulty);
      if (state.saveFailed !== !ok) set({ saveFailed: !ok });
    },

    // 加载游戏
    loadGame: () => {
      const state = get();
      if (!state.hasSave) return;

      try {
        // 重新生成事件模板库
        initializeEventTemplateLibrary(true);
        console.log('加载存档时重新生成事件模板库');

        const savedData = loadGameData();
        if (savedData) {
          // 使用统一的兼容性处理函数
          const loadedPlayer = ensurePlayerStatsCompatibility(savedData.player);

          // 计算离线收益
          const lastActiveTime = savedData.lastActiveTime || savedData.timestamp || Date.now();
          const elapsedMs = Date.now() - lastActiveTime;
          let finalPlayer = loadedPlayer;
          let offlineLog: string | null = null;

          if (elapsedMs > 30000) {
            // 离线超过 30 秒才计算
            const earnings = calculateOfflineEarnings(loadedPlayer, elapsedMs);
            finalPlayer = applyOfflineEarnings(loadedPlayer, earnings);
            offlineLog = getOfflineEarningsLog(earnings);
          }

          const offlineLogEntry: LogEntry | null = offlineLog ? {
            id: `offline-${Date.now()}`,
            text: offlineLog,
            type: 'gain' as const,
            timestamp: Date.now(),
          } : null;

          useUIStore.setState({ awaitBreakthrough: finalPlayer.exp >= finalPlayer.maxExp, requestBreakthrough: false });
          set({
            player: finalPlayer,
            settings: { ...state.settings, difficulty: savedData.difficulty ?? state.settings.difficulty },
            // 加载时同样限制日志条数，兼容旧的超大存档
            logs: offlineLogEntry
              ? [...(savedData.logs || []).slice(-MAX_LOG_COUNT), offlineLogEntry]
              : (savedData.logs || []).slice(-MAX_LOG_COUNT),
            gameStarted: true,
            hasSave: true,
          });

          useUIStore.getState().setMarketItems(savedData.marketItems ?? []);
          if (offlineLog) get().saveGame();
        } else {
          set({
            hasSave: false,
            gameStarted: false,
          });
        }
      } catch (error) {
        console.error('加载存档失败:', error);
        set({
          hasSave: false,
          gameStarted: false,
        });
      }
    },

    // 开始新游戏
    startNewGame: (playerName, talentIds, difficulty, spiritualRoots) => {
      const state = get();

      // 重新生成事件模板库
      initializeEventTemplateLibrary(true);
      console.log('开始新游戏时重新生成事件模板库');

      const newPlayer = createInitialPlayer(playerName, talentIds, spiritualRoots);
      const selectedTalents = talentIds
        .map((id) => TALENTS.find((t) => t.id === id))
        .filter(Boolean);
      const talentNames = selectedTalents.map((t) => t!.name).join('、');

      const initialLogs: LogEntry[] = [
        {
          id: uid(),
          text: '山门初开 · 炼气一层',
          type: 'special',
          timestamp: Date.now(),
        },
        {
          id: uid(),
          text: `你携一柄凡铁剑入山，寻得一座无人居住的洞府。石壁上留着半卷吐纳法，卷末画了一条通往山崖的小径。\n随身天赋 · ${talentNames}`,
          type: 'normal',
          timestamp: Date.now(),
        },
        {
          id: uid(),
          text: '打坐可积累修为。第一次历练后，回到手记查看「山崖旧居」。',
          type: 'gain',
          timestamp: Date.now(),
        },
      ];

      const newSettings = { ...state.settings, difficulty };

      if (!saveGameData(newPlayer, initialLogs, [], difficulty)) {
        window.alert('无法保存新角色，请检查浏览器存储空间。原存档已保留。');
        return;
      }
      useUIStore.setState({ marketItems: [], awaitBreakthrough: false, requestBreakthrough: false });
      get().setSettings(newSettings);
      set({
        saveFailed: false,
        player: newPlayer,
        logs: initialLogs,
        settings: newSettings,
        gameStarted: true,
        hasSave: true,
      });

    },
  }))
);

export function currentSnapshot(): SaveData | null {
  const { player, logs, settings } = useGameStore.getState();
  if (!player) return null;
  const timestamp = Date.now();
  const marketItems = useUIStore.getState().marketItems.filter(i => i.sellerId === 'player');
  return { player, logs, marketItems, timestamp, lastActiveTime: timestamp, difficulty: settings.difficulty };
}

// 导入后在重新挂载前停掉旧角色的全部保存入口，包括 pagehide。
export function importSnapshot(data: SaveData): boolean {
  const state = useGameStore.getState();
  const player = ensurePlayerStatsCompatibility(data.player);
  const difficulty = data.difficulty ?? state.settings.difficulty;
  if (!saveGameData(player, data.logs, data.marketItems, difficulty)) return false;
  if (saveTimeoutId) clearTimeout(saveTimeoutId);
  saveTimeoutId = null;
  useGameStore.setState({ player: null, gameStarted: false, hasSave: true, logs: [] });
  useUIStore.getState().setMarketItems([]);
  return true;
}

// 防抖保存的状态管理
let saveTimeoutId: ReturnType<typeof setTimeout> | null = null;
let lastSaveTime = 0;

// 执行保存的函数
function performSave() {
  const state = useGameStore.getState();
  if (state.player && state.gameStarted && state.settings.autoSave) {
    state.saveGame();
    lastSaveTime = Date.now();
  }
}

// 防抖保存函数
function debouncedSave() {
  const state = useGameStore.getState();

  // 检查是否应该保存
  if (!state.player || !state.gameStarted || !state.settings.autoSave) {
    return;
  }

  // 连续自动操作也必须定期落盘。
  const debounceDelay = Math.max(0, Math.min(1500, lastSaveTime + 8000 - Date.now()));

  // 清除之前的定时器
  if (saveTimeoutId) {
    clearTimeout(saveTimeoutId);
  }

  // 设置新的定时器
  saveTimeoutId = setTimeout(() => {
    performSave();
    saveTimeoutId = null;
  }, debounceDelay);
}

// 订阅 player 状态变化
useGameStore.subscribe(
  (state) => state.player,
  (player, prevPlayer) => {
    // 只在 player 真正变化时触发（排除初始加载）
    if (player && prevPlayer && player !== prevPlayer) {
      if (player.realm !== prevPlayer.realm || player.realmLevel !== prevPlayer.realmLevel) performSave();
      else debouncedSave();
    }
  },
  { equalityFn: Object.is }
);

// 订阅 logs 状态变化（可选，日志变化频繁，可以考虑不单独订阅）
useGameStore.subscribe(
  (state) => state.logs,
  (logs, prevLogs) => {
    // 只在日志真正增加时触发（不是初始加载或替换）
    if (logs && prevLogs && logs.length > prevLogs.length) {
      debouncedSave();
    }
  },
  { equalityFn: Object.is }
);

// 页面卸载前保存
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    // 清除待执行的防抖保存
    if (saveTimeoutId) {
      clearTimeout(saveTimeoutId);
    }
    // 立即执行保存
    performSave();
  });

  // 页面可见性变化时保存（用户切换标签页或最小化窗口时）
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      // 清除待执行的防抖保存，立即保存
      if (saveTimeoutId) {
        clearTimeout(saveTimeoutId);
        saveTimeoutId = null;
      }
      performSave();
    }
  });
}

// 导出便捷 hooks
export const usePlayer = () => useGameStore((state) => state.player);
export const useSettings = () => useGameStore((state) => state.settings);
export const useLogs = () => useGameStore((state) => state.logs);
export const useGameStarted = () => useGameStore((state) => state.gameStarted);
