import { escapeHtml } from './ld_catalog_core.js';

const STORAGE_KEY = 'ldCatalog.userSettings.v2';
const LEGACY_STORAGE_KEY = 'ldCatalog.userSettings.v1';
const PAIRS = [
  [3004, 13004], [3007, 13007], [4001, 14001], [4002, 14002], [4006, 14006],
  [5001, 15001], [5002, 15002], [5003, 15003], [5104, 15004], [5005, 15005],
  [5106, 15006], [5007, 15007], [5008, 15008], [5109, 15109], [5010, 15010],
  [5011, 15011], [5012, 15012], [5013, null], [5214, 15014], [5115, 15015],
  [5016, 15016], [5017, 15017], [5018, 15018], [5019, 15019], [5020, 15020],
  [5021, 15021], [5022, 15022], [5023, 15023], [5024, 15024], [5025, 15025],
  [5026, 15026], [5027, 15027], [5028, 15028],
];
const MYTHIC_LEVELS = [6, 12, 15];
const IMMORTAL_LEVELS = [6, 12, 15, 16, 19, 22, 23, 24, 25];
const ALTAR_LEVELS = [9, 10, 11];

export function createUserSettings({ store, unitIndex, renderUnitImage, view, grid, modeButtons, multiButton, selectedBulkButton, allBulkButton, reselectButton, undoButton, status, dialog, dialogTitle, dialogNote, choiceList, dialogClose }) {
  const profile = { levels: {}, altar: {} };
  let mode = 'unit';
  let multiSelect = false;
  let selectedIds = new Set();
  let lastSelection = [];
  let pendingTarget = 'selected';
  const undoStack = [];

  for (const [mythicId] of PAIRS) {
    profile.levels[mythicId] = null;
    profile.altar[mythicId] = null;
  }
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY) || '{}');
    for (const [mythicId, immortalId] of PAIRS) {
      const stored = saved.levels?.[mythicId];
      let state = stored;
      if (typeof stored === 'number') state = stored >= 16 ? { tier: 'immortal', level: stored } : { tier: 'mythic', level: stored };
      if (state === null) profile.levels[mythicId] = null;
      else if (state && (state.tier === 'mythic' ? MYTHIC_LEVELS : state.tier === 'immortal' && immortalId ? IMMORTAL_LEVELS : []).includes(state.level)) {
        profile.levels[mythicId] = { tier: state.tier, level: state.level };
      }
      const altar = saved.altar?.[mythicId];
      if (ALTAR_LEVELS.includes(altar)) profile.altar[mythicId] = altar;
    }
  } catch {
    // Invalid or unavailable local storage starts with an empty profile.
  }

  const persist = () => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(profile)); } catch { /* Keep in-memory settings usable. */ }
  };
  const snapshot = () => JSON.stringify(profile);
  const pushUndo = () => {
    undoStack.push(snapshot());
    if (undoStack.length > 30) undoStack.shift();
  };
  const getUnit = (id) => unitIndex.get(Number(id));
  const currentImageId = (mythicId) => {
    const level = profile.levels[mythicId];
    const pair = PAIRS.find(([id]) => id === mythicId);
    return level?.tier === 'immortal' && pair?.[1] ? pair[1] : mythicId;
  };
  const levelLabel = (mythicId) => {
    const level = profile.levels[mythicId];
    if (level === null) return '未所有';
    return `${level.tier === 'immortal' ? '不滅' : '神話'} Lv.${level.level}`;
  };
  const altarLabel = (mythicId) => profile.altar[mythicId] === null ? '祭壇 未所有' : `祭壇 Lv.${profile.altar[mythicId]}`;

  const announce = (text) => { status.textContent = text; };
  const render = () => {
    view.dataset.editMode = mode;
    modeButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.editMode === mode)));
    multiButton.setAttribute('aria-pressed', String(multiSelect));
    multiButton.textContent = multiSelect ? `複数選択中（${selectedIds.size}件）` : '複数を選択';
    selectedBulkButton.disabled = selectedIds.size === 0;
    reselectButton.disabled = lastSelection.length === 0;
    undoButton.disabled = undoStack.length === 0;
    const noun = mode === 'altar' ? '祭壇レベル' : 'ユニットレベル';
    selectedBulkButton.textContent = `選択したユニットの${noun}を一括変更`;
    allBulkButton.textContent = `全ユニットの${noun}を一括変更`;

    grid.replaceChildren(...PAIRS.map(([mythicId, immortalId]) => {
      const unit = getUnit(mythicId);
      const shownId = currentImageId(mythicId);
      const shownUnit = getUnit(shownId);
      const tile = document.createElement('article');
      tile.className = 'user-unit-tile';
      tile.classList.toggle('is-selected', selectedIds.has(mythicId));
      const state = profile.levels[mythicId];
      if (state) tile.classList.add(state.tier === 'immortal' ? (state.level >= 16 ? 'is-immortal-rainbow' : 'is-immortal') : 'is-mythic');
      else tile.classList.add('is-unowned');
      const imageButton = document.createElement('button');
      imageButton.type = 'button';
      imageButton.className = 'user-unit-icon-button';
      imageButton.dataset.mythicId = String(mythicId);
      imageButton.setAttribute('aria-pressed', String(selectedIds.has(mythicId)));
      const action = multiSelect ? (selectedIds.has(mythicId) ? '選択を解除' : '選択') : (mode === 'altar' ? '祭壇レベルを進める' : 'ユニットレベルを進める');
      imageButton.setAttribute('aria-label', `${unit?.name || mythicId}：${action}`);
      imageButton.title = `${shownUnit?.name || unit?.name || mythicId} / ${action}`;
      imageButton.innerHTML = `${renderUnitImage(shownId, shownUnit?.name || unit?.name || String(shownId), 'user-unit-icon')}${selectedIds.has(mythicId) ? '<span class="user-unit-check" aria-hidden="true">✓</span>' : ''}`;
      const level = document.createElement('span');
      level.className = 'user-unit-level';
      if (state) level.innerHTML = `<span>${state.tier === 'immortal' ? '不滅' : '神話'} Lv.</span><strong>${state.level}</strong>`;
      else level.textContent = levelLabel(mythicId);
      const altar = document.createElement('span');
      altar.className = 'user-altar-level';
      if (profile.altar[mythicId] === null) altar.textContent = '祭壇 未所有';
      else altar.innerHTML = `祭壇 Lv.<strong>${profile.altar[mythicId]}</strong>`;
      tile.append(imageButton, level, altar);
      if (!immortalId) tile.dataset.noImmortal = 'true';
      return tile;
    }));
  };

  const advanceOne = (mythicId) => {
    pushUndo();
    if (mode === 'altar') {
      const current = profile.altar[mythicId];
      const index = current === null ? -1 : ALTAR_LEVELS.indexOf(current);
      profile.altar[mythicId] = ALTAR_LEVELS[(index + 1) % ALTAR_LEVELS.length] ?? null;
      if (current === ALTAR_LEVELS.at(-1)) profile.altar[mythicId] = null;
    } else {
      const pair = PAIRS.find(([id]) => id === mythicId);
      const cycle = [null, ...MYTHIC_LEVELS.map((level) => ({ tier: 'mythic', level })), ...(pair?.[1] ? IMMORTAL_LEVELS.map((level) => ({ tier: 'immortal', level })) : [])];
      const stateKey = (value) => value === null ? 'none' : `${value.tier}:${value.level}`;
      const index = cycle.findIndex((value) => stateKey(value) === stateKey(profile.levels[mythicId]));
      profile.levels[mythicId] = cycle[(index + 1) % cycle.length];
    }
    persist();
    render();
  };

  const closeDialog = () => {
    if (dialog.open && typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  };
  const applyBulk = (value) => {
    const targetIds = pendingTarget === 'all' ? PAIRS.map(([id]) => id) : [...selectedIds];
    if (!targetIds.length) return closeDialog();
    const immortalTarget = mode === 'unit' && value?.tier === 'immortal';
    const applicable = targetIds.filter((id) => !immortalTarget || PAIRS.find(([mythicId]) => mythicId === id)?.[1]);
    if (!applicable.length) {
      announce('不滅ユニットに対応していないため、変更できる対象がありません。');
      return closeDialog();
    }
    pushUndo();
    for (const id of applicable) {
      if (mode === 'altar') profile.altar[id] = value;
      else profile.levels[id] = value;
    }
    if (pendingTarget === 'selected') lastSelection = [...selectedIds];
    else if (selectedIds.size) lastSelection = [...selectedIds];
    selectedIds.clear();
    multiSelect = false;
    persist();
    closeDialog();
    render();
    const skipped = targetIds.length - applicable.length;
    announce(`${applicable.length}体を変更し、選択を解除しました。${skipped ? ` 不滅に対応しない${skipped}体は変更していません。` : ''}`);
  };

  const openBulkDialog = (target) => {
    pendingTarget = target;
    const targetIds = target === 'all' ? PAIRS.map(([id]) => id) : [...selectedIds];
    const possibleImmortal = mode === 'unit' && targetIds.some((id) => PAIRS.find(([mythicId]) => mythicId === id)?.[1]);
    const options = mode === 'altar'
      ? [{ label: '未所有', value: null }, ...ALTAR_LEVELS.map((level) => ({ label: `Lv.${level}`, value: level }))]
      : [{ label: '未所有', value: null }, ...MYTHIC_LEVELS.map((level) => ({ label: `神話 Lv.${level}`, value: { tier: 'mythic', level } })), ...(possibleImmortal ? IMMORTAL_LEVELS.map((level) => ({ label: `不滅 Lv.${level}`, value: { tier: 'immortal', level } })) : [])];
    dialogTitle.textContent = `${target === 'all' ? '全ユニット' : `選択した${targetIds.length}体`}の${mode === 'altar' ? '祭壇レベル' : 'ユニットレベル'}`;
    dialogNote.hidden = mode !== 'unit' || !targetIds.some((id) => !PAIRS.find(([mythicId]) => mythicId === id)?.[1]);
    dialogNote.textContent = 'ワットは不滅ユニットがないため、不滅レベルの一括変更では変更されません。';
    choiceList.replaceChildren(...options.map(({ label, value }) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'level-choice-button';
      button.textContent = label;
      button.dataset.value = JSON.stringify(value);
      return button;
    }));
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  };

  modeButtons.forEach((button) => button.addEventListener('click', () => {
    mode = button.dataset.editMode;
    render();
  }));
  multiButton.addEventListener('click', () => {
    if (multiSelect) {
      if (selectedIds.size) lastSelection = [...selectedIds];
      selectedIds.clear();
      multiSelect = false;
    } else {
      selectedIds.clear();
      multiSelect = true;
    }
    render();
  });
  grid.addEventListener('click', (event) => {
    const button = event.target.closest('[data-mythic-id]');
    if (!button) return;
    const id = Number(button.dataset.mythicId);
    if (multiSelect) {
      if (selectedIds.has(id)) selectedIds.delete(id);
      else selectedIds.add(id);
      render();
    } else {
      advanceOne(id);
    }
  });
  selectedBulkButton.addEventListener('click', () => openBulkDialog('selected'));
  allBulkButton.addEventListener('click', () => openBulkDialog('all'));
  reselectButton.addEventListener('click', () => {
    if (!lastSelection.length) return;
    selectedIds = new Set(lastSelection);
    multiSelect = true;
    render();
    announce(`${selectedIds.size}体を再選択しました。`);
  });
  undoButton.addEventListener('click', () => {
    const previous = undoStack.pop();
    if (!previous) return;
    const restored = JSON.parse(previous);
    profile.levels = restored.levels;
    profile.altar = restored.altar;
    persist();
    render();
    announce('直前のレベル変更を元に戻しました。');
  });
  choiceList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-value]');
    if (!button) return;
    applyBulk(JSON.parse(button.dataset.value));
  });
  dialogClose.addEventListener('click', closeDialog);
  dialog.addEventListener('click', (event) => { if (event.target === dialog) closeDialog(); });
  store.subscribe('view', (currentView) => { if (currentView === 'settings') render(); });
  render();
}
