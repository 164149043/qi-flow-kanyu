import { readArchive, updateArchive, HISTORY_LIMIT } from './core/archive.js';
import { parseHash } from './core/share.js';

export function recordHistory(hash, notify) {
  try { updateArchive(localStorage,'record',{hash}); }
  catch { notify('本机存储不可用，未写入历史。当前排盘不受影响。'); }
}

function description(hash) {
  const {A,B,calendar} = parseHash(hash);
  const pad = n=>String(n).padStart(2,'0');
  const person = p=>`${p.year}-${p.month<0?'闰':''}${pad(Math.abs(p.month))}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)} · ${p.gender?'男':'女'}${p.city?' · '+p.city:''}`;
  return (calendar==='lunar'?'农历 ':'公历 ') + person(A) + (B?' ／ '+person(B):'');
}

export function openArchive({current,restore,notify}) {
  const dialog = document.createElement('dialog');
  dialog.className = 'ml-dialog archive';
  dialog.setAttribute('aria-label','命盘档案');
  dialog.innerHTML = `
    <header><h2>命盘档案</h2><button aria-label="关闭" data-close>×</button></header>
    <section class="ml-scroll">
      <p class="subtle">档案仅存于当前浏览器，未加密。清除网站数据会移除档案，但不会清除浏览器中的链接记录。请勿在共用设备保存私人资料。</p>
      <form><label for="recordName">保存当前盘</label><p class="subtle"></p>
        <div class="save-row"><input id="recordName" maxlength="40" required placeholder="填写档案名称"><button class="btn-go">保存</button></div>
      </form>
      <div class="archive-tabs"><button data-tab="saved">我的收藏</button><button data-tab="recent">历史记录</button></div>
      <div class="preferences">
        <label><input type="checkbox"> 自动记录最近 ${HISTORY_LIMIT} 次排盘</label>
        <button data-clear>清空历史</button>
      </div>
      <input type="search" placeholder="搜索名称、出生日期或城市" aria-label="搜索档案">
      <p class="dialog-status" role="status"></p>
      <div class="records"></div>
    </section>`;
  document.body.append(dialog);
  const get = s=>dialog.querySelector(s);
  get('[data-close]').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  dialog.showModal();
  const status=get('.dialog-status'), name=get('#recordName'), search=get('[type=search]');
  const list=get('.records'), enabled=get('[type=checkbox]');
  let tab='saved', data, target=current;
  if (!current) get('.subtle').prepend('提交排盘后可收藏。');
  const error = () => { status.textContent='无法读写本机档案，请检查浏览器存储权限或可用空间。原有资料未被覆盖。'; };
  try { data=readArchive(localStorage); }
  catch {
    error();
    dialog.querySelectorAll('section > :not(.dialog-status)').forEach(el=>el.hidden=true);
    return;
  }

  function edit(hash) {
    target=hash;
    get('form').hidden=!hash;
    if (!hash) return;
    const prev=data.saved.find(e=>e.hash===hash);
    get('form label').textContent=prev?'修改档案名称':hash===current?'保存当前盘':'收藏历史命盘';
    get('form p').textContent=description(hash);
    name.value=prev?.name || '';
  }
  function commit(action, args, message) {
    try { data=updateArchive(localStorage,action,args); }
    catch { error(); enabled.checked=data.enabled; return false; }
    status.textContent=message;
    return true;
  }
  function paint() {
    const saved=tab==='saved';
    dialog.querySelectorAll('[data-tab]').forEach(btn=>{
      btn.setAttribute('aria-pressed',btn.dataset.tab===tab);
      btn.textContent=(btn.dataset.tab==='saved'?'我的收藏':'历史记录')+' · '+data[btn.dataset.tab].length;
    });
    get('.preferences').hidden=saved;
    get('[data-clear]').disabled=!data.recent.length;
    enabled.checked=data.enabled;
    list.replaceChildren();
    for (const entry of data[tab]) {
      const {hash}=entry;
      const title=entry.name || data.saved.find(e=>e.hash===hash)?.name || (parseHash(hash).B?'双人合盘':'单人排盘');
      const desc=description(hash);
      if (!(title+desc).toLowerCase().includes(search.value.trim().toLowerCase())) continue;
      const row=document.createElement('article');
      row.innerHTML='<button class="record-open"><strong></strong><span></span><small></small></button><button class="record-edit"></button><button class="record-delete">删除</button>';
      row.querySelector('strong').textContent=title;
      row.querySelector('span').textContent=desc;
      row.querySelector('small').textContent=new Date(entry.time).toLocaleString()+' · 打开 ↗';
      row.querySelector('.record-open').onclick=()=>{
        try { restore(hash); dialog.close(); notify('已打开命盘'); }
        catch { status.textContent='此盘无法还原，请检查档案资料。'; }
      };
      const modify=row.querySelector('.record-edit');
      modify.textContent=data.saved.some(e=>e.hash===hash)?'改名':'收藏';
      modify.onclick=()=>{edit(hash);name.focus();name.select();};
      row.querySelector('.record-delete').onclick=()=>{
        if (!confirm('从'+(saved?'收藏':'历史')+'中删除「'+title+'」？')) return;
        if (commit(saved?'remove':'forget',{hash},'已删除此条记录')) {
          if (target===hash) edit(current);
          paint();
        }
      };
      list.append(row);
    }
    if (!list.children.length) list.textContent=search.value?'没有匹配的档案':saved?'尚未收藏命盘。':'暂无记录。开启后将记录新提交的排盘。';
  }
  get('form').onsubmit=e=>{
    e.preventDefault();
    if (!name.value.trim()) { status.textContent='请填写档案名称'; return; }
    if (commit('save',{hash:target,name:name.value},'已保存到本机收藏')) {
      tab='saved'; search.value=''; edit(current); paint();
    }
  };
  enabled.onchange=()=>{
    commit('enable',{enabled:enabled.checked},enabled.checked?'已开启历史记录':'已停止记录，已有历史仍保留');
  };
  get('[data-clear]').onclick=()=>{
    if (confirm('清空所有历史记录？已收藏的命盘会保留。') && commit('clear',{},'历史已清空')) {
      edit(current); paint();
    }
  };
  dialog.querySelectorAll('[data-tab]').forEach(btn=>btn.onclick=()=>{
    tab=btn.dataset.tab;search.value='';status.textContent='';edit(current);paint();
  });
  search.oninput=paint;
  edit(current);
  paint();
}
