import {
  escapeHtml,
  formatFixed,
  getAttributeType,
  getCooldownText,
} from './ld_catalog_core.js';

const COLUMNS = [
  ['id', 'ID'], ['name', 'ユニット名'], ['rarity', 'レアリティ'], ['race', '種族'],
  ['attributeType', '属性タイプ'], ['attackType', '射程タイプ'], ['attackDamage', '基礎攻撃力'],
  ['upgradeAttackDamage', '強化値(Lv.1-15)'], ['limitBreakUpgradeAttackDamage', '強化値(Lv.16-25)'],
  ['attackSpeed', '攻撃速度'], ['attackRange', '射程距離'], ['moveSpeed', '移動速度'],
  ['sp', 'SP（マナ）'], ['ct', 'CT'], ['requiredUnits', '必要ユニット'],
];

export function createUnitTable({ data, unitIndex, renderUnitImage, checks, search, status, tableHead, tableBody }) {
  let sortKey = 'id';
  let sortDirection = 1;

  checks.replaceChildren(...data.rarityOrder.map((rarity) => {
    const label = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = rarity;
    checkbox.checked = true;
    checkbox.addEventListener('change', render);
    label.append(checkbox, document.createTextNode(rarity));
    return label;
  }));

  const getSortValue = (unit, key) => {
    if (key === 'attributeType') return getAttributeType(unit);
    if (key === 'ct') return getCooldownText(unit);
    const value = unit[key];
    return Array.isArray(value) ? value.join('、') : value;
  };

  const renderCell = (unit, key) => {
    let value = unit[key];
    if (key === 'attributeType') value = getAttributeType(unit);
    if (key === 'ct') value = getCooldownText(unit);
    if (key === 'attackSpeed') value = formatFixed(value, 2);
    if (key === 'attackRange' || key === 'moveSpeed') value = formatFixed(value, 1);
    if (['attackDamage', 'upgradeAttackDamage', 'limitBreakUpgradeAttackDamage', 'sp'].includes(key) && Number(value) === 0) value = '';
    if (key === 'limitBreakUpgradeAttackDamage' && unit.rarity !== '不滅') value = '';
    if (key === 'upgradeAttackDamage' && value === null) value = '';

    if (key === 'name') {
      return `<td><span class="unit-name-cell">${renderUnitImage(unit.id, unit.name, 'unit-icon-table')}<span>${escapeHtml(value)}</span></span></td>`;
    }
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

  function render() {
    const selectedRarities = new Set([...checks.querySelectorAll('input:checked')].map((input) => input.value));
    const query = search.value.trim().toLocaleLowerCase('ja');
    const rows = data.units.filter((unit) => {
      if (!selectedRarities.has(unit.rarity)) return false;
      if (!query) return true;
      const searchableValues = [
        unit.name, unit.rarity, unit.race, getAttributeType(unit), unit.attackType,
        getCooldownText(unit), ...(unit.requiredUnits || []),
      ];
      return searchableValues.join(' ').toLocaleLowerCase('ja').includes(query);
    });

    rows.sort((left, right) => {
      const a = getSortValue(left, sortKey);
      const b = getSortValue(right, sortKey);
      if (typeof a === 'number' && typeof b === 'number') return (a - b) * sortDirection;
      return String(a ?? '').localeCompare(String(b ?? ''), 'ja', { numeric: true }) * sortDirection;
    });

    tableHead.innerHTML = COLUMNS.map(([key, label]) => {
      const direction = sortKey === key ? (sortDirection === 1 ? 'ascending' : 'descending') : 'none';
      const mark = sortKey === key ? `<span class="sort-mark">${sortDirection === 1 ? '▲' : '▼'}</span>` : '';
      return `<th aria-sort="${direction}"><button type="button" data-sort="${key}">${label}${mark}</button></th>`;
    }).join('');
    tableBody.innerHTML = rows.map((unit) => `<tr>${COLUMNS.map(([key]) => renderCell(unit, key)).join('')}</tr>`).join('');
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
  search.addEventListener('input', render);
  render();
}
