import { floorView } from '../../plan/floors.js';
import { listPlans, uniqueName, saveManualVersion, removeVersion } from '../../plan/storage.js';
import { listVersions, autoLimit, manualLimit, imageKeys } from '../../plan/versions.js';
import { thumbnail } from './plan-panel.js';
import './versions.css';

const timestamp = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'medium' });

export function installVersions({ current, save, create }) {
  const dialog = document.createElement('dialog');
  dialog.id = 'versionsDialog';
  dialog.setAttribute('aria-labelledby', 'versionsTitle');
  dialog.innerHTML = `
    <header><h2 id="versionsTitle">版本历史</h2><button aria-label="关闭" id="closeVersions">×</button></header>
    <form>
      <input id="versionName" aria-label="版本名称" maxlength="32" placeholder="版本名称（可选）" autocomplete="off">
      <button class="primary">保存当前版本</button>
    </form>
    <p role="status" id="versionStatus"></p>
    <div id="versionBody">
      <div id="versionList" role="group" aria-label="可用版本"></div>
      <section id="versionPreview" hidden>
        <canvas width="680" height="390" aria-label="历史图纸预览"></canvas>
        <p id="versionSummary"></p>
        <div><button id="removeVersion">删除版本</button><button id="restoreVersion" class="primary">恢复为新方案</button></div>
      </section>
    </div>
    <p>历史仅保存在此浏览器。每份方案可手动保存 ${manualLimit} 版，另保留最近 ${autoLimit} 份自动备份。恢复时保留原方案。</p>`;
  document.body.append(dialog);
  const $ = (id) => dialog.querySelector('#' + id);
  const status = $('versionStatus');
  const name = $('versionName');
  let plan, selected;

  function preview(row) {
    selected = row;
    $('versionPreview').hidden = !row;
    if (!row) return;
    for (const button of $('versionList').children)
      button.setAttribute('aria-pressed', String(button.dataset.key === row.key));
    const canvas = dialog.querySelector('canvas');
    const restore = $('restoreVersion');
    try {
      const view = floorView(row.state);
      thumbnail(canvas, view);
      canvas.hidden = false;
      restore.disabled = false;
      const summary = [view.objects.length + ' 个图纸对象', view.unitsPerMeter ? '已校尺' : '未校尺'];
      if (row.state.floors) summary.push('预览当前层，恢复全部 ' + row.state.floors.length + ' 层');
      if (imageKeys(row.state).length) summary.push('预览隐藏底图');
      $('versionSummary').textContent = summary.join(' · ');
    } catch {
      canvas.hidden = true;
      restore.disabled = true;
      $('versionSummary').textContent = '版本数据不完整，无法恢复。';
    }
  }

  function refresh(key) {
    const list = $('versionList');
    const rows = listVersions(localStorage, plan.id);
    list.replaceChildren();
    for (const row of rows) {
      const button = document.createElement('button');
      button.dataset.key = row.key;
      const label = document.createElement('strong'),
        time = document.createElement('small');
      label.textContent = row.label;
      time.textContent = (row.auto ? '自动' : '手动') + ' · ' + timestamp.format(row.time);
      button.append(label, time);
      button.onclick = () => preview(row);
      list.append(button);
    }
    if (!rows.length) list.textContent = '暂无历史版本。可以先保存当前图纸，修改后再回来查看。';
    preview(rows.find((row) => row.key === key) || rows[0]);
  }

  document.getElementById('planVersions').onclick = () => {
    plan = current();
    if (!plan) return save();
    $('versionsTitle').textContent = plan.name + ' · 版本历史';
    name.value = '';
    status.textContent = '';
    dialog.showModal();
    try {
      refresh();
    } catch {
      $('versionList').replaceChildren();
      preview(null);
      status.textContent = '无法读取本机历史，请检查浏览器存储权限。';
    }
  };
  $('closeVersions').onclick = () => dialog.close();
  dialog.querySelector('form').onsubmit = (event) => {
    event.preventDefault();
    if (!save()) return;
    try {
      const key = saveManualVersion(localStorage, plan.id, current()?.snapshot, name.value);
      name.value = '';
      refresh(key);
      $('versionList').scrollTop = 0;
      status.textContent = '已保存当前版本。';
    } catch (e) {
      status.textContent =
        e.name === 'QuotaExceededError' ? '存储空间不足，请清理不再需要的历史版本。' : e.message;
    }
  };
  $('removeVersion').onclick = () => {
    if (!selected || !confirm('永久删除版本「' + selected.label + '」？当前图纸会保留。')) return;
    removeVersion(localStorage, plan.id, selected.key);
    refresh();
    status.textContent = '已删除该版本。';
  };
  $('restoreVersion').onclick = () => {
    if (!selected || !save()) return;
    if (!localStorage.getItem(selected.key)) {
      refresh();
      status.textContent = '该版本已移除，请重新选择。';
      return;
    }
    const state = selected.state;
    if (
      imageKeys(state).some((key) => !localStorage.getItem(key)) &&
      !confirm('该版本的部分底图已缺失，仍要恢复图纸吗？')
    )
      return;
    const copyName = uniqueName(listPlans(localStorage), plan.name.slice(0, 28) + ' · 恢复版');
    if (create(copyName, { ...state, source: plan.id })) dialog.close();
  };
}
