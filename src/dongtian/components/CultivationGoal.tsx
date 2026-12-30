import { useGameStore } from '../store/gameStore';
import type { PlayerStats } from '../types';
import { REALM_ORDER } from '../constants/realms';
import { checkBreakthroughConditions } from '../utils/cultivationUtils';
import { shouldTriggerTribulation } from '../utils/tribulationUtils';
import { getPlayerTotalStats } from '../utils/statUtils';
import { breakthroughChance } from '../utils/breakthroughChance';
const formatNumber = (n: number) => n >= 100000
  ? new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
  : n.toLocaleString('zh-CN');
import { showConfirm, showInfo } from '../utils/toastUtils';
import { useUIStore } from '../store/uiStore';
import { ChevronRight, Compass } from 'lucide-react';

export function CultivationGoal({ player, onBag, onStats }: {
  player: PlayerStats; onBag: () => void; onStats: () => void;
}) {
  const { realm, realmLevel, exp, maxExp } = player;
  const next = REALM_ORDER[REALM_ORDER.indexOf(realm) + 1];
  const major = realmLevel >= 9;
  const peak = major && !next;
  const full = exp >= maxExp;
  const condition = major && next ? checkBreakthroughConditions(player, next) : null;
  const blocked = condition && !condition.canBreakthrough;
  const treasure = player.inventory.find(i => i.advancedItemType === 'foundationTreasure');
  const needsTreasure = next === '筑基期' && !player.foundationTreasure;
  const target = major ? next : realm + ' ' + (realmLevel + 1) + ' 层';
  const missing = Math.ceil(Math.max(0, maxExp - exp));
  const chance = Math.round(breakthroughChance(player) * 100);
  const manual = useGameStore(s => s.settings.manualBreakthrough);
  const busy = useUIStore(s => s.loading || s.modals.isTurnBasedBattleOpen);
  const ready = full && !blocked && !peak;
  const trial = shouldTriggerTribulation(player);
  const goal = peak ? '已至长生之巅' : blocked && full
    ? needsTreasure ? (treasure ? '炼化筑基奇物' : '历练寻觅筑基奇物') : condition.message.split('！')[0]
    : full ? '修为已满 · ' + target : '距' + target + '还差 ' + formatNumber(missing) + ' 修为';
  function inspect() {
    if (needsTreasure && treasure && major) return onBag();
    const request = () => useUIStore.setState({ requestBreakthrough: true });
    if (ready && trial) return request();
    const risk = '突破成功率约 ' + chance + '%。若失败，损失三成当前修为和一半当前气血。';
    if (ready) return showConfirm(risk + ' 确定现在冲关？', '突破至' + target, request);
    const advice = needsTreasure ? '筑基前需从历练等途径取得筑基奇物，并在储物袋炼化。' : condition?.message;
    showInfo([goal, advice, !major && (manual ? '修为满后，点击目标栏手动突破。' : '打坐可稳步积累修为，历练有机会获得物品。在线修为满后自动突破。'), !major && risk].filter(Boolean).join('\n'), '修行目标');
  }
  return (
    <section className="dt-goal">
      <button className="dt-vitals" onClick={onStats} aria-label="查看角色属性">
        <span><b>{player.name}</b>　{realm} {realmLevel} 层</span>
        <span>灵石 {formatNumber(player.spiritStones)}</span>
        <span>气血 {formatNumber(player.hp)} / {formatNumber(getPlayerTotalStats(player).maxHp)}</span>
        <span>修为 {formatNumber(Math.floor(exp))} / {formatNumber(maxExp)}</span>
        <progress value={Math.min(exp, maxExp)} max={maxExp}/>
      </button>
      <button className="dt-target" onClick={inspect} disabled={busy}>
        <Compass size={17}/><span>{goal}</span>
        <strong>{ready ? trial ? '渡劫' : '突破' : needsTreasure && treasure && major ? '储物袋' : '详情'}<ChevronRight size={15}/></strong>
      </button>
    </section>
  );
}
