const STORAGE_KEY = 'ld-catalog-unit-costs-v1';
const GOLD_ID = '101';
const RESOURCE_NAMES = {
  unit_0: 'ノーマルユニット', unit_1: 'レアユニット', unit_2: 'エピックユニット', unit_3: 'レジェンドユニット',
  '101': 'ゴールド', '104': '神話石', '116': '不滅石', '140': '突破石',
};
const RANKS = window.LD_UNIT_UPGRADE_COST_DATA.ranks;
const EMPTY_TOTALS = () => ({ expected: {}, median: {} });
const ASYNC_MEDIAN_CACHE = new Map();
const ASYNC_MEDIAN_JOBS = new Map();
let costMedianWorker = null;
let nextMedianJobId = 1;

function readState() {
  const initial = { mode: 'list', rankId: 'mythical', currentLevel: 6, targetLevel: 12, breakthroughStatistic: 'expected', totals: EMPTY_TOTALS(), deterministicMedian: {}, stochasticSteps: [], costCases: [], history: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return initial;
    const state = { ...initial, ...saved };
    if (!RANKS.some((rank) => rank.id === state.rankId) && state.rankId !== 'mythicalHyper') state.rankId = initial.rankId;
    if (!['list', 'calc'].includes(state.mode)) state.mode = 'list';
    if (!['expected', 'median'].includes(state.breakthroughStatistic)) state.breakthroughStatistic = 'expected';
    if (!state.totals || typeof state.totals !== 'object') state.totals = EMPTY_TOTALS();
    state.totals.expected ||= {};
    state.totals.median ||= {};
    state.deterministicMedian ||= {};
    if (!Array.isArray(state.stochasticSteps)) state.stochasticSteps = [];
    if (!Array.isArray(state.costCases)) {
      const hasLegacyCost=Object.values(state.totals.expected||{}).some((value)=>Number(value)>0)||Object.values(state.deterministicMedian||{}).some((value)=>Number(value)>0)||state.stochasticSteps.length>0;
      state.costCases=hasLegacyCost?[{id:'legacy',label:'既存の追加分',expected:{...state.totals.expected},deterministicMedian:{...state.deterministicMedian},steps:[...state.stochasticSteps]}]:[];
    }
    if (!Array.isArray(state.history)) state.history = [];
    return state;
  } catch {
    return initial;
  }
}

function iconPath(id) {
  return `resource-icons/icon_resource_${id}.png`;
}

function formatCost(value, resourceId = '') {
  return new Intl.NumberFormat('ja-JP', { maximumFractionDigits: resourceId === '140' ? 0 : 2 }).format(Number(value) || 0);
}

function costItemsHtml(values, includeZero = false) {
  return Object.entries(values)
    .filter(([, value]) => Number(value) > 0 || includeZero)
    .map(([id, value]) => `<span class="cost-resource-item" title="${RESOURCE_NAMES[id] || id}" aria-label="${RESOURCE_NAMES[id] || id}: ${formatCost(value, id)}"><img src="${iconPath(id)}" alt="" loading="lazy"><strong>${formatCost(value, id)}</strong></span>`)
    .join('');
}

function requestBreakthroughMedian(steps, scope, callback) {
  const signature = `${scope}|${steps.map((step) => `${step.from}:${step.chance}:${step.bonus}:${step.rankCost}:${step.goldCost}`).join(';')}`;
  if (ASYNC_MEDIAN_CACHE.has(signature)) {
    callback(ASYNC_MEDIAN_CACHE.get(signature));
    return;
  }
  if (!costMedianWorker) {
    try {
      costMedianWorker = new Worker(new URL('./ld_catalog_cost_median_worker.js', import.meta.url));
      costMedianWorker.addEventListener('message', (event) => {
        const job = ASYNC_MEDIAN_JOBS.get(event.data.id);
        if (!job) return;
        ASYNC_MEDIAN_JOBS.delete(event.data.id);
        if (event.data.error) {
          job.callbacks.forEach((done) => done(null));
          return;
        }
        const result = event.data.result;
        if (ASYNC_MEDIAN_CACHE.size >= 64) ASYNC_MEDIAN_CACHE.delete(ASYNC_MEDIAN_CACHE.keys().next().value);
        ASYNC_MEDIAN_CACHE.set(job.signature, result);
        job.callbacks.forEach((done) => done(result));
      });
      costMedianWorker.addEventListener('error', () => {
        costMedianWorker?.terminate();
        costMedianWorker = null;
        for (const job of ASYNC_MEDIAN_JOBS.values()) job.callbacks.forEach((done) => done(null));
        ASYNC_MEDIAN_JOBS.clear();
      });
    } catch {
      callback(null);
      return;
    }
  }
  const existing = [...ASYNC_MEDIAN_JOBS.values()].find((job) => job.signature === signature);
  if (existing) {
    existing.callbacks.push(callback);
    return;
  }
  const id = nextMedianJobId++;
  ASYNC_MEDIAN_JOBS.set(id, { signature, callbacks: [callback] });
  costMedianWorker.postMessage({
    id,
    scope,
    steps: steps.map(({ from, chance, bonus, rankCost, goldCost }) => ({ from, chance, bonus, rankCost, goldCost })),
  });
}

export function createCostPage({ store, view, modeButtons, rankButtons, listPanel, calcPanel, listContent, currentLevel, targetLevel, calcNote, selectedCost, accumulated, addButton, resetButton, undoButton }) {
  let state = readState();
  let selectedCostRenderId = 0;
  let accumulatedRenderId = 0;
  const persist = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  const rank = () => RANKS.find((item) => item.id === state.rankId) || RANKS[4];
  const isCombinedRank = () => state.rankId === 'mythicalHyper';
  const combinedOptions = () => [
    ...Array.from({ length: 15 }, (_, index) => ({ key: `mythical:${index + 1}`, rankId: 'mythical', level: index + 1, label: `神話 Lv.${index + 1}` })),
    ...Array.from({ length: 25 }, (_, index) => ({ key: `hyper:${index + 1}`, rankId: 'hyper', level: index + 1, label: `不滅 Lv.${index + 1}` })),
  ];
  const optionKey = (item) => typeof item === 'object' ? item.key : String(item);
  const optionLevel = (item) => typeof item === 'object' ? item.level : Number(item);
  const optionLabel = (item) => typeof item === 'object' ? item.label : `Lv.${item}`;
  const validCurrentLevels = () => rank().id === 'breakthrough' ? Array.from({ length: 10 }, (_, index) => index + 15) : Array.from({ length: 14 }, (_, index) => index + 1);
  const validTargetLevels = () => rank().id === 'breakthrough' ? Array.from({ length: 11 }, (_, index) => index + 15) : Array.from({ length: 15 }, (_, index) => index + 1);

  function migrateCombinedRank() {
    if (state.mode !== 'calc' || isCombinedRank()) return;
    if (!['mythical', 'hyper', 'breakthrough'].includes(state.rankId)) return;
    const rankId = state.rankId === 'breakthrough' ? 'hyper' : state.rankId;
    const current = Number(state.currentLevel) || (rankId === 'hyper' ? 15 : 6);
    const target = Number(state.targetLevel) || current + 1;
    state.rankId = 'mythicalHyper';
    state.currentLevel = `${rankId}:${current}`;
    state.targetLevel = `${rankId}:${target}`;
  }

  function ensureLevels() {
    migrateCombinedRank();
    if (isCombinedRank()) {
      const options = combinedOptions();
      const keys = new Set(options.map((item) => item.key));
      if (!keys.has(String(state.currentLevel))) state.currentLevel = 'mythical:6';
      if (!keys.has(String(state.targetLevel))) state.targetLevel = 'mythical:12';
      return;
    }
    const currents = validCurrentLevels();
    if (!currents.includes(Number(state.currentLevel))) state.currentLevel = rank().id === 'breakthrough' ? 15 : 6;
    const targets = validTargetLevels();
    if (!targets.includes(Number(state.targetLevel))) state.targetLevel = targets[0];
  }

  function updateLevelPicker(container, values, selected, onSelect) {
    const ROW = 29;
    const stateWheel = container._costWheel || {
      positionPx: 0, frame: 0, wheelTimer: 0, drag: null, selected: String(selected),
      items: [], values: [], onSelect: null,
    };
    stateWheel.values = values;
    stateWheel.onSelect = onSelect;
    const selectedKey = String(selected);
    const selectedIndex = Math.max(0, values.findIndex((item) => optionKey(item) === selectedKey));

    function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
    function nearestIndex() { return clamp(Math.round(stateWheel.positionPx / ROW), 0, stateWheel.values.length - 1); }
    function renderWheel() {
      const position = clamp(stateWheel.positionPx / ROW, 0, stateWheel.values.length - 1);
      const nearest = Math.round(position);
      stateWheel.items.forEach((item, index) => {
        const distance = index - position;
        const absoluteDistance = Math.abs(distance);
        const angle = clamp(-distance * 24, -75, 75);
        const scale = Math.max(0.72, 1 - absoluteDistance * 0.09);
        const opacity = Math.max(0.12, 1 - absoluteDistance * 0.30);
        const label = item.firstElementChild;
        label.style.transform = `perspective(220px) rotateX(${angle}deg) scale(${scale})`;
        label.style.opacity = String(opacity);
        item.classList.toggle('is-selected', index === nearest);
      });
      const item = stateWheel.values[nearest];
      const value = optionLevel(item);
      container.setAttribute('aria-valuenow', String(value));
      container.setAttribute('aria-valuetext', optionLabel(item));
      stateWheel.preview = item;
    }
    function commitSelection() {
      const item = stateWheel.values[nearestIndex()];
      if (!item || optionKey(item) === stateWheel.selected) return;
      stateWheel.selected = optionKey(item);
      stateWheel.onSelect?.(item);
    }
    function setPosition(px) {
      stateWheel.positionPx = clamp(px, 0, Math.max(0, (stateWheel.values.length - 1) * ROW));
      container.scrollTop = stateWheel.positionPx;
      renderWheel();
    }
    function stopMotion() {
      cancelAnimationFrame(stateWheel.frame);
      stateWheel.frame = 0;
      clearTimeout(stateWheel.wheelTimer);
      stateWheel.wheelTimer = 0;
    }
    function goTo(index, smooth = true) {
      stopMotion();
      const target = clamp(index, 0, stateWheel.values.length - 1) * ROW;
      const from = stateWheel.positionPx;
      if (!smooth || matchMedia('(prefers-reduced-motion: reduce)').matches || Math.abs(target - from) < 0.5) {
        setPosition(target);
        commitSelection();
        return;
      }
      const start = performance.now();
      const duration = 180;
      function tick(now) {
        const progress = clamp((now - start) / duration, 0, 1);
        setPosition(from + (target - from) * (1 - (1 - progress) ** 3));
        if (progress < 1) stateWheel.frame = requestAnimationFrame(tick);
        else { stateWheel.frame = 0; setPosition(target); commitSelection(); }
      }
      stateWheel.frame = requestAnimationFrame(tick);
    }
    function startInertia(releaseVelocity) {
      stopMotion();
      const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
      let velocity = clamp(releaseVelocity * 1.2, -4, 4);
      if (reducedMotion || Math.abs(velocity) < 0.045) {
        goTo(nearestIndex());
        return;
      }
      let last = performance.now();
      function tick(now) {
        const elapsed = Math.max(0, now - last);
        last = now;
        const frictionTime = 340;
        const decay = Math.exp(-elapsed / frictionTime);
        const next = stateWheel.positionPx + velocity * frictionTime * (1 - decay);
        velocity *= decay;
        setPosition(next);
        if (next <= 0 || next >= (stateWheel.values.length - 1) * ROW || Math.abs(velocity) < 0.045) {
          stateWheel.frame = 0;
          goTo(nearestIndex());
        } else stateWheel.frame = requestAnimationFrame(tick);
      }
      stateWheel.frame = requestAnimationFrame(tick);
    }
    function recordSample(y, now) {
      const samples = stateWheel.drag.samples;
      samples.push({ y, time: now });
      while (samples.length > 2 && samples[1].time < now - 100) samples.shift();
    }
    function moveDrag(y, now) {
      const drag = stateWheel.drag;
      const delta = y - drag.startY;
      if (!drag.moved && Math.abs(delta) < 4) return;
      drag.moved = true;
      setPosition(drag.startPosition - delta);
      recordSample(y, now);
    }

    if (!container.dataset.costWheelBound) {
      container.dataset.costWheelBound = 'true';
      container.addEventListener('pointerdown', (event) => {
        if (!event.isPrimary || event.button !== 0 || stateWheel.drag) return;
        const interrupted = Boolean(stateWheel.frame || stateWheel.wheelTimer);
        stopMotion();
        const now = performance.now();
        stateWheel.drag = { id: event.pointerId, startY: event.clientY, startPosition: stateWheel.positionPx, moved: false, interrupted, samples: [{ y: event.clientY, time: now }] };
        container.focus({ preventScroll: true });
        container.setPointerCapture(event.pointerId);
        container.classList.add('is-dragging');
      });
      container.addEventListener('pointermove', (event) => {
        if (!stateWheel.drag || stateWheel.drag.id !== event.pointerId) return;
        moveDrag(event.clientY, performance.now());
      });
      const finishDrag = (event, cancelled = false) => {
        if (!stateWheel.drag || stateWheel.drag.id !== event.pointerId) return;
        const now = performance.now();
        if (!cancelled && event.clientY !== stateWheel.drag.samples.at(-1)?.y) moveDrag(event.clientY, now);
        const previous = stateWheel.drag;
        stateWheel.drag = null;
        container.classList.remove('is-dragging');
        if (container.hasPointerCapture(event.pointerId)) container.releasePointerCapture(event.pointerId);
        if (cancelled || !previous.moved) { goTo(nearestIndex()); return; }
        const samples = previous.samples;
        const last = samples.at(-1);
        const recent = samples.filter((sample) => sample.time >= last.time - 100);
        const first = recent.length >= 2 ? recent[0] : samples.at(-2);
        let velocity = 0;
        if (first && now - last.time < 80 && last.time - first.time <= 160) {
          velocity = (first.y - last.y) / Math.max(8, now - first.time);
        }
        startInertia(velocity);
      };
      container.addEventListener('pointerup', (event) => finishDrag(event));
      container.addEventListener('pointercancel', (event) => finishDrag(event, true));
      container.addEventListener('lostpointercapture', (event) => finishDrag(event, true));
      container.addEventListener('wheel', (event) => {
        if (event.ctrlKey) return;
        event.preventDefault();
        if (stateWheel.drag) return;
        stopMotion();
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? container.clientHeight : 1;
        setPosition(stateWheel.positionPx + event.deltaY * unit);
        stateWheel.wheelTimer = setTimeout(() => {
          stateWheel.wheelTimer = 0;
          goTo(nearestIndex());
        }, 140);
      }, { passive: false });
      container.addEventListener('keydown', (event) => {
        const index = nearestIndex();
        const targets = { ArrowUp: index - 1, ArrowDown: index + 1, PageUp: index - 5, PageDown: index + 5, Home: 0, End: stateWheel.values.length - 1 };
        if (!Object.prototype.hasOwnProperty.call(targets, event.key)) return;
        event.preventDefault();
        goTo(targets[event.key], false);
      });
    }

    stateWheel.items = values.map((level) => {
      const item = document.createElement('div');
      item.className = 'cost-level-option';
      item.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.textContent = optionLabel(level);
      item.append(label);
      return item;
    });
    container.replaceChildren(
      Object.assign(document.createElement('div'), { className: 'cost-level-spacer' }),
      ...stateWheel.items,
      Object.assign(document.createElement('div'), { className: 'cost-level-spacer' }),
    );
    container.setAttribute('aria-valuemin', String(optionLevel(values[0])));
    container.setAttribute('aria-valuemax', String(optionLevel(values.at(-1))));
    container._costWheel = stateWheel;
    stateWheel.selected = selectedKey;
    setPosition(selectedIndex * ROW);
  }

  function renderRanks() {
    const combinedButton = { id: 'mythicalHyper', name: '神話～不滅（突破含む）' };
    const rankChoices = state.mode === 'calc' ? [...RANKS.slice(0, 4), combinedButton] : RANKS;
    const activeId = state.mode === 'list' && isCombinedRank() ? 'mythical' : state.rankId;
    rankButtons.classList.toggle('is-calc-mode', state.mode === 'calc');
    rankButtons.replaceChildren(...rankChoices.map((item) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.rankId = item.id;
      button.setAttribute('role', 'radio');
      button.setAttribute('aria-checked', String(item.id === activeId));
      button.classList.toggle('is-selected', item.id === activeId);
      button.textContent = item.name;
      button.addEventListener('click', () => {
        if (item.id === 'mythicalHyper') {
          const sourceRank = state.rankId;
          if (sourceRank !== 'mythicalHyper') {
            const tier = sourceRank === 'hyper' || sourceRank === 'breakthrough' ? 'hyper' : 'mythical';
            const defaultCurrent = sourceRank === 'breakthrough' ? 15 : 6;
            const defaultTarget = sourceRank === 'breakthrough' ? 16 : 12;
            state.currentLevel = `${tier}:${Number(state.currentLevel) || defaultCurrent}`;
            state.targetLevel = `${tier}:${Number(state.targetLevel) || defaultTarget}`;
          }
          state.rankId = 'mythicalHyper';
        } else {
          state.rankId = item.id;
          state.currentLevel = Math.min(Number(state.currentLevel) || 6, item.id === 'breakthrough' ? 24 : 14);
          state.targetLevel = Math.min(Number(state.targetLevel) || 12, item.id === 'breakthrough' ? 25 : 15);
          if (item.id === 'breakthrough') {
            state.currentLevel = Math.max(15, Number(state.currentLevel));
            state.targetLevel = Math.max(16, Number(state.targetLevel));
          }
        }
        ensureLevels(); persist(); render();
      });
      return button;
    }));
  }

  function iconCell(id, amount) {
    return `<span class="cost-table-resource" title="${RESOURCE_NAMES[id] || id}"><img src="${iconPath(id)}" alt="" loading="lazy"><strong>${formatCost(amount, id)}</strong></span>`;
  }

  function costRow(from, to, label, cells, interactive = true) {
    const attributes = interactive ? `class="cost-range-row" data-level-from="${from}" data-level-to="${to}" tabindex="0"` : '';
    const labelClass = interactive ? 'cost-range-label' : '';
    return `<tr ${attributes}><th scope="row" class="${labelClass}">${label}</th>${cells}</tr>`;
  }

  function costValueCell(id, amount) {
    return `<td class="cost-range-value" data-resource-id="${id}" data-amount="${amount}">${iconCell(id, amount)}</td>`;
  }

  function bindRangeTables(selector = '.cost-data-table') {
    listContent.querySelectorAll(selector).forEach((table) => {
      const rows = [...table.querySelectorAll('tbody .cost-range-row')];
      rows.forEach((row) => {
        row._costOriginalLabel = row.querySelector('.cost-range-label')?.innerHTML || '';
        row._costOriginalCells = [...row.querySelectorAll('td')].map((cell) => cell.innerHTML);
      });
      let selectedRows = [];

      function restoreRows() {
        rows.forEach((row) => {
          row.classList.remove('is-range-start', 'is-range-intermediate', 'is-range-total');
          row.querySelector('.cost-range-label').innerHTML = row._costOriginalLabel;
          [...row.querySelectorAll('td')].forEach((cell, index) => {
            cell.classList.remove('is-range-muted', 'is-range-total');
            cell.innerHTML = row._costOriginalCells[index];
          });
        });
      }

      function renderRange() {
        restoreRows();
        const highestRow = rows.reduce((best, row) => Number(row.dataset.levelTo) > Number(best.dataset.levelTo) ? row : best, rows[0]);
        rows.forEach((row) => {
          const endOnly = selectedRows.length === 0 && row === highestRow;
          row.setAttribute('aria-disabled', String(endOnly));
          row.title = endOnly ? '範囲選択の終了レベルとして選べます' : '';
        });
        if (selectedRows.length === 1) {
          const row = selectedRows[0];
          row.classList.add('is-range-start');
          row.querySelector('.cost-range-label').textContent = `Lv.${row.dataset.levelFrom}`;
          row.querySelectorAll('td').forEach((cell) => cell.classList.add('is-range-muted'));
          return;
        }
        if (selectedRows.length !== 2) return;

        const low = Math.min(...selectedRows.map((row) => Number(row.dataset.levelFrom)));
        const high = Math.max(...selectedRows.map((row) => Number(row.dataset.levelTo)));
        const lowRow = selectedRows
          .filter((row) => Number(row.dataset.levelFrom) === low)
          .sort((a, b) => Number(a.dataset.levelTo) - Number(b.dataset.levelTo))[0];
        const highRow = selectedRows.find((row) => Number(row.dataset.levelTo) === high);
        if (!lowRow || !highRow || lowRow === highRow) return;

        lowRow.classList.add('is-range-start');
        lowRow.querySelector('.cost-range-label').textContent = `Lv.${low}`;
        lowRow.querySelectorAll('td').forEach((cell) => cell.classList.add('is-range-muted'));

        highRow.classList.add('is-range-total');
        highRow.querySelector('.cost-range-label').textContent = `Lv.${low} → Lv.${high}`;
        const includedRows = rows.filter((row) => {
          const from = Number(row.dataset.levelFrom);
          const to = Number(row.dataset.levelTo);
          return to > from && from >= low && to <= high;
        });
        includedRows.forEach((row)=>{
          if(row===lowRow||row===highRow) return;
          row.classList.add('is-range-intermediate');
          row.querySelector('.cost-range-label').textContent='↓';
          row.querySelectorAll('td').forEach((cell)=>cell.classList.add('is-range-muted'));
        });
        highRow.querySelectorAll('.cost-range-value').forEach((cell, cellIndex) => {
          const resourceId = cell.dataset.resourceId;
          const total = includedRows.reduce((sum, row) => {
            const matchingCell = row.querySelectorAll('.cost-range-value')[cellIndex];
            return sum + (Number(matchingCell?.dataset.amount) || 0);
          }, 0);
          cell.classList.add('is-range-total');
          cell.innerHTML = iconCell(resourceId, total);
        });
        highRow.querySelectorAll('.cost-range-static').forEach((cell) => {
          cell.classList.add('is-range-muted');
          cell.textContent = '－';
        });
      }

      table.addEventListener('click', (event) => {
        const row = event.target.closest('.cost-range-row');
        if (!row || !table.contains(row)) return;
        const highestRow = rows.reduce((best, item) => Number(item.dataset.levelTo) > Number(best.dataset.levelTo) ? item : best, rows[0]);
        if (selectedRows.length === 0 && row === highestRow) return;
        if (selectedRows.length === 2 || (selectedRows.length === 1 && selectedRows[0] === row)) {
          selectedRows = [];
        } else {
          selectedRows = selectedRows.length === 0 ? [row] : [...selectedRows, row];
        }
        renderRange();
      });
      table.addEventListener('keydown', (event) => {
        if (!['Enter', ' '].includes(event.key)) return;
        const row = event.target.closest('.cost-range-row');
        if (!row || !table.contains(row)) return;
        event.preventDefault();
        row.click();
      });
      renderRange();
    });
  }

  function tableHtml(title, headers, rows, className = '', rangeHelp = false) {
    const heading=rangeHelp?`<div class="cost-section-heading"><h2>${title}</h2><button type="button" class="cost-range-help" data-cost-range-help aria-expanded="false" aria-label="区間合計の説明">?</button><span class="cost-range-tooltip" data-cost-range-tooltip role="tooltip" hidden>行を２箇所タップすると、その区間の合計コストを表示します。</span></div>`:`<h2>${title}</h2>`;
    return `<section class="cost-data-section">${heading}<div class="cost-data-scroll"><table class="cost-data-table ${className}"><thead><tr>${headers.map((item) => `<th scope="col">${item}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div></section>`;
  }

  function renderList() {
    const activeRank = rank();
    if (activeRank.id !== 'breakthrough') {
      const rows = activeRank.costs.map((amount, index) => {
        const to = index + 2;
        const from = to - 1;
        return costRow(from, to, `Lv.${from} → ${to}`, `${costValueCell(activeRank.resourceId, amount)}${costValueCell(GOLD_ID, activeRank.gold[index])}`);
      });
      listContent.innerHTML = tableHtml(`${activeRank.name}のアップグレードコスト`, ['レベル', 'ランクコスト', 'ゴールドコスト'], rows, '', true);
      bindRangeTables();
      return;
    }
    const baseRows = activeRank.steps.map((step) => costRow(step.from, step.from + 1, `Lv.${step.from} → ${step.from + 1}`, `${costValueCell(activeRank.resourceId, step.rankCost)}${costValueCell(GOLD_ID, step.goldCost)}<td>${formatCost(step.chance * 100)}%</td><td>+${formatCost(step.bonus * 100)}%</td>`, false));
    const estimateRows = activeRank.steps.map((step) => costRow(step.from, step.from + 1, `Lv.${step.from} → ${step.from + 1}`, `${costValueCell(activeRank.resourceId, step.expectedRank)}${costValueCell(GOLD_ID, step.expectedGold)}${costValueCell(activeRank.resourceId, step.medianRank)}${costValueCell(GOLD_ID, step.medianGold)}`));
    listContent.innerHTML = tableHtml('突破コストの期待値・中央値', ['レベル', 'ランクコスト<br>（期待値）', 'ゴールドコスト<br>（期待値）', 'ランクコスト<br>（中央値）', 'ゴールドコスト<br>（中央値）'], estimateRows, 'cost-breakthrough-estimate', true)
      + tableHtml('突破のアップグレードコスト', ['レベル', 'ランクコスト', 'ゴールドコスト', '成功率', 'ボーナス'], baseRows, 'cost-breakthrough-base');
    bindRangeTables('.cost-breakthrough-estimate');
  }

  listContent.addEventListener('click',(event)=>{
    const clicked=event.target.closest('[data-cost-range-help]');
    const wasOpen=clicked?.getAttribute('aria-expanded')==='true';
    listContent.querySelectorAll('[data-cost-range-help]').forEach((button)=>{
      button.setAttribute('aria-expanded','false');
      button.parentElement.querySelector('[data-cost-range-tooltip]').hidden=true;
    });
    if(clicked&&!wasOpen){
      clicked.setAttribute('aria-expanded','true');
      clicked.parentElement.querySelector('[data-cost-range-tooltip]').hidden=false;
    }
  });

  function currentCalculation() {
    if (isCombinedRank()) return combinedCalculation();
    const activeRank = rank();
    const from = Number(state.currentLevel);
    const to = Number(state.targetLevel);
    if (activeRank.id !== 'breakthrough') {
      let rankCost = 0;
      let goldCost = 0;
      for (let level = from + 1; level <= to; level += 1) {
        rankCost += activeRank.costs[level - 2] || 0;
        goldCost += activeRank.gold[level - 2] || 0;
      }
      const values = { [activeRank.resourceId]: rankCost, [GOLD_ID]: goldCost };
      return { expected: values, median: values, deterministicMedian: values, hasBreakthrough: false, steps: [] };
    }
    const steps = activeRank.steps.filter((step) => step.from >= from && step.from < to);
    return {
      expected: {
        [activeRank.resourceId]: steps.reduce((sum, step) => sum + step.expectedRank, 0),
        [GOLD_ID]: steps.reduce((sum, step) => sum + step.expectedGold, 0),
      },
      median: {
        [activeRank.resourceId]: 0,
        [GOLD_ID]: 0,
      },
      deterministicMedian: {},
      hasBreakthrough: true,
      steps,
    };
  }

  function combinedCalculation() {
    const options = combinedOptions();
    const fromIndex = options.findIndex((item) => item.key === String(state.currentLevel));
    const toIndex = options.findIndex((item) => item.key === String(state.targetLevel));
    const fromOption = options[fromIndex];
    const toOption = options[toIndex];
    const expected = {};
    const median = {};
    const deterministicMedian = {};
    const steps = [];
    const add = (resourceId, expectedAmount, medianAmount = expectedAmount, deterministic = true) => {
      expected[resourceId] = (expected[resourceId] || 0) + expectedAmount;
      median[resourceId] = (median[resourceId] || 0) + medianAmount;
      if (deterministic) deterministicMedian[resourceId] = (deterministicMedian[resourceId] || 0) + medianAmount;
    };

    if (!fromOption || !toOption || toIndex <= fromIndex) {
      const startResource = fromOption?.rankId === 'hyper' ? '116' : '104';
      return {
        expected: { [startResource]: 0, [GOLD_ID]: 0 },
        median: { [startResource]: 0, [GOLD_ID]: 0 },
        deterministicMedian: { [startResource]: 0, [GOLD_ID]: 0 },
        hasBreakthrough: false, steps: [], fromOption, toOption,
      };
    }

    for (let index = fromIndex; index < toIndex; index += 1) {
      const from = options[index];
      const to = options[index + 1];
      if (from.rankId === 'mythical' && to.rankId === 'mythical') {
        const activeRank = RANKS.find((item) => item.id === 'mythical');
        const costIndex = from.level - 1;
        add(activeRank.resourceId, activeRank.costs[costIndex] || 0);
        add(GOLD_ID, activeRank.gold[costIndex] || 0);
      } else if (from.rankId === 'mythical' && to.rankId === 'hyper') {
        add('102', 6000);
      } else if (from.rankId === 'hyper' && to.rankId === 'hyper' && from.level < 15) {
        const activeRank = RANKS.find((item) => item.id === 'hyper');
        const costIndex = from.level - 1;
        add(activeRank.resourceId, activeRank.costs[costIndex] || 0);
        add(GOLD_ID, activeRank.gold[costIndex] || 0);
      } else if (from.rankId === 'hyper' && to.rankId === 'hyper' && from.level >= 15) {
        const step = RANKS.find((item) => item.id === 'breakthrough').steps.find((item) => item.from === from.level);
        if (step) steps.push(step);
      }
    }

    if (steps.length) {
      const rankCostExpected = steps.reduce((sum, step) => sum + step.expectedRank, 0);
      const goldExpected = steps.reduce((sum, step) => sum + step.expectedGold, 0);
      add('140', rankCostExpected, rankCostExpected, false);
      add(GOLD_ID, goldExpected, goldExpected, false);
    }

    return { expected, median, deterministicMedian, hasBreakthrough: steps.length > 0, steps, fromOption, toOption };
  }

  function renderSelectedCost() {
    const renderId = ++selectedCostRenderId;
    const result = currentCalculation();
    const title = result.fromOption
      ? `${result.fromOption.label} → ${result.toOption.label} のコスト`
      : `Lv.${state.currentLevel} → Lv.${state.targetLevel} のコスト`;
    const toggle = result.hasBreakthrough
      ? `<div class="cost-stat-switch"><span>期待値</span><button type="button" class="cost-stat-toggle" data-breakthrough-stat-toggle aria-label="突破コストの表示を切り替える" role="switch" aria-checked="${state.breakthroughStatistic === 'median'}"><span></span></button><span>中央値</span></div>`
      : '';
    const heading = `<div class="cost-selected-heading"><h2>${title}</h2>${toggle}</div>`;
    if (result.hasBreakthrough && state.breakthroughStatistic === 'median') {
      selectedCost.innerHTML = `${heading}<p class="cost-median-pending">中央値を計算中…</p>`;
      requestBreakthroughMedian(result.steps, 'selected', (computed) => {
        if (renderId !== selectedCostRenderId) return;
        if (!computed) {
          selectedCost.innerHTML = `${heading}<p class="cost-median-pending is-error">中央値を計算できませんでした。</p>`;
          return;
        }
        const values = { ...result.deterministicMedian };
        values['140'] = (values['140'] || 0) + computed.rankCost;
        values[GOLD_ID] = (values[GOLD_ID] || 0) + computed.goldCost;
        selectedCost.innerHTML = `${heading}<div class="cost-resource-list">${costItemsHtml(values, true)}</div>`;
      });
    } else {
      selectedCost.innerHTML = `${heading}<div class="cost-resource-list">${costItemsHtml(result.expected, true)}</div>`;
    }
    calcNote.textContent = result.hasBreakthrough
      ? '突破は失敗時の確率アップを含めて計算しています。期待値・中央値の表示を切り替えられます。'
      : '選択したレベル間の各段階コストを合算しています。';
  }

  function costCaseBreakdownMarkup() {
    if(state.costCases.length<2) return '';
    const cards=state.costCases.map((costCase,index)=>`<article class="cost-case-card"><div class="cost-case-card-heading"><strong>ケース ${index+1}</strong><button type="button" data-remove-cost-case="${index}" aria-label="ケース ${index+1} を削除">×</button></div><p>${costCase.label||'追加したコスト'}${costCase.statistic==='median'?'（中央値）':'（期待値）'}</p><div class="cost-resource-list">${costItemsHtml(costCase.expected||{})||'<span class="cost-case-empty">コストなし</span>'}</div></article>`).join('');
    return `<div class="cost-case-breakdown"><h3>追加したコストの内訳</h3>${cards}</div>`;
  }

  function renderAccumulated() {
    const renderId = ++accumulatedRenderId;
    const hasBreakthrough = state.stochasticSteps.length > 0;
    const toggle = hasBreakthrough
      ? `<div class="cost-stat-switch"><span>期待値</span><button type="button" class="cost-stat-toggle" data-breakthrough-stat-toggle aria-label="追加合計の表示を切り替える" role="switch" aria-checked="${state.breakthroughStatistic === 'median'}"><span></span></button><span>中央値</span></div>`
      : '';
    const heading = `<div class="cost-selected-heading"><h2>追加したコストの合計</h2>${toggle}</div>`;
    if (hasBreakthrough && state.breakthroughStatistic === 'median') {
      accumulated.innerHTML = `${heading}<p class="cost-median-pending">累積中央値を計算中…</p>`;
      requestBreakthroughMedian(state.stochasticSteps, 'accumulated', (computed) => {
        if (renderId !== accumulatedRenderId) return;
        if (!computed) {
          accumulated.innerHTML = `${heading}<p class="cost-median-pending is-error">累積中央値を計算できませんでした。</p>${costCaseBreakdownMarkup()}`;
          return;
        }
        const values = { ...state.deterministicMedian };
        values['140'] = (values['140'] || 0) + computed.rankCost;
        values[GOLD_ID] = (values[GOLD_ID] || 0) + computed.goldCost;
        accumulated.innerHTML = `${heading}<div class="cost-resource-list">${costItemsHtml(values)}</div>${costCaseBreakdownMarkup()}`;
      });
    } else {
      accumulated.innerHTML = `${heading}<div class="cost-resource-list">${costItemsHtml(state.totals.expected)}</div>${costCaseBreakdownMarkup()}`;
    }
    undoButton.disabled = state.history.length === 0;
  }

  calcPanel.addEventListener('click', (event) => {
    const removeCase=event.target.closest('[data-remove-cost-case]');
    if(removeCase){
      const index=Number(removeCase.dataset.removeCostCase);
      if(!Number.isInteger(index)||!state.costCases[index]) return;
      state.history.push(JSON.parse(JSON.stringify({totals:state.totals,deterministicMedian:state.deterministicMedian,stochasticSteps:state.stochasticSteps,costCases:state.costCases})));
      if(state.history.length>100) state.history.shift();
      state.costCases.splice(index,1);
      state.totals=EMPTY_TOTALS(); state.deterministicMedian={}; state.stochasticSteps=[];
      for(const costCase of state.costCases){
        for(const [id,value] of Object.entries(costCase.expected||{})) state.totals.expected[id]=(state.totals.expected[id]||0)+Number(value||0);
        for(const [id,value] of Object.entries(costCase.deterministicMedian||{})) state.deterministicMedian[id]=(state.deterministicMedian[id]||0)+Number(value||0);
        state.stochasticSteps.push(...(costCase.steps||[]));
      }
      persist(); renderAccumulated(); return;
    }
    if (!event.target.closest('[data-breakthrough-stat-toggle]')) return;
    state.breakthroughStatistic = state.breakthroughStatistic === 'expected' ? 'median' : 'expected';
    persist();
    renderSelectedCost();
    renderAccumulated();
  });

  function render() {
    ensureLevels();
    modeButtons.forEach((button) => {
      const selected = button.dataset.costMode === state.mode;
      button.setAttribute('aria-pressed', String(selected));
    });
    listPanel.hidden = state.mode !== 'list';
    calcPanel.hidden = state.mode !== 'calc';
    renderRanks();
    renderList();
    if (state.mode === 'calc') {
      const currentOptions = isCombinedRank() ? combinedOptions() : validCurrentLevels();
      const targetOptions = isCombinedRank() ? combinedOptions() : validTargetLevels();
      updateLevelPicker(currentLevel, currentOptions, state.currentLevel, (item) => {
        state.currentLevel = isCombinedRank() ? item.key : optionLevel(item);
        persist();
        renderSelectedCost(); renderAccumulated();
      });
      updateLevelPicker(targetLevel, targetOptions, state.targetLevel, (item) => {
        state.targetLevel = isCombinedRank() ? item.key : optionLevel(item);
        persist(); renderSelectedCost(); renderAccumulated();
      });
      renderSelectedCost();
      renderAccumulated();
    }
  }

  modeButtons.forEach((button) => button.addEventListener('click', () => {
    state.mode = button.dataset.costMode;
    persist(); render();
  }));
  addButton.addEventListener('click', () => {
    const result = currentCalculation();
    state.history.push(JSON.parse(JSON.stringify({ totals: state.totals, deterministicMedian: state.deterministicMedian, stochasticSteps: state.stochasticSteps, costCases: state.costCases })));
    if (state.history.length > 100) state.history.shift();
    for (const [id, value] of Object.entries(result.expected)) state.totals.expected[id] = (state.totals.expected[id] || 0) + value;
    if (result.steps?.length) state.stochasticSteps.push(...result.steps);
    for (const [id, value] of Object.entries(result.deterministicMedian || result.median)) {
      state.deterministicMedian[id] = (state.deterministicMedian[id] || 0) + value;
    }
    const levelCaption=(value)=>isCombinedRank()?(combinedOptions().find((item)=>item.key===String(value))?.label||String(value)):`${rank().name} Lv.${value}`;
    state.costCases.push({id:`${Date.now()}-${Math.random().toString(36).slice(2,8)}`,label:`${levelCaption(state.currentLevel)} → ${levelCaption(state.targetLevel)}`,statistic:state.breakthroughStatistic,expected:{...result.expected},deterministicMedian:{...(result.deterministicMedian||result.median)},steps:JSON.parse(JSON.stringify(result.steps||[]))});
    persist(); renderAccumulated();
  });
  resetButton.addEventListener('click', () => {
    state.history.push(JSON.parse(JSON.stringify({ totals: state.totals, deterministicMedian: state.deterministicMedian, stochasticSteps: state.stochasticSteps, costCases: state.costCases })));
    if (state.history.length > 100) state.history.shift();
    state.totals = EMPTY_TOTALS();
    state.deterministicMedian = {};
    state.stochasticSteps = [];
    state.costCases = [];
    persist(); renderAccumulated();
  });
  undoButton.addEventListener('click', () => {
    if (!state.history.length) return;
    const previous = state.history.pop();
    state.totals = previous.totals || EMPTY_TOTALS();
    state.deterministicMedian = previous.deterministicMedian || {};
    state.stochasticSteps = previous.stochasticSteps || [];
    if(Array.isArray(previous.costCases)) state.costCases=previous.costCases;
    else {
      const hasLegacy=Object.values(state.totals.expected||{}).some((value)=>Number(value)>0)||Object.values(state.deterministicMedian).some((value)=>Number(value)>0)||state.stochasticSteps.length>0;
      state.costCases=hasLegacy?[{id:'legacy',label:'既存の追加分',expected:{...state.totals.expected},deterministicMedian:{...state.deterministicMedian},steps:[...state.stochasticSteps]}]:[];
    }
    persist(); renderAccumulated();
  });
  store.subscribe('view', (nextView) => {
    view.hidden = nextView !== 'costInfo';
    if (nextView === 'costInfo') render();
  });
  view.hidden = store.get('view') !== 'costInfo';
  render();
}
