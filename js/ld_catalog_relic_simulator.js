const RELIC_SETTINGS_KEY = 'ldCatalog.relicSettings.v1';

export function createRelicSimulator({ data, openButton, settingsView, simulatorView, backButton, targetGrid, countButton, countDisplay, countDialog, countClose, countPreview, countKeypad, countConfirm, runButton, validation, progress, results, summary, percentiles, targetDialog, targetTitle, targetPreview, targetChoices, targetConfirm, targetClose, multiButton, reselectButton, undoButton, selectedBulkButton, allBulkButton }) {
  const need = new Map(data.upgradeCosts.map((item) => [item.level, item.sameRelic]));
  let targets = [];
  let current = [];
  let editingIndex = -1;
  let draftLevel = 1;
  let running = false;
  let setCount = 500;
  let countDraft = '';
  let cancelRequested = false;
  let multiSelect = false;
  let selectedIndexes = new Set();
  let lastSelection = [];
  let pendingTargetIndexes = [];
  let editingBulk = false;
  const undoStack = [];

  const threshold = (level) => need.get(level) || 0;
  const readCurrent = () => {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(RELIC_SETTINGS_KEY) || '{}').items || {}; } catch { /* Use initial level values. */ }
    return data.relics.map((relic) => {
      const state = saved[relic.id] || { level: 1, progress: 0 };
      const level = Math.max(1, Math.min(11, Math.trunc(Number(state.level) || 1)));
      const progress = level >= 11 ? 0 : Math.max(0, Math.trunc(Number(state.progress) || 0));
      return { level, progress };
    });
  };
  const closeDialog = () => { if (targetDialog.open && targetDialog.close) targetDialog.close(); else targetDialog.removeAttribute('open'); };
  const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))] ?? 0;
  const format = (n) => Math.round(n).toLocaleString('ja-JP');
  const formatAvg = (n) => n.toLocaleString('ja-JP', { maximumFractionDigits: 2 });

  function validate() {
    if (running) return;
    const hasHigherGoal = targets.some((target, i) => target > current[i].level);
    validation.textContent = hasHigherGoal ? '' : '少なくとも1種類の目標レベルを、現在レベルより高くしてください。';
    runButton.disabled = !hasHigherGoal;
    multiButton.setAttribute('aria-pressed', String(multiSelect));
    multiButton.textContent = multiSelect ? `複数選択中（${selectedIndexes.size}件）` : '複数を選択';
    reselectButton.disabled = !lastSelection.length;
    undoButton.disabled = !undoStack.length;
    selectedBulkButton.disabled = !selectedIndexes.size;
  }
  function renderTargets() {
    targetGrid.replaceChildren(...data.relics.map((relic, i) => {
      const card = document.createElement('button'); card.type = 'button'; card.className = 'relic-sim-target'; card.dataset.targetIndex = String(i);
      card.classList.toggle('is-selected', selectedIndexes.has(i));
      card.setAttribute('aria-pressed', String(selectedIndexes.has(i)));
      const now = current[i].level, goal = targets[i];
      card.innerHTML = `<img src="relic-icons/${relic.icon}" alt="">${selectedIndexes.has(i) ? '<span class="relic-sim-check" aria-hidden="true">✓</span>' : ''}<span class="relic-sim-name">${relic.name}</span><span class="relic-sim-levels">現在 ${now} → 目標 <strong>${goal}</strong></span><span class="relic-sim-progress">進行：0／${threshold(goal)}</span>`;
      return card;
    }));
    validate();
  }
  function renderTargetChoices() {
    targetChoices.replaceChildren(...Array.from({ length: 11 }, (_, i) => {
      const level = i + 1, button = document.createElement('button');
      button.type = 'button'; button.className = 'relic-action-button'; button.textContent = String(level); button.dataset.targetLevel = String(level);
      button.setAttribute('aria-pressed', String(draftLevel === level)); targetChoices.append(button); return button;
    }));
    const baseLevel = current[editingIndex].level;
    targetPreview.innerHTML = `<strong>目標レベル：${draftLevel}　進行状況：0／${threshold(draftLevel)}</strong><br>現在レベル：${baseLevel}`;
  }
  function openTarget(index) {
    if (running) return;
    editingIndex = index; draftLevel = targets[index]; pendingTargetIndexes = []; editingBulk = false;
    targetTitle.textContent = `${data.relics[index].name}の目標レベル`;
    renderTargetChoices();
    if (targetDialog.showModal) targetDialog.showModal(); else targetDialog.setAttribute('open', '');
  }
  function openBulkTarget(indexes) {
    if (!indexes.length || running) return;
    pendingTargetIndexes = [...indexes]; editingBulk = true; editingIndex = indexes[0]; draftLevel = targets[editingIndex];
    targetTitle.textContent = `${indexes.length}件の目標レベルを一括変更`;
    renderTargetChoices();
    if (targetDialog.showModal) targetDialog.showModal(); else targetDialog.setAttribute('open', '');
  }
  function commitTargets(indexes, level) {
    undoStack.push([...targets]); if (undoStack.length > 30) undoStack.shift();
    for (const index of indexes) targets[index] = level;
    results.hidden = true; progress.hidden = true; progress.textContent = '';
  }
  function finishBulkSelection() {
    lastSelection = [...selectedIndexes]; selectedIndexes.clear(); multiSelect = false;
  }

  openButton.addEventListener('click', () => {
    current = readCurrent(); targets = current.map((item) => item.level);
    settingsView.hidden = true; simulatorView.hidden = false;
    document.querySelector('.content-viewport').dataset.simulating = 'true';
    results.hidden = true; progress.textContent = ''; progress.hidden = true; countDisplay.textContent = format(setCount);
    selectedIndexes.clear(); multiSelect = false; lastSelection = []; undoStack.length = 0; validate();
    renderTargets();
  });
  backButton.addEventListener('click', () => {
    if (running) return;
    simulatorView.hidden = true; settingsView.hidden = false;
    document.querySelector('.content-viewport').dataset.simulating = 'false';
  });
  targetGrid.addEventListener('click', (event) => {
    const card = event.target.closest('[data-target-index]'); if (!card) return;
    const index = Number(card.dataset.targetIndex);
    if (!multiSelect) { openTarget(index); return; }
    if (selectedIndexes.has(index)) selectedIndexes.delete(index); else selectedIndexes.add(index);
    renderTargets(); validate();
  });
  targetChoices.addEventListener('click', (event) => {
    const button = event.target.closest('[data-target-level]'); if (!button) return;
    draftLevel = Number(button.dataset.targetLevel);
    targetChoices.querySelectorAll('[data-target-level]').forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    renderTargetChoices();
  });
  targetConfirm.addEventListener('click', () => {
    commitTargets(pendingTargetIndexes.length ? pendingTargetIndexes : [editingIndex], draftLevel);
    if (editingBulk) finishBulkSelection();
    pendingTargetIndexes = []; editingBulk = false; closeDialog(); renderTargets(); validate();
  });
  targetClose.addEventListener('click', closeDialog);
  targetDialog.addEventListener('click', (event) => { if (event.target === targetDialog) closeDialog(); });
  const updateCountDraft = () => {
    const value = Number(countDraft || 0);
    countPreview.textContent = countDraft ? format(value) : 'セット数を入力してください';
    countConfirm.disabled = value < 1 || value > 10000;
  };
  countButton.addEventListener('click', () => { if (running) return; countDraft = ''; updateCountDraft(); countDialog.showModal(); });
  countClose.addEventListener('click', () => countDialog.close());
  countKeypad.addEventListener('click', (event) => {
    const button = event.target.closest('[data-relic-count-key]'); if (!button) return;
    const key = button.dataset.relicCountKey;
    if (key === 'clear') countDraft = '';
    else if (key === 'bs') countDraft = countDraft.slice(0, -1);
    else if (countDraft.length < 5) countDraft = `${countDraft}${key}`.replace(/^0+(?=\d)/, '');
    updateCountDraft();
  });
  countConfirm.addEventListener('click', () => {
    if (countConfirm.disabled) return;
    setCount = Math.trunc(Number(countDraft)); countDisplay.textContent = format(setCount); countDialog.close();
  });

  multiButton.addEventListener('click', () => {
    if (running) return;
    if (multiSelect) { if (selectedIndexes.size) lastSelection = [...selectedIndexes]; selectedIndexes.clear(); multiSelect = false; }
    else { selectedIndexes.clear(); multiSelect = true; }
    renderTargets(); validate();
  });
  reselectButton.addEventListener('click', () => {
    if (!lastSelection.length || running) return;
    selectedIndexes = new Set(lastSelection); multiSelect = true; renderTargets(); validate();
  });
  undoButton.addEventListener('click', () => {
    if (running) return;
    const previous = undoStack.pop(); if (!previous) return;
    targets = [...previous]; results.hidden = true; progress.hidden = true; progress.textContent = ''; renderTargets(); validate();
  });
  selectedBulkButton.addEventListener('click', () => openBulkTarget([...selectedIndexes]));
  allBulkButton.addEventListener('click', () => openBulkTarget(data.relics.map((_, index) => index)));
  summary.addEventListener('click', (event) => {
    const button = event.target.closest('[data-golden-help]');
    if (!button) return;
    const tooltip = button.parentElement.querySelector('.relic-key-tooltip');
    tooltip.hidden = !tooltip.hidden; button.setAttribute('aria-expanded', String(!tooltip.hidden));
  });
  document.addEventListener('click', (event) => {
    if (event.target.closest('.relic-sim-summary')) return;
    summary.querySelectorAll('.relic-key-tooltip').forEach((tooltip) => { tooltip.hidden = true; });
    summary.querySelectorAll('[data-golden-help]').forEach((button) => button.setAttribute('aria-expanded', 'false'));
  });

  async function runSimulation() {
    if (!Number.isFinite(setCount) || setCount < 1 || setCount > 10000) return;
    validate(); if (runButton.disabled) return;
    running = true; cancelRequested = false; runButton.disabled = false; runButton.textContent = '強制終了'; countButton.disabled = true; targetGrid.classList.add('is-running');
    results.hidden = true; validation.textContent = ''; progress.hidden = false; progress.textContent = `実行中 ${format(0)} / ${format(setCount)} セット`;
    const drawCounts = [], goldenCounts = [];
    for (let batchStart = 0; batchStart < setCount && !cancelRequested; batchStart += 4) {
      const batchEnd = Math.min(setCount, batchStart + 4);
      for (let run = batchStart; run < batchEnd; run += 1) {
        const levels = current.map((item) => item.level);
        const copies = current.map((item) => item.progress);
        let draws = 0, goldenKeys = 0;
        while (!levels.every((level, i) => level >= targets[i])) {
          const unfinished = [];
          const inactive = [];
          for (let i = 0; i < levels.length; i += 1) (levels[i] < targets[i] ? unfinished : inactive).push(i);
          const p = unfinished.length / data.relics.length;
          const wait = p >= 1 ? 1 : Math.floor(Math.log(1 - Math.random()) / Math.log(1 - p)) + 1;
          draws += wait;
          for (let skipped = 1; skipped < wait; skipped += 1) {
            const ignoredIndex = inactive[Math.floor(Math.random() * inactive.length)];
            if (levels[ignoredIndex] >= 11) goldenKeys += 1;
          }
          const chosen = unfinished[Math.floor(Math.random() * unfinished.length)];
          copies[chosen] += 1;
          if (copies[chosen] >= threshold(levels[chosen])) { levels[chosen] += 1; copies[chosen] = 0; }
        }
        drawCounts.push(draws); goldenCounts.push(goldenKeys);
      }
      progress.textContent = `実行中 ${format(batchEnd)} / ${format(setCount)} セット`;
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    const completedSets = drawCounts.length;
    if (!completedSets) { running = false; countButton.disabled = false; targetGrid.classList.remove('is-running'); runButton.textContent = 'シミュレート実行'; validate(); return; }
    const sortedDraws = [...drawCounts].sort((a, b) => a - b);
    const sortedGold = [...goldenCounts].sort((a, b) => a - b);
    const avgDraws = drawCounts.reduce((sum, value) => sum + value, 0) / completedSets;
    const avgGold = goldenCounts.reduce((sum, value) => sum + value, 0) / completedSets;
    const completedText = cancelRequested ? `強制終了：${format(completedSets)} / ${format(setCount)} セット` : `${format(completedSets)}セット完了`;
    summary.innerHTML = `<article><span>平均 鉱山の鍵</span><strong>${formatAvg(avgDraws)} 本</strong></article><article><span>中央値 鉱山の鍵</span><strong>${format(percentile(sortedDraws, 50))} 本</strong></article><article><span>平均 黄金の鍵 <button type="button" data-golden-help aria-expanded="false" aria-label="黄金の鍵について">ⓘ</button><span class="relic-key-tooltip" role="tooltip" hidden>黄金の鍵とは、Lv.11状態の遺物が当選するたびに貰えるリソースです。ブロッブ人形ガチャに使用できます。</span></span><strong>${formatAvg(avgGold)} 本</strong></article><article><span>中央値 黄金の鍵</span><strong>${format(percentile(sortedGold, 50))} 本</strong></article>`;
    percentiles.replaceChildren(...Array.from({ length: 11 }, (_, i) => {
      const p = i * 10, row = document.createElement('tr');
      row.innerHTML = `<th scope="row">${p}%</th><td>${format(percentile(sortedDraws, p))}</td><td>${format(percentile(sortedGold, p))}</td>`;
      return row;
    }));
    results.hidden = false; progress.textContent = completedText; running = false; countButton.disabled = false; runButton.textContent = 'シミュレート実行'; targetGrid.classList.remove('is-running'); validate();
  }
  runButton.addEventListener('click', () => {
    if (running) { cancelRequested = true; runButton.disabled = true; runButton.textContent = '終了中…'; return; }
    runSimulation();
  });
}
