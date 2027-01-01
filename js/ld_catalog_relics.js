import { escapeHtml } from './ld_catalog_core.js';

const STORAGE_KEY = 'ldCatalog.relicSettings.v1';
const APPLY_LEVELS_KEY = 'ldCatalog.relicApplyLevels.v1';

export function createRelicPages({ store, data, listView, listBody, settingsView, grid, modeButtons, multiButton, selectedBulkButton, allBulkButton, reselectButton, undoButton, status, dialog, dialogTitle, effectText, actionList, dialogClose, confirmButton, applyLevelsButton, effectHeading }) {
  const costByLevel = new Map(data.upgradeCosts.map((entry) => [entry.level, entry]));
  const states = new Map(data.relics.map((relic) => [Number(relic.id), { level: 1, progress: 0 }]));
  const undoStack = [];
  let mode = 'level';
  let multiSelect = false;
  let selectedIds = new Set();
  let lastSelection = [];
  let pendingIds = [];
  let pendingBulk = false;
  let pendingTarget = 'selected';
  let draftLevel = 1;
  let draftProgress = '';
  let progressWasClamped = false;
  let applyLevels = false;
  try { applyLevels = localStorage.getItem(APPLY_LEVELS_KEY) === 'true'; } catch { /* */ }

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    for (const relic of data.relics) {
      const candidate = saved.items?.[relic.id];
      if (!candidate) continue;
      let level = Math.min(11, Math.max(1, Math.trunc(Number(candidate.level) || 1)));
      let progress = Math.max(0, Math.trunc(Number(candidate.progress) || 0));
      while (level < 11 && progress >= needed(level)) { progress -= needed(level); level += 1; }
      states.set(Number(relic.id), { level, progress: level === 11 ? 0 : progress });
    }
  } catch { /* Defaults remain available if storage is unavailable. */ }

  function needed(level) { return costByLevel.get(level)?.sameRelic || 0; }
  function cleanNumber(value) { return String(Number(Number(value).toFixed(4))); }
  function parameterAt(relic, level) { return Number(relic.baseParameter) + ((level - 1) * Number(relic.upgradeParameter)); }
  function effectString(relic, level) { return `${relic.descriptionBefore}${cleanNumber(parameterAt(relic, level))}${relic.descriptionAfter}`; }
  function levelDescription(relic, state) { return state.level === 11 ? 'Lv.11 Max' : `Lv.${state.level} ${state.progress}/${needed(state.level)}`; }
  function findRelic(id) { return data.relics.find((item) => Number(item.id) === Number(id)); }
  function announce(message) { status.textContent = message; }
  function escape(value) { return escapeHtml(String(value ?? '')); }

  function effectMarkup(relic, level, split) {
    const prefix = relic.descriptionBefore || '';
    const n = cleanNumber(parameterAt(relic, level));
    const suffix = relic.suffix || '';
    let after = relic.descriptionAfter || '';
    if (suffix && after.startsWith(suffix)) after = after.slice(suffix.length);
    const amount = `<strong class="relic-effect-number">${escape(n)}${escape(suffix)}</strong>`;
    if (Number(relic.id) === 10015) return `${escape(prefix)}${amount}${escape(after).replace('幸運石', '<br>幸運石')}`;
    if (Number(relic.id) === 10025) return `${escape(prefix)}<br>${amount}${escape(after)}`;
    if ([10029, 10031].includes(Number(relic.id))) return `${escape(prefix)}${amount}${escape(after).replace('ルーレット召喚した', '<br>ルーレット召喚した').replace('ルーレット召喚に使った', '<br>ルーレット召喚に使った')}`;
    return `${escape(prefix)}${amount}${escape(after)}`;
  }

  const persist = () => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ items: Object.fromEntries(states) })); } catch { /* In-memory editing still works. */ } };
  const snapshot = () => JSON.stringify(Object.fromEntries(states));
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
      const id = Number(relic.id), state = states.get(id);
      const tile = document.createElement('article'); tile.className = 'relic-settings-tile';
      tile.classList.toggle('is-selected', selectedIds.has(id));
      const button = document.createElement('button'); button.type = 'button'; button.className = 'relic-icon-button'; button.dataset.relicId = String(id);
      button.setAttribute('aria-pressed', String(selectedIds.has(id)));
      button.setAttribute('aria-label', `${relic.name}、${levelDescription(relic, state)}、${multiSelect ? (selectedIds.has(id) ? '選択解除' : '選択') : '編集'}`);
      button.title = `${relic.name}\n${levelDescription(relic, state)}\n${effectString(relic, state.level)}`;
      button.innerHTML = `<img class="relic-settings-icon" src="relic-icons/${escape(relic.icon)}" alt="" loading="lazy">${selectedIds.has(id) ? '<span class="relic-selection-check" aria-hidden="true">✓</span>' : ''}`;
      const label = document.createElement('span'); label.className = 'relic-level-progress';
      if (state.level === 11) { tile.classList.add('is-max'); label.innerHTML = '<strong>Lv.11 Max</strong>'; }
      else label.innerHTML = `<strong>Lv.${state.level}</strong> <span>${state.progress}/${needed(state.level)}</span>`;
      tile.append(button, label); return tile;
    }));
  };

  function renderList() {
    applyLevelsButton.setAttribute('aria-pressed', String(applyLevels));
    applyLevelsButton.textContent = applyLevels ? 'ユーザー設定のレベル適用中（タップで解除）' : 'ユーザー設定の遺物レベルを適用する';
    effectHeading.textContent = applyLevels ? 'ユーザー設定のレベルに基づく効果' : '基準効果（Lv.1）';
    listBody.replaceChildren(...data.relics.map((relic) => {
      const state = states.get(Number(relic.id));
      const level = applyLevels ? state.level : 1;
      const row = document.createElement('tr');
      row.innerHTML = `<td class="relic-list-icon-cell"><img class="relic-list-icon" src="relic-icons/${escape(relic.icon)}" alt=""></td><th scope="row">${escape(relic.name)}</th><td class="relic-effect-cell">${effectMarkup(relic, level, true)}</td><td>${escape(cleanNumber(relic.upgradeParameter) + (relic.suffix || ''))}</td><td>${escape(relic.precautions || '－')}</td>`;
      return row;
    }));
  }

  function commit(mutate) {
    const before = snapshot(); mutate();
    if (snapshot() !== before) { undoStack.push(before); if (undoStack.length > 30) undoStack.shift(); persist(); }
    renderSettings(); renderList();
  }
  function setLevel(id, level) { const bounded = Math.min(11, Math.max(1, Math.trunc(level))); states.set(id, { level: bounded, progress: 0 }); }
  function setAbsoluteProgress(id, amount) {
    let level = states.get(id).level;
    let progress = Math.max(0, Math.trunc(Number(amount) || 0));
    while (level < 11 && progress >= needed(level)) { progress -= needed(level); level += 1; }
    states.set(id, { level, progress: level === 11 ? 0 : progress });
  }
  function updateEffectPreview(changed = true) {
    effectText.classList.toggle('is-draft-changed', changed);
    if (mode === 'level') {
      const relic = findRelic(pendingIds[0]);
      effectText.innerHTML = `<strong>レベル：${draftLevel}　進行状況：0／${needed(draftLevel)}</strong><br>${escape(effectString(relic, draftLevel))}`;
    } else {
      const relic = findRelic(pendingIds[0]);
      const currentLevel = states.get(pendingIds[0]).level;
      const levelMax = currentLevel < 11 ? needed(currentLevel) : 0;
      const inputMax = Math.min(...pendingIds.map((id) => states.get(id).level < 11 ? needed(states.get(id).level) - 1 : 0));
      const entered = Number(draftProgress) || 0;
      effectText.innerHTML = `<strong>レベル：${currentLevel}　進行状況：${escape(draftProgress || '0')}／${levelMax}</strong><br><span>※入力可能な値の範囲：0～<b class="relic-range-max">${inputMax}</b>まで</span>${progressWasClamped ? '<br><strong class="relic-input-error">入力可能な値を超えていたため、最大値に自動修正されました。</strong>' : ''}`;
      confirmButton.disabled = draftProgress === '';
    }
    effectText.classList.remove('is-flashing');
    if (changed) { void effectText.offsetWidth; effectText.classList.add('is-flashing'); }
  }
  function buildModal() {
    actionList.replaceChildren(); actionList.className = `relic-edit-actions ${mode === 'level' ? 'level-choice-grid' : 'progress-keypad'}`;
    if (mode === 'level') {
      for (let n = 1; n <= 11; n += 1) {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'relic-action-button'; button.textContent = String(n); button.dataset.levelChoice = String(n);
        button.setAttribute('aria-pressed', String(draftLevel === n)); actionList.append(button);
      }
    } else {
      const display = document.createElement('output'); display.className = 'progress-number-display'; display.textContent = draftProgress || '進行状況を入力してください'; display.setAttribute('aria-live', 'polite'); actionList.append(display);
      for (const digit of ['1','2','3','4','5','6','7','8','9','Clear','0','BS']) {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'relic-action-button'; button.textContent = digit; button.dataset.digit = digit; actionList.append(button);
      }
    }
    confirmButton.disabled = mode === 'progress' && draftProgress === '';
  }
  function openEditor(ids, bulk, target = 'selected') {
    pendingIds = ids; pendingBulk = bulk; pendingTarget = target;
    const relic = findRelic(ids[0]); const state = states.get(ids[0]);
    draftLevel = state.level;
    draftProgress = mode === 'progress' ? '' : String(state.progress);
    progressWasClamped = false;
    dialogTitle.textContent = bulk ? `遺物${mode === 'level' ? 'レベル' : '進行状況'}を一括編集（${ids.length}件）` : relic.name;
    updateEffectPreview(false); buildModal();
    if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
  }
  function closeDialog() { if (dialog.open && typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open'); }
  function confirmEdit() {
    if (mode === 'progress') {
      const max = Math.min(...pendingIds.map((id) => states.get(id).level < 11 ? needed(states.get(id).level) - 1 : 0));
      if ((Number(draftProgress) || 0) > max) return;
    }
    commit(() => { for (const id of pendingIds) mode === 'level' ? setLevel(id, draftLevel) : setAbsoluteProgress(id, Number(draftProgress) || 0); });
    if (pendingBulk) {
      if (pendingTarget === 'selected') lastSelection = [...selectedIds]; else if (selectedIds.size) lastSelection = [...selectedIds];
      selectedIds.clear(); multiSelect = false; renderSettings(); announce(`${pendingIds.length}件を編集し、選択を解除しました。`);
    }
    closeDialog();
  }

  modeButtons.forEach((button) => button.addEventListener('click', () => { mode = button.dataset.relicMode; renderSettings(); }));
  multiButton.addEventListener('click', () => { if (multiSelect) { if (selectedIds.size) lastSelection = [...selectedIds]; selectedIds.clear(); multiSelect = false; } else { selectedIds.clear(); multiSelect = true; } renderSettings(); });
  grid.addEventListener('click', (event) => { const button = event.target.closest('[data-relic-id]'); if (!button) return; const id = Number(button.dataset.relicId); if (multiSelect) { if (selectedIds.has(id)) selectedIds.delete(id); else selectedIds.add(id); renderSettings(); } else openEditor([id], false); });
  selectedBulkButton.addEventListener('click', () => openEditor([...selectedIds], true, 'selected'));
  allBulkButton.addEventListener('click', () => openEditor(data.relics.map((item) => Number(item.id)), true, 'all'));
  reselectButton.addEventListener('click', () => { if (!lastSelection.length) return; selectedIds = new Set(lastSelection); multiSelect = true; renderSettings(); announce(`${selectedIds.size}件を再選択しました。`); });
  undoButton.addEventListener('click', () => { const previous = undoStack.pop(); if (!previous) return; const restored = JSON.parse(previous); for (const relic of data.relics) states.set(Number(relic.id), restored[relic.id] || { level: 1, progress: 0 }); persist(); renderSettings(); renderList(); announce('直前の遺物編集を元に戻しました。'); });
  actionList.addEventListener('click', (event) => {
    const levelButton = event.target.closest('[data-level-choice]');
    if (levelButton) { draftLevel = Number(levelButton.dataset.levelChoice); actionList.querySelectorAll('[data-level-choice]').forEach((item) => item.setAttribute('aria-pressed', String(item === levelButton))); updateEffectPreview(); return; }
    const digitButton = event.target.closest('[data-digit]'); if (!digitButton) return;
    const digit = digitButton.dataset.digit;
    if (digit === 'Clear') {
      draftProgress = '';
      progressWasClamped = false;
    } else if (digit === 'BS') {
      draftProgress = draftProgress.slice(0, -1);
      progressWasClamped = false;
    } else {
      const next = (draftProgress === '0' ? digit : `${draftProgress}${digit}`).slice(0, 6);
      const max = Math.min(...pendingIds.map((id) => states.get(id).level < 11 ? needed(states.get(id).level) - 1 : 0));
      if (Number(next) > max) {
        draftProgress = String(max);
        progressWasClamped = true;
      } else {
        draftProgress = next;
        progressWasClamped = false;
      }
    }
    actionList.querySelector('.progress-number-display').textContent = draftProgress || '進行状況を入力してください'; updateEffectPreview();
  });
  confirmButton.addEventListener('click', confirmEdit);
  applyLevelsButton.addEventListener('click', () => { applyLevels = !applyLevels; try { localStorage.setItem(APPLY_LEVELS_KEY, String(applyLevels)); } catch { /* */ } renderList(); });
  dialogClose.addEventListener('click', closeDialog);
  dialog.addEventListener('click', (event) => { if (event.target === dialog) closeDialog(); });
  store.subscribe('view', (viewName) => { if (viewName === 'relicSettings') renderSettings(); if (viewName === 'relicList') renderList(); });
  renderList(); renderSettings();
}
