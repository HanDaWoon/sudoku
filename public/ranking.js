'use strict';
const rankDialog=$('rank-dialog');
const profileKey='sudoku-club-profile';
let profile;
try { profile=JSON.parse(localStorage.getItem(profileKey)); } catch {}
if (!profile?.id) profile={id:crypto.randomUUID(), name:''};
if (!profile.name) {
  const pick=items=>items[Math.floor(Math.random()*items.length)];
  profile.name=pick(['느긋한','신나는','즐거운','씩씩한','빠른','고요한'])+
    pick(['수달','여우','판다','펭귄','고래','토끼'])+String(Math.floor(Math.random()*10000)).padStart(4,'0');
}
function saveProfile(){try{localStorage.setItem(profileKey,JSON.stringify(profile));}catch{}}
saveProfile();
window.addEventListener('storage',event=>{
  if(event.key===profileKey && event.newValue){
    const updated=JSON.parse(event.newValue);
    if(updated.id===profile.id)profile.name=updated.name;
  }
});
let listRequest=0, submitting=null;

async function rankingApi(path, body) {
  const response=await fetch('/api/'+path, body ? {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body), signal:AbortSignal.timeout(15000)
  } : {cache:'no-store', signal:AbortSignal.timeout(15000)});
  if (!response.headers.get('Content-Type')?.includes('application/json')) throw new Error('랭킹 서버에 연결하지 못했어요.');
  const data=await response.json();
  if (!response.ok) {
    const failure=new Error(data.message || '요청에 실패했어요.');
    failure.status=response.status;
    throw failure;
  }
  return data;
}
function displayError(e) {
  return e instanceof TypeError || e.name==='TimeoutError' ? '네트워크 연결을 확인하고 다시 시도해 주세요.' : e.message;
}
function showTable(entries,stageMode) {
  const container=$('rank-list');
  if (!entries.length) {container.textContent='아직 기록이 없어요. 첫 기록에 도전하세요.';return;}
  const wrap=document.createElement('div'), table=document.createElement('table');
  wrap.className='rank-list-wrap';
  const header=table.createTHead().insertRow();
  for (const label of (stageMode ? ['순위','닉네임','클리어 레벨'] : ['순위','닉네임','난이도','시간','점수'])) {
    const th=document.createElement('th');th.scope='col';th.textContent=label;header.append(th);
  }
  const body=table.createTBody();
  entries.forEach(entry=>{
    const row=body.insertRow();
    const values=stageMode ? [entry.position,entry.name,entry.stage+'레벨'] :
      [entry.position,entry.name,names[entry.level],Math.floor(entry.seconds/60)+'분 '+entry.seconds%60+'초',entry.points.toLocaleString()];
    for (const value of values){
      row.insertCell().textContent=value;
    }
  });
  wrap.append(table);container.replaceChildren(wrap);
}
let standingsMode='rank';
const pendingKey='sudoku-stage-result-'+profile.id;
let pendingStage=null, stageUpload=null;
try {pendingStage=JSON.parse(localStorage.getItem(pendingKey));}catch{}
function queueStageResult(board){
  if(!pendingStage || board.stage>=pendingStage.stage){
    pendingStage={stage:board.stage,values:[...board.values]};
    try {localStorage.setItem(pendingKey,JSON.stringify(pendingStage));}catch{}
  }
  syncStageResult().catch(()=>{}); // Retain offline completions for the next connection.
}
function syncStageResult(){
  if(!stageUpload && pendingStage){
    stageUpload=(async()=>{
      while(pendingStage){
        const record=pendingStage;
        await rankingApi('stage-finish',{...record,player:profile.id,name:profile.name});
        if(record===pendingStage){
          pendingStage=null;
          try {localStorage.removeItem(pendingKey);}catch{}
        }
      }
    })().finally(()=>{stageUpload=null;});
  }
  return stageUpload;
}
async function refreshList() {
  const version=++listRequest;
  const stageMode=standingsMode==='stage';
  $('rank-list-tab').setAttribute('aria-pressed',!stageMode);
  $('stage-list-tab').setAttribute('aria-pressed',stageMode);
  $('rank-form').querySelector('details').hidden=stageMode;
  $('rank-description').textContent=stageMode?'최고 클리어 레벨 기준 상위 20명입니다. 같은 레벨은 공동 순위예요.':'개인 최고 점수 기준 상위 20명입니다.';
  $('my-standing').textContent='';
  $('rank-list').textContent='기록을 불러오는 중…';
  try {
    if(stageMode)await syncStageResult();
    const {entries,mine}=await rankingApi('standings',{mode:stageMode?'stage':'rank',player:profile.id});
    if(version!==listRequest)return;
    $('my-standing').textContent=mine?'내 순위 · '+mine.position+'위 · '+(stageMode?mine.stage+'레벨':mine.points.toLocaleString()+'점'):'내 순위 · 첫 완료 기록을 기다리고 있어요.';
    showTable(entries,stageMode);
  } catch(e) {if(version===listRequest)$('rank-list').textContent=displayError(e);}
}
$('rank-list-tab').onclick=()=>{standingsMode='rank';refreshList();};
$('stage-list-tab').onclick=()=>{standingsMode='stage';refreshList();};
$('leaderboard').onclick=()=>{
  standingsMode=state.stage?'stage':'rank';
  $('nickname').value=profile.name;
  $('rank-error').textContent='';
  rankDialog.showModal();syncClock();refreshList();
};
window.addEventListener('online',()=>syncStageResult()?.catch(()=>{}));
const savedStage=state.stage?state:stageBoard;
if(savedStage?.stage && savedStage.values.every((v,i)=>v===savedStage.solution[i]))queueStageResult(savedStage);
else syncStageResult()?.catch(()=>{});
$('rank-close').onclick=()=>rankDialog.close();
rankDialog.onclose=syncClock;
$('rank-form').onsubmit=async event=>{
  event.preventDefault();
  const name=$('nickname').value.trim();
  if (!name) {$('rank-error').textContent='닉네임을 입력해 주세요.';return;}
  const button=$('rename');
  if (button.disabled)return;
  button.disabled=true;
  try {
    await rankingApi('rename',{player:profile.id,name});
    profile.name=name;
    saveProfile();
    $('nickname').value=name;
    $('rank-error').textContent='닉네임을 수정했어요.';
    refreshList();
  } catch(e) {$('rank-error').textContent=displayError(e);}
  finally {button.disabled=false;}
};

async function startRankedGame(level) {
  const main=document.querySelector('main');
  if(main.inert)return;
  main.inert=true;
  $('status').textContent='랭킹 퍼즐을 준비하고 있어요.';
  try {
    const run=await rankingApi('start',{name:profile.name,level,player:profile.id});
    settle();
    state=fresh(level,{givens:run.givens});
    state.ranked={id:run.id,localStart:Date.now()};
    $('status').textContent='';
  } catch {
    settle();
    state=fresh(level);
    $('status').textContent='랭킹에 연결할 수 없어 일반 게임을 시작했어요.';
  } finally {
    main.inert=false;
    syncClock();render();
  }
}
async function submitScore() {
  const rank=state.ranked;
  if(!rank||rank.result||rank.expired||submitting===rank.id||!solved())return;
  submitting=rank.id;
  delete rank.error;render();
  try {
    if(rank.outbox?.length)await flushMistakes(state);
    if(state.ranked!==rank)return;
    const result=await rankingApi('finish',{id:rank.id,values:state.values});
    if(state.ranked!==rank)return;
    rank.result=result;
    if(rankDialog.open)refreshList();
  } catch(e) {
    if(state.ranked!==rank)return;
    rank.error=displayError(e);
    rank.expired=e.status===410;
  } finally {
    if(submitting===rank.id)submitting=null;
    if(state.ranked===rank){clock();render();}
  }
}
$('retry-score').onclick=submitScore;


// Keep the event ID until acknowledgement so retries cannot charge twice.
const activeFlushes=new WeakMap();
function flushMistakes(board) {
  if(activeFlushes.has(board))return activeFlushes.get(board);
  const rank=board.ranked;
  const flush=(async()=>{
    while(rank.outbox?.length){
      const input=rank.outbox[0];
      const answer=await rankingApi('attempt',{id:rank.id,...input});
      rank.outbox.shift();
      board.mistakes=answer.mistakes+rank.outbox.length;
      if(state===board)save();
    }
  })().finally(()=>activeFlushes.delete(board));
  activeFlushes.set(board,flush);
  return flush;
}
async function syncMistakes(board){
  try {await flushMistakes(board);}
  catch(e){
    if(state===board)$('status').textContent=displayError(e);
  }
}
async function setRankedPause(target){
  const rank=state.ranked;
  if(!rank || pauseInFlight===rank)return;
  pauseInFlight=rank;
  rank.pauseTarget=target;
  rank.frozenAt??=Date.now();
  state.paused=true;
  syncClock();render();
  try {
    const result=await rankingApi('pause',{id:rank.id,paused:target});
    if(state.ranked!==rank)return;
    const now=Date.now();
    rank.localStart=now-result.elapsed;
    if(target)rank.frozenAt=now;
    else delete rank.frozenAt;
    state.paused=target;
    delete rank.pauseTarget;
    $('status').textContent='';
  } catch(e){
    if(state.ranked===rank)$('status').textContent=displayError(e);
  } finally {
    if(pauseInFlight===rank)pauseInFlight=null;
    if(state.ranked===rank){syncClock();render();}
  }
}
function resumeRankedGame(){
  if(state.stage)return;
  if(state.ranked?.pauseTarget!==undefined)setRankedPause(state.ranked.pauseTarget);
  // Resume a move saved by the previous, server-blocking input flow.
  const pending=state.ranked?.pending;
  if(pending){
    delete state.ranked.pending;
    applyInput(pending.cell,pending.digit,false,pending.event);
  }
  if(state.ranked?.outbox?.length)syncMistakes(state);
  if(state.ranked && solved())submitScore();
  if(!state.ranked && !state.paused && !state.history.length && !state.mistakes &&
     state.values.every((n,i)=>n===state.givens[i]) && !state.notes.some(Boolean)){
    startRankedGame(state.level);
  }
}
window.addEventListener('online',()=>{
  if(!state.ranked)return;
  if(solved())submitScore();
  else if(state.ranked.outbox?.length)syncMistakes(state);
});
resumeRankedGame();
