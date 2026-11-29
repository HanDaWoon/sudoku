'use strict';
const $ = id => document.getElementById(id);
const paths = {
  cup:'<path d="M7 3h10v5a5 5 0 0 1-10 0Zm0 2H3v2a4 4 0 0 0 5 4m9-6h4v2a4 4 0 0 1-5 4m-4 2v5m-5 3h10m-7-3h4"/>',
  help:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 2-2.5 2-2.5 4m0 3h.01"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  pause:'<path d="M9 6v12m6-12v12" stroke-width="3"/>',
  play:'<path d="m8 5 10 7-10 7Z"/>',
  levels:'<path d="M5 18v-4m7 4V9m7 9V4" stroke-width="3"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  undo:'<path d="m9 4-6 6 6 6m-5-6h10a6 6 0 0 1 0 12"/>',
  erase:'<path d="m3 14 10-11 8 8-10 10H9Zm4-5 8 8m-4 4h10"/>',
  pen:'<path d="m4 16 12-12a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20l-5 1Zm10-10 4 4"/>',
  refresh:'<path d="M20 10a8 8 0 0 0-14-4L3 9m0-6v6h6m-5 5a8 8 0 0 0 14 4l3-3m0 6v-6h-6"/>'
};
function icon(name) {return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+paths[name]+'</svg>';}
document.querySelectorAll('[data-icon]').forEach(el => el.innerHTML=icon(el.dataset.icon));
const names=['쉬움','보통','어려움','입문'], key='sudoku-club-v1', digits=[1,2,3,4,5,6,7,8,9];
function fresh(level, puzzle=Sudoku.create(level)) {
  return {...puzzle,level,values:[...puzzle.givens],notes:Array(81).fill(0),history:[],mistakes:0,selected:puzzle.givens.indexOf(0),memo:false,elapsed:0,paused:false};
}
function load(slot) {
  try {
    const s=JSON.parse(localStorage.getItem(slot));
    if (s && names[s.level] && (s.ranked || s.solution?.length===81) && [s.givens,s.values,s.notes].every(a=>Array.isArray(a)&&a.length===81) && Sudoku.indices.includes(s.selected) && Array.isArray(s.history)) return s;
  } catch {}
  return null;
}
const stageKey='sudoku-stages-v1', modeKey='sudoku-mode', clearedKey='sudoku-cleared';
let rankedBoard=load(key), stageBoard=load(stageKey);
let cleared=0, lastMode='';
try {
  cleared=Math.min(stages.length,Math.max(0,parseInt(localStorage.getItem(clearedKey),10)||0));
  lastMode=localStorage.getItem(modeKey);
} catch {}
let state=(lastMode==='stage' && stageBoard) || rankedBoard || fresh(0);
let since=null, pauseInFlight=null;
const rankedSolutions=new WeakMap();
state.mistakes ??= 0;
function solutionFor(board) {
  if (!board.ranked) return board.solution;
  if (!rankedSolutions.has(board)) rankedSolutions.set(board,Sudoku.solve(board.givens));
  return rankedSolutions.get(board);
}
function correct(i) {
  return Boolean(state.values[i]) && state.values[i]===solutionFor(state)[i];
}
const solved=()=>state.values.every((_,i)=>correct(i));
function score(level, seconds, mistakes) {
  const base=[1000,2000,3000,500][level];
  return Math.max(0,base+Math.floor(base*600/(600+Math.max(1,seconds)))-100*mistakes);
}
function save(){try{localStorage.setItem(state.stage ? stageKey : key,JSON.stringify(state));localStorage.setItem(modeKey,state.stage ? "stage" : "rank");}catch{}}
function clock(){
  const ms=state.elapsed+(since===null?0:performance.now()-since);
  const seconds=state.ranked
    ? state.ranked.result?.seconds ?? Math.max(0,Math.floor(((state.ranked.frozenAt ?? Date.now())-state.ranked.localStart)/1000))
    : Math.floor(ms/1000);
  $('time').textContent=[Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
}
function settle(){if(since!==null)state.elapsed+=performance.now()-since;since=null;}
function syncClock(){settle();if(!document.hidden&&!state.paused&&!solved()&&!document.querySelector("dialog[open]"))since=performance.now();clock();save();}
function peers(i,j){return Sudoku.units[i].some(u=>Sudoku.units[j].includes(u));}
const dialog=document.querySelector('dialog');
const cells=Sudoku.indices.map(i=>{
  const b=document.createElement('button');
  b.onclick=()=>{if(!state.paused&&!solved()){state.selected=i;render();}};
  $('board').append(b);
  return b;
});
function render(){
  const done=solved(), locked=done||state.paused, selected=state.selected;
  cells.forEach((b,i)=>{
    const n=state.values[i], row=Math.floor(i/9);
    b.className=['cell',[2,5].includes(row)?'block-end':'',row===8?'last-row':'',
      state.givens[i]?'':'user',i===selected?'selected':n&&n===state.values[selected]?'match':peers(i,selected)?'peer':'',
      n&&!correct(i)?'error':''].join(' ');
    b.tabIndex=!locked&&i===selected?0:-1;
    b.setAttribute('aria-pressed',i===selected);
    const notes=digits.filter(d=>state.notes[i]&(1<<d));
    b.setAttribute('aria-label', (row+1)+'행 '+(i%9+1)+'열, '+(n&&!correct(i)?'오답, ':'')+(n?(state.givens[i]?'주어진 숫자 ':'입력한 숫자 ')+n:'빈칸')+(notes.length?', 메모 '+notes.join(' '):''));
    if(!n && notes.length)b.innerHTML='<span class="notes">'+digits.map(d=>'<span>'+(notes.includes(d)?d:'')+'</span>').join('')+'</span>';
    else if (b.textContent!==String(n||'')) b.textContent=n||'';
  });
  $('board').inert=locked;
  $('cover').hidden=!locked;
  $('cover').classList.toggle('mosaic',state.paused && !done);
  $('cover-title').textContent=done?'퍼즐을 완성했어요!':'일시정지';
  $('resume').textContent=done?'다음 퍼즐':'계속하기';
  const syncing=pauseInFlight===state.ranked && Boolean(state.ranked);
  $('pause').disabled=done||syncing;
  $('resume').disabled=syncing;
  if(state.ranked?.pauseTarget===true && !syncing)$('resume').textContent='일시정지 다시 시도';
  $('resume').dataset.action=state.paused && state.ranked?.pauseTarget!==true?'resume':'';
  $('result').hidden=!done;
  $('retry-score').hidden=true;
  if (done) {
    if (state.stage) {
      $('cover-title').textContent=state.stage===stages.length?'100레벨을 모두 클리어했어요!':state.stage+'레벨 클리어!';
      $('result').textContent=score(state.level, Math.ceil(state.elapsed/1000), state.mistakes).toLocaleString()+'점';
      $('resume').textContent=state.stage===stages.length?'다시 풀기':'다음 레벨';
      if(state.stage>cleared){
        cleared=state.stage;
        try {localStorage.setItem(clearedKey,String(cleared));} catch {}
      }
    } else if (!state.ranked) $('result').textContent='일반 게임 · '+score(state.level, Math.ceil(state.elapsed/1000), state.mistakes).toLocaleString()+'점';
    else {
      const rank=state.ranked;
      $('result').textContent=rank.result ? '전체 랭킹에 반영 · '+rank.result.points.toLocaleString()+'점' : rank.error || '점수 등록 중…';
      $('retry-score').hidden=!rank.error || rank.expired;
    }
  }
  const inStage=Boolean(state.stage);
  $('rank-mode').hidden=!state.ranked;
  $('rank-play').setAttribute('aria-pressed',!inStage);
  $('stage-play').setAttribute('aria-pressed',inStage);
  $('levels').hidden=inStage;
  $('stage-label').hidden=!inStage;
  $('new-label').textContent=inStage?'다시 풀기':'새 게임';
  if(inStage){
    const select=$('stage-select');
    const unlocked=Math.min(stages.length,cleared+1);
    while(select.length<unlocked){
      const n=select.length+1;
      select.add(new Option(String(n),String(n)));
    }
    select.value=state.stage;
  }
  $('pause').innerHTML=icon(state.paused?'play':'pause');
  $('pause').setAttribute('aria-label',state.paused?'계속하기':'일시 정지');
  $('note').setAttribute('aria-pressed',state.memo);
  $('note').disabled=locked;
  $('undo').disabled=locked||!state.history.length;
  $('erase').disabled=locked||Boolean(state.givens[selected])||!(state.values[selected]||state.notes[selected]);
  $('pad').querySelectorAll('button').forEach(b=>b.disabled=locked);
  for (const button of $('levels').children) {
    const active = Number(button.dataset.level) === state.level;
    button.classList.toggle('active',active);
    button.setAttribute('aria-pressed',active);
  }
  const pct=Math.round(100*state.values.filter((_,i)=>correct(i)).length/81);
  $('mistakes').textContent='오답 '+state.mistakes+'회'+(state.mistakes?' · −'+(100*state.mistakes).toLocaleString()+'점':'');
  $('percent').textContent=pct+'%';$('progress').style.width=pct+'%';
  save();
}
function change(n){
  const i=state.selected;
  if(state.paused||solved())return;
  if(state.givens[i]){$('status').textContent='빈칸을 선택해 주세요.';return;}
  const memo=state.memo&&n!==0;
  if(memo&&state.values[i])return;
  if(!memo&&state.values[i]===n&&!state.notes[i])return;
  applyInput(i,n,memo);
}
function applyInput(i,n,memo,eventId) {
  state.history.push({i,values:[...state.values],notes:[...state.notes]});
  if(state.history.length>100)state.history.shift();
  if(memo)state.notes[i]^=1<<n;
  else {
    state.values[i]=n;state.notes[i]=0;
    if(correct(i))Sudoku.indices.forEach(j=>{if(peers(i,j))state.notes[j]&=~(1<<n);});
  }
  if(!memo && n && !correct(i)){
    state.mistakes++;
    if(state.ranked){
      (state.ranked.outbox??=[]).push({event:eventId??crypto.randomUUID(),cell:i,digit:n});
    }
  }
  $('status').textContent='';
  syncClock();render();
  if(state.ranked && solved())submitScore();
  else if(state.ranked?.outbox?.length)syncMistakes(state);
}

let confirmed=null;
function modal(title,body,label,action){
  $('dialog-title').textContent=title;$('dialog-text').textContent=body;$('confirm').textContent=label;
  confirmed=action;$('cancel').hidden=!action;dialog.setAttribute('aria-labelledby','dialog-title');dialog.showModal();syncClock();
}
function requestGame(level){
  if((!state.history.length&&!state.ranked)||solved()){startRankedGame(level);return;}
  modal('새 게임을 시작할까요?',names[level]+' 난이도의 새 퍼즐을 시작하면 현재 진행 내용이 사라집니다.','새 게임',()=>startRankedGame(level));
}
dialog.onclose=syncClock;
$('confirm').onclick=()=>{dialog.close();if(confirmed)confirmed();};
$('cancel').onclick=()=>dialog.close();
$('help').onclick=()=>modal('게임 방법','각 가로줄, 세로줄, 3×3 구역에 1부터 9까지의 숫자가 한 번씩만 들어가도록 채우세요.\n\n빈칸을 누른 뒤 숫자를 선택하세요. 오답을 입력할 때마다 100점이 차감돼요. 메모를 켜면 후보 숫자를 적거나 지울 수 있어요.','알겠어요',null);
// Display order is independent of IDs stored in saved games and rankings.
for (const level of [3,0,1,2]) {
  const button=document.createElement('button');
  button.dataset.level=level;
  button.textContent=names[level];
  button.onclick=()=>{if(level!==state.level)requestGame(level);};
  $('levels').append(button);
}
digits.forEach(n=>{const b=document.createElement('button');b.textContent=n;b.onclick=()=>change(n);$('pad').append(b);});
$('erase').onclick=()=>change(0);
$('note').onclick=()=>{state.memo=!state.memo;render();};
$('undo').onclick=()=>{const step=state.history.pop();if(step){state.values=step.values;state.notes=step.notes;state.selected=step.i;$('status').textContent='';render();}};
function newStage(n){
  const [board,answer]=stages[n-1];
  const difficulty=[3,0,1,2][Math.floor((n-1)/25)];
  return {...fresh(difficulty,{givens:Array.from(board,Number),solution:Array.from(answer,Number)}),stage:n};
}
function enterBoard(board){
  settle();save();
  if(state.stage)stageBoard=state;else rankedBoard=state;
  state=board;
  $('status').textContent='';
  syncClock();render();
}
function selectStage(n){
  const enter=()=>enterBoard(newStage(n));
  if(solved() || (!state.history.length && !state.mistakes))enter();
  else modal('퍼즐을 다시 시작할까요?', '현재 퍼즐의 입력 내용이 지워집니다. 클리어한 레벨은 유지됩니다.', '시작',enter);
}
$('stage-select').onchange=event=>{
  const n=Number(event.target.value);
  event.target.value=state.stage;
  selectStage(n);
};
$('stage-play').onclick=()=>{
  if(!state.stage)enterBoard(stageBoard || newStage(Math.min(cleared+1,stages.length)));
};
$('rank-play').onclick=()=>{
  if(!state.stage)return;
  enterBoard(rankedBoard || fresh(0));
  resumeRankedGame();
};
$('new').onclick=()=>state.stage?selectStage(state.stage):requestGame(state.level);
$('pause').onclick=()=>{
  if(state.ranked)return setRankedPause(state.ranked.pauseTarget ?? !state.paused);
  state.paused=!state.paused;
  syncClock();render();
};
$('resume').onclick=()=>{
  if(!solved())return $('pause').click();
  if(state.stage)enterBoard(newStage(Math.min(state.stage+1,stages.length)));
  else startRankedGame(state.level);
};
document.addEventListener('keydown',e=>{
  if(document.querySelector("main").inert||document.querySelector("dialog[open]")||state.paused||solved()||e.ctrlKey||e.metaKey||e.altKey)return;
  if(/^[1-9]$/.test(e.key))change(Number(e.key));
  else if(['Backspace','Delete','0'].includes(e.key))change(0);
  else if(e.key.startsWith('Arrow')){
    const i=state.selected, moves={ArrowLeft:i%9?i-1:i,ArrowRight:i%9<8?i+1:i,ArrowUp:Math.max(i%9,i-9),ArrowDown:Math.min(72+i%9,i+9)};
    state.selected=moves[e.key]??i;render();cells[state.selected].focus();
  } else return;
  e.preventDefault();
});
document.addEventListener('visibilitychange',syncClock);
window.addEventListener('pagehide',()=>{settle();save();});
window.addEventListener('pageshow',syncClock);
setInterval(clock,500);
syncClock();render();
