import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Upload, RotateCcw, MountainSnow } from 'lucide-react';
import { handleImportSave } from '../utils/importGame';
import { loadBackupSaveData, loadGameData, restoreFromBackup } from '../utils/saveManagerUtils';
import { showError, showConfirm } from '../utils/toastUtils';

interface Props {
  hasSave: boolean;
  onStart: () => void;
  onContinue: () => void;
}

export default function WelcomeScreen({ hasSave, onStart, onContinue }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [save] = useState(loadGameData);
  const [backup] = useState(loadBackupSaveData);
  const resume = hasSave && save;
  function recover() {
    if (!backup) return;
    showConfirm(`恢复「${backup.player.name}」· ${backup.player.realm} ${backup.player.realmLevel} 层（${new Date(backup.timestamp).toLocaleString()}）？`, '恢复备份', () => {
      if (restoreFromBackup()) window.location.reload();
      else queueMicrotask(() => showError('恢复失败，请检查浏览器存储空间。'));
    });
  }
  return (
    <main className="dt-cover">
      <a href="index.html" className="dt-return"><ChevronLeft size={18}/>返回</a>
      <div className="dt-cover-body">
        <div className="dt-mark"><MountainSnow size={23} strokeWidth={1.25}/></div>
        <h1>洞天修仙纪</h1>
        <p>{resume ? `${resume.player.name} · ${resume.player.realm} ${resume.player.realmLevel} 层` : '山中无甲子，云深自有仙'}</p>
        <button className="dt-begin" onClick={resume ? onContinue : onStart}>
          {resume ? '继续游戏' : '开始游戏'}<ChevronRight size={20}/>
        </button>
        <div className="dt-secondary">
          {resume && <button onClick={onStart}><RotateCcw size={16}/>新游戏</button>}
          {!resume && backup && <button onClick={recover}><RotateCcw size={16}/>恢复备份</button>}
          <button onClick={() => input.current?.click()}><Upload size={16}/>导入存档</button>
        </div>
        <input ref={input} type="file" accept=".json,.txt" onChange={handleImportSave} hidden/>
      </div>
      <small>本机存档 · 可在设置中导出</small>
    </main>
  );
}
