import { PICKER_RARITY_ORDER, escapeHtml } from './ld_catalog_core.js';

export function createUnitPicker({ data, store, renderUnitImage, dialog, groups, openButton, closeButton, currentName }) {
  const render = () => {
    groups.replaceChildren(...PICKER_RARITY_ORDER.map((rarity) => {
      const category = document.createElement('details');
      category.className = 'picker-category';
      category.open = rarity === '不滅';

      const heading = document.createElement('summary');
      heading.textContent = rarity;
      const grid = document.createElement('div');
      grid.className = 'unit-picker-grid';

      const units = data.units
        .filter((unit) => unit.rarity === rarity)
        .sort((left, right) => Number(left.id) - Number(right.id));

      for (const unit of units) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'unit-picker-option';
        button.dataset.unitId = String(unit.id);
        button.setAttribute('aria-label', unit.name);
        button.setAttribute('aria-pressed', String(Number(unit.id) === store.get('unitId')));
        button.title = unit.name;
        button.innerHTML = `${renderUnitImage(unit.id, unit.name, 'unit-icon-picker')}<span>${escapeHtml(unit.name)}</span>`;
        grid.append(button);
      }

      category.append(heading, grid);
      return category;
    }));
  };

  const open = () => {
    render();
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  };

  const close = () => {
    if (dialog.open && typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  };

  openButton.addEventListener('click', open);
  closeButton.addEventListener('click', close);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });
  groups.addEventListener('click', (event) => {
    const button = event.target.closest('[data-unit-id]');
    if (!button) return;
    store.set('unitId', Number(button.dataset.unitId));
    close();
  });

  store.subscribe('unitId', (unitId) => {
    const unit = data.units.find((candidate) => Number(candidate.id) === unitId);
    currentName.textContent = unit?.name || '';
    groups.querySelectorAll('[data-unit-id]').forEach((button) => {
      button.setAttribute('aria-pressed', String(Number(button.dataset.unitId) === unitId));
    });
  });

  currentName.textContent = data.units.find((unit) => Number(unit.id) === store.get('unitId'))?.name || '';
  render();
}
