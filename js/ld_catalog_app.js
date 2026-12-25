import { createIconRenderer, createStore, createUnitIndex } from './ld_catalog_core.js';
import { createDrawer } from './ld_catalog_drawer.js';
import { createUnitPicker } from './ld_catalog_unit_picker.js';
import { createDetailView } from './ld_catalog_detail.js';
import { createUnitTable } from './ld_catalog_table.js';
import { createCounterpartIndex } from './ld_catalog_relationships.js';
import { createUserSettings } from './ld_catalog_user_settings.js';

const data = window.LD_UNIT_CATALOG;
if (!data?.units?.length) throw new Error('ユニット図鑑データを読み込めませんでした。');

const unitIndex = createUnitIndex(data.units);
const counterpartIndex = createCounterpartIndex(data.units);
const renderUnitImage = createIconRenderer(data.iconIds || []);
const firstUnit = [...data.units].sort((left, right) => Number(left.id) - Number(right.id))[0];
const store = createStore({
  view: 'detail',
  unitId: Number(firstUnit?.id),
  detailTab: 'basic',
});

const elements = {
  shell: document.querySelector('.app-shell'),
  selectorBar: document.querySelector('.selector-bar'),
  heading: document.getElementById('unit-heading'),
  tabNav: document.getElementById('tab-nav'),
  detailContent: document.getElementById('unit-content'),
  allView: document.getElementById('all-view'),
  userSettingsView: document.getElementById('user-settings-view'),
  viewport: document.getElementById('content-viewport'),
  menuTrigger: document.getElementById('menu-open'),
  drawer: document.getElementById('app-drawer'),
  drawerBackdrop: document.getElementById('drawer-backdrop'),
  drawerClose: document.getElementById('drawer-close'),
  viewButtons: [...document.querySelectorAll('[data-view-button]')],
  unitPicker: document.getElementById('unit-picker'),
  pickerGroups: document.getElementById('unit-picker-groups'),
  pickerOpen: document.getElementById('unit-picker-open'),
  pickerClose: document.getElementById('picker-close'),
  currentUnitName: document.getElementById('current-unit-name'),
  rarityChecks: document.getElementById('rarity-checks'),
  tableStatus: document.getElementById('table-status'),
  tableHead: document.getElementById('all-table-head'),
  tableBody: document.getElementById('all-table-body'),
  columnSettings: document.getElementById('column-settings'),
  columnSettingsOpen: document.getElementById('column-settings-open'),
  columnSettingsClose: document.getElementById('column-settings-close'),
  columnSettingsList: document.getElementById('column-settings-list'),
  unitConfirmation: document.getElementById('unit-confirmation'),
  unitConfirmationMessage: document.getElementById('unit-confirmation-message'),
  unitConfirmationAccept: document.getElementById('unit-confirmation-accept'),
  unitConfirmationCancel: document.getElementById('unit-confirmation-cancel'),
  userUnitGrid: document.getElementById('user-unit-grid'),
  editModeButtons: [...document.querySelectorAll('[data-edit-mode]')],
  multiSelectToggle: document.getElementById('multi-select-toggle'),
  selectionHint: document.getElementById('selection-hint'),
  settingsModeHint: document.getElementById('settings-mode-hint'),
  selectedBulkChange: document.getElementById('selected-bulk-change'),
  allBulkChange: document.getElementById('all-bulk-change'),
  reselectUnits: document.getElementById('reselect-units'),
  undoUserSetting: document.getElementById('undo-user-setting'),
  userSettingsStatus: document.getElementById('user-settings-status'),
  levelChoice: document.getElementById('user-level-choice'),
  levelChoiceTitle: document.getElementById('user-level-choice-title'),
  levelChoiceNote: document.getElementById('user-level-choice-note'),
  levelChoiceList: document.getElementById('user-level-choice-list'),
  levelChoiceClose: document.getElementById('user-level-choice-close'),
};

createDrawer({
  store,
  trigger: elements.menuTrigger,
  drawer: elements.drawer,
  backdrop: elements.drawerBackdrop,
  closeButton: elements.drawerClose,
  viewButtons: elements.viewButtons,
});

createUnitPicker({
  data,
  store,
  renderUnitImage,
  dialog: elements.unitPicker,
  groups: elements.pickerGroups,
  openButton: elements.pickerOpen,
  closeButton: elements.pickerClose,
  currentName: elements.currentUnitName,
});

createDetailView({
  store,
  data,
  unitIndex,
  counterpartIndex,
  renderUnitImage,
  heading: elements.heading,
  nav: elements.tabNav,
  viewport: elements.viewport,
  content: elements.detailContent,
});

createUnitTable({
  data,
  unitIndex,
  renderUnitImage,
  checks: elements.rarityChecks,
  status: elements.tableStatus,
  tableHead: elements.tableHead,
  tableBody: elements.tableBody,
  settingsDialog: elements.columnSettings,
  settingsOpenButton: elements.columnSettingsOpen,
  settingsCloseButton: elements.columnSettingsClose,
  settingsList: elements.columnSettingsList,
  confirmationDialog: elements.unitConfirmation,
  confirmationMessage: elements.unitConfirmationMessage,
  confirmationAcceptButton: elements.unitConfirmationAccept,
  confirmationCancelButton: elements.unitConfirmationCancel,
  store,
});

createUserSettings({
  store,
  unitIndex,
  renderUnitImage,
  view: elements.userSettingsView,
  grid: elements.userUnitGrid,
  modeButtons: elements.editModeButtons,
  multiButton: elements.multiSelectToggle,
  selectionHint: elements.selectionHint,
  modeHint: elements.settingsModeHint,
  selectedBulkButton: elements.selectedBulkChange,
  allBulkButton: elements.allBulkChange,
  reselectButton: elements.reselectUnits,
  undoButton: elements.undoUserSetting,
  status: elements.userSettingsStatus,
  dialog: elements.levelChoice,
  dialogTitle: elements.levelChoiceTitle,
  dialogNote: elements.levelChoiceNote,
  choiceList: elements.levelChoiceList,
  dialogClose: elements.levelChoiceClose,
});

function renderView(view) {
  const isTableView = view === 'all';
  const isSettingsView = view === 'settings';
  elements.shell.dataset.view = view;
  elements.selectorBar.hidden = isTableView || isSettingsView;
  elements.heading.hidden = isTableView || isSettingsView;
  elements.tabNav.hidden = isTableView || isSettingsView;
  elements.detailContent.hidden = isTableView || isSettingsView;
  elements.allView.hidden = !isTableView;
  elements.userSettingsView.hidden = !isSettingsView;
  elements.viewport.dataset.tab = isTableView ? 'all' : (isSettingsView ? 'userSettings' : store.get('detailTab'));
}

store.subscribe('view', renderView);
renderView(store.get('view'));
