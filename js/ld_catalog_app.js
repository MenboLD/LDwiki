import { createIconRenderer, createStore, createUnitIndex } from './ld_catalog_core.js';
import { createDrawer } from './ld_catalog_drawer.js';
import { createUnitPicker } from './ld_catalog_unit_picker.js';
import { createDetailView } from './ld_catalog_detail.js';
import { createUnitTable } from './ld_catalog_table.js';
import { createCounterpartIndex } from './ld_catalog_relationships.js';
import { createUserSettings } from './ld_catalog_user_settings.js';
import { createRelicPages } from './ld_catalog_relics.js';
import { createRelicSimulator } from './ld_catalog_relic_simulator.js';
import { createResourcePage } from './ld_catalog_resources.js';
import { createCostPage } from './ld_catalog_costs.js';
import { initializeAccessCounter } from './ld_catalog_access_counter.js';

const data = window.LD_UNIT_CATALOG;
if (!data?.units?.length) throw new Error('ユニット図鑑データを読み込めませんでした。');
const relicData = window.LD_RELIC_DATA;
if (!relicData?.relics?.length) throw new Error('遺物データを読み込めませんでした。');
const resourceData = window.LD_RESOURCE_DATA;
if (!resourceData?.resources?.length || !resourceData?.modes?.length) throw new Error('リソース情報を読み込めませんでした。');
initializeAccessCounter(window.LD_ACCESS_CONFIG || {});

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
  relicListView: document.getElementById('relic-list-view'),
  relicListBody: document.getElementById('relic-list-body'),
  resourceView: document.getElementById('resource-info-view'),
  resourceCompareView: document.getElementById('resource-compare-view'),
  costView: document.getElementById('cost-info-view'),
  costModeButtons: [...document.querySelectorAll('[data-cost-mode]')],
  costRankButtons: document.getElementById('cost-rank-buttons'),
  costListPanel: document.getElementById('cost-list-panel'),
  costCalcPanel: document.getElementById('cost-calc-panel'),
  costListContent: document.getElementById('cost-list-content'),
  costCurrentLevel: document.getElementById('cost-current-level'),
  costTargetLevel: document.getElementById('cost-target-level'),
  costCalcNote: document.getElementById('cost-calc-note'),
  costSelected: document.getElementById('cost-selected-cost'),
  costAccumulated: document.getElementById('cost-accumulated'),
  costAdd: document.getElementById('cost-add'),
  costReset: document.getElementById('cost-reset'),
  costUndo: document.getElementById('cost-undo'),
  menuPlaceholderView: document.getElementById('menu-placeholder-view'),
  menuPlaceholderTitle: document.getElementById('menu-placeholder-title'),
  resourceDaysOpen: document.getElementById('resource-days-open'),
  resourceInvitationSettingsOpen: document.getElementById('resource-invitation-settings-open'),
  resourceInvitationDialog: document.getElementById('resource-invitation-dialog'),
  resourceInvitationClose: document.getElementById('resource-invitation-close'),
  resourceInvitationBudgetChoices: document.getElementById('resource-invitation-budget-choices'),
  resourceInvitationEvaluationChoices: document.getElementById('resource-invitation-evaluation-choices'),
  resourceInvitationRatesOpen: document.getElementById('resource-invitation-rates-open'),
  resourceInvitationRatesDialog: document.getElementById('resource-invitation-rates-dialog'),
  resourceInvitationRatesClose: document.getElementById('resource-invitation-rates-close'),
  resourceInvitationExpectedRates: document.getElementById('resource-invitation-expected-rates'),
  resourceInvitationRateRows: document.getElementById('resource-invitation-rate-rows'),
  resourceTripleToggle: document.getElementById('resource-triple-toggle'),
  resourceBoxToggle: document.getElementById('resource-box-toggle'),
  resourceRouletteToggle: document.getElementById('resource-roulette-toggle'),
  resourceHunterToggle: document.getElementById('resource-hunter-toggle'),
  resourceModeButtons: [...document.querySelectorAll('[data-mode-id]')],
  resourceTableHead: document.getElementById('resource-table-head'),
  resourceTableBody: document.getElementById('resource-table-body'),
  resourceTableStatus: document.getElementById('resource-table-status'),
  resourceColumnsOpen: document.getElementById('resource-columns-open'),
  resourceColumnsDialog: document.getElementById('resource-columns-dialog'),
  resourceColumnsClose: document.getElementById('resource-columns-close'),
  resourceColumnsList: document.getElementById('resource-columns-list'),
  resourceColumnsReset: document.getElementById('resource-columns-reset'),
  resourceDaysDialog: document.getElementById('resource-days-dialog'),
  resourceDaysClose: document.getElementById('resource-days-close'),
  resourceDaysDisplay: document.getElementById('resource-days-display'),
  resourceDaysKeypad: document.getElementById('resource-days-keypad'),
  resourceDaysConfirm: document.getElementById('resource-days-confirm'),
  resourceSummaryList: document.getElementById('resource-total-list'),
  resourceSummaryNote: document.getElementById('resource-summary-note'),
  resourceBoxOpenApply: document.getElementById('resource-open-box-apply'),
  resourceInvitationApply: document.getElementById('resource-invitation-apply'),
  resourceCaseAApply: document.getElementById('resource-case-a-apply'),
  resourceCaseAAdd: document.getElementById('resource-case-a-add'),
  resourceCaseBApply: document.getElementById('resource-case-b-apply'),
  resourceCaseBAdd: document.getElementById('resource-case-b-add'),
  resourceCaseAEdit: document.getElementById('resource-case-a-edit'),
  resourceCaseBEdit: document.getElementById('resource-case-b-edit'),
  resourceCaseConfirmDialog: document.getElementById('resource-case-confirm-dialog'),
  resourceCaseConfirmTitle: document.getElementById('resource-case-confirm-title'),
  resourceCaseConfirmNote: document.getElementById('resource-case-confirm-note'),
  resourceCaseConfirmContent: document.getElementById('resource-case-confirm-content'),
  resourceCaseConfirmClose: document.getElementById('resource-case-confirm-close'),
  resourceCaseConfirmCancel: document.getElementById('resource-case-confirm-cancel'),
  resourceCaseConfirmAccept: document.getElementById('resource-case-confirm-accept'),
  resourceCaseEditorDialog: document.getElementById('resource-case-editor-dialog'),
  resourceCaseEditorTitle: document.getElementById('resource-case-editor-title'),
  resourceCaseEditorClose: document.getElementById('resource-case-editor-close'),
  resourceCaseEditorList: document.getElementById('resource-case-editor-list'),
  resourceCompareOpen: document.getElementById('resource-compare-open'),
  resourceCompareBack: document.getElementById('resource-compare-back'),
  resourceCompareStatus: document.getElementById('resource-case-status'),
  resourceCompareBody: document.getElementById('resource-compare-body'),
  relicApplyLevels: document.getElementById('relic-apply-toggle'),
  relicEffectHeading: document.getElementById('relic-effect-heading'),
  unitListShortcut: document.getElementById('unit-list-shortcut'),
  relicSettingsView: document.getElementById('relic-settings-view'),
  relicSimulationOpen: document.getElementById('relic-simulation-open'),
  relicSimulatorView: document.getElementById('relic-simulator-view'),
  relicSimBack: document.getElementById('relic-sim-back'),
  relicSimTargets: document.getElementById('relic-sim-target-grid'),
  relicSimCount: document.getElementById('relic-sim-count'),
  relicSimRun: document.getElementById('relic-sim-run'),
  relicSimMulti: document.getElementById('relic-sim-multi'),
  relicSimReselect: document.getElementById('relic-sim-reselect'),
  relicSimUndo: document.getElementById('relic-sim-undo'),
  relicSimSelectedBulk: document.getElementById('relic-sim-selected-bulk'),
  relicSimAllBulk: document.getElementById('relic-sim-all-bulk'),
  relicSimValidation: document.getElementById('relic-sim-validation'),
  relicSimProgress: document.getElementById('relic-sim-progress'),
  relicSimResults: document.getElementById('relic-sim-results'),
  relicSimSummary: document.getElementById('relic-sim-summary'),
  relicSimPercentiles: document.getElementById('relic-sim-percentiles'),
  relicTargetDialog: document.getElementById('relic-target-dialog'),
  relicTargetTitle: document.getElementById('relic-target-title'),
  relicTargetPreview: document.getElementById('relic-target-preview'),
  relicTargetChoices: document.getElementById('relic-target-choices'),
  relicTargetConfirm: document.getElementById('relic-target-confirm'),
  relicTargetClose: document.getElementById('relic-target-close'),
  relicSettingsGrid: document.getElementById('relic-settings-grid'),
  relicModeButtons: [...document.querySelectorAll('[data-relic-mode]')],
  relicMultiSelect: document.getElementById('relic-multi-select'),
  relicSelectedBulk: document.getElementById('relic-selected-bulk'),
  relicAllBulk: document.getElementById('relic-all-bulk'),
  relicReselect: document.getElementById('relic-reselect'),
  relicUndo: document.getElementById('relic-undo'),
  relicSettingsStatus: document.getElementById('relic-settings-status'),
  relicEditDialog: document.getElementById('relic-edit-dialog'),
  relicEditTitle: document.getElementById('relic-edit-title'),
  relicEditEffect: document.getElementById('relic-edit-effect'),
  relicEditActions: document.getElementById('relic-edit-actions'),
  relicEditClose: document.getElementById('relic-edit-close'),
  relicEditConfirm: document.getElementById('relic-edit-confirm'),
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

createRelicPages({
  store,
  data: relicData,
  listView: elements.relicListView,
  listBody: elements.relicListBody,
  applyLevelsButton: elements.relicApplyLevels,
  effectHeading: elements.relicEffectHeading,
  settingsView: elements.relicSettingsView,
  grid: elements.relicSettingsGrid,
  modeButtons: elements.relicModeButtons,
  multiButton: elements.relicMultiSelect,
  selectedBulkButton: elements.relicSelectedBulk,
  allBulkButton: elements.relicAllBulk,
  reselectButton: elements.relicReselect,
  undoButton: elements.relicUndo,
  status: elements.relicSettingsStatus,
  dialog: elements.relicEditDialog,
  dialogTitle: elements.relicEditTitle,
  effectText: elements.relicEditEffect,
  actionList: elements.relicEditActions,
  dialogClose: elements.relicEditClose,
  confirmButton: elements.relicEditConfirm,
});

createRelicSimulator({
  data: relicData,
  openButton: elements.relicSimulationOpen,
  settingsView: elements.relicSettingsView,
  simulatorView: elements.relicSimulatorView,
  backButton: elements.relicSimBack,
  targetGrid: elements.relicSimTargets,
  countInput: elements.relicSimCount,
  runButton: elements.relicSimRun,
  multiButton: elements.relicSimMulti,
  reselectButton: elements.relicSimReselect,
  undoButton: elements.relicSimUndo,
  selectedBulkButton: elements.relicSimSelectedBulk,
  allBulkButton: elements.relicSimAllBulk,
  validation: elements.relicSimValidation,
  progress: elements.relicSimProgress,
  results: elements.relicSimResults,
  summary: elements.relicSimSummary,
  percentiles: elements.relicSimPercentiles,
  targetDialog: elements.relicTargetDialog,
  targetTitle: elements.relicTargetTitle,
  targetPreview: elements.relicTargetPreview,
  targetChoices: elements.relicTargetChoices,
  targetConfirm: elements.relicTargetConfirm,
  targetClose: elements.relicTargetClose,
});

createResourcePage({
  store,
  data: resourceData,
  view: elements.resourceView,
  compareView: elements.resourceCompareView,
  dayButton: elements.resourceDaysOpen,
  tripleButton: elements.resourceTripleToggle,
  boxButton: elements.resourceBoxToggle,
  rouletteButton: elements.resourceRouletteToggle,
  hunterButton: elements.resourceHunterToggle,
  modeButtons: elements.resourceModeButtons,
  tableHead: elements.resourceTableHead,
  tableBody: elements.resourceTableBody,
  tableStatus: elements.resourceTableStatus,
  columnsOpen: elements.resourceColumnsOpen,
  columnsDialog: elements.resourceColumnsDialog,
  columnsClose: elements.resourceColumnsClose,
  columnsList: elements.resourceColumnsList,
  columnsReset: elements.resourceColumnsReset,
  daysDialog: elements.resourceDaysDialog,
  daysOpen: elements.resourceDaysOpen,
  daysClose: elements.resourceDaysClose,
  daysDisplay: elements.resourceDaysDisplay,
  daysKeypad: elements.resourceDaysKeypad,
  daysConfirm: elements.resourceDaysConfirm,
  invitationSettingsOpen: elements.resourceInvitationSettingsOpen,
  invitationDialog: elements.resourceInvitationDialog,
  invitationClose: elements.resourceInvitationClose,
  invitationBudgetChoices: elements.resourceInvitationBudgetChoices,
  invitationEvaluationChoices: elements.resourceInvitationEvaluationChoices,
  invitationRatesOpen: elements.resourceInvitationRatesOpen,
  invitationRatesDialog: elements.resourceInvitationRatesDialog,
  invitationRatesClose: elements.resourceInvitationRatesClose,
  invitationExpectedRates: elements.resourceInvitationExpectedRates,
  invitationRateRows: elements.resourceInvitationRateRows,
  summaryList: elements.resourceSummaryList,
  summaryNote: elements.resourceSummaryNote,
  boxOpenButton: elements.resourceBoxOpenApply,
  invitationUseButton: elements.resourceInvitationApply,
  caseAApply: elements.resourceCaseAApply,
  caseAAdd: elements.resourceCaseAAdd,
  caseBApply: elements.resourceCaseBApply,
  caseBAdd: elements.resourceCaseBAdd,
  caseAEdit: elements.resourceCaseAEdit,
  caseBEdit: elements.resourceCaseBEdit,
  caseConfirmDialog: elements.resourceCaseConfirmDialog,
  caseConfirmTitle: elements.resourceCaseConfirmTitle,
  caseConfirmNote: elements.resourceCaseConfirmNote,
  caseConfirmContent: elements.resourceCaseConfirmContent,
  caseConfirmClose: elements.resourceCaseConfirmClose,
  caseConfirmCancel: elements.resourceCaseConfirmCancel,
  caseConfirmAccept: elements.resourceCaseConfirmAccept,
  caseEditorDialog: elements.resourceCaseEditorDialog,
  caseEditorTitle: elements.resourceCaseEditorTitle,
  caseEditorClose: elements.resourceCaseEditorClose,
  caseEditorList: elements.resourceCaseEditorList,
  compareButton: elements.resourceCompareOpen,
  compareBack: elements.resourceCompareBack,
  compareStatus: elements.resourceCompareStatus,
  compareBody: elements.resourceCompareBody,
});

createCostPage({
  store,
  view: elements.costView,
  modeButtons: elements.costModeButtons,
  rankButtons: elements.costRankButtons,
  listPanel: elements.costListPanel,
  calcPanel: elements.costCalcPanel,
  listContent: elements.costListContent,
  currentLevel: elements.costCurrentLevel,
  targetLevel: elements.costTargetLevel,
  calcNote: elements.costCalcNote,
  selectedCost: elements.costSelected,
  accumulated: elements.costAccumulated,
  addButton: elements.costAdd,
  resetButton: elements.costReset,
  undoButton: elements.costUndo,
});

elements.unitListShortcut.addEventListener('click', () => store.set('view', 'all'));

function renderView(view) {
  const isTableView = view === 'all';
  const isSettingsView = view === 'settings';
  const isRelicListView = view === 'relicList';
  const isRelicSettingsView = view === 'relicSettings';
  const isResourceView = view === 'resourceInfo';
  const isResourceCompareView = view === 'resourceCompare';
  const isCostView = view === 'costInfo';
  const placeholderTitles = {
    resourceShop: 'ショップリソース',
    resourceFree: '無償リソース',
    resourceGuildBattle: 'ギルド・対戦リソース',
  };
  const isMenuPlaceholderView = Object.prototype.hasOwnProperty.call(placeholderTitles, view);
  const isOtherView = isTableView || isSettingsView || isRelicListView || isRelicSettingsView || isResourceView || isResourceCompareView || isCostView || isMenuPlaceholderView;
  elements.shell.dataset.view = view;
  elements.selectorBar.hidden = isOtherView;
  elements.heading.hidden = isOtherView;
  elements.tabNav.hidden = isOtherView;
  elements.detailContent.hidden = isOtherView;
  elements.allView.hidden = !isTableView;
  elements.userSettingsView.hidden = !isSettingsView;
  elements.relicListView.hidden = !isRelicListView;
  elements.relicSettingsView.hidden = !isRelicSettingsView;
  elements.resourceView.hidden = !isResourceView;
  elements.resourceCompareView.hidden = !isResourceCompareView;
  elements.costView.hidden = !isCostView;
  elements.menuPlaceholderView.hidden = !isMenuPlaceholderView;
  if (isMenuPlaceholderView) elements.menuPlaceholderTitle.textContent = placeholderTitles[view];
  elements.relicSimulatorView.hidden = true;
  elements.viewport.dataset.simulating = 'false';
  if (isRelicSettingsView) elements.relicSettingsView.hidden = false;
  elements.viewport.dataset.tab = isTableView ? 'all' : (isSettingsView ? 'userSettings' : isRelicListView ? 'relicList' : isRelicSettingsView ? 'relicSettings' : isResourceView ? 'resourceInfo' : isResourceCompareView ? 'resourceCompare' : isCostView ? 'costInfo' : isMenuPlaceholderView ? 'menuPlaceholder' : store.get('detailTab'));
}

store.subscribe('view', renderView);
renderView(store.get('view'));
