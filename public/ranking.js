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
function showTable(entries) {
  const container=$('rank-list');
  if (!entries.length) {container.textContent='아직 기록이 없어요. 첫 기록에 도전하세요.';return;}
  const wrap=document.createElement('div'), table=document.createElement('table');
  wrap.className='rank-list-wrap';
  const header=table.createTHead().insertRow();
  for (const label of ['순위','닉네임','난이도','시간','점수']) {
    const th=document.createElement('th');th.scope='col';th.textContent=label;header.append(th);
  }
  const body=table.createTBody();
  entries.forEach((entry,i)=>{
    const row=body.insertRow();
    const duration=Math.floor(entry.seconds/60)+'분 '+entry.seconds%60+'초';
    for (const value of [i+1,entry.name,names[entry.level],duration,entry.points.toLocaleString()]){
      row.insertCell().textContent=value;
    }
  });
  wrap.append(table);container.replaceChildren(wrap);
}
async function refreshList() {
  const version=++listRequest;
  $('rank-list').textContent='기록을 불러오는 중…';
  try {
    const {entries}=await rankingApi('ranking');
    if(version===listRequest)showTable(entries);
  } catch(e) {if(version===listRequest)$('rank-list').textContent=displayError(e);}
}
$('leaderboard').onclick=()=>{
  $('nickname').value=profile.name;
  $('rank-error').textContent='';
  rankDialog.showModal();syncClock();refreshList();
};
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


async function checkRankedInput() {
  const rank=state.ranked, input=rank?.pending;
  if (!input || checkingEvent===input.event) return;
  checkingEvent=input.event;
  $('status').textContent='입력을 확인하고 있어요.';
  render();
  try {
    const answer=await rankingApi('attempt',{id:rank.id,...input});
    if(state.ranked!==rank)return;
    delete rank.pending;
    state.mistakes=answer.mistakes;
    if(answer.correct) applyInput(input.cell,input.digit,false);
    else {
      $('status').textContent='오답이에요. 100점 감점됐어요.';
      render();
    }
  } catch(e) {
    if(state.ranked!==rank)return;
    if(e.status===410 || e.status===409) delete rank.pending;
    $('status').textContent=displayError(e)+(rank.pending?' 숫자 버튼을 눌러 다시 확인하세요.':'');
    render();
  } finally {
    if(checkingEvent===input.event){
      checkingEvent=null;
      if(state.ranked===rank)render();
    }
  }
}
function resumeRankedGame(){
  if(state.stage)return;
  if(state.ranked?.pending)checkRankedInput();
  if(state.ranked && solved())submitScore();
  if(!state.ranked && !state.paused && !state.history.length && !state.mistakes &&
     state.values.every((n,i)=>n===state.givens[i]) && !state.notes.some(Boolean)){
    startRankedGame(state.level);
  }
}
resumeRankedGame();
