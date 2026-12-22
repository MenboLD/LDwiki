export const PICKER_RARITY_ORDER = ['不滅', '神話', 'レジェンド', 'エピック', 'レア', 'ノーマル'];

export function createStore(initialState) {
  const state = { ...initialState };
  const listeners = new Map();

  return {
    get(key) {
      return state[key];
    },
    set(key, value) {
      if (Object.is(state[key], value)) return;
      const previousValue = state[key];
      state[key] = value;
      for (const listener of listeners.get(key) || []) listener(value, previousValue);
    },
    subscribe(key, listener) {
      if (!listeners.has(key)) listeners.set(key, new Set());
      listeners.get(key).add(listener);
      return () => listeners.get(key)?.delete(listener);
    },
  };
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);
}

export function createUnitIndex(units) {
  return new Map(units.map((unit) => [Number(unit.id), unit]));
}

export function createIconRenderer(iconIds) {
  const availableIcons = new Set(iconIds.map(Number));
  return (id, name, className) => {
    const unitId = Number(id);
    const safeName = escapeHtml(name);
    if (!availableIcons.has(unitId)) {
      return `<span class="${className} unit-icon-missing" role="img" aria-label="${safeName}" title="${safeName}">?</span>`;
    }
    return `<img class="${className}" src="unit-icons/${unitId}.png" alt="${safeName}" title="${safeName}" loading="lazy">`;
  };
}

export function formatNumber(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'number') return Number.isInteger(value) ? value.toLocaleString('ja-JP') : String(value);
  return escapeHtml(value);
}

export function formatFixed(value, digits) {
  return value === null || value === undefined || value === '' ? '—' : Number(value).toFixed(digits);
}

export function getAttributeType(unit) {
  return (unit.skills || []).some((skill) => ['Magical', '魔法'].includes(String(skill.damageType || '').trim()))
    ? '魔法'
    : '物理';
}

export function getCooldownText(unit) {
  return (unit.skills || [])
    .filter((skill) => skill.cooldown !== null && skill.cooldown !== undefined && Number(skill.cooldown) > 0)
    .map((skill) => `${formatNumber(skill.cooldown)}秒`)
    .join('、') || '－';
}
