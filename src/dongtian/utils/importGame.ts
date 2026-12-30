import { importSnapshot } from '../store/gameStore';
import { importSave } from './saveManagerUtils';
import { showConfirm, showError } from './toastUtils';
import type { ChangeEvent } from 'react';

export async function handleImportSave(event: ChangeEvent<HTMLInputElement>) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  try {
    const data = importSave(await file.text());
    if (!data) return showError('存档不完整或格式有误，原存档已保留。');
    const { name, realm, realmLevel } = data.player;
    showConfirm(
      `导入「${name}」· ${realm} ${realmLevel} 层（${new Date(data.timestamp).toLocaleString()}）？当前存档将被替换。`,
      '确认导入',
      () => {
        try {
          if (importSnapshot(data)) return window.location.reload();
        } catch (error) {
          console.error(error);
        }
        queueMicrotask(() => showError('导入失败，请检查存档内容和浏览器存储空间。'));
      }
    );
  } catch {
    showError('无法读取存档文件。');
  }
}
