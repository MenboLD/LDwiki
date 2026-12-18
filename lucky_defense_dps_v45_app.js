const unitSelect = document.querySelector('#unitSelect');
const levelSelect = document.querySelector('#levelSelect');
const statusEl = document.querySelector('#status');
const runButton = document.querySelector('#runButton');
const storagePrefix = 'lucky-v45-web:';
let activeDraft = null;
let worker = null;
let workerReady = false;
let mainThreadRunner = null;
let mainThreadRunnerPromise = null;
let lastResult = null;
let previousSeed = null;

const units = window.V45_UNIT_DATA.units;
const numberUnitFields = [
  ['基礎攻撃力','基礎攻撃力'], ['基礎攻撃速度','基礎攻撃速度'], ['妖精の弓倍率','妖精の弓倍率'],
  ['共有攻撃速度倍率','共有攻撃速度倍率'], ['究極必要値','究極必要値'], ['試行時間（秒）','試行秒数'],
  ['試行回数','試行回数'], ['丸め桁','丸め桁']
];
const multipliers = [
  '単体倍率','範囲倍率','物理倍率','魔法倍率','秘伝書ボーナス','基本攻撃属性倍率',
  '究極属性倍率','防御減少倍率','最終ダメージ倍率','スキル属性ダメージ補正'
];
const criticals = ['クリティカル率','物理クリティカル倍率','魔法クリティカル倍率'];

function unitByName(name){ return units.find(u => u.name === name) || units[0]; }
function storageKey(){ return `${storagePrefix}${activeDraft.unit['ユニットID']}_Lv${levelSelect.value}`; }
function clone(v){ return JSON.parse(JSON.stringify(v)); }
function randomSeed(){
  const values=new Uint32Array(1);
  const seed=globalThis.crypto?.getRandomValues?globalThis.crypto.getRandomValues(values)[0]:Math.floor(Math.random()*0x100000000);
  const next=seed>>>0;
  previousSeed=next===previousSeed?(next+1)>>>0:next;
  return previousSeed;
}
function selectedBase(){ return unitByName(unitSelect.value).levels[levelSelect.value]; }
function normalizeDraft(d){
  // Older browser-saved Emily drafts had an empty ultimate threshold, which
  // the engine interpreted as one A/B skill use. Her actual condition is 15.
  if(d?.unit?.['ユニットID']==='EMILY_KING'&&Number(d.unit['究極必要値']||0)<15){
    d.unit['究極必要値']=15;
    d.unit['究極タイプ']='条件型';
  }
  return d;
}
function makeDraft(){
  const raw=localStorage.getItem(`${storagePrefix}${selectedBase().unit['ユニットID']}_Lv${levelSelect.value}`);
  if(raw){ try{return normalizeDraft(JSON.parse(raw))}catch{}}
  const d=clone(selectedBase());
  d.unit['試行秒数']=1000; d.unit['試行回数']=5;
  return normalizeDraft(d);
}
function persist(){
  if(!activeDraft)return;
  try{localStorage.setItem(storageKey(),JSON.stringify(activeDraft));}catch{}
}
function setStatus(text,kind=''){
  statusEl.textContent=text;
  statusEl.className=`status ${kind}`;
}
function field(label,value,group,key,opts={}){
  const wrap=document.createElement('label');wrap.className='field';
  const title=document.createElement('span');title.textContent=label;wrap.append(title);
  let input;
  if(opts.options){
    input=document.createElement('select');
    for(const opt of opts.options){const o=document.createElement('option');o.value=opt;o.textContent=opt;input.append(o)}
  }else{
    input=document.createElement('input');input.type=opts.type||'number';
    if(input.type==='number'){input.step=opts.step||'any';}
  }
  input.value=input.type==='number'&&value!==null&&value!==undefined&&Number.isFinite(Number(value))?String(Number(Number(value).toFixed(4))):(value??'');input.dataset.group=group;input.dataset.key=key;
  if(opts.index!==undefined)input.dataset.index=opts.index;
  if(opts.percent)input.dataset.percent='1';
  wrap.append(input);return wrap;
}
function renderUnitFields(){
  const box=document.querySelector('#unitFields');box.replaceChildren();
  for(const [label,key] of numberUnitFields){
    const val=activeDraft.unit[key];
    box.append(field(label,val,'unit',key,{step:key==='試行回数'||key==='丸め桁'?'1':'any'}));
  }
  box.append(field('究極タイプ',activeDraft.unit['究極タイプ'],'unit','究極タイプ',{type:'text'}));
}
function renderActions(){
  const table=document.querySelector('#actionsTable');table.replaceChildren();
  const head=document.createElement('thead');head.innerHTML='<tr><th>行動名</th><th>種類</th><th>倍率%</th><th>モーションF</th><th>発動率%</th><th>対象</th><th>種別</th><th>ダメージ</th></tr>';table.append(head);
  const body=document.createElement('tbody');
  activeDraft.actions.records.forEach((a,i)=>{
    const tr=document.createElement('tr');
    tr.append(cellInput(a,'行動名','action',i,'text'));
    tr.append(cellSelect(a,'行動種類','action',i,['基本攻撃','確率スキル','規定回数スキル','究極','パッシブ']));
    tr.append(cellInput(a,'ダメージ倍率%','action',i,'number','any'));
    tr.append(cellInput(a,'固定フレーム','action',i,'number','1'));
    tr.append(cellInput(a,'発動確率','action',i,'number','any',true));
    tr.append(cellSelect(a,'対象','action',i,['単体','範囲']));
    tr.append(cellSelect(a,'ダメージ種別','action',i,['物理','魔法']));
    tr.append(cellSelect(a,'ダメージあり','action',i,['あり','なし']));
    body.append(tr);
  });table.append(body);
}
function cellInput(row,key,group,index,type='text',step='any',percent=false){
  const td=document.createElement('td'),input=document.createElement('input');input.type=type;
  if(type==='number')input.step=step;
  let value=row[key];if(percent&&value!==null&&value!==undefined)value=Number(value)*100;
  if(type==='number'&&value!==null&&value!==undefined&&Number.isFinite(Number(value)))value=String(Number(Number(value).toFixed(4)));
  input.value=value??'';input.dataset.group=group;input.dataset.key=key;input.dataset.index=index;if(percent)input.dataset.percent='1';td.append(input);return td;
}
function cellSelect(row,key,group,index,values){
  const td=document.createElement('td'),select=document.createElement('select');
  if(row[key]!==null&&row[key]!==undefined&&!values.includes(row[key]))values=[row[key],...values];
  for(const value of values){const o=document.createElement('option');o.value=value;o.textContent=value;select.append(o)}
  select.value=row[key]??values[0];select.dataset.group=group;select.dataset.key=key;select.dataset.index=index;td.append(select);return td;
}
function renderMultipliers(){
  const box=document.querySelector('#multiplierFields');box.replaceChildren();
  for(const key of multipliers)box.append(field(key,activeDraft.multipliers[key],'multiplier',key));
}
function renderCritical(){
  const box=document.querySelector('#criticalFields');box.replaceChildren();
  for(const key of criticals){
    const value=activeDraft.critical[key];
    box.append(field(key,key==='クリティカル率'?Number(value)*100:value,'critical',key,{percent:key==='クリティカル率'}));
  }
}
function renderSpecial(){
  const table=document.querySelector('#specialTable');table.replaceChildren();
  const head=document.createElement('thead');head.innerHTML='<tr><th>項目</th><th>値</th><th>説明</th></tr>';table.append(head);
  const body=document.createElement('tbody');
  activeDraft.special.records.forEach((r,i)=>{
    const tr=document.createElement('tr');const label=document.createElement('td');label.textContent=r['項目']??'';tr.append(label);
    tr.append(cellInput(r,'値','special',i,'text'));
    const note=document.createElement('td');note.textContent=r['備考']??'';tr.append(note);body.append(tr);
  });table.append(body);
}
function updateSpeedPreview(){
  const u=activeDraft.unit;
  const fixed=String(u['ユニットID']).startsWith('MAGIC_SCHOLAR_');
  const speed=fixed?4:Number(u['基礎攻撃速度']||0)*Number(u['妖精の弓倍率']||0)*Number(u['共有攻撃速度倍率']||0);
  document.querySelector('#speedPreview').textContent=fixed?'最終攻撃速度：4.000（固定・速度補正を無視）':`計算上の最終攻撃速度：約${speed.toFixed(3)}`;
}
function render(){
  activeDraft=makeDraft();renderUnitFields();renderActions();renderMultipliers();renderCritical();renderSpecial();updateSpeedPreview();
  setStatus('設定を編集できます。初回計算時にエンジンを読み込みます。');
}
function parseInput(input){
  const raw=input.value.trim();
  if(input.dataset.percent){const n=Number(raw);return Number.isFinite(n)?n/100:null;}
  if(input.type==='number'){if(raw==='')return null;const n=Number(raw);return Number.isFinite(n)?n:null;}
  return raw;
}
function applyChange(input){
  const group=input.dataset.group,key=input.dataset.key,index=input.dataset.index;
  const val=parseInput(input);
  if(group==='unit')activeDraft.unit[key]=val;
  else if(group==='multiplier')activeDraft.multipliers[key]=val;
  else if(group==='critical')activeDraft.critical[key]=val;
  else if(group==='action')activeDraft.actions.records[Number(index)][key]=val;
  else if(group==='special')activeDraft.special.records[Number(index)][key]=val;
  persist();updateSpeedPreview();
}
document.addEventListener('change',e=>{if(e.target.dataset.group)applyChange(e.target)});
unitSelect.addEventListener('change',render);levelSelect.addEventListener('change',render);
for(const u of units){const o=document.createElement('option');o.value=u.name;o.textContent=u.name;unitSelect.append(o)}
unitSelect.value=units[0]?.name;render();

function getWorker(){
  if(worker)return worker;
  try{worker=new Worker('lucky_defense_dps_v45_simulator_worker.js');}
  catch(error){return null;}
  worker.onmessage=e=>{
    const m=e.data;
    if(m.type==='status'){setStatus(m.message,'loading');return;}
    if(m.type==='error'){runButton.disabled=false;setStatus(m.message,'error');return;}
    if(m.type==='result'){runButton.disabled=false;lastResult=m.result;showResult(m.result);setStatus('計算が完了しました。','ready');return;}
  };
  worker.onerror=e=>{runButton.disabled=false;setStatus(`Web Workerの起動に失敗しました：${e.message}`,'error')};
  return worker;
}
runButton.addEventListener('click',()=>{
  if(!activeDraft)return;
  persist();runButton.disabled=true;setStatus('計算エンジンを準備しています。初回は数十秒かかる場合があります。','loading');
  const payload={unitData:activeDraft,level:Number(levelSelect.value),seed:randomSeed()};
  if(location.protocol==='file:'){
    runInMainThread(payload);return;
  }
  const activeWorker=getWorker();
  if(activeWorker){activeWorker.postMessage({type:'run',...payload});return;}
  runInMainThread(payload);
});
async function runInMainThread(payload){
  try{
    if(!mainThreadRunnerPromise){
      mainThreadRunnerPromise=(async()=>{
        if(typeof window.loadPyodide!=='function'){
          await new Promise((resolve,reject)=>{
            const script=document.createElement('script');script.src=window.V45_PYODIDE_BASE+'pyodide.js';
            script.onload=resolve;script.onerror=()=>reject(new Error('PyodideをCDNから読み込めませんでした。インターネット接続を確認するか、start_web.cmdで起動してください。'));
            document.head.append(script);
          });
        }
        return window.createV45Runner({loadPyodideFn:window.loadPyodide,sourceB64:window.V45_ENGINE_B64,onStatus:message=>setStatus(message,'loading')});
      })();
    }
    mainThreadRunner=await mainThreadRunnerPromise;
    setStatus('シミュレーションを実行しています。file://で直接開いた場合、計算中は画面が一時停止します。','loading');
    const result=mainThreadRunner(payload);
    lastResult=result;showResult(result);setStatus('計算が完了しました。','ready');
  }catch(err){mainThreadRunnerPromise=null;setStatus(`計算できませんでした：${err?.message||err}`,'error');}
  finally{runButton.disabled=false;}
}
function fmt(n,digits=4){return Number(n||0).toLocaleString('ja-JP',{maximumFractionDigits:Math.min(digits,4),minimumFractionDigits:0});}
function effectContent(e){
  const labels={final_damage_multiplier:'最終ダメージ',basic_attr_multiplier:'基本攻撃属性ダメージ',critical_rate:'クリティカル率',physical_crit_multiplier:'物理クリティカル倍率',speed_bonus:'攻撃速度加算',speed_multiplier:'回転速度倍率',probability_addition:'スキル発動確率加算',grant_ultimate_attr:'究極属性付与',grant_basic_attr:'基本攻撃属性付与',grant_skill_attr:'スキル属性付与'};
  if(!e.stat)return e.description||'効果';
  const op=e.operation==='multiply'?'×':e.operation==='add'?'+':e.operation==='set'?'=':'';
  const suffix=e.stat==='critical_rate'||e.stat==='probability_addition'?'pt':e.stat==='speed_bonus'?'':(e.operation==='multiply'||e.stat==='physical_crit_multiplier')?'倍':'';
  const value=e.operation==='multiply'||e.stat==='critical_rate'||e.stat==='probability_addition'||e.stat==='speed_bonus'||e.stat==='physical_crit_multiplier'?fmt(e.stat==='critical_rate'||e.stat==='probability_addition'?Number(e.value)*100:e.value,e.stat==='critical_rate'||e.stat==='probability_addition'?2:4):fmt(Number(e.value)*100,2)+'%';
  return `${labels[e.stat]||e.stat} ${op}${value}${suffix}`;
}
function effectImpact(e){
  const n=e.averageImpact;
  if(n===null||n===undefined)return '—';
  if(e.impactUnit==='percent')return `${n>=0?'+':''}${fmt(n*100,2)}%`;
  if(e.impactUnit==='percentage_point')return `${n>=0?'+':''}${fmt(n*100,2)}pt`;
  if(e.impactUnit==='multiplier')return `${n>=0?'+':''}${fmt(n,4)}倍`;
  if(e.impactUnit==='speed_bonus')return `${n>=0?'+':''}${fmt(n,4)}`;
  return fmt(n,4);
}
function showResult(r){
  const cards=document.querySelector('#resultCards');cards.className='result-cards';cards.replaceChildren();
  const entries=[['中央値DPS',fmt(r.summary.medianDps,0)],['平均DPS',fmt(r.summary.averageDps,0)],['平均究極周期',`${fmt(r.summary.averageUltimateCycle,2)} 秒`],['試行時間',`${fmt(r.summary.averageElapsed,2)} 秒`],['試行回数',fmt(r.summary.trials,0)],['シード',String(r.seed)]];
  for(const [label,value] of entries){const el=document.createElement('div');el.className='metric';el.innerHTML=`<div class="label"></div><div class="value"></div>`;el.querySelector('.label').textContent=label;el.querySelector('.value').textContent=value;cards.append(el)}
  const effectSection=document.querySelector('#effectResults'),effectBody=document.querySelector('#effectTable tbody');effectBody.replaceChildren();
  const effects=r.effects||[];effectSection.hidden=effects.length===0;
  for(const e of effects){const tr=document.createElement('tr');
    const uptime=e.uptime===null||e.uptime===undefined?'—':`${fmt(e.uptime*100,2)}%`;
    for(const value of [e.name,e.target||'自己/味方',effectContent(e),effectImpact(e),uptime]){const td=document.createElement('td');td.textContent=value;tr.append(td)}
    effectBody.append(tr);
  }
  const tbody=document.querySelector('#resultTable tbody');tbody.replaceChildren();
  for(const a of r.actions){const tr=document.createElement('tr');
    for(const [v,cls] of [[a.name,''],[a.kind,'kind'],[fmt(a.averageCount,2),''],[fmt(a.perSecond,3),''],[fmt(a.averageDamage,0),''],[fmt(a.dps,0),''],[`${(a.ratio*100).toFixed(2)}%`,'']]){const td=document.createElement('td');td.textContent=v;td.className=cls;tr.append(td)}
    tbody.append(tr);
  }
  document.querySelector('#exportCsv').disabled=false;
}

document.querySelector('#exportSettings').addEventListener('click',()=>{
  if(!activeDraft)return;persist();download(JSON.stringify({version:'v45',level:Number(levelSelect.value),data:activeDraft},null,2),`${activeDraft.unit['ユニット名']}_Lv${levelSelect.value}_Web設定.json`,'application/json');
});
document.querySelector('#importSettings').addEventListener('change',async e=>{
  const file=e.target.files?.[0];if(!file)return;
  try{const obj=JSON.parse(await file.text());const data=obj.data||obj;if(data.unit?.['ユニットID']!==activeDraft.unit['ユニットID'])throw new Error('選択中のユニットと設定ファイルのユニットが異なります。');activeDraft=normalizeDraft(data);persist();render();setStatus('設定を読み込みました。','ready');}catch(err){setStatus(`設定を読み込めませんでした：${err.message}`,'error')}
  e.target.value='';
});
document.querySelector('#resetSettings').addEventListener('click',()=>{if(!activeDraft)return;localStorage.removeItem(storageKey());render();});
document.querySelector('#exportCsv').addEventListener('click',()=>{
  if(!lastResult)return;
  const rows=[['行動','種類','平均回数','回数/秒','平均ダメージ','DPS','DPS割合'],...lastResult.actions.map(a=>[a.name,a.kind,a.averageCount,a.perSecond,a.averageDamage,a.dps,a.ratio])];
  const csv='\uFEFF'+rows.map(row=>row.map(v=>`"${String(v??'').replaceAll('"','""')}"`).join(',')).join('\r\n');
  download(csv,`${activeDraft.unit['ユニット名']}_Lv${levelSelect.value}_行動別DPS.csv`,'text/csv;charset=utf-8');
});
function download(text,name,type){const blob=new Blob([text],{type});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();URL.revokeObjectURL(a.href)}
