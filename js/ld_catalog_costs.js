const STORAGE_KEY = 'ld-catalog-unit-costs-v1';
const GOLD_ID = '101';
const RESOURCE_NAMES = {
  unit_0: 'ノーマルユニット', unit_1: 'レアユニット', unit_2: 'エピックユニット', unit_3: 'レジェンドユニット',
  '101': 'ゴールド', '104': '神話石', '116': '不滅石', '140': '突破石',
};
const RANKS = window.LD_UNIT_UPGRADE_COST_DATA.ranks;
const EMPTY_TOTALS = () => ({ expected: {}, median: {} });

function readState() {
  const initial = { mode: 'list', rankId: 'mythical', currentLevel: 6, targetLevel: 12, totals: EMPTY_TOTALS(), deterministicMedian: {}, stochasticSteps: [], history: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return initial;
    const state = { ...initial, ...saved };
    if (!RANKS.some((rank) => rank.id === state.rankId)) state.rankId = initial.rankId;
    if (!['list', 'calc'].includes(state.mode)) state.mode = 'list';
    if (!state.totals || typeof state.totals !== 'object') state.totals = EMPTY_TOTALS();
    state.totals.expected ||= {};
    state.totals.median ||= {};
    state.deterministicMedian ||= {};
    if (!Array.isArray(state.stochasticSteps)) state.stochasticSteps = [];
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

function attemptsDistribution(step) {
  const distribution = [];
  let survival = 1;
  for (let failures = 0; failures < 2000; failures += 1) {
    const chance = Math.min(1, step.chance + failures * step.bonus);
    distribution.push({ attempts: failures + 1, probability: survival * chance });
    survival *= 1 - chance;
    if (chance >= 1 || survival < 1e-13) break;
  }
  const total = distribution.reduce((sum, item) => sum + item.probability, 0);
  return distribution.map((item) => ({ ...item, probability: item.probability / total }));
}

function medianTotal(steps, costKey) {
  let distribution = new Map([[0, 1]]);
  for (const step of steps) {
    const next = new Map();
    const attempts = attemptsDistribution(step);
    for (const [existingCost, existingProbability] of distribution) {
      for (const item of attempts) {
        const amount = existingCost + step[costKey] * item.attempts;
        next.set(amount, (next.get(amount) || 0) + existingProbability * item.probability);
      }
    }
    distribution = next;
  }
  let cumulative = 0;
  const ordered = [...distribution.entries()].sort((a, b) => a[0] - b[0]);
  for (const [amount, probability] of ordered) {
    cumulative += probability;
    if (cumulative >= 0.5) return amount;
  }
  return ordered.at(-1)?.[0] || 0;
}

export function createCostPage({ store, view, modeButtons, rankButtons, listPanel, calcPanel, listContent, currentLevel, targetLevel, calcNote, selectedCost, accumulated, addButton, resetButton, undoButton }) {
  let state = readState();
  const persist = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  const rank = () => RANKS.find((item) => item.id === state.rankId) || RANKS[4];
  const validCurrentLevels = () => rank().id === 'breakthrough' ? Array.from({ length: 10 }, (_, index) => index + 15) : Array.from({ length: 14 }, (_, index) => index + 1);
  const validTargetLevels = () => rank().id === 'breakthrough' ? Array.from({ length: 11 }, (_, index) => index + 15) : Array.from({ length: 15 }, (_, index) => index + 1);

  function ensureLevels() {
    const currents = validCurrentLevels();
    if (!currents.includes(Number(state.currentLevel))) state.currentLevel = rank().id === 'breakthrough' ? 15 : 6;
    const targets = validTargetLevels();
    if (!targets.includes(Number(state.targetLevel))) state.targetLevel = targets[0];
  }

  function updateLevelPicker(container, values, selected, onSelect) {
    const ROW = 29;
    const stateWheel = container._costWheel || {
      positionPx: 0, frame: 0, wheelTimer: 0, drag: null, selected: Number(selected),
      items: [], values: [], onSelect: null,
    };
    stateWheel.values = values;
    stateWheel.onSelect = onSelect;
    const selectedIndex = Math.max(0, values.indexOf(Number(selected)));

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
      const value = stateWheel.values[nearest];
      container.setAttribute('aria-valuenow', String(value));
      container.setAttribute('aria-valuetext', `Lv.${value}`);
      if (value !== stateWheel.selected) {
        stateWheel.selected = value;
        stateWheel.onSelect?.(value);
      }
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
        return;
      }
      const start = performance.now();
      const duration = 180;
      function tick(now) {
        const progress = clamp((now - start) / duration, 0, 1);
        setPosition(from + (target - from) * (1 - (1 - progress) ** 3));
        if (progress < 1) stateWheel.frame = requestAnimationFrame(tick);
        else { stateWheel.frame = 0; setPosition(target); }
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
      label.textContent = `Lv.${level}`;
      item.append(label);
      return item;
    });
    container.replaceChildren(
      Object.assign(document.createElement('div'), { className: 'cost-level-spacer' }),
      ...stateWheel.items,
      Object.assign(document.createElement('div'), { className: 'cost-level-spacer' }),
    );
    container.setAttribute('aria-valuemin', String(values[0]));
    container.setAttribute('aria-valuemax', String(values.at(-1)));
    container._costWheel = stateWheel;
    stateWheel.selected = Number(selected);
    setPosition(selectedIndex * ROW);
  }

  function renderRanks() {
    rankButtons.replaceChildren(...RANKS.map((item) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.rankId = item.id;
      button.setAttribute('role', 'radio');
      button.setAttribute('aria-checked', String(item.id === state.rankId));
      button.classList.toggle('is-selected', item.id === state.rankId);
      button.textContent = item.name;
      button.addEventListener('click', () => {
        state.rankId = item.id;
        state.currentLevel = item.id === 'breakthrough' ? 15 : Math.min(Number(state.currentLevel) || 6, 14);
        state.targetLevel = item.id === 'breakthrough' ? 16 : Math.max(Number(state.currentLevel) + 1, Math.min(Number(state.targetLevel) || 12, 15));
        ensureLevels(); persist(); render();
      });
      return button;
    }));
  }

  function iconCell(id, amount) {
    return `<span class="cost-table-resource" title="${RESOURCE_NAMES[id] || id}"><img src="${iconPath(id)}" alt="" loading="lazy"><strong>${formatCost(amount, id)}</strong></span>`;
  }

  function costRow(from, to, label, cells) {
    return `<tr class="cost-range-row" data-level-from="${from}" data-level-to="${to}" tabindex="0"><th scope="row" class="cost-range-label">${label}</th>${cells}</tr>`;
  }

  function costValueCell(id, amount) {
    return `<td class="cost-range-value" data-resource-id="${id}" data-amount="${amount}">${iconCell(id, amount)}</td>`;
  }

  function bindRangeTables() {
    listContent.querySelectorAll('.cost-data-table').forEach((table) => {
      const rows = [...table.querySelectorAll('tbody .cost-range-row')];
      rows.forEach((row) => {
        row._costOriginalLabel = row.querySelector('.cost-range-label')?.innerHTML || '';
        row._costOriginalCells = [...row.querySelectorAll('td')].map((cell) => cell.innerHTML);
      });
      let selectedRows = [];

      function restoreRows() {
        rows.forEach((row) => {
          row.classList.remove('is-range-start', 'is-range-total');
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

  function tableHtml(title, headers, rows, className = '') {
    return `<section class="cost-data-section"><h2>${title}</h2><div class="cost-data-scroll"><table class="cost-data-table ${className}"><thead><tr>${headers.map((item) => `<th scope="col">${item}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div></section>`;
  }

  function renderList() {
    const activeRank = rank();
    if (activeRank.id !== 'breakthrough') {
      const rows = activeRank.costs.map((amount, index) => {
        const to = index + 2;
        const from = to - 1;
        return costRow(from, to, `Lv.${from} → ${to}`, `${costValueCell(activeRank.resourceId, amount)}${costValueCell(GOLD_ID, activeRank.gold[index])}`);
      });
      listContent.innerHTML = tableHtml(`${activeRank.name}のアップグレードコスト`, ['レベル', 'ランクコスト', 'ゴールドコスト'], rows);
      bindRangeTables();
      return;
    }
    const baseRows = activeRank.steps.map((step) => costRow(step.from, step.from + 1, `Lv.${step.from} → ${step.from + 1}`, `${costValueCell(activeRank.resourceId, step.rankCost)}${costValueCell(GOLD_ID, step.goldCost)}<td class="cost-range-static">${formatCost(step.chance * 100)}%</td><td class="cost-range-static">+${formatCost(step.bonus * 100)}%</td>`));
    const estimateRows = activeRank.steps.map((step) => costRow(step.from, step.from + 1, `Lv.${step.from} → ${step.from + 1}`, `${costValueCell(activeRank.resourceId, step.expectedRank)}${costValueCell(GOLD_ID, step.expectedGold)}${costValueCell(activeRank.resourceId, step.medianRank)}${costValueCell(GOLD_ID, step.medianGold)}`));
    listContent.innerHTML = tableHtml('突破のアップグレードコスト', ['レベル', 'ランクコスト', 'ゴールドコスト', '成功率', 'ボーナス'], baseRows, 'cost-breakthrough-base')
      + tableHtml('突破コストの期待値・中央値', ['レベル', 'ランクコスト<br>（期待値）', 'ゴールドコスト<br>（期待値）', 'ランクコスト<br>（中央値）', 'ゴールドコスト<br>（中央値）'], estimateRows, 'cost-breakthrough-estimate');
    bindRangeTables();
  }

  function currentCalculation() {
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
      return { expected: values, median: values, isBreakthrough: false, steps: [] };
    }
    const steps = activeRank.steps.filter((step) => step.from >= from && step.from < to);
    return {
      expected: {
        [activeRank.resourceId]: steps.reduce((sum, step) => sum + step.expectedRank, 0),
        [GOLD_ID]: steps.reduce((sum, step) => sum + step.expectedGold, 0),
      },
      median: {
        [activeRank.resourceId]: medianTotal(steps, 'rankCost'),
        [GOLD_ID]: medianTotal(steps, 'goldCost'),
      },
      isBreakthrough: true,
      steps,
    };
  }

  function renderSelectedCost() {
    const result = currentCalculation();
    const title = `Lv.${state.currentLevel} → ${state.targetLevel} のコスト`;
    if (result.isBreakthrough) {
      selectedCost.innerHTML = `<h2>${title}</h2><div class="cost-result-pair"><section><h3>期待値</h3><div class="cost-resource-list">${costItemsHtml(result.expected, true)}</div></section><section><h3>中央値</h3><div class="cost-resource-list">${costItemsHtml(result.median, true)}</div></section></div>`;
      calcNote.textContent = '突破は失敗時の確率アップを含めて計算し、複数レベルでは成功回数分布から中央値を算出します。';
    } else {
      selectedCost.innerHTML = `<h2>${title}</h2><div class="cost-resource-list">${costItemsHtml(result.expected, true)}</div>`;
      calcNote.textContent = '選択したレベル間の各段階コストを合算しています。';
    }
  }

  function renderAccumulated() {
    const activeRank = rank();
    const medianValues = { ...state.deterministicMedian };
    if (state.stochasticSteps.length) {
      medianValues['140'] = (medianValues['140'] || 0) + medianTotal(state.stochasticSteps, 'rankCost');
      medianValues[GOLD_ID] = (medianValues[GOLD_ID] || 0) + medianTotal(state.stochasticSteps, 'goldCost');
    }
    const showMedian = activeRank.id === 'breakthrough' || state.stochasticSteps.length > 0;
    accumulated.innerHTML = `<h2>追加したコストの合計</h2><section><h3>${showMedian ? '期待値' : 'コスト'}</h3><div class="cost-resource-list">${costItemsHtml(state.totals.expected)}</div></section>${showMedian ? `<section><h3>中央値</h3><div class="cost-resource-list">${costItemsHtml(medianValues)}</div></section>` : ''}`;
    undoButton.disabled = state.history.length === 0;
  }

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
      updateLevelPicker(currentLevel, validCurrentLevels(), Number(state.currentLevel), (level) => {
        state.currentLevel = level;
        persist();
        targetLevel.querySelectorAll('.cost-level-option').forEach((option) => option.setAttribute('aria-selected', String(Number(option.dataset.level) === Number(state.targetLevel))));
        renderSelectedCost(); renderAccumulated();
      });
      updateLevelPicker(targetLevel, validTargetLevels(), Number(state.targetLevel), (level) => {
        state.targetLevel = level; persist(); renderSelectedCost(); renderAccumulated();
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
    state.history.push(JSON.parse(JSON.stringify({ totals: state.totals, deterministicMedian: state.deterministicMedian, stochasticSteps: state.stochasticSteps })));
    if (state.history.length > 100) state.history.shift();
    for (const [id, value] of Object.entries(result.expected)) state.totals.expected[id] = (state.totals.expected[id] || 0) + value;
    if (result.isBreakthrough) state.stochasticSteps.push(...result.steps);
    else for (const [id, value] of Object.entries(result.median)) state.deterministicMedian[id] = (state.deterministicMedian[id] || 0) + value;
    persist(); renderAccumulated();
  });
  resetButton.addEventListener('click', () => {
    state.history.push(JSON.parse(JSON.stringify({ totals: state.totals, deterministicMedian: state.deterministicMedian, stochasticSteps: state.stochasticSteps })));
    if (state.history.length > 100) state.history.shift();
    state.totals = EMPTY_TOTALS();
    state.deterministicMedian = {};
    state.stochasticSteps = [];
    persist(); renderAccumulated();
  });
  undoButton.addEventListener('click', () => {
    if (!state.history.length) return;
    const previous = state.history.pop();
    state.totals = previous.totals || EMPTY_TOTALS();
    state.deterministicMedian = previous.deterministicMedian || {};
    state.stochasticSteps = previous.stochasticSteps || [];
    persist(); renderAccumulated();
  });
  store.subscribe('view', (nextView) => {
    view.hidden = nextView !== 'costInfo';
    if (nextView === 'costInfo') render();
  });
  view.hidden = store.get('view') !== 'costInfo';
  render();
}
