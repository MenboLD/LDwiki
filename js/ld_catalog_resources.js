import { escapeHtml } from './ld_catalog_core.js';

const STORAGE_KEY = 'ldCatalog.resourceInfo.v1';
const BOX_IDS = new Set(['192','193','194','196','198']);
const PRECISIONS = ['integer','2','4'];
const PRECISION_LABELS = { integer:'整数', '2':'コンマ２', '4':'コンマ４' };
const MODE_LABELS = {1:'ノーマル',2:'ハード',3:'地獄',4:'神',5:'太初',6:'侵攻'};

function safeRead() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); }
  catch { return {}; }
}
function safeWrite(value) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch { /* storage may be unavailable */ }
}
function initialState(resources) {
  const saved = safeRead();
  const ids = resources.map((resource) => resource.id);
  const savedOrder = Array.isArray(saved.columnOrder) ? saved.columnOrder.filter((id) => ids.includes(id)) : [];
  const columnOrder = [...new Set([...savedOrder, ...ids])];
  const visible = { ...(saved.visible || {}) };
  ids.forEach((id) => { if (typeof visible[id] !== 'boolean') visible[id] = true; });
  const precision = { ...(saved.precision || {}) };
  ids.forEach((id) => { if (!PRECISIONS.includes(precision[id])) precision[id] = 'integer'; });
  return {
    days: Math.max(1, Math.min(9999, Number(saved.days) || 1)),
    triple: saved.triple !== false,
    boxesAvailable: saved.boxesAvailable !== false,
    rouletteAvailable: saved.rouletteAvailable !== false,
    hunterDouble: saved.hunterDouble === true,
    modeId: [1,2,3,4,5,6].includes(Number(saved.modeId)) ? Number(saved.modeId) : 2,
    selectedMatch: Math.max(1, Math.min(30, Number(saved.selectedMatch) || 1)),
    columnOrder, visible, precision,
    applyBoxOpen: saved.applyBoxOpen === true,
    applyInvitations: saved.applyInvitations === true,
    caseA: saved.caseA || null,
    caseB: saved.caseB || null,
  };
}

function binomialBelowLimit(trials, chance, limit) {
  if (trials <= 0) return 1;
  let total = 0;
  for (let successes = 0; successes < limit && successes <= trials; successes += 1) {
    total += (function binomial(n, k, p) {
      let choose = 1;
      for (let i = 1; i <= k; i += 1) choose = choose * (n - i + 1) / i;
      return choose * p ** k * (1 - p) ** (n - k);
    })(trials, successes, chance);
  }
  return total;
}

function expectedRouletteMultiplier(data) {
  const entries = data.roulette.multipliers;
  const weight = entries.reduce((sum, row) => sum + Number(row[1]), 0);
  return entries.reduce((sum, row) => sum + Number(row[0]) * Number(row[1]), 0) / weight;
}

export function createResourcePage({ store, data, view, compareView, dayButton, tripleButton, boxButton, rouletteButton, hunterButton, modeButtons, tableHead, tableBody, tableStatus, columnsOpen, columnsDialog, columnsClose, columnsList, daysDialog, daysOpen, daysClose, daysDisplay, daysKeypad, daysConfirm, summaryList, summaryNote, boxOpenButton, invitationUseButton, caseAApply, caseAAdd, caseBApply, caseBAdd, compareButton, compareBack, compareStatus, compareBody }) {
  const state = initialState(data.resources);
  const resourceMap = new Map(data.resources.map((resource) => [resource.id, resource]));
  const modeMap = new Map(data.modes.map((mode) => [Number(mode.id), mode]));
  const invitePer30 = data.recruitPer30Tickets;
  let dayDraft = String(state.days);

  function persist() {
    safeWrite({
      days:state.days, triple:state.triple, boxesAvailable:state.boxesAvailable, rouletteAvailable:state.rouletteAvailable,
      hunterDouble:state.hunterDouble, modeId:state.modeId, selectedMatch:state.selectedMatch,
      columnOrder:state.columnOrder, visible:state.visible, precision:state.precision,
      applyBoxOpen:state.applyBoxOpen, applyInvitations:state.applyInvitations, caseA:state.caseA, caseB:state.caseB,
    });
  }

  function roundForDisplay(value, id) {
    const digits = state.precision[id] === '4' ? 4 : state.precision[id] === '2' ? 2 : 0;
    const factor = 10 ** digits;
    const rounded = Math.ceil((Number(value || 0) - 1e-10) * factor) / factor;
    return { digits, rounded };
  }
  function formatAmount(value, id) {
    const { digits, rounded } = roundForDisplay(value, id);
    return new Intl.NumberFormat('ja-JP', { minimumFractionDigits:digits, maximumFractionDigits:digits }).format(rounded);
  }
  function iconHtml(resource, className='resource-icon') {
    return `<img class="${className}" src="resource-icons/${escapeHtml(resource.icon)}" alt="" loading="lazy">`;
  }
  function allColumnOrder() {
    const mode=modeMap.get(state.modeId);
    const allowed=new Set(['101','103','10','11']);
    if(state.applyInvitations){allowed.add('102');allowed.add('104');}
    if(Number(mode.id)!==1){
      if(state.boxesAvailable&&mode.boxId) allowed.add(mode.boxId);
      ['201','107','8000_0','8000_1','8000_2','8000_3'].forEach((id)=>allowed.add(id));
    }
    if(state.applyBoxOpen&&mode.boxId) Object.keys(data.boxExpectations[mode.boxId]||{}).forEach((id)=>allowed.add(id));
    return state.columnOrder.map((id) => resourceMap.get(id)).filter((resource) => resource && allowed.has(resource.id));
  }

  function dayTotals(matchCount, modeId=state.modeId) {
    const mode = modeMap.get(Number(modeId));
    const result = Object.fromEntries(data.resources.map((resource) => [resource.id, 0]));
    const meanMultiplier = expectedRouletteMultiplier(data);
    for (let match=1; match<=matchCount; match += 1) {
      const energy = state.triple && match <= 6 ? 3 : 1;
      const hunter = state.hunterDouble && match <= 10 ? 2 : 1;
      result['101'] += data.corePerMatch.gold * energy;
      result['103'] += data.corePerMatch.invitation * energy;
      result['10'] += data.corePerMatch.experience * energy;
      result['11'] += data.corePerMatch.hunter * energy * hunter;
      if (state.rouletteAvailable) {
        const triggerChance = data.roulette.chance * binomialBelowLimit(match - 1, data.roulette.chance, data.roulette.dailyLimit);
        const extraFactor = meanMultiplier - 1;
        result['101'] += data.corePerMatch.gold * energy * triggerChance * extraFactor;
        result['103'] += data.corePerMatch.invitation * energy * triggerChance * extraFactor;
      }
    }
    const modeSpecial = data.specialCumulative[String(mode.id)]?.[String(state.triple)]?.[String(matchCount)] || {};
    for (const [id, value] of Object.entries(modeSpecial)) {
      if (BOX_IDS.has(id) && !state.boxesAvailable) continue;
      result[id] = Number(value || 0);
    }
    if (Number(mode.id) === 1) {
      // Normal mode only awards these four resources; its quantities are shared with other modes.
      for (const id of [...BOX_IDS, '201','107','8000_0','8000_1','8000_2','8000_3']) result[id] = 0;
    }
    return Object.fromEntries(Object.entries(result).map(([id,value]) => [id, value * state.days]));
  }

  function effectiveTotals(matchCount=state.selectedMatch) {
    const totals = dayTotals(matchCount);
    const consumed = {};
    const mode = modeMap.get(state.modeId);
    if (state.applyBoxOpen && mode.boxId) {
      const boxAmount = totals[mode.boxId] || 0;
      if (boxAmount > 0) {
        consumed[mode.boxId] = boxAmount;
        totals[mode.boxId] = 0;
        const expected = data.boxExpectations[mode.boxId] || {};
        for (const [id, perBox] of Object.entries(expected)) totals[id] = (totals[id] || 0) + boxAmount * Number(perBox || 0);
      }
    }
    if (state.applyInvitations) {
      const invitations = totals['103'] || 0;
      if (invitations > 0) {
        consumed['103'] = invitations;
        totals['103'] = 0;
        const recruitments = invitations / 30;
        for (const [id, amount] of Object.entries(invitePer30)) totals[id] = (totals[id] || 0) + Number(amount) * recruitments;
      }
    }
    return { totals, consumed };
  }

  function renderToggles() {
    dayButton.textContent = `日数を設定：${state.days}日分`;
    const toggles = [
      [tripleButton,state.triple,'３倍効果を適用中','３倍効果はなし'],
      [boxButton,state.boxesAvailable,'ボックスは獲得可能','すでに５個獲得済み'],
      [rouletteButton,state.rouletteAvailable,'ルーレットは可能','すでに３回発生済み'],
      [hunterButton,state.hunterDouble,'ハンターポイント２倍を適用中','ハンターポイント２倍はなし'],
    ];
    toggles.forEach(([button,value,onText,offText]) => { button.setAttribute('aria-pressed',String(value)); button.textContent=value?onText:offText; });
    boxOpenButton.setAttribute('aria-pressed',String(state.applyBoxOpen));
    boxOpenButton.textContent=state.applyBoxOpen?'ボックス開封を適用中':'ボックス開封を適用する';
    invitationUseButton.setAttribute('aria-pressed',String(state.applyInvitations));
    invitationUseButton.textContent=state.applyInvitations?'招待状の使用を適用中':'招待状の使用を適用する';
    modeButtons.forEach((button) => {
      const selected=Number(button.dataset.modeId)===state.modeId;
      button.setAttribute('aria-pressed',String(selected));
      button.classList.toggle('is-selected',selected);
    });
  }

  function visibleColumns() {
    return allColumnOrder().filter((resource) => state.visible[resource.id]);
  }
  function renderTable() {
    const columns=visibleColumns();
    tableHead.replaceChildren();
    const firstHead=document.createElement('th'); firstHead.className='resource-match-sticky'; firstHead.scope='col'; firstHead.textContent='回数'; tableHead.append(firstHead);
    for (const resource of columns) {
      const th=document.createElement('th');
      th.innerHTML = iconHtml(resource, 'resource-header-icon');
      th.setAttribute('aria-label', resource.name);
      th.title = resource.name;
      tableHead.append(th);
    }
    const rows=[];
    for (let match=1;match<=30;match+=1) {
      const {totals}=effectiveTotals(match);
      const row=document.createElement('tr'); row.dataset.match=String(match); row.classList.toggle('is-selected',match===state.selectedMatch);
      const choice=document.createElement('th'); choice.scope='row'; choice.className='resource-match-sticky';
      choice.innerHTML=`<label><input type="radio" name="resource-match-choice" value="${match}" ${match===state.selectedMatch?'checked':''}><span>${match}</span></label>`;
      row.append(choice);
      for (const resource of columns) {
        const cell=document.createElement('td'); cell.textContent=formatAmount(totals[resource.id]||0,resource.id); row.append(cell);
      }
      rows.push(row);
    }
    tableBody.replaceChildren(...rows);
    const mode=modeMap.get(state.modeId);
    tableStatus.textContent=`${mode.name} ／ ${state.days}日 × 1日${state.selectedMatch}マッチまで（数値は期待値、端数は切り上げ）`;
  }

  function renderSummary() {
    const {totals,consumed}=effectiveTotals();

    // 表示順は指定された6グループで固定する。
    // マスターデータ上の実IDは、突破石=140、ルーンストーン=141。
    const summaryRows = [
      ['10','11'],
      ['101','102'],
      ['104','116','140'],
      ['201','107','141'],
      ['8000_0','8000_1','8000_2','8000_3'],
      ['103','192','193','194','196','198'],
    ];

    const renderedRows = summaryRows.map((ids) => {
      const row = document.createElement('div');
      row.className = 'resource-total-row';

      const items = ids.map((id) => {
        const resource = resourceMap.get(id);
        if (!resource) return null;

        const totalAmount = Number(totals[id] || 0);
        const consumedAmount = Number(consumed[id] || 0);
        if (totalAmount <= 0 && consumedAmount <= 0) return null;

        const amount = consumedAmount || totalAmount;
        const item = document.createElement('span');
        item.className = 'resource-total-item';
        item.title = resource.name;
        item.setAttribute('aria-label', `${resource.name}: ${formatAmount(amount,id)}`);
        item.innerHTML = `${iconHtml(resource,'resource-summary-icon')}<strong class="${consumedAmount?'is-consumed':''}">${formatAmount(amount,id)}</strong>`;
        if (consumedAmount) item.classList.add('is-consumed');
        return item;
      }).filter(Boolean);

      // 0個の項目を除外した後、実際に表示する件数で列幅を均等配分する。
      row.style.setProperty('--resource-count', String(items.length));
      row.replaceChildren(...items);
      return items.length ? row : null;
    }).filter(Boolean);

    summaryList.replaceChildren(...renderedRows);

    const mode=modeMap.get(state.modeId);
    summaryNote.textContent=`${mode.name}・${state.days}日・1日${state.selectedMatch}マッチの期待合計${state.applyBoxOpen||state.applyInvitations?'（適用中の使用効果を反映）':''}`;
  }

  function updateCase(which, add) {
    const key=which==='A'?'caseA':'caseB';
    const current=effectiveTotals().totals;
    const config={modeId:state.modeId,days:state.days,match:state.selectedMatch,flags:[state.triple?'３倍':'通常',state.boxesAvailable?'箱獲得可':'箱上限済',state.rouletteAvailable?'ルーレット可':'ルーレット済',state.hunterDouble?'ハンター2倍':'ハンター通常',state.applyBoxOpen?'箱開封適用':'箱未開封',state.applyInvitations?'招待状使用適用':'招待状未使用'].join('・')};
    if(add && state[key]) {
      const merged={...state[key].totals};
      Object.entries(current).forEach(([id,value])=>{merged[id]=(merged[id]||0)+value;});
      state[key]={...state[key],totals:merged,entries:(state[key].entries||1)+1,flags:'複数条件を加算',lastConfig:config};
    } else {
      state[key]={label:`ケース${which}`,totals:{...current},entries:1,...config};
    }
    persist(); renderCompare();
  }

  function renderCompare() {
    const a=state.caseA, b=state.caseB;
    const describe=(entry)=>entry?`${escapeHtml(MODE_LABELS[entry.modeId]||'') }・${Number(entry.days)||0}日・1日${Number(entry.match)||0}マッチ${entry.entries>1?`・${Number(entry.entries)}件加算`:''}<br>${escapeHtml(entry.flags||entry.lastConfig?.flags||'')}`:'未設定';
    compareStatus.innerHTML=`<div class="resource-case-card"><strong>ケースA</strong><span>${describe(a)}</span></div><div class="resource-case-card"><strong>ケースB</strong><span>${describe(b)}</span></div>`;
    const ids=new Set([...Object.keys(a?.totals||{}),...Object.keys(b?.totals||{})]);
    const ordered=data.resources.filter((resource)=>ids.has(resource.id)&&(Number(a?.totals?.[resource.id]||0)!==0||Number(b?.totals?.[resource.id]||0)!==0));
    compareBody.replaceChildren(...ordered.map((resource)=>{
      const av=Number(a?.totals?.[resource.id]||0), bv=Number(b?.totals?.[resource.id]||0), diff=bv-av;
      const tr=document.createElement('tr');
      tr.innerHTML=`<th scope="row">${iconHtml(resource,'resource-summary-icon')}<span>${escapeHtml(resource.name)}</span></th><td>${formatAmount(av,resource.id)}</td><td>${formatAmount(bv,resource.id)}</td><td>${diff>=0?'+':''}${formatAmount(diff,resource.id)}</td><td>${av?`${new Intl.NumberFormat('ja-JP',{maximumFractionDigits:2}).format(bv/av*100)}%`:(bv?'—':'0%')}</td>`;
      return tr;
    }));
  }

  function render() { renderToggles(); renderTable(); renderSummary(); }

  function renderColumnSettings() {
    const columns=allColumnOrder();
    columnsList.replaceChildren(...columns.map((resource,index)=>{
      const row=document.createElement('div'); row.className='resource-column-setting'; row.dataset.resourceId=resource.id;
      row.innerHTML=`<label><input type="checkbox" ${state.visible[resource.id]?'checked':''}><span>${iconHtml(resource,'resource-setting-icon')}<span>${escapeHtml(resource.name)}</span></span></label><div class="resource-column-actions"><button type="button" data-move="up" aria-label="${escapeHtml(resource.name)}を左へ" ${index===0?'disabled':''}>←</button><button type="button" data-move="down" aria-label="${escapeHtml(resource.name)}を右へ" ${index===columns.length-1?'disabled':''}>→</button><button type="button" data-precision>${PRECISION_LABELS[state.precision[resource.id]]}</button></div>`;
      return row;
    }));
  }

  function renderDayDraft() {
    daysDisplay.textContent=dayDraft||'0';
    daysConfirm.disabled=!(Number(dayDraft)>0);
  }

  modeButtons.forEach((button)=>button.addEventListener('click',()=>{state.modeId=Number(button.dataset.modeId);persist();render();}));
  tableBody.addEventListener('click',(event)=>{
    const row=event.target.closest('tr[data-match]'); if(!row) return;
    state.selectedMatch=Number(row.dataset.match); persist(); render();
  });
  const openDays=()=>{dayDraft=String(state.days);renderDayDraft();daysDialog.showModal();};
  dayButton.addEventListener('click',openDays);
  if(daysOpen!==dayButton) daysOpen.addEventListener('click',openDays);
  daysClose.addEventListener('click',()=>daysDialog.close());
  daysKeypad.addEventListener('click',(event)=>{
    const button=event.target.closest('[data-day-key]'); if(!button) return;
    const key=button.dataset.dayKey;
    if(key==='clear') dayDraft='';
    else if(key==='bs') dayDraft=dayDraft.slice(0,-1);
    else if(dayDraft.length<4) dayDraft=`${dayDraft==='0'?'':dayDraft}${key}`;
    renderDayDraft();
  });
  daysConfirm.addEventListener('click',()=>{
    const value=Number(dayDraft); if(!Number.isFinite(value)||value<1) return;
    state.days=Math.min(9999,Math.floor(value)); persist(); daysDialog.close(); render();
  });
  [[tripleButton,'triple'],[boxButton,'boxesAvailable'],[rouletteButton,'rouletteAvailable'],[hunterButton,'hunterDouble'],[boxOpenButton,'applyBoxOpen'],[invitationUseButton,'applyInvitations']].forEach(([button,key])=>button.addEventListener('click',()=>{state[key]=!state[key];persist();render();}));
  columnsOpen.addEventListener('click',()=>{renderColumnSettings();columnsDialog.showModal();});
  columnsClose.addEventListener('click',()=>columnsDialog.close());
  columnsList.addEventListener('change',(event)=>{
    const checkbox=event.target.closest('input[type="checkbox"]'); if(!checkbox) return;
    const row=checkbox.closest('[data-resource-id]'); state.visible[row.dataset.resourceId]=checkbox.checked; persist(); render(); renderColumnSettings();
  });
  columnsList.addEventListener('click',(event)=>{
    const row=event.target.closest('[data-resource-id]'); if(!row) return;
    const id=row.dataset.resourceId, currentOrder=allColumnOrder().map((resource)=>resource.id), index=currentOrder.indexOf(id);
    if(event.target.closest('[data-precision]')) {
      const at=PRECISIONS.indexOf(state.precision[id]); state.precision[id]=PRECISIONS[(at+1)%PRECISIONS.length]; persist(); render(); renderColumnSettings(); return;
    }
    const move=event.target.closest('[data-move]')?.dataset.move; if(!move) return;
    const next=move==='up'?index-1:index+1; if(next<0||next>=currentOrder.length) return;
    const a=state.columnOrder.indexOf(currentOrder[index]), b=state.columnOrder.indexOf(currentOrder[next]);
    [state.columnOrder[a],state.columnOrder[b]]=[state.columnOrder[b],state.columnOrder[a]];
    persist(); render(); renderColumnSettings();
  });
  caseAApply.addEventListener('click',()=>updateCase('A',false));
  caseAAdd.addEventListener('click',()=>updateCase('A',true));
  caseBApply.addEventListener('click',()=>updateCase('B',false));
  caseBAdd.addEventListener('click',()=>updateCase('B',true));
  compareButton.addEventListener('click',()=>{renderCompare();store.set('view','resourceCompare');});
  compareBack.addEventListener('click',()=>store.set('view','resourceInfo'));
  store.subscribe('view',(next)=>{view.hidden=next!=='resourceInfo';compareView.hidden=next!=='resourceCompare';if(next==='resourceCompare')renderCompare();});
  render(); renderCompare();
}
