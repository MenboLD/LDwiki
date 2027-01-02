import { escapeHtml } from './ld_catalog_core.js';

const STORAGE_KEY = 'ldCatalog.resourceInfo.v1';
const BOX_IDS = new Set(['192','193','194','196','198']);
const PRECISIONS = ['integer','2','4'];
const PRECISION_LABELS = { integer:'整数', '2':'コンマ２', '4':'コンマ４' };
const MODE_LABELS = {1:'ノーマル',2:'ハード',3:'地獄',4:'神',5:'太初',6:'侵攻'};
const DEFAULT_COLUMN_ORDER = ['10','11','103','101','102','201','104','116','140','107','113','115','141','192','193','194','196','198','8000_0','8000_1','8000_2','8000_3'];
const DEFAULT_PRECISION = {'10':'integer','11':'integer','103':'integer','101':'integer','102':'integer','201':'2','104':'2','116':'2','140':'2','107':'2','115':'2','113':'2','141':'2','192':'2','193':'2','194':'2','196':'2','198':'2','8000_0':'2','8000_1':'2','8000_2':'2','8000_3':'4'};
const INVITATION_BUDGETS = [3000,10000,30000,100000];
const INVITATION_LEVELS = ['expected','50','75','90','95','99'];
// Gold, diamonds, and mythic stones per invitation ticket. Mythic-unit conversion
// is already included in the workbook's mythic-stone column.
const INVITATION_VALUE_PER_TICKET = {
  3000: {
    '50': [8.533333333333333,0.28,0.019333333333333334],
    '75': [7.8,0.25,0.014333333333333333],
    '90': [7.133333333333334,0.22333333333333333,0.005666666666666667],
    '95': [6.733333333333333,0.20666666666666667,0.004666666666666667],
    '99': [6,0.18,0.0033333333333333335],
  },
  10000: {
    '50': [8.58,0.282,0.0218], '75': [8.16,0.265,0.0174],
    '90': [7.76,0.25,0.0137], '95': [7.54,0.241,0.0115], '99': [7.14,0.225,0.0082],
  },
  30000: {
    '50': [8.6,0.283,0.022266666666666667], '75': [8.346666666666666,0.273,0.019533333333333333],
    '90': [8.126666666666667,0.264,0.017233333333333334], '95': [7.993333333333333,0.25866666666666666,0.015933333333333334],
    '99': [7.746666666666667,0.249,0.0136],
  },
  100000: {
    '50': [8.602,0.283,0.02237], '75': [8.464,0.2775,0.02087],
    '90': [8.34,0.2726,0.01956], '95': [8.266,0.2696,0.01879], '99': [8.13,0.2642,0.01739],
  },
};
const TENFOLD_INVITATION_VALUE_PER_TICKET = {
  3000: {
    '50':[8,0.26666666666666666,0.006666666666666667], '75':[6,0.16666666666666666,0.0033333333333333335],
    '90':[4,0.1,0], '95':[3.3333333333333335,0.06666666666666667,0], '99':[1.3333333333333333,0.03333333333333333,0],
  },
  10000: {
    '50':[8.4,0.28,0.009], '75':[7,0.22,0.005], '90':[6,0.18,0.003], '95':[5.4,0.16,0.002], '99':[4.2,0.11,0.001],
  },
  30000: {
    '50':[8.533333333333333,0.28,0.019333333333333334], '75':[7.8,0.25,0.014333333333333334],
    '90':[7.133333333333334,0.22333333333333334,0.005666666666666667], '95':[6.733333333333333,0.20666666666666667,0.004666666666666667], '99':[6,0.18,0.0033333333333333335],
  },
  100000: {
    '50':[8.58,0.282,0.0218], '75':[8.16,0.265,0.0174], '90':[7.76,0.25,0.0137], '95':[7.54,0.241,0.0115], '99':[7.14,0.225,0.0082],
  },
};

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
    invitationBudget: INVITATION_BUDGETS.includes(Number(saved.invitationBudget)) ? Number(saved.invitationBudget) : 3000,
    invitationEvaluation: INVITATION_LEVELS.includes(String(saved.invitationEvaluation)) ? String(saved.invitationEvaluation) : '99',
    recruitmentType: String(saved.invitationEvaluation)==='expected' ? 'normal' : (['normal','tenfold'].includes(saved.recruitmentType) ? saved.recruitmentType : 'normal'),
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

export function createResourcePage({ store, data, view, compareView, dayButton, tripleButton, boxButton, rouletteButton, hunterButton, modeButtons, tableHead, tableBody, tableStatus, columnsOpen, columnsDialog, columnsClose, columnsList, columnsReset, buttonEffectsOpen, buttonEffectsDialog, buttonEffectsClose, daysDialog, daysOpen, daysClose, daysDisplay, daysKeypad, daysConfirm, invitationSettingsOpen, invitationDialog, invitationClose, invitationBudgetChoices, invitationEvaluationChoices, invitationMultiplier, summaryList, summaryNote, boxOpenButton, invitationUseButton, caseAApply, caseAAdd, caseAEdit, caseBApply, caseBAdd, caseBEdit, caseConfirmDialog, caseConfirmTitle, caseConfirmNote, caseConfirmContent, caseConfirmClose, caseConfirmCancel, caseConfirmAccept, caseEditorDialog, caseEditorTitle, caseEditorClose, caseEditorList, compareButton, compareBack, compareStatus, compareBody }) {
  const multiplierToggle = invitationMultiplier || invitationDialog?.querySelector('#resource-invitation-multiplier');
  const state = initialState(data.resources);
  const resourceMap = new Map(data.resources.map((resource) => [resource.id, resource]));
  const modeMap = new Map(data.modes.map((mode) => [Number(mode.id), mode]));
  const invitePer30 = data.recruitPer30Tickets;
  let dayDraft = String(state.days);
  let pendingCaseAction = null;
  let editingCase = null;

  function persist() {
    safeWrite({
      days:state.days, triple:state.triple, boxesAvailable:state.boxesAvailable, rouletteAvailable:state.rouletteAvailable,
      hunterDouble:state.hunterDouble, modeId:state.modeId, selectedMatch:state.selectedMatch,
      columnOrder:state.columnOrder, visible:state.visible, precision:state.precision,
      applyBoxOpen:state.applyBoxOpen, applyInvitations:state.applyInvitations, caseA:state.caseA, caseB:state.caseB,
      invitationBudget:state.invitationBudget, invitationEvaluation:state.invitationEvaluation,
      recruitmentType:state.recruitmentType,
    });
  }

  function roundForDisplay(value, id) {
    const digits = state.precision[id] === '4' ? 4 : state.precision[id] === '2' ? 2 : 0;
    const factor = 10 ** digits;
    let rounded = Math.ceil((Number(value || 0) - 1e-10) * factor) / factor;
    if (rounded === 0 || Object.is(rounded, -0)) rounded = 0;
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
        if(state.invitationEvaluation==='expected') {
          // Keep the established theoretical calculation unchanged.
          for(const [id,amount] of Object.entries(invitePer30)) totals[id]=(totals[id]||0)+Number(amount)*recruitments;
        } else {
          const recruitmentRows=window.LD_RECRUITMENT_DATA?.modes?.[state.recruitmentType]?.perTicket;
          const recruitmentRow=recruitmentRows?.find((row)=>row.tickets===state.invitationBudget&&row.level===state.invitationEvaluation);
          const rateTable=state.recruitmentType==='tenfold'?TENFOLD_INVITATION_VALUE_PER_TICKET:INVITATION_VALUE_PER_TICKET;
          const perTicket=recruitmentRow?[recruitmentRow.gold,recruitmentRow.diamond,recruitmentRow.mythStones]:rateTable[state.invitationBudget][state.invitationEvaluation];
          ['101','102','104'].forEach((id,index)=>{ totals[id]=(totals[id]||0)+invitations*perTicket[index]; });
        }
      }
    }
    return { totals, consumed };
  }

  function renderToggles() {
    dayButton.innerHTML = `<span>日数を設定：${state.days}日分</span>`;
    const evaluationLabel=state.invitationEvaluation==='expected'?'理論期待値':`${state.invitationEvaluation}％`;
    invitationSettingsOpen.textContent=`招待状換算：${evaluationLabel}・${state.invitationBudget.toLocaleString('ja-JP')}枚・${state.recruitmentType==='tenfold'?'10倍':'等倍'}`;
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
      const {totals,consumed}=effectiveTotals(match);
      const row=document.createElement('tr'); row.dataset.match=String(match); row.classList.toggle('is-selected',match===state.selectedMatch);
      const choice=document.createElement('th'); choice.scope='row'; choice.className='resource-match-sticky';
      choice.innerHTML=`<label><input type="radio" name="resource-match-choice" value="${match}" ${match===state.selectedMatch?'checked':''}><span>${match}</span></label>`;
      row.append(choice);
      for (const resource of columns) {
        const cell=document.createElement('td');
        const appliedAmount=Number(consumed[resource.id]||0);
        if (appliedAmount > 0) {
          cell.innerHTML=`<span class="resource-applied-amount">(${escapeHtml(formatAmount(appliedAmount,resource.id))})</span>`;
        } else {
          const formatted=formatAmount(totals[resource.id]||0,resource.id);
          const decimalAt=formatted.lastIndexOf('.');
          cell.innerHTML=decimalAt<0?escapeHtml(formatted):`${escapeHtml(formatted.slice(0,decimalAt))}<small class="resource-decimals">${escapeHtml(formatted.slice(decimalAt))}</small>`;
        }
        row.append(cell);
      }
      rows.push(row);
    }
    tableBody.replaceChildren(...rows);
    tableStatus.textContent='';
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
        const formatted=formatAmount(amount,id);
        const decimalAt=formatted.lastIndexOf('.');
        const amountHtml=decimalAt<0?escapeHtml(formatted):`${escapeHtml(formatted.slice(0,decimalAt))}<small class="resource-total-decimals">${escapeHtml(formatted.slice(decimalAt))}</small>`;
        item.innerHTML = `${iconHtml(resource,'resource-summary-icon')}<strong class="${consumedAmount?'is-consumed':''}">${amountHtml}</strong>`;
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
    const invitationNote=state.applyInvitations?`・招待状 ${state.invitationEvaluation==='expected'?'理論期待値':`${state.invitationEvaluation}％／${state.invitationBudget.toLocaleString('ja-JP')}枚`}／${state.recruitmentType==='tenfold'?'10倍':'等倍'}`:'';
    summaryNote.textContent=`${mode.name}・${state.days}日・1日${state.selectedMatch}マッチ${state.applyBoxOpen?'・ボックス内容を反映':''}${invitationNote}`;
  }

  function makeCasePart() {
    return { id:`${Date.now()}-${Math.random().toString(36).slice(2,8)}`, totals:{...effectiveTotals().totals}, modeId:state.modeId, days:state.days, match:state.selectedMatch, flags:[state.triple?'３倍':'通常',state.boxesAvailable?'箱獲得可':'箱上限済',state.rouletteAvailable?'ルーレット可':'ルーレット済',state.hunterDouble?'ハンター2倍':'ハンター通常',state.applyBoxOpen?'ボックス内容反映':'箱未開封',state.applyInvitations?`招待状使用適用・${state.invitationEvaluation==='expected'?'理論期待値':`${state.invitationEvaluation}％／${state.invitationBudget.toLocaleString('ja-JP')}枚`}/${state.recruitmentType==='tenfold'?'10倍':'等倍'}`:'招待状未使用'].join('・') };
  }
  function caseParts(entry) {
    if(Array.isArray(entry?.parts)) return entry.parts;
    return entry?.totals? [{id:'legacy',totals:{...entry.totals},modeId:entry.modeId,days:entry.days,match:entry.match,flags:entry.flags||'既存ケース'}]:[];
  }
  function sumCaseParts(parts) {
    const totals={};
    parts.forEach((part)=>Object.entries(part.totals||{}).forEach(([id,value])=>{totals[id]=(totals[id]||0)+Number(value||0);}));
    return totals;
  }
  function updateCase(which, add) {
    const key=which==='A'?'caseA':'caseB';
    const part=makeCasePart();
    const parts=add&&state[key]?[...caseParts(state[key]),part]:[part];
    const latest=parts[parts.length-1];
    state[key]={label:`ケース${which}`,totals:sumCaseParts(parts),entries:parts.length,modeId:latest.modeId,days:latest.days,match:latest.match,flags:parts.length>1?'複数条件を加算':latest.flags,parts};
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

  function renderInvitationChoices() {
    invitationBudgetChoices.querySelectorAll('[data-invitation-budget]').forEach((button)=>{
      const selected=Number(button.dataset.invitationBudget)===state.invitationBudget;
      button.setAttribute('aria-pressed',String(selected)); button.disabled=state.invitationEvaluation==='expected';
    });
    invitationEvaluationChoices.querySelectorAll('[data-invitation-evaluation]').forEach((button)=>{
      button.setAttribute('aria-pressed',String(button.dataset.invitationEvaluation)===state.invitationEvaluation);
    });
    if(multiplierToggle){
      multiplierToggle.setAttribute('aria-checked',String(state.recruitmentType==='tenfold'));
      multiplierToggle.disabled=state.invitationEvaluation==='expected';
      multiplierToggle.closest('.invitation-multiplier-control')?.classList.toggle('is-expected-disabled',state.invitationEvaluation==='expected');
    }
  }

  function caseTotalsMarkup(totals) {
    const items=data.resources.filter((resource)=>Number(totals?.[resource.id]||0)>0);
    if(!items.length) return '<span class="resource-case-empty">リソースなし</span>';
    return `<div class="resource-case-amounts">${items.map((resource)=>`<span class="resource-case-amount" title="${escapeHtml(resource.name)}" aria-label="${escapeHtml(resource.name)}：${formatAmount(totals[resource.id],resource.id)}">${iconHtml(resource,'resource-summary-icon')}<strong>${formatAmount(totals[resource.id],resource.id)}</strong></span>`).join('')}</div>`;
  }
  function openCaseConfirmation(which, add) {
    const key=which==='A'?'caseA':'caseB';
    const incoming=effectiveTotals().totals;
    const current=state[key];
    pendingCaseAction={which,add,incoming};
    caseConfirmTitle.textContent=`ケース${which}に${add?'加算':'適用'}`;
    caseConfirmNote.textContent=add?`以下のリソースをケース${which}へ加算します。内容を確認してください。`:`以下の内容でケース${which}を置き換えます。内容を確認してください。`;
    let html=`<section class="resource-case-confirm-section"><h3>今回${add?'加算':'適用'}するリソース量</h3>${caseTotalsMarkup(incoming)}</section>`;
    if(add&&current) html+=`<section class="resource-case-confirm-section"><h3>加算後のケース${which}合計</h3>${caseTotalsMarkup(sumCaseParts([...caseParts(current),{totals:incoming}]))}</section>`;
    caseConfirmContent.innerHTML=html;
    caseConfirmAccept.textContent=add?'加算する':'適用する';
    caseConfirmDialog.showModal();
  }
  function renderCaseEditor() {
    if(!editingCase) return;
    const key=editingCase==='A'?'caseA':'caseB';
    const parts=caseParts(state[key]);
    caseEditorTitle.textContent=`ケース${editingCase}を編集`;
    if(!parts.length){caseEditorList.innerHTML='<p class="resource-case-empty">このケースに登録されたリソースはありません。</p>';return;}
    caseEditorList.innerHTML=[...parts].reverse().map((part,displayIndex)=>{
      const partIndex=parts.length-1-displayIndex;
      const description=part.modeId?`${MODE_LABELS[part.modeId]||''}・${Number(part.days)||0}日・1日${Number(part.match)||0}マッチ`:'既存の合計';
      return `<article class="resource-case-part"><div class="resource-case-part-heading"><strong>追加 ${partIndex+1}</strong><button type="button" data-remove-case-part="${partIndex}" aria-label="追加 ${partIndex+1} のリソース合計を削除">×</button></div><p>${escapeHtml(description)}${part.flags?`・${escapeHtml(part.flags)}`:''}</p>${caseTotalsMarkup(part.totals)}</article>`;
    }).join('');
  }

  function renderColumnSettings() {
    const columns=allColumnOrder();
    const boxPositions=columns.map((resource,index)=>BOX_IDS.has(resource.id)?index:-1).filter((index)=>index>=0);
    const firstBox=boxPositions[0]??-1;
    const lastBox=boxPositions[boxPositions.length-1]??-1;
    columnsList.replaceChildren(...columns.map((resource,index)=>{
      const row=document.createElement('div'); row.className='resource-column-setting'; row.dataset.resourceId=resource.id;
      const box=BOX_IDS.has(resource.id);
      const upDisabled=box?!columns.slice(0,firstBox).some((item)=>!BOX_IDS.has(item.id)):index===0;
      const downDisabled=box?!columns.slice(lastBox+1).some((item)=>!BOX_IDS.has(item.id)):index===columns.length-1;
      row.innerHTML=`<label><input type="checkbox" ${state.visible[resource.id]?'checked':''}><span>${iconHtml(resource,'resource-setting-icon')}<span>${escapeHtml(resource.name)}</span></span></label><div class="resource-column-actions"><button type="button" data-move="up" aria-label="${escapeHtml(resource.name)}を左へ" ${upDisabled?'disabled':''}>←</button><button type="button" data-move="down" aria-label="${escapeHtml(resource.name)}を右へ" ${downDisabled?'disabled':''}>→</button><button type="button" data-precision>${PRECISION_LABELS[state.precision[resource.id]]}</button></div>`;
      return row;
    }));
  }

  function renderDayDraft() {
    const hasValue=Number(dayDraft)>0;
    daysDisplay.textContent=hasValue?`${Number(dayDraft)}日分`:'日数を入力してください';
    daysDisplay.classList.toggle('is-empty',!hasValue);
    daysConfirm.disabled=!(Number(dayDraft)>0);
  }

  modeButtons.forEach((button)=>button.addEventListener('click',()=>{state.modeId=Number(button.dataset.modeId);persist();render();}));
  tableBody.addEventListener('click',(event)=>{
    const row=event.target.closest('tr[data-match]'); if(!row) return;
    state.selectedMatch=Number(row.dataset.match); persist(); render();
  });
  const openDays=()=>{dayDraft='';renderDayDraft();daysDialog.showModal();};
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
  invitationSettingsOpen.addEventListener('click',()=>{renderInvitationChoices();invitationDialog.showModal();});
  invitationClose.addEventListener('click',()=>invitationDialog.close());
  invitationDialog.querySelector('#resource-invitation-close-done')?.addEventListener('click',()=>invitationDialog.close());
  invitationBudgetChoices.addEventListener('click',(event)=>{
    const button=event.target.closest('[data-invitation-budget]'); if(!button||state.invitationEvaluation==='expected') return;
    state.invitationBudget=Number(button.dataset.invitationBudget); persist(); render(); renderInvitationChoices();
  });
  invitationEvaluationChoices.addEventListener('click',(event)=>{
    const button=event.target.closest('[data-invitation-evaluation]'); if(!button) return;
    state.invitationEvaluation=button.dataset.invitationEvaluation;
    if(state.invitationEvaluation==='expected') state.recruitmentType='normal';
    persist(); render(); renderInvitationChoices();
  });
  multiplierToggle?.addEventListener('click',()=>{
    if(state.invitationEvaluation==='expected') return;
    state.recruitmentType=state.recruitmentType==='tenfold'?'normal':'tenfold';
    persist(); render(); renderInvitationChoices();
  });
  caseAApply.addEventListener('click',()=>openCaseConfirmation('A',false));
  caseAAdd.addEventListener('click',()=>openCaseConfirmation('A',true));
  caseBApply.addEventListener('click',()=>openCaseConfirmation('B',false));
  caseBAdd.addEventListener('click',()=>openCaseConfirmation('B',true));
  caseAEdit.addEventListener('click',()=>{editingCase='A';renderCaseEditor();caseEditorDialog.showModal();});
  caseBEdit.addEventListener('click',()=>{editingCase='B';renderCaseEditor();caseEditorDialog.showModal();});
  caseConfirmClose.addEventListener('click',()=>caseConfirmDialog.close());
  caseConfirmCancel.addEventListener('click',()=>caseConfirmDialog.close());
  caseConfirmAccept.addEventListener('click',()=>{
    if(pendingCaseAction) updateCase(pendingCaseAction.which,pendingCaseAction.add);
    pendingCaseAction=null; caseConfirmDialog.close();
  });
  caseEditorClose.addEventListener('click',()=>caseEditorDialog.close());
  caseEditorList.addEventListener('click',(event)=>{
    const button=event.target.closest('[data-remove-case-part]'); if(!button||!editingCase) return;
    const key=editingCase==='A'?'caseA':'caseB';
    const parts=caseParts(state[key]).filter((_,index)=>index!==Number(button.dataset.removeCasePart));
    if(!parts.length) state[key]=null;
    else {
      const latest=parts[parts.length-1];
      state[key]={label:`ケース${editingCase}`,totals:sumCaseParts(parts),entries:parts.length,modeId:latest.modeId,days:latest.days,match:latest.match,flags:parts.length>1?'複数条件を加算':latest.flags,parts};
    }
    persist();renderCompare();renderCaseEditor();
  });
  [[tripleButton,'triple'],[boxButton,'boxesAvailable'],[rouletteButton,'rouletteAvailable'],[hunterButton,'hunterDouble'],[boxOpenButton,'applyBoxOpen'],[invitationUseButton,'applyInvitations']].forEach(([button,key])=>button.addEventListener('click',()=>{state[key]=!state[key];persist();render();}));
  columnsOpen.addEventListener('click',()=>{renderColumnSettings();columnsDialog.showModal();});
  columnsClose.addEventListener('click',()=>columnsDialog.close());
  buttonEffectsOpen.addEventListener('click',()=>buttonEffectsDialog.showModal());
  buttonEffectsClose.addEventListener('click',()=>buttonEffectsDialog.close());
  buttonEffectsDialog.querySelector('.resource-dialog-confirm')?.addEventListener('click',()=>buttonEffectsDialog.close());
  columnsReset.addEventListener('click',()=>{
    const ids=data.resources.map((resource)=>resource.id);
    state.columnOrder=[...DEFAULT_COLUMN_ORDER.filter((id)=>ids.includes(id)),...ids.filter((id)=>!DEFAULT_COLUMN_ORDER.includes(id))];
    state.visible=Object.fromEntries(ids.map((id)=>[id,true]));
    state.precision=Object.fromEntries(ids.map((id)=>[id,DEFAULT_PRECISION[id]||'integer']));
    persist(); render(); renderColumnSettings();
  });
  columnsList.addEventListener('change',(event)=>{
    const checkbox=event.target.closest('input[type="checkbox"]'); if(!checkbox) return;
    const row=checkbox.closest('[data-resource-id]'); state.visible[row.dataset.resourceId]=checkbox.checked; persist(); render(); renderColumnSettings();
  });
  columnsList.addEventListener('click',(event)=>{
    const row=event.target.closest('[data-resource-id]'); if(!row) return;
    const id=row.dataset.resourceId, currentOrder=allColumnOrder().map((resource)=>resource.id), index=currentOrder.indexOf(id);
    if(event.target.closest('[data-precision]')) {
      const next=PRECISIONS[(PRECISIONS.indexOf(state.precision[id])+1)%PRECISIONS.length];
      if(BOX_IDS.has(id)) BOX_IDS.forEach((boxId)=>{state.precision[boxId]=next;}); else state.precision[id]=next;
      persist(); render(); renderColumnSettings(); return;
    }
    const move=event.target.closest('[data-move]')?.dataset.move; if(!move) return;
    if(BOX_IDS.has(id)) {
      const fullOrder=[...state.columnOrder];
      const group=fullOrder.filter((item)=>BOX_IDS.has(item));
      const others=fullOrder.filter((item)=>!BOX_IDS.has(item));
      const firstGroupIndex=fullOrder.findIndex((item)=>BOX_IDS.has(item));
      const before=fullOrder.slice(0,firstGroupIndex).filter((item)=>!BOX_IDS.has(item)).length;
      const target=Math.max(0,Math.min(others.length,before+(move==='up'?-1:1)));
      state.columnOrder=[...others.slice(0,target),...group,...others.slice(target)];
      persist(); render(); renderColumnSettings(); return;
    }
    const next=move==='up'?index-1:index+1; if(next<0||next>=currentOrder.length) return;
    const a=state.columnOrder.indexOf(currentOrder[index]), b=state.columnOrder.indexOf(currentOrder[next]);
    [state.columnOrder[a],state.columnOrder[b]]=[state.columnOrder[b],state.columnOrder[a]];
    persist(); render(); renderColumnSettings();
  });
  compareButton.addEventListener('click',()=>{renderCompare();store.set('view','resourceCompare');});
  compareBack.addEventListener('click',()=>store.set('view','resourceInfo'));
  store.subscribe('view',(next)=>{view.hidden=next!=='resourceInfo';compareView.hidden=next!=='resourceCompare';if(next==='resourceCompare')renderCompare();});
  render(); renderCompare();
}
