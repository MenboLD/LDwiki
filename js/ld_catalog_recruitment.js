import { escapeHtml } from './ld_catalog_core.js';

const LEVEL_NAMES = { expected: '理論期待値', '50': '50％', '75': '75％', '90': '90％', '95': '95％', '99': '99％' };
const RESOURCE_COLUMNS = [
  { key: 'gold', label: 'ゴールド', icon: 'icon_resource_101.png' },
  { key: 'diamond', label: 'ダイヤ', icon: 'icon_resource_102.png' },
  { key: 'mythStones', label: '神話石（換算込）', icon: 'icon_resource_104.png' },
  { key: 'mythUnits', label: '神話ユニット', icon: 'icon_resource_104_indirect.png' },
];
const MAX_RECRUITMENT_OPERATIONS = 1_000_000;

function formatNumber(value, digits = 0) {
  return Number(value || 0).toLocaleString('ja-JP', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function numberMarkup(value, digits) {
  const formatted = formatNumber(value, digits);
  const dot = formatted.lastIndexOf('.');
  return dot < 0
    ? `<strong class="recruit-number-main">${escapeHtml(formatted)}</strong>`
    : `<strong class="recruit-number-main">${escapeHtml(formatted.slice(0, dot + 1))}</strong><small class="recruit-number-decimal">${escapeHtml(formatted.slice(dot + 1))}</small>`;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const index = p <= 0 ? 0 : Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[index];
}

export function createRecruitmentPage({ data, elements }) {
  if (!data?.modes?.normal || !data?.modes?.tenfold || !data?.pool?.rewards?.length) {
    throw new Error('募集リソースデータを読み込めませんでした。');
  }

  const state = { type: 'normal', table: 'lowerBound', tickets: 3000, sets: 1000, inputTarget: null, draft: '', sortKey: 'tickets', sortDirection: 1 };
  let running = false;
  let cancelRequested = false;
  const typeToggles = [...document.querySelectorAll('[data-recruitment-type-toggle]')];
  const integerFormatter = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 0 });
  const pool = data.pool;
  const weightTotal = pool.rewards.reduce((sum, entry) => sum + Number(entry.weight), 0);

  function modeLabel() { return state.type === 'tenfold' ? '10倍募集' : '通常募集'; }
  function pullsPerSet() { return Math.floor(state.tickets / (state.type === 'tenfold' ? pool.tenfoldTicketCost : pool.ticketCost)); }
  function remainder() { return state.tickets % (state.type === 'tenfold' ? pool.tenfoldTicketCost : pool.ticketCost); }
  function renderTypeToggles() {
    typeToggles.forEach((toggle) => {
      toggle.setAttribute('aria-checked', String(state.type === 'tenfold'));
      toggle.disabled = running;
    });
  }
  function renderFilters() {
    const records = data.modes[state.type][state.table];
    const current = elements.filterTickets.value;
    const tickets = [...new Set(records.map((row) => row.tickets))].sort((a, b) => a - b);
    elements.filterTickets.replaceChildren(new Option('すべて', 'all'), ...tickets.map((value) => new Option(`${integerFormatter.format(value)}枚`, String(value))));
    if ([...elements.filterTickets.options].some((option) => option.value === current)) elements.filterTickets.value = current;
  }
  function sortValue(row, key) {
    if (key === 'level') return row.level === 'expected' ? -1 : Number(row.level);
    return Number(row[key]);
  }
  function renderTable() {
    const rows = data.modes[state.type][state.table].filter((row) =>
      (elements.filterTickets.value === 'all' || row.tickets === Number(elements.filterTickets.value)) &&
      (elements.filterLevel.value === 'all' || row.level === elements.filterLevel.value));
    rows.sort((a, b) => {
      const av = sortValue(a, state.sortKey), bv = sortValue(b, state.sortKey);
      return (typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv), 'ja')) * state.sortDirection;
    });

    const headers = [
      ['tickets', '招待状枚数'], ['rounds', state.type === 'tenfold' ? '10倍募集回数' : '募集回数'],
      ['remainder', '余り枚数'], ['level', '達成水準'],
      ...RESOURCE_COLUMNS.map((item) => [item.key, item.label, item.icon]),
    ];
    const head = headers.map(([key, label, icon]) => {
      const content = icon
        ? `<img src="resource-icons/${icon}" alt="${escapeHtml(label)}" title="${escapeHtml(label)}">`
        : escapeHtml(label);
      const direction = state.sortKey === key ? (state.sortDirection > 0 ? ' ↑' : ' ↓') : '';
      return `<th scope="col" class="${key === 'tickets' ? 'recruit-sticky-col' : ''}"><button type="button" data-recruit-sort="${key}" aria-label="${escapeHtml(label)}で並べ替え">${content}${icon ? '' : direction}</button></th>`;
    }).join('');
    const body = rows.map((row) => {
      const digits = state.table === 'perTicket' ? 6 : row.level === 'expected' ? 2 : 0;
      const values = RESOURCE_COLUMNS.map((item) => `<td>${numberMarkup(row[item.key], digits)}</td>`).join('');
      return `<tr><th scope="row" class="recruit-sticky-col">${integerFormatter.format(row.tickets)}</th><td>${integerFormatter.format(row.rounds)}</td><td>${integerFormatter.format(row.remainder)}</td><td>${row.level === 'expected' ? '理論期待値' : `${row.level}％`}</td>${values}</tr>`;
    }).join('');
    elements.tableContainer.innerHTML = `<table class="recruit-data-table"><thead><tr>${head}</tr></thead><tbody>${body || '<tr><td colspan="8">該当するデータはありません。</td></tr>'}</tbody></table>`;
    elements.tableCaption.textContent = state.table === 'lowerBound'
      ? `${modeLabel()}｜表示数量以上を獲得できる確率を基準にした下限値です。神話石は神話ユニットの換算分を含みます。`
      : `${modeLabel()}｜招待状1枚あたりの換算値です。神話石には神話ユニットの換算分を含みます。`;
    elements.tableTabs.forEach((button) => button.setAttribute('aria-selected', String(button.dataset.recruitTable === state.table)));
  }
  function renderSimulatorInputs() {
    elements.ownedTickets.textContent = `${integerFormatter.format(state.tickets)}枚`;
    elements.setCount.textContent = `${integerFormatter.format(state.sets)}セット`;
    const pulls = pullsPerSet();
    elements.simMeta.textContent = `${modeLabel()}：1回${state.type === 'tenfold' ? 300 : 30}枚・1セット${integerFormatter.format(pulls)}回募集・余り${integerFormatter.format(remainder())}枚`;
    const operations = pulls * state.sets;
    elements.simRun.disabled = operations > MAX_RECRUITMENT_OPERATIONS;
    elements.inputOpenButtons.forEach((button) => { button.disabled = running; });
    elements.simMeta.classList.toggle('is-over-limit', operations > MAX_RECRUITMENT_OPERATIONS);
    if (operations > MAX_RECRUITMENT_OPERATIONS) {
      elements.simMeta.textContent += `（1回の計算量が大きすぎます。招待状枚数かセット数を減らしてください）`;
    }
    renderTypeToggles();
  }
  function renderAll() {
    renderTypeToggles();
    renderFilters();
    renderTable();
    renderSimulatorInputs();
  }
  function formatDraft() {
    const prompt = state.inputTarget === 'tickets' ? '招待状枚数を入力してください' : 'シミュレーションセット数を入力してください';
    elements.inputDisplay.textContent = state.draft ? integerFormatter.format(Number(state.draft)) : prompt;
    const value = Number(state.draft || 0);
    const valid = state.draft.length > 0 && (state.inputTarget === 'tickets' ? value >= 0 && value <= 100_000_000 : value >= 1 && value <= 100_000);
    elements.inputConfirm.disabled = !valid;
  }
  function openNumberInput(target) {
    state.inputTarget = target;
    state.draft = '';
    elements.inputTitle.textContent = target === 'tickets' ? '現在の招待状枚数' : 'シミュレーションセット数';
    formatDraft();
    elements.inputDialog.showModal();
  }
  function pickReward() {
    let ticket = Math.random() * weightTotal;
    for (const entry of pool.rewards) {
      ticket -= Number(entry.weight);
      if (ticket < 0) return entry;
    }
    return pool.rewards[pool.rewards.length - 1];
  }
  function oneRecruitment() {
    const result = { gold: 0, diamond: 0, mythStones: 0, mythUnits: 0 };
    for (let stageIndex = 0; stageIndex < pool.stages.length; stageIndex += 1) {
      const stage = pool.stages[stageIndex];
      let wins = 0;
      for (let slot = 0; slot < stage.slots; slot += 1) {
        const reward = pickReward();
        if (Math.random() >= Number(reward.chance)) continue;
        wins += 1;
        if (reward.id === '101') result.gold += Number(reward.amount);
        else if (reward.id === '102') result.diamond += Number(reward.amount);
        else if (reward.id === '104') result.mythStones += Number(reward.amount);
        else if (reward.id === '500' && Number(reward.rarity) === 4) {
          result.mythUnits += 1;
        }
      }
      if (stageIndex === pool.stages.length - 1 || wins < stage.need) break;
    }
    return result;
  }
  function simulateSet() {
    const aggregate = { gold: 0, diamond: 0, mythStones: 0, mythUnits: 0 };
    const count = pullsPerSet();
    const multiplier = state.type === 'tenfold' ? 10 : 1;
    for (let i = 0; i < count; i += 1) {
      const pull = oneRecruitment();
      aggregate.gold += pull.gold * multiplier;
      aggregate.diamond += pull.diamond * multiplier;
      aggregate.mythStones += pull.mythStones * multiplier;
      // Mythic units are counted as individual units, not as a stack quantity.
      aggregate.mythUnits += pull.mythUnits;
    }
    aggregate.mythStones += aggregate.mythUnits * Number(pool.mythUnitStoneConversion) * multiplier;
    return aggregate;
  }
  function renderResults(results, completed, stopped) {
    const summary = RESOURCE_COLUMNS.map((resource) => {
      const values = results.map((item) => item[resource.key]);
      const sorted = [...values].sort((a, b) => a - b);
      const avg = values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
      return `<article><span><img src="resource-icons/${resource.icon}" alt="">${escapeHtml(resource.label)}</span><strong>平均 ${formatNumber(avg, 2)}<small> ／ 中央値 ${formatNumber(percentile(sorted, 50))}</small></strong></article>`;
    }).join('');
    elements.simSummary.innerHTML = summary;
    elements.simPercentiles.replaceChildren(...Array.from({ length: 11 }, (_, index) => {
      const p = index * 10;
      const row = document.createElement('tr');
      row.innerHTML = `<th scope="row">${p}％</th>${RESOURCE_COLUMNS.map((resource) => {
        const sorted = results.map((item) => item[resource.key]).sort((a, b) => a - b);
        return `<td>${formatNumber(percentile(sorted, 100 - p))}</td>`;
      }).join('')}`;
      return row;
    }));
    elements.simResults.hidden = !completed;
    elements.simProgress.textContent = stopped ? `強制終了：${integerFormatter.format(completed)} / ${integerFormatter.format(state.sets)} セット` : `${integerFormatter.format(completed)}セット完了`;
  }
  async function runSimulation() {
    if (running) {
      cancelRequested = true;
      elements.simRun.textContent = '終了中…';
      elements.simRun.disabled = true;
      return;
    }
    const operationCount = pullsPerSet() * state.sets;
    if (operationCount > MAX_RECRUITMENT_OPERATIONS) return;
    running = true;
    cancelRequested = false;
    elements.simResults.hidden = true;
    elements.simProgress.textContent = '準備中…';
    elements.simRun.textContent = '強制終了';
    elements.inputOpenButtons.forEach((button) => { button.disabled = true; });
    renderTypeToggles();
    const results = [];
    for (let start = 0; start < state.sets && !cancelRequested; start += 10) {
      const end = Math.min(state.sets, start + 10);
      for (let set = start; set < end; set += 1) results.push(simulateSet());
      elements.simProgress.textContent = `実行中 ${integerFormatter.format(results.length)} / ${integerFormatter.format(state.sets)} セット`;
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    renderResults(results, results.length, cancelRequested);
    running = false;
    elements.simRun.disabled = false;
    elements.simRun.textContent = 'シミュレート実行';
    renderSimulatorInputs();
  }

  typeToggles.forEach((toggle) => toggle.addEventListener('click', () => {
    if (running) return;
    state.type = state.type === 'normal' ? 'tenfold' : 'normal';
    elements.simResults.hidden = true;
    elements.simProgress.textContent = '';
    renderAll();
  }));
  elements.tableTabs.forEach((button) => button.addEventListener('click', () => {
    state.table = button.dataset.recruitTable;
    state.sortKey = 'tickets'; state.sortDirection = 1;
    renderFilters(); renderTable();
  }));
  elements.filterTickets.addEventListener('change', renderTable);
  elements.filterLevel.addEventListener('change', renderTable);
  elements.tableContainer.addEventListener('click', (event) => {
    const button = event.target.closest('[data-recruit-sort]');
    if (!button) return;
    const key = button.dataset.recruitSort;
    state.sortDirection = state.sortKey === key ? -state.sortDirection : 1;
    state.sortKey = key;
    renderTable();
  });
  elements.simOpen.addEventListener('click', () => {
    elements.dataPanel.hidden = true;
    elements.simPanel.hidden = false;
    elements.simResults.hidden = true;
    elements.simProgress.textContent = '';
    renderSimulatorInputs();
  });
  elements.simBack.addEventListener('click', () => {
    if (running) return;
    elements.simPanel.hidden = true;
    elements.dataPanel.hidden = false;
  });
  elements.inputOpenButtons.forEach((button) => button.addEventListener('click', () => openNumberInput(button.dataset.recruitInput)));
  elements.inputClose.addEventListener('click', () => elements.inputDialog.close());
  elements.inputKeypad.addEventListener('click', (event) => {
    const button = event.target.closest('[data-recruit-key]');
    if (!button) return;
    const key = button.dataset.recruitKey;
    if (key === 'clear') state.draft = '';
    else if (key === 'bs') state.draft = state.draft.slice(0, -1);
    else if (state.draft.length < 9) state.draft = `${state.draft}${key}`.replace(/^0+(?=\d)/, '');
    formatDraft();
  });
  elements.inputConfirm.addEventListener('click', () => {
    if (elements.inputConfirm.disabled) return;
    const value = Number(state.draft || 0);
    if (state.inputTarget === 'tickets') state.tickets = Math.floor(value);
    else state.sets = Math.floor(value);
    elements.inputDialog.close();
    elements.simResults.hidden = true;
    elements.simProgress.textContent = '';
    renderSimulatorInputs();
  });
  elements.simRun.addEventListener('click', runSimulation);
  renderAll();
}
