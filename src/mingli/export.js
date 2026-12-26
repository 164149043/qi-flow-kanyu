import { buildShareCard, buildHePanCard, cardBlob, cardDataUrl } from './sharecard.js';

function preview(title, body) {
  const dialog = document.createElement('dialog');
  dialog.className='ml-dialog export-panel';
  dialog.setAttribute('aria-label',title);
  dialog.innerHTML=`<header><h2>${title}</h2><button aria-label="关闭">×</button></header>
    ${body}<p class="dialog-status" role="status"></p>`;
  document.body.append(dialog);
  dialog.querySelector('header button').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  dialog.showModal();
  return dialog;
}

export function previewText(text, link=false) {
  const dialog=preview(link?'分享完整命盘':'AI 提问预览',`
    <p class="subtle">${link?'链接含完整生辰、所选城市与校正信息，仅分享给信任的人。':'可修改下方文本，复制后自行粘贴到 AI 对话。请先检查个人信息。'}</p>
    <textarea aria-label="待复制内容" ${link?'readonly':''}></textarea>
    <button class="btn-go" data-copy>${link?'确认复制链接':'复制提问文本'}</button>`);
  const field=dialog.querySelector('textarea');
  const status=dialog.querySelector('[role=status]');
  field.value=text;
  if (link && location.protocol==='file:') status.textContent='这是本机文件路径，其他设备需要相同路径的页面。跨设备建议分享图片。';
  dialog.querySelector('[data-copy]').onclick=async()=>{
    field.focus();
    field.select();
    let ok=false;
    try { await navigator.clipboard.writeText(field.value); ok=true; }
    catch { try { ok=document.execCommand('copy'); } catch { /* 保留选区用于手动复制 */ } }
    status.textContent=ok?'已复制到剪贴板。':'内容已选中，请手动复制。';
  };
}

export function previewImage(chart,pair,privateMode,year) {
  const dialog=preview(pair?'合盘对照卡':'四柱分享卡',`
    <div class="image-options"><select aria-label="导出宽度"><option value="2">高清 · 2160 px</option><option value="1">标准 · 1080 px</option></select>
      <button class="zoom">放大查看</button></div>
    <div class="image-frame"><img alt="命盘分享卡"></div>
    <div class="ai-img-btns"><button class="btn-go ghost" id="btnCopyImg">复制图片</button>
      <button class="btn-go" id="btnSaveImg">保存 PNG</button></div>`);
  const get=s=>dialog.querySelector(s);
  const status=get('[role=status]'), img=get('img');
  let canvas;
  function draw() {
    const opts={privateMode,year,hd:get('select').value==='2'};
    try {
      canvas=pair ? buildHePanCard(pair,opts) : buildShareCard(chart,opts);
      const src=cardDataUrl(canvas);
      if (src==='data:,') throw new Error();
      img.src=src;
      status.textContent=canvas.width+' × '+canvas.height+' px · '+(privateMode?'已隐藏出生日期和具体时间，仍含四柱。':'图片含出生资料，请谨慎分享。');
    } catch {
      canvas=null;
      img.removeAttribute('src');
      status.textContent='图片生成失败，请尝试标准尺寸。';
    }
    get('#btnCopyImg').disabled=get('#btnSaveImg').disabled=!canvas;
  }
  get('select').onchange=draw;
  get('.zoom').onclick=e=>{
    e.target.textContent=img.classList.toggle('large')?'适应宽度':'放大查看';
  };
  get('#btnCopyImg').onclick=async()=>{
    try {
      await navigator.clipboard.write([new ClipboardItem({'image/png':cardBlob(canvas)})]);
      status.textContent='图片已复制。';
    } catch { status.textContent='浏览器不支持复制图片，请使用「保存 PNG」。'; }
  };
  get('#btnSaveImg').onclick=()=>{
    const a=document.createElement('a');
    a.href=img.src;
    a.download=(pair?'命理合盘':'四柱命盘')+'_'+canvas.width+'px.png';
    a.click();
  };
  draw();
}
