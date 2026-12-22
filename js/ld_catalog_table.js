import {
  escapeHtml,
  formatFixed,
  getAttributeType,
  getCooldownText,
} from './ld_catalog_core.js';

const DEFAULT_COLUMNS = [
  ['id', 'ID'], ['name', 'ユニット名'], ['rarity', 'レアリティ'], ['race', '種族'],
  ['attributeType', '属性タイプ'], ['attackType', '射程タイプ'], ['attackDamage', '基礎攻撃力'],
  ['upgradeAttackDamage', '強化値(Lv.1-15)'], ['limitBreakUpgradeAttackDamage', '強化値(Lv.16-25)'],
  ['attackSpeed', '攻撃速度'], ['attackRange', '射程距離'], ['moveSpeed', '移動速度'],
  ['sp', 'SP（マナ）'], ['ct', 'CT'], ['requiredUnits', '必要ユニット'],
].map(([key, label]) => ({ key, label }));

const IMAGE_COLUMN = { key: 'image', label: '画像' };
const DEFAULT_RARITIES = new Set(['神話', '不滅']);
const COLUMN_MIN_WIDTH = {
  image: 42, id: 55, name: 108, rarity: 74, race: 68, attributeType: 78,
  attackType: 78, attackDamage: 92, upgradeAttackDamage: 125,
  limitBreakUpgradeAttackDamage: 138, attackSpeed: 78, attackRange: 78,
  moveSpeed: 78, sp: 72, ct: 88, requiredUnits: 132,
};

export function createUnitTable({
  data,
  unitIndex,
  renderUnitImage,
  checks,
  status,
  tableHead,
  tableBody,
  settingsDialog,
  settingsOpenButton,
  settingsCloseButton,
  settingsList,
}) {
  let columnOrder = [...DEFAULT_COLUMNS];
  const visibleColumns = new Map(DEFAULT_COLUMNS.map(({ key }) => [key, true]));
  let sortKey = 'id';
  let sortDirection = 1;

  checks.replaceChildren(...data.rarityOrder.map((rarity) => {
    const label = document.createElement('label');
    label.className = 'rarity-toggle';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = rarity;
    checkbox.checked = DEFAULT_RARITIES.has(rarity);
    label.classList.toggle('is-selected', checkbox.checked);
    checkbox.addEventListener('change', () => {
      label.classList.toggle('is-selected', checkbox.checked);
      render();
    });
    const text = document.createElement('span');
    text.textContent = rarity;
    label.append(checkbox, text);
    return label;
  }));

  const getSortValue = (unit, key) => {
    if (key === 'attributeType') return getAttributeType(unit);
    if (key === 'ct') return getCooldownText(unit);
    const value = unit[key];
    return Array.isArray(value) ? value.join('、') : value;
  };

  const renderCell = (unit, key) => {
    if (key === 'image') return `<td class="image-cell">${renderUnitImage(unit.id, unit.name, 'unit-icon-table')}</td>`;

    let value = unit[key];
    if (key === 'attributeType') value = getAttributeType(unit);
    if (key === 'ct') value = getCooldownText(unit);
    if (key === 'attackSpeed') value = formatFixed(value, 2);
    if (key === 'attackRange' || key === 'moveSpeed') value = formatFixed(value, 1);
    if (['attackDamage', 'upgradeAttackDamage', 'limitBreakUpgradeAttackDamage', 'sp'].includes(key) && Number(value) === 0) value = '';
    if (key === 'limitBreakUpgradeAttackDamage' && unit.rarity !== '不滅') value = '';
    if (key === 'upgradeAttackDamage' && value === null) value = '';
    if (key === 'requiredUnits') {
      const icons = (unit.requiredUnitIds || []).map((id) => {
        const requiredUnit = unitIndex.get(Number(id));
        return renderUnitImage(id, requiredUnit?.name || String(id), 'unit-icon-table-required');
      }).join('');
      return `<td><span class="table-required-unit-icons">${icons || '—'}</span></td>`;
    }
    if (value === null || value === undefined || value === '') return '<td>—</td>';
    if (typeof value === 'number') return `<td>${value.toLocaleString('ja-JP')}</td>`;
    return `<td>${escapeHtml(value)}</td>`;
  };

  const renderSettings = () => {
    settingsList.replaceChildren(...columnOrder.map((column, index) => {
      const row = document.createElement('div');
      row.className = 'column-setting-row';

      const label = document.createElement('label');
      label.className = 'column-setting-label';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = visibleColumns.get(column.key);
      checkbox.dataset.columnVisibility = column.key;
      label.append(checkbox, document.createTextNode(column.label));

      const controls = document.createElement('div');
      controls.className = 'column-order-controls';
      for (const [step, text, description] of [[-1, '↑', '前へ移動'], [1, '↓', '後ろへ移動']]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'column-move-button';
        button.dataset.columnMove = String(step);
        button.dataset.columnKey = column.key;
        button.disabled = (step < 0 && index === 0) || (step > 0 && index === columnOrder.length - 1);
        button.setAttribute('aria-label', `${column.label}を${description}`);
        button.textContent = text;
        controls.append(button);
      }
      row.append(label, controls);
      return row;
    }));
  };

  function render() {
    const selectedRarities = new Set([...checks.querySelectorAll('input:checked')].map((input) => input.value));
    const rows = data.units.filter((unit) => selectedRarities.has(unit.rarity));
    rows.sort((left, right) => {
      const a = getSortValue(left, sortKey);
      const b = getSortValue(right, sortKey);
      if (typeof a === 'number' && typeof b === 'number') return (a - b) * sortDirection;
      return String(a ?? '').localeCompare(String(b ?? ''), 'ja', { numeric: true }) * sortDirection;
    });

    const columns = [IMAGE_COLUMN, ...columnOrder.filter(({ key }) => visibleColumns.get(key))];
    const table = tableHead.closest('table');
    table.style.minWidth = `${Math.max(330, columns.reduce((width, column) => width + (COLUMN_MIN_WIDTH[column.key] || 80), 0))}px`;
    tableHead.innerHTML = columns.map(({ key, label }) => {
      if (key === 'image') return '<th class="image-column">画像</th>';
      const direction = sortKey === key ? (sortDirection === 1 ? 'ascending' : 'descending') : 'none';
      const mark = sortKey === key ? `<span class="sort-mark">${sortDirection === 1 ? '▲' : '▼'}</span>` : '';
      return `<th aria-sort="${direction}"><button type="button" data-sort="${key}">${label}${mark}</button></th>`;
    }).join('');
    tableBody.innerHTML = rows.map((unit) => `<tr>${columns.map(({ key }) => renderCell(unit, key)).join('')}</tr>`).join('');
    status.textContent = `${rows.length} / ${data.units.length} ユニット`;
  }

  tableHead.addEventListener('click', (event) => {
    const button = event.target.closest('[data-sort]');
    if (!button) return;
    if (sortKey === button.dataset.sort) sortDirection *= -1;
    else {
      sortKey = button.dataset.sort;
      sortDirection = 1;
    }
    render();
  });

  settingsOpenButton.addEventListener('click', () => {
    renderSettings();
    if (typeof settingsDialog.showModal === 'function') settingsDialog.showModal();
    else settingsDialog.setAttribute('open', '');
  });
  settingsCloseButton.addEventListener('click', () => {
    if (settingsDialog.open && typeof settingsDialog.close === 'function') settingsDialog.close();
    else settingsDialog.removeAttribute('open');
  });
  settingsDialog.addEventListener('click', (event) => {
    if (event.target === settingsDialog) settingsDialog.close?.();
  });
  settingsList.addEventListener('change', (event) => {
    const checkbox = event.target.closest('[data-column-visibility]');
    if (!checkbox) return;
    visibleColumns.set(checkbox.dataset.columnVisibility, checkbox.checked);
    render();
  });
  settingsList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-column-move]');
    if (!button || button.disabled) return;
    const currentIndex = columnOrder.findIndex(({ key }) => key === button.dataset.columnKey);
    const nextIndex = currentIndex + Number(button.dataset.columnMove);
    [columnOrder[currentIndex], columnOrder[nextIndex]] = [columnOrder[nextIndex], columnOrder[currentIndex]];
    renderSettings();
    render();
  });

  renderSettings();
  render();
}
