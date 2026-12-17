'use strict';
const $ = id => document.getElementById(id);
let info, selected, files = [], busy = false;
const mp3 = () => document.querySelector('input[name=format]:checked').value === 'mp3';
function size(n) {
  if (!n) return 'Unknown';
  const i = Math.min(4, Math.floor(Math.log(n) / Math.log(1024)));
  return (n / 1024 ** i).toFixed(i > 2 ? 2 : 1) + ' ' + ['B','KB','MB','GB','TB'][i];
}
function duration(n) {
  const hours = Math.floor(n / 3600);
  return (hours ? hours + ':' : '') + [Math.floor(n/60)%60, Math.floor(n)%60].map(x=>String(x).padStart(2,'0')).join(':');
}
async function request(path, data) {
  const response = await fetch('/'+path, data ? {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)
  } : {});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Request failed.');
  return result;
}
function note(message, progress=0) {
  $('message').textContent = message;
  $('bar').style.width = progress+'%';
  $('percent').textContent = progress+'%';
}
function popup(message, action) {
  const dialog = document.querySelector('dialog');
  $('prompt').textContent = message;
  $('yes').textContent = action ? 'Delete files' : 'OK';
  $('no').hidden = !action;
  $('no').onclick = () => dialog.close();
  $('yes').onclick = () => {dialog.close(); if(action) action();};
  dialog.showModal();
  (action ? $('no') : $('yes')).focus();
}
function fail(err) {
  note('Operation failed');
  popup(err instanceof TypeError ? 'Cannot reach MediaBox XP. Check that main.py is running.' : err.message);
}
function refresh() {
  const audio = mp3();
  $('video').hidden = audio;
  $('audio').hidden = !audio;
  $('download').textContent = audio ? 'Download MP3' : 'Download MP4';
  $('download').disabled = busy || !info || (!audio && !selected);
  $('selection').textContent = !info ? '' : audio ? 'MP3 · 320 kbps' : selected ? 'MP4 · '+selected.quality+' · '+selected.fps+' fps' : '';
  document.querySelectorAll('.editFile').forEach(b=>b.disabled=exporting);
  if(lengthSec) syncEdit();
  $('clear').disabled = busy || !files.length;
  $('fetch').disabled = $('url').disabled = busy;
  document.querySelectorAll('input[type=radio]').forEach(x=>x.disabled=busy);
}
function setBusy(value) {busy=value; refresh();}
function render(data) {
  info=data;
  selected=info?.rows[0];
  $('title').textContent = info?.title || 'Download from YouTube';
  $('subtitle').textContent = info ? [info.channel, duration(info.duration)].filter(Boolean).join(' · ') : 'Paste a link above and click Fetch video.';
  $('thumb').hidden = true;
  if (info) {
    $('thumb').onload = () => $('thumb').hidden = !info;
    $('thumb').src = 'https://i.ytimg.com/vi/'+info.video+'/mqdefault.jpg';
  }
  $('mp3size').textContent = info?.duration ? '~ '+size(info.duration*40000) : '';
  $('rows').replaceChildren();
  $('empty').hidden = !!selected;
  $('empty').textContent = info ? 'No video streams found. Choose MP3 Audio.' : 'Available qualities will appear here.';
  for (const row of info?.rows || []) {
    const tr = $('rows').insertRow();
    const cell = tr.insertCell();
    const radio = document.createElement('input');
    radio.type='radio'; radio.name='quality'; radio.checked=row===selected;
    radio.setAttribute('aria-label',row.quality+' '+row.fps+' fps');
    cell.append(radio,' '+row.quality);
    if (radio.checked) {
      tr.className='selected';
      const tag=document.createElement('b'); tag.textContent='Best'; cell.append(tag);
    }
    for (const val of [row.dimensions,row.fps,(row.size?'~ ':'')+size(row.size)]) tr.insertCell().textContent=val;
    tr.onclick=()=>{if(!busy) radio.click();};
    radio.onclick=e=>e.stopPropagation();
    radio.onchange=()=>{
      selected=row;
      document.querySelector('#rows .selected')?.classList.remove('selected');
      tr.className='selected'; refresh();
    };
  }
  document.querySelector('.list').scrollTop=0;
  refresh();
}
async function library() {
  const result = await request('files');
  files = result.files;

  $('count').textContent = files.length+' file'+(files.length===1?'':'s');
  $('usage').textContent = (files.length ? size(files.reduce((a,f)=>a+f.size,0)) : '0 B')+' used';
  $('total').textContent = $('count').textContent+' · '+$('usage').textContent;
  $('library').textContent = files.length ? '' : 'No downloads yet.';
  for (const file of files) {
    const a=document.createElement('a'), span=document.createElement('span');
    a.href='/file/'+encodeURIComponent(file.name); a.download=file.name;
    const row=document.createElement('div'), label=document.createElement('div'), edit=document.createElement('button');
    row.className='fileRow';
    label.textContent=file.name;
    span.textContent=size(file.size);
    label.append(span);
    a.textContent='Download';
    edit.className='editFile';
    edit.textContent='Edit';
    edit.onclick=()=>openEdit(file.name);
    row.append(label,a,edit);
    $('library').append(row);
  }
  refresh();
}
// Coordinates are relative to the browser viewport, above the taskbar.
const apps = [
  {win:$('win'), task:$('task')},
  {win:$('files'), task:$('folderTask')},
  {win:$('editor'), task:$('editTask')}
];
let active = null;
function position(app, x, y) {
  const w = app.win;
  if (w.hidden || w.classList.contains('full')) return;
  const maxX = innerWidth - w.offsetWidth;
  const maxY = document.querySelector('.task').offsetTop - w.offsetHeight;
  const clamp = (n, limit) => Math.max(0, Math.min(n, limit));
  app.x = clamp(x ?? app.x ?? Math.round(maxX * (app === apps[0] ? .5 : .78)), maxX);
  app.y = clamp(y ?? app.y ?? Math.round(maxY * (app === apps[0] ? .5 : .67)), maxY);
  w.style.left = app.x+'px';
  w.style.top = app.y+'px';
}
function raise(app) {
  if (app && app!==active) {
    for (const other of apps) {
      if(other===app) other.win.style.zIndex=3;
      else if(other===active) other.win.style.zIndex=2;
      else other.win.style.zIndex=1;
    }
  }
  active = app;
  for (const other of apps) {
    other.win.classList.toggle('active', other === app);
    other.task.classList.toggle('active', other === app);
  }
}
function view(id) {
  const app = apps[id === 'files' ? 1 : id === 'editor' ? 2 : 0];
  $('menu').hidden = true;
  app.win.hidden = app.task.hidden = false;
  position(app);
  raise(app);
  if (app === apps[1]) library().catch(fail);
  else if (app===apps[0]) $('url').focus({preventScroll:true});
}
function hide(app, close) {
  if(app===apps[2]) {
    if(close) unloadEdit();
    else player.pause();
  }
  app.win.hidden = true;
  app.task.hidden = close;
  raise(apps.filter(a=>!a.win.hidden).sort((a,b)=>b.win.style.zIndex-a.win.style.zIndex)[0]);
}
const observer = new ResizeObserver(()=>{
  for (const app of apps) position(app);
});
for (const app of apps) {
  const {win,task} = app;
  const head = win.querySelector('header');
  const max = head.querySelector('[title="Maximize"]');
  function maximize() {
    const full = win.classList.toggle('full');
    max.title = full ? 'Restore' : 'Maximize';
    max.textContent = full ? '❐' : '□';
    position(app);
  }
  win.onpointerdown = win.onfocusin = () => raise(app);
  head.querySelector('[title="Minimize"]').onclick = () => hide(app,false);
  head.querySelector('[title="Close"]').onclick = () => hide(app,true);
  max.onclick = maximize;
  head.ondblclick = e => {if (!e.target.closest('button')) maximize();};
  let drag;
  head.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0 || e.target.closest('button') || win.classList.contains('full')) return;
    drag = {x:e.clientX-win.offsetLeft, y:e.clientY-win.offsetTop};
    head.setPointerCapture(e.pointerId);
  };
  head.onpointermove = e => {
    if (drag && head.hasPointerCapture(e.pointerId)) position(app,e.clientX-drag.x,e.clientY-drag.y);
  };
  head.onlostpointercapture = () => {drag=null;};
  task.onclick = () => active===app ? hide(app,false) : view(['new','files','editor'][apps.indexOf(app)]);
  observer.observe(win);
}
window.addEventListener('resize',()=>apps.forEach(app=>position(app)));
$('start').onclick=()=>{$('menu').hidden=!$('menu').hidden;};
document.addEventListener('pointerdown', e=>{
  if (!e.target.closest('#menu,#start')) $('menu').hidden=true;
});
document.addEventListener('keydown', e=>{if(e.key==='Escape') $('menu').hidden=true;});
view('new');
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>view(b.dataset.view));
document.querySelectorAll('[name=format]').forEach(r=>r.onchange=()=>{view('new');refresh();});
$('url').oninput=()=>{if(info) render(null);note('Ready');};
$('source').onsubmit=async e=>{
  e.preventDefault();
  if(busy) return;
  view('new'); render(null); setBusy(true); note('Fetching video details…');
  try {render(await request('inspect',{url:$('url').value})); note('Ready to download');}
  catch(err){fail(err);} finally {setBusy(false);}
};
async function monitor() {
  const state=await request('status');
  note(state.message,state.progress);
  if(state.busy) {
    setBusy(true);
    setTimeout(()=>monitor().catch(err=>{setBusy(false);fail(err);}),500);
  } else {
    setBusy(false); await library();
    if(state.error) popup(state.message);
    else if(state.saved) note('Saved to data · '+state.saved,100);
  }
}
$('download').onclick=async()=>{
  setBusy(true);note('Starting…');
  try {
    await request('download',{token:info.token,key:mp3()?'mp3':selected.key});
    await monitor();
  } catch(err){setBusy(false);fail(err);}
};
$('clear').onclick=()=>{
  const names=files.map(f=>f.name);
  popup('Permanently delete all '+names.length+' MP3 and MP4 files in the data folder?\n\nThis includes media you placed there yourself. This cannot be undone.', async()=>{
    setBusy(true);
    try {hide(apps[2],true); await request('clear',{names}); note('Downloads cleared');}
    catch(err){fail(err);} finally {setBusy(false);library().catch(fail);}
  });
};
$('help').onclick=()=>popup('Paste a YouTube link and click Fetch video. Choose MP4 and a quality, or MP3 for audio only.\n\nOpen Downloads from the desktop or Start menu to save copies or clear your files. Closing a window keeps downloads running.\n\nDrag a title bar to move a window. Double-click it to maximize or restore.');
function clock(){document.querySelector('time').textContent=new Date().toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});}
const player = $('player');
let sourceName = '', lengthSec = 0, previewing = false, frame, exporting = false;
function editValues() {
  const start = $('inPoint').valueAsNumber, end = $('outPoint').valueAsNumber;
  const mode = document.querySelector('[name=operation]:checked').value;
  const remaining = mode==='keep' ? end-start : start+lengthSec-end;
  const valid = start>=0 && start<end && end<=lengthSec && remaining>=.05 &&
    (mode==='keep' || ((start===0 || start>=.05) && (end===lengthSec || lengthSec-end>=.05)));
  return {start,end,mode,remaining,valid};
}
function syncEdit() {
  const {start,end,mode,remaining,valid} = editValues();
  $('segment').style.left = (100*start/lengthSec || 0)+'%';
  $('segment').style.width = (100*(end-start)/lengthSec || 0)+'%';
  $('segment').parentElement.classList.toggle('remove',mode==='remove');
  $('resultTime').textContent = valid ? 'Result: '+duration(remaining)+' · '+remaining.toFixed(2)+' s' : 'Adjust start and end';
  $('preview').disabled = !valid;
  $('saveEdit').disabled = busy || !valid || !$('output').value.trim();
  $('editStatus').textContent = exporting ? 'Saving a copy…' : !valid ?
    'Keep at least 0.05 seconds per segment.' : previewing ? 'Playing edited preview…' : 'Blue sections will be saved. The original stays unchanged.';
}
function stopPreview() {
  cancelAnimationFrame(frame);
  previewing=false;
  player.pause();
  $('preview').textContent='▶ Preview';
  if(lengthSec) syncEdit();
}
function resetEdit() {
  stopPreview();
  document.querySelector('[value=keep]').checked=true;
  for (const id of ['inRange','inPoint','outRange','outPoint']) {
    const field=$(id);
    field.min=0; field.max=lengthSec; field.step=.001;
    field.value=id.startsWith('in')?0:lengthSec;
  }
  player.currentTime=0;
  syncEdit();
}
function unloadEdit() {
  stopPreview();
  lengthSec=0;
  player.removeAttribute('src');
  player.load();
  $('tools').disabled=true;
}
function openEdit(name) {
  if(exporting) return;
  if (name===sourceName && player.hasAttribute('src') && !player.error) return view('editor');
  unloadEdit();
  sourceName=name;
  $('sourceName').textContent=name;
  let base=name.slice(0,-4).replace(/[<>:"/\\|?*]/g,'_').replace(/^\.+/,'').trim() || 'Media';
  while(new TextEncoder().encode(base).length>226) base=Array.from(base).slice(0,-1).join('');
  $('output').value=base+' (Edited)';
  $('suffix').textContent=name.slice(-4).toLowerCase();
  $('editor').classList.toggle('music',name.toLowerCase().endsWith('.mp3'));
  $('editStatus').textContent='Loading media…';
  view('editor');
  player.src='/preview/'+encodeURIComponent(name);
}
player.onloadedmetadata=()=>{
  if (!Number.isFinite(player.duration) || !player.duration) {
    $('editStatus').textContent='Cannot read the duration of this file.'; return;
  }
  lengthSec=Math.round(player.duration*1000)/1000;
  $('tools').disabled=exporting;
  resetEdit();
};
player.onerror=()=>{
  if(!player.hasAttribute('src')) return;
  stopPreview();
  $('tools').disabled=true;
  $('editStatus').textContent='This browser cannot play the file. Try another browser or check the source.';
};
$('resetEdit').onclick=resetEdit;
for (const key of ['in','out']) {
  const slider=$(key+'Range'), field=$(key+'Point');
  function mark(n,seek) {
    stopPreview();
    if (Number.isFinite(n)) {
      slider.value=Math.max(0, Math.min(n,lengthSec));
      field.value=slider.value;
      if(seek) player.currentTime=Number(slider.value);
    }
    syncEdit();
  }
  slider.oninput=()=>mark(slider.valueAsNumber,true);
  field.oninput=()=>{stopPreview();slider.value=field.value;syncEdit();};
  field.onchange=()=>mark(field.valueAsNumber,true);
  $(key==='in'?'markIn':'markOut').onclick=()=>mark(player.currentTime,false);
}
document.querySelectorAll('[name=operation]').forEach(r=>r.onchange=()=>{stopPreview();syncEdit();});
$('output').oninput=syncEdit;
function previewTick() {
  if(!previewing || player.seeking) return;
  const {start,end,mode}=editValues();
  const t=player.currentTime;
  if(mode==='keep') {
    if(t>=end) stopPreview();
    else if(t<start-.001) player.currentTime=start;
  } else if(t>=start && t<end-.001) {
    if(end===lengthSec) stopPreview();
    else player.currentTime=end;
  }
}
function tick() {
  previewTick();
  if(previewing) frame=requestAnimationFrame(tick);
}
player.ontimeupdate=previewTick;
player.onended=()=>{if(previewing) stopPreview();};
$('preview').onclick=async()=>{
  if(previewing) return stopPreview();
  const {start,end,mode}=editValues();
  player.currentTime=mode==='keep'?start:(start===0?end:0);
  previewing=true;
  $('preview').textContent='■ Stop preview';
  syncEdit();
  tick();
  try {await player.play();}
  catch(err){if(previewing){stopPreview(); $('editStatus').textContent='Playback failed. Try again.';}}
};
$('saveEdit').onclick=async()=>{
  const {start,end,mode,valid}=editValues();
  if(!valid || busy) return;
  stopPreview();
  exporting=true; setBusy(true);
  $('tools').disabled=true;
  syncEdit();
  try {
    const result=await request('edit',{source:sourceName,start,end,mode,duration:lengthSec,name:$('output').value.trim()});
    note('Saved to data · '+result.saved,100);
    hide(apps[2],true);
    view('files');
  } catch(err){popup(err.message);}
  finally {
    exporting=false;
    setBusy(false);
    $('tools').disabled=!lengthSec;
    if(lengthSec) syncEdit();
  }
};

clock(); setInterval(clock,10000);
monitor().catch(fail);
