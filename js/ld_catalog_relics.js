import { escapeHtml } from './ld_catalog_core.js';

const STORAGE_KEY = 'ldCatalog.relicSettings.v1';

export function createRelicPages({ store, data, listView, listBody, settingsView, grid, modeButtons, multiButton, selectedBulkButton, allBulkButton, reselectButton, undoButton, status, dialog, dialogTitle, effectText, actionList, dialogClose }) {
  const costByLevel = new Map(data.upgradeCosts.map((entry) => [entry.level, entry]));
  const states = new Map(data.relics.map((relic) => [Number(relic.id), { level: 1, progress: 0 }]));
  const undoStack = [];
  let mode = 'level';
  let multiSelect = false;
  let selectedIds = new Set();
  let lastSelection = [];
  let pendingIds = [];
  let pendingBulk = false;

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    for (const relic of data.relics) {
      const candidate = saved.items?.[relic.id];
      if (!candidate) continue;
      let level = Math.min(11, Math.max(1, Math.trunc(Number(candidate.level) || 1)));
      let progress = Math.max(0, Math.trunc(Number(candidate.progress) || 0));
      while (level < 11) {
        const need = costByLevel.get(level)?.sameRelic || 0;
        if (!need || progress < need) break;
        progress -= need;
        level += 1;
      }
      states.set(Number(relic.id), { level, progress: level === 11 ? 0 : progress });
    }
  } catch {
    // Start with level 1 / 0 progress if stored settings cannot be read.
  }

  const persist = () => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ items: Object.fromEntries(states) })); } catch { /* Keep edits available in memory. */ }
  };
  const snapshot = () => JSON.stringify(Object.fromEntries(states));
  const commit = (mutate) => {
    const before = snapshot();
    mutate();
    if (snapshot() !== before) {
      undoStack.push(before);
      if (undoStack.length > 30) undoStack.shift();
      persist();
    }
    renderSettings();
  };
  const needed = (level) => costByLevel.get(level)?.sameRelic || 0;
  const cleanNumber = (value) => {
    const rounded = Number(Number(value).toFixed(4));
    return String(rounded);
  };
  const effectAtLevel = (relic, level) => {
    const parameter = Number(relic.baseParameter) + ((level - 1) * Number(relic.upgradeParameter));
    return `${relic.descriptionBefore}${cleanNumber(parameter)}${relic.descriptionAfter}`;
  };
  const levelDescription = (relic, state) => state.level === 11
    ? 'Lv.11 Max'
    : `Lv.${state.level} ${state.progress}/${needed(state.level)}`;
  const findRelic = (id) => data.relics.find((item) => Number(item.id) === Number(id));
  const announce = (message) => { status.textContent = message; };

  const renderList = () => {
    listBody.replaceChildren(...data.relics.map((relic) => {
      const row = document.createElement('tr');
      const effect = `${relic.descriptionBefore}${cleanNumber(relic.baseParameter)}${relic.descriptionAfter}`;
      const increase = `${cleanNumber(relic.upgradeParameter)}${relic.suffix || ''}`;
      row.innerHTML = `<td class="relic-list-icon-cell"><img class="relic-list-icon" src="relic-icons/${escapeHtml(relic.icon)}" alt=""></td><th scope="row">${escapeHtml(relic.name)}</th><td>${escapeHtml(effect)}</td><td>${escapeHtml(increase)}</td><td>${escapeHtml(relic.precautions || '－')}</td>`;
      return row;
    }));
  };

  const renderSettings = () => {
    modeButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.relicMode === mode)));
    multiButton.setAttribute('aria-pressed', String(multiSelect));
    multiButton.textContent = multiSelect ? `複数選択中（${selectedIds.size}件）` : '複数を選択';
    selectedBulkButton.disabled = selectedIds.size === 0;
    reselectButton.disabled = lastSelection.length === 0;
    undoButton.disabled = undoStack.length === 0;
    const targetName = mode === 'level' ? 'レベル' : '進行状況';
    selectedBulkButton.textContent = `選択した遺物の${targetName}を一括編集`;
    allBulkButton.textContent = `全遺物の${targetName}を一括編集`;

    grid.replaceChildren(...data.relics.map((relic) => {
      const id = Number(relic.id);
      const state = states.get(id);
      const tile = document.createElement('article');
      tile.className = 'relic-settings-tile';
      tile.classList.toggle('is-selected', selectedIds.has(id));
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'relic-icon-button';
      button.dataset.relicId = String(id);
      button.setAttribute('aria-pressed', String(selectedIds.has(id)));
      button.setAttribute('aria-label', `${relic.name}、${levelDescription(relic, state)}、${multiSelect ? (selectedIds.has(id) ? '選択解除' : '選択') : '編集'}`);
      button.title = `${relic.name}\n${levelDescription(relic, state)}\n${effectAtLevel(relic, state.level)}`;
      button.innerHTML = `<img class="relic-settings-icon" src="relic-icons/${escapeHtml(relic.icon)}" alt="" loading="lazy">${selectedIds.has(id) ? '<span class="relic-selection-check" aria-hidden="true">✓</span>' : ''}`;
      const label = document.createElement('span');
      label.className = 'relic-level-progress';
      if (state.level === 11) label.innerHTML = '<strong>Lv.11 Max</strong>';
      else label.innerHTML = `<strong>Lv.${state.level}</strong> <span>${state.progress}/${needed(state.level)}</span>`;
      tile.append(button, label);
      return tile;
    }));
  };

  const addProgress = (id, amount) => {
    const state = states.get(id);
    if (state.level === 11) return;
    let progress = Math.max(0, state.progress + amount);
    let level = state.level;
    while (level < 11 && progress >= needed(level)) {
      progress -= needed(level);
      level += 1;
    }
    states.set(id, { level, progress: level === 11 ? 0 : progress });
  };
  const setProgressMax = (id) => {
    const state = states.get(id);
    if (state.level < 11) addProgress(id, needed(state.level) - state.progress);
  };
  const setLevel = (id, targetLevel) => {
    const level = Math.min(11, Math.max(1, targetLevel));
    states.set(id, { level, progress: 0 });
  };

  const closeDialog = () => {
    if (dialog.open && typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  };
  const buildActions = () => {
    let actions;
    if (mode === 'level' && pendingBulk) {
      actions = Array.from({ length: 11 }, (_, index) => ({ label: index === 10 ? 'Lv.11 Max' : `Lv.${index + 1}`, operation: 'set-level', value: index + 1 }));
    } else if (mode === 'level') {
      actions = [{ label: '−5', operation: 'delta-level', value: -5 }, { label: '−1', operation: 'delta-level', value: -1 }, { label: '+1', operation: 'delta-level', value: 1 }, { label: '+5', operation: 'delta-level', value: 5 }];
    } else {
      actions = [{ label: 'Min', operation: 'min' }, { label: '−5', operation: 'delta-progress', value: -5 }, { label: '−1', operation: 'delta-progress', value: -1 }, { label: '+1', operation: 'delta-progress', value: 1 }, { label: '+5', operation: 'delta-progress', value: 5 }, { label: 'Max', operation: 'max' }];
    }
    actionList.replaceChildren(...actions.map((action) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'relic-action-button';
      button.textContent = action.label;
      button.dataset.operation = action.operation;
      if (action.value !== undefined) button.dataset.value = String(action.value);
      return button;
    }));
  };
  const openEditor = (ids, bulk) => {
    pendingIds = ids;
    pendingBulk = bulk;
    if (bulk) {
      dialogTitle.textContent = `遺物${mode === 'level' ? 'レベル' : '進行状況'}を一括編集（${ids.length}件）`;
      effectText.textContent = '各遺物の現在レベルに応じて反映します。レベルを指定した場合、進行状況は0になります。';
    } else {
      const relic = findRelic(ids[0]);
      const state = states.get(ids[0]);
      dialogTitle.textContent = relic.name;
      effectText.innerHTML = `<strong>${levelDescription(relic, state)}の効果</strong><br>${escapeHtml(effectAtLevel(relic, state.level))}`;
    }
    buildActions();
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  };
  const applyAction = (operation, value) => {
    commit(() => {
      for (const id of pendingIds) {
        if (operation === 'set-level') setLevel(id, value);
        else if (operation === 'delta-level') setLevel(id, states.get(id).level + value);
        else if (operation === 'min') states.set(id, { ...states.get(id), progress: 0 });
        else if (operation === 'delta-progress') addProgress(id, value);
        else if (operation === 'max') setProgressMax(id);
      }
    });
    if (pendingBulk) {
      if (pendingTarget === 'selected') lastSelection = [...selectedIds];
      else if (selectedIds.size) lastSelection = [...selectedIds];
      selectedIds.clear();
      multiSelect = false;
      renderSettings();
      announce(`${pendingIds.length}件を編集し、選択を解除しました。`);
    }
    closeDialog();
  };

  let pendingTarget = 'selected';
  const openBulkEditor = (target) => {
    pendingTarget = target;
    const ids = target === 'all' ? data.relics.map((relic) => Number(relic.id)) : [...selectedIds];
    openEditor(ids, true);
  };

  modeButtons.forEach((button) => button.addEventListener('click', () => { mode = button.dataset.relicMode; renderSettings(); }));
  multiButton.addEventListener('click', () => {
    if (multiSelect) {
      if (selectedIds.size) lastSelection = [...selectedIds];
      selectedIds.clear();
      multiSelect = false;
    } else {
      selectedIds.clear();
      multiSelect = true;
    }
    renderSettings();
  });
  grid.addEventListener('click', (event) => {
    const button = event.target.closest('[data-relic-id]');
    if (!button) return;
    const id = Number(button.dataset.relicId);
    if (multiSelect) {
      if (selectedIds.has(id)) selectedIds.delete(id);
      else selectedIds.add(id);
      renderSettings();
    } else openEditor([id], false);
  });
  selectedBulkButton.addEventListener('click', () => openBulkEditor('selected'));
  allBulkButton.addEventListener('click', () => openBulkEditor('all'));
  reselectButton.addEventListener('click', () => {
    if (!lastSelection.length) return;
    selectedIds = new Set(lastSelection);
    multiSelect = true;
    renderSettings();
    announce(`${selectedIds.size}件を再選択しました。`);
  });
  undoButton.addEventListener('click', () => {
    const previous = undoStack.pop();
    if (!previous) return;
    const restored = JSON.parse(previous);
    for (const relic of data.relics) states.set(Number(relic.id), restored[relic.id] || { level: 1, progress: 0 });
    persist();
    renderSettings();
    announce('直前の遺物編集を元に戻しました。');
  });
  actionList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-operation]');
    if (!button) return;
    applyAction(button.dataset.operation, Number(button.dataset.value));
  });
  dialogClose.addEventListener('click', closeDialog);
  dialog.addEventListener('click', (event) => { if (event.target === dialog) closeDialog(); });
  store.subscribe('view', (viewName) => { if (viewName === 'relicSettings') renderSettings(); });
  renderList();
  renderSettings();
}
