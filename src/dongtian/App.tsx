import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
} from 'react';
import {
  type TribulationState,
  type GameSettings,
  type PlayerStats,
} from './types';
import WelcomeScreen from './components/WelcomeScreen';
import StartScreen from './components/StartScreen';
import LoadingScreen from './components/LoadingScreen';

import type { BattleReplay } from './services/battleService';
import { useGameEffects } from './hooks/useGameEffects';
import {
  useGameStore,
  usePlayer,
  useSettings,
  useGameStarted,
} from './store';
import { useDeathDetection } from './hooks/useDeathDetection';
import { useAutoFeatures } from './hooks/useAutoFeatures';
import { usePassiveRegeneration } from './hooks/usePassiveRegeneration';
import { useAutoGrottoHarvest } from './hooks/useAutoGrottoHarvest';
import AlertModal from './components/AlertModal';
import { loadGameData } from './utils/saveManagerUtils';
import { showConfirm } from './utils/toastUtils';
import { AUTO_ADVENTURE_CONSTANTS } from './constants/appConstants';
import { useItemActionLog } from './hooks/useItemActionLog';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { usePlayTime } from './hooks/usePlayTime';
import { useGameInitialization } from './hooks/useGameInitialization';
import { useLevelUp } from './hooks/useLevelUp';
import { useGlobalAlert } from './hooks/useGlobalAlert';
import { useRebirth } from './hooks/useRebirth';

// 导入拆分后的 hooks
import { useAppHandlers } from './hooks/useAppHandlers';
import { useAppKeyboardShortcuts } from './hooks/useAppKeyboardShortcuts';
import { useGameViewHandlers, useModalsHandlers } from './hooks/useAppViewHandlers';
import { AppContent } from './components/AppContent';
import {
  useAppUIState,
  useIsAnyModalOpen,
} from './hooks/useAppUIState';
import {
  useNewGameDetection,
  useBattleResume,
  useRealmChangeDetection,
  useAchievementCheck,
  useDebugModeInit,
  useTribulationComplete,
} from './hooks/useAppLifecycle';
import { useHandlerGroups } from './hooks/useHandlerGroups';

function App() {
  // ========== Game Store 状态 ==========
  const hasSave = useGameStore((state) => state.hasSave);
  const setHasSave = useGameStore((state) => state.setHasSave);
  const gameStarted = useGameStarted();
  const setGameStarted = useGameStore((state) => state.setGameStarted);
  const player = usePlayer();
  const setPlayer = useGameStore((state) => state.setPlayer);
  const settings = useSettings();
  const setLogs = useGameStore((state) => state.setLogs);
  const loadGame = useGameStore((state) => state.loadGame);
  const startNewGame = useGameStore((state) => state.startNewGame);

  // ========== UI Store 状态（使用拆分后的 hook）==========
  const uiState = useAppUIState();
  const {
    modals,
    modalSetters,
    loading,
    cooldown,
    setLoading,
    setCooldown,
    purchaseSuccess,
    lotteryRewards,
    setCurrentShop,
    setItemToUpgrade,
    setLotteryRewards,
    lastBattleReplay,
    setBattleReplay,
    setRevealedBattleRounds,
    setTurnBasedBattleParams,
    itemActionLog: itemActionLogValue,
    setItemActionLog: setItemActionLogRaw,
    setReputationEvent,
    autoMeditate,
    autoAdventure,
    pausedByShop,
    pausedByBattle,
    pausedByReputationEvent,
    pausedByHeavenEarthSoul,
    pausedByTribulation,
    setAutoMeditate,
    setAutoAdventure,
    setPausedByShop,
    setPausedByBattle,
    setPausedByReputationEvent,
    setPausedByHeavenEarthSoul,
    setPausedByTribulation,
    closeCurrentModal,
    openTurnBasedBattle,
    resetAutoStates,
  } = uiState;

  const isAnyModalOpen = useIsAnyModalOpen();

  // 解构 modalSetters
  const {
    setIsInventoryOpen,
    setIsCultivationOpen,
    setIsAlchemyOpen,
    setIsSectOpen,
    setIsRealmOpen,
    setIsCharacterOpen,
    setIsAchievementOpen,
    setIsPetOpen,
    setIsLotteryOpen,
    setIsSettingsOpen,
    setIsDailyQuestOpen,
    setIsBattleModalOpen,
    setIsDebugModeEnabled,
    setIsAutoAdventureConfigOpen,
  } = modalSetters;

  // ========== 本地状态 ==========
  const [showWelcome, setShowWelcome] = useState(true);
  const [showCultivationIntro, setShowCultivationIntro] = useState(false);
  const [isDead, setIsDead] = useState(false);
  const [deathBattleData, setDeathBattleData] = useState<BattleReplay | null>(null);
  const [deathReason, setDeathReason] = useState('');
  const [tribulationState, setTribulationState] = useState<TribulationState | null>(null);
  const [autoAdventureConfig, setAutoAdventureConfig] = useState(AUTO_ADVENTURE_CONSTANTS.DEFAULT_CONFIG);

  // ========== 游戏效果 ==========
  const { visualEffects, createAddLog, triggerVisual } = useGameEffects();

  const addLog = useCallback((message: string, type?: "normal" | "gain" | "danger" | "special") => {
    if (setLogs && createAddLog) {
      const logFunc = createAddLog(setLogs);
      logFunc(message, type || "normal");
    }
  }, [createAddLog, setLogs]);

  // ========== 使用公共 hooks ==========
  const { setItemActionLog } = useItemActionLog({
    delay: 3000,
    externalSetter: setItemActionLogRaw,
  });

  useGameInitialization();

  usePlayTime({
    gameStarted,
    player,
    setPlayer,
  });

  const grottoHarvestHintRef = useRef('');
  useEffect(() => {
    if (!gameStarted || !player?.name || !player.grotto) return;
    if (grottoHarvestHintRef.current === player.name) return;
    grottoHarvestHintRef.current = player.name;
    const mature = (player.grotto.plantedHerbs || []).filter((h) => Date.now() >= h.harvestTime).length;
    if (mature > 0 && !player.grotto.autoHarvest) {
      useGameStore.getState().addLog(`洞府有 ${mature} 株灵草可收获。`, 'gain');
    }
  }, [gameStarted, player?.name, player?.grotto]);

  const { alertState, closeAlert } = useGlobalAlert();

  // ========== 生命周期 hooks ==========
  useDebugModeInit({ setIsDebugModeEnabled });

  useNewGameDetection({
    gameStarted,
    player,
    resetAutoStates,
  });

  useBattleResume({
    pausedByBattle,
    player,
    isDead,
    loading,
    setAutoAdventure,
    setPausedByBattle,
  });

  // ========== App Handlers ==========
  const appHandlers = useAppHandlers({
    player,
    setPlayer,
    addLog,
    triggerVisual,
    settings,
    gameStarted,
    autoMeditate,
    autoAdventure,
    setAutoMeditate,
    setAutoAdventure,
    pausedByReputationEvent,
    setPausedByShop,
    setPausedByReputationEvent,
    setPausedByHeavenEarthSoul,
    loading,
    cooldown,
    setLoading,
    setCooldown,
    setDeathReason,
    setItemActionLog,
    handleOpenTurnBasedBattle: openTurnBasedBattle,
    autoAdventureConfig,
  });

  const {
    handleMeditate,
    handleAdventure,
    breakthroughHandlers,
    adventureHandlers,
    dailyQuestHandlers,
    checkAchievements,
  } = appHandlers;

  // ========== 日常任务初始化 ==========
  // 游戏启动时，如果日常任务为空，自动刷新
  useEffect(() => {
    if (gameStarted && player && dailyQuestHandlers) {
      dailyQuestHandlers.initializeDailyQuests();
    }
  }, [gameStarted, player?.name, dailyQuestHandlers]);

  // ========== 等级提升与天劫 ==========
  const handleBreakthroughRef = useRef(breakthroughHandlers.handleBreakthrough);
  useEffect(() => {
    handleBreakthroughRef.current = breakthroughHandlers.handleBreakthrough;
  }, [breakthroughHandlers.handleBreakthrough]);

  const { isTribulationTriggeredRef } = useLevelUp({
    player,
    setPlayer,
    tribulationState,
    setTribulationState,
    handleBreakthrough: (...args) => handleBreakthroughRef.current(...args),
    addLog,
    autoAdventure,
  });

  // 天劫完成处理
  const handleTribulationComplete = useTribulationComplete({
    setPlayer,
    setTribulationState,
    setDeathReason,
    addLog,
    handleBreakthroughRef,
  });

  // 境界变化监听
  useRealmChangeDetection({
    player,
    isTribulationTriggeredRef,
    updateQuestProgress: dailyQuestHandlers.updateQuestProgress,
  });

  // 成就检查
  useAchievementCheck({
    player,
    checkAchievements,
  });

  // ========== 涅槃重生 ==========
  const { handleRebirth } = useRebirth({
    setPlayer,
    setLogs,
    setGameStarted,
    setHasSave,
    setIsDead,
    setDeathBattleData,
    setDeathReason,
  });

  // ========== 死亡检测 ==========
  useDeathDetection({
    player,
    setPlayer,
    isDead,
    setIsDead,
    addLog,
    settings,
    lastBattleReplay,
    setDeathBattleData,
    setDeathReason,
    setIsBattleModalOpen,
    setAutoMeditate,
    setAutoAdventure,
    setItemActionLog,
  });

  // ========== 被动回血和冷却 ==========
  usePassiveRegeneration({
    player,
    setPlayer,
    cooldown,
    setCooldown,
  });

  // ========== 洞府自动收获 ==========
  useAutoGrottoHarvest({
    player,
    setPlayer,
    addLog,
  });

  // ========== 自动功能 ==========
  useAutoFeatures({
    autoMeditate,
    autoAdventure,
    player,
    loading,
    cooldown,
    isShopOpen: modals.isShopOpen,
    isReputationEventOpen: modals.isReputationEventOpen,
    isTurnBasedBattleOpen: modals.isTurnBasedBattleOpen,
    isAlertOpen: alertState?.isOpen ?? false,
    pausedByShop,
    pausedByBattle,
    pausedByReputationEvent,
    pausedByHeavenEarthSoul,
    pausedByTribulation,
    setPausedByShop,
    setPausedByBattle,
    setPausedByReputationEvent,
    setPausedByHeavenEarthSoul,
    setPausedByTribulation,
    handleMeditate,
    handleAdventure,
    setCooldown,
    autoAdventureConfig,
    setAutoAdventure,
    addLog,
  });

  // ========== 键盘快捷键 ==========
  const keyboardShortcuts = useAppKeyboardShortcuts({
    player,
    gameStarted,
    settings,
    handleMeditate,
    handleAdventure,
    autoMeditate,
    autoAdventure,
    setAutoMeditate,
    setAutoAdventure,
    setPausedByShop,
    setPausedByBattle,
    setPausedByReputationEvent,
    setIsInventoryOpen,
    setIsCultivationOpen,
    setIsCharacterOpen,
    setIsAchievementOpen,
    setIsPetOpen,
    setIsLotteryOpen,
    setIsSettingsOpen,
    setIsRealmOpen,
    setIsAlchemyOpen,
    setIsSectOpen,
    setIsDailyQuestOpen,
    setPlayer,
    handleCloseCurrentModal: closeCurrentModal,
    setIsAutoAdventureConfigOpen,
  } as any);

  useKeyboardShortcuts({
    shortcuts: keyboardShortcuts,
    enabled: gameStarted && !!player && !isDead,
  });

  // ========== Handler Groups ==========
  const { commonHandlersParams } = useHandlerGroups({
    appHandlers,
    handleRebirth,
    modalSetters,
    otherSettersAndState: {
      setItemToUpgrade,
      setCurrentShop,
      setBattleReplay,
      setRevealedBattleRounds,
      setTurnBasedBattleParams,
      setReputationEvent,
      setPlayer,
      addLog,
      autoMeditate,
      autoAdventure,
      pausedByShop,
      pausedByBattle,
      pausedByReputationEvent,
      pausedByHeavenEarthSoul,
      setAutoMeditate,
      setAutoAdventure,
      setPausedByShop,
      setPausedByBattle,
      setPausedByReputationEvent,
      setPausedByHeavenEarthSoul,
    },
  });

  const gameViewHandlers = useGameViewHandlers(commonHandlersParams);
  const modalsHandlers = useModalsHandlers(commonHandlersParams);

  // ========== 游戏启动时自动加载存档 ==========
  useEffect(() => {
    if (!showWelcome && hasSave && !player) {
      loadGame();
    }
  }, [showWelcome, hasSave, player, loadGame]);

  // ========== 开始新游戏 ==========
  const handleStartGame = useCallback((
    playerName: string,
    talentIds: string[],
    difficulty: GameSettings['difficulty'],
    spiritualRoots?: PlayerStats['spiritualRoots']
  ) => {
    const start = () => startNewGame(playerName, talentIds, difficulty, spiritualRoots);
    const old = loadGameData();
    if (!old) return start();
    showConfirm(`新角色将替换「${old.player.name}」· ${old.player.realm} ${old.player.realmLevel} 层（${new Date(old.timestamp).toLocaleString()}）。确定继续？`, '替换原存档', start);
  }, [startNewGame]);

  // ========== 渲染逻辑 ==========

  const prompt = alertState && <AlertModal {...alertState} onClose={closeAlert} />;
  // 显示欢迎界面
  if (showWelcome) {
    return (
      <><WelcomeScreen
        hasSave={hasSave}
        onStart={() => {
          setHasSave(false);
          setGameStarted(false);
          setPlayer(null);
          setLogs([]);
          setShowWelcome(false);
        }}
        onContinue={() => {
          setGameStarted(true);
          setShowWelcome(false);
        }}
      />{prompt}</>
    );
  }

  // 加载中
  if (hasSave && !player && gameStarted) {
    return <LoadingScreen />;
  }

  // 开始界面
  if (!hasSave && (!gameStarted || !player)) {
    return <><StartScreen onStart={handleStartGame} />{prompt}</>;
  }

  if (!player) {
    return null;
  }

  // 主游戏界面
  return (
    <AppContent
      player={player}
      setLogs={setLogs}
      visualEffects={visualEffects}
      loading={loading}
      cooldown={cooldown}
      settings={settings}
      isDead={isDead}
      setIsDead={setIsDead}
      deathBattleData={deathBattleData}
      setDeathBattleData={setDeathBattleData}
      deathReason={deathReason}
      setDeathReason={setDeathReason}
      tribulationState={tribulationState}
      showCultivationIntro={showCultivationIntro}
      setShowCultivationIntro={setShowCultivationIntro}
      isAnyModalOpen={isAnyModalOpen}
      purchaseSuccess={purchaseSuccess}
      lotteryRewards={lotteryRewards}
      setLotteryRewards={setLotteryRewards}
      itemActionLogValue={itemActionLogValue}
      setItemActionLog={setItemActionLog}
      autoAdventure={autoAdventure}
      setPlayer={setPlayer}
      setReputationEvent={setReputationEvent}
      autoAdventureConfig={autoAdventureConfig}
      setAutoAdventureConfig={setAutoAdventureConfig}
      handleTribulationComplete={handleTribulationComplete}
      handleRebirth={handleRebirth}
      closeAlert={closeAlert}
      alertState={alertState}
      gameViewHandlers={gameViewHandlers}
      modalsHandlers={modalsHandlers}
      adventureHandlers={adventureHandlers}
    />
  );
}

export default App;
