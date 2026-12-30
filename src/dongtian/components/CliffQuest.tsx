import { useState } from 'react';
import { Mountain } from 'lucide-react';
import { useGameStore } from '../store/gameStore';
import { useUIStore } from '../store/uiStore';
import { canVisitCliff, cliffPaths, cliffProgress, visitCliff, type CliffRoute } from '../services/cliffQuest';
import { Modal } from './common';

export default function CliffQuest() {
  const [open, setOpen] = useState(false);
  const player = useGameStore(s => s.player);
  const busy = useUIStore(s => s.loading || s.modals.isTurnBasedBattleOpen);
  if (!player || !canVisitCliff(player)) return null;
  const quest = player.cliffQuest;
  const path = quest && cliffPaths[quest.route];
  const progress = cliffProgress(player);
  const ready = path && progress === path.count && player.realmLevel >= 5;

  function choose(route: CliffRoute) {
    const game = useGameStore.getState();
    if (!game.player) return;
    const next = visitCliff(game.player, route);
    if (next === game.player) return;
    const chosen = cliffPaths[route];
    game.setPlayer(next);
    game.addLog(next.cliffQuest?.claimed
      ? `山崖旧居 · 石门应声而开。你取得筑基奇物【${chosen.treasure.name}】，可在储物袋炼化。`
      : `山崖旧居 · 你选择了${chosen.name}。再${chosen.action} ${chosen.count} 次，达到炼气五层后回访旧居。`, 'special');
    if (game.settings.autoSave) game.saveGame();
    setOpen(false);
  }
  return (
    <>
      <button className="dt-quest" disabled={busy} onClick={() => {
        useUIStore.setState({ autoAdventure: false, autoMeditate: false });
        setOpen(true);
      }}><Mountain size={16}/>{ready ? '旧居 · 取宝' : path ? path.name + ' ' + progress + '/' + path.count : '山崖旧居'}</button>
      <Modal isOpen={open} onClose={() => setOpen(false)} title="山崖旧居" size="md" height="auto">
        {quest && path ? (
          <>
            <p className="leading-8">{quest.route === 'wood' ? '泉眼旁，一截枯枝生出了新芽。每次吐纳，枝头便多一颗青露。' : '崖下的赤砂尚温，石壁间又多了一道火纹。顺着它走，便能找到炉心。'}</p>
            <p className="my-4 text-mystic-gold">{path.action} {progress} / {path.count}　炼气 {player.realmLevel} / 5 层</p>
            <button disabled={!ready || busy} className="dt-path disabled:opacity-60" onClick={() => choose(quest.route)}>
              {ready ? '推开石门，取得' : '待石门开启 · '}{path.treasure.name}
              <small>{path.treasure.description}</small>
            </button>
          </>
        ) : (
          <>
            <p className="leading-8">藤蔓深处，泉水和炉火各守着半扇石门。你掌中的玉符只能嵌入一侧。选定一条路，炼气五层后可回来取一件筑基奇物。</p>
            {(['wood', 'fire'] as const).map(route => {
              const option = cliffPaths[route];
              return <button key={route} disabled={busy} className="dt-path" onClick={() => choose(route)}>
                {option.name} · 再{option.action} {option.count} 次
                <small>{option.treasure.name} · {option.treasure.description}</small>
              </button>;
            })}
          </>
        )}
        <button className="mt-5 w-full py-2 text-stone-300" onClick={() => setOpen(false)}>暂且离开</button>
      </Modal>
    </>
  );
}
