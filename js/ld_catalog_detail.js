import {
  escapeHtml,
  formatFixed,
  formatNumber,
  getAttributeType,
  getCooldownText,
} from './ld_catalog_core.js';

export function createDetailView({ store, data, unitIndex, counterpartIndex, renderUnitImage, heading, nav, viewport, content }) {
  const getBasicValue = (value, digits) => {
    if (value === null || value === undefined || value === '' || Number(value) === 0) return '－';
    return digits === undefined ? escapeHtml(value) : formatFixed(value, digits);
  };

  const renderBasicInfo = (unit) => {
    const rows = [
      ['レアリティ', unit.rarity], ['種族', unit.race],
      ['属性タイプ', getAttributeType(unit)], ['射程タイプ', unit.attackType],
      ['基礎攻撃力', unit.attackDamage], ['攻撃速度', unit.attackSpeed, 2],
      ['SP（マナ）', unit.sp], ['CT（クールタイム）', getCooldownText(unit)],
      ['射程距離', unit.attackRange, 1], ['移動速度', unit.moveSpeed, 1],
      ['強化値(Lv.1-15)', unit.upgradeAttackDamage], ['強化値(Lv.16-25)', unit.limitBreakUpgradeAttackDamage],
    ];

    let html = '<table class="basic-table"><tbody>';
    for (let index = 0; index < rows.length; index += 2) {
      const left = rows[index];
      const right = rows[index + 1];
      html += `<tr><th>${escapeHtml(left[0])}</th><td>${getBasicValue(left[1], left[2])}</td>`;
      html += right
        ? `<th>${escapeHtml(right[0])}</th><td>${getBasicValue(right[1], right[2])}</td>`
        : '<th></th><td></td>';
      html += '</tr>';
    }
    html += '</tbody></table>';

    if (unit.rarity === '神話' && unit.requiredUnits?.length) {
      const icons = (unit.requiredUnitIds || []).map((id) => {
        const requiredUnit = unitIndex.get(Number(id));
        return renderUnitImage(id, requiredUnit?.name || String(id), 'unit-icon-required');
      }).join('');
      html += `<table class="basic-table"><tbody><tr class="full-row"><th>必要ユニット</th><td colspan="3"><div class="required-unit-icons">${icons}</div></td></tr></tbody></table>`;
    }
    return html;
  };

  const renderSkills = (unit) => {
    if (!unit.skills?.length) return '<div class="empty">スキル情報がありません。</div>';
    return `<div class="skill-list">${unit.skills.map((skill) => {
      const tags = [
        skill.ultimate ? '<span class="tag ultimate">究極</span>' : '',
        skill.damageType ? `<span class="tag">${escapeHtml(skill.damageType)}</span>` : '',
        skill.skillType ? `<span class="tag">${escapeHtml(skill.skillType)}</span>` : '',
      ].filter(Boolean).join('');
      const metadata = [];
      if (skill.chance !== null && skill.chance !== undefined) metadata.push(`発動率 ${formatNumber(skill.chance)}%`);
      if (skill.cooldown !== null && skill.cooldown !== undefined) metadata.push(`CT ${formatNumber(skill.cooldown)}秒`);
      if (skill.requiredCount !== null && skill.requiredCount !== undefined) metadata.push(`必要回数 ${formatNumber(skill.requiredCount)}回`);
      if (skill.range !== null && skill.range !== undefined) {
        const range = Array.isArray(skill.range) ? skill.range.map(formatNumber).join('・') : formatNumber(skill.range);
        metadata.push(`効果範囲 ${range}`);
      }
      if (skill.ultimate && Number(skill.sp) > 0) metadata.push(`必要SP（マナ） ${formatNumber(skill.sp)}`);

      return `<article class="skill-row ${skill.ultimate ? 'is-ultimate' : ''}">
        <div class="skill-title"><h3>${escapeHtml(skill.name)}</h3><div class="skill-tags">${tags}</div></div>
        ${skill.description ? `<p class="skill-description">${escapeHtml(skill.description)}</p>` : ''}
        ${metadata.length ? `<div class="skill-meta">${metadata.map((item) => `<span class="meta">${item}</span>`).join('')}</div>` : ''}
      </article>`;
    }).join('')}</div>`;
  };

  const renderLevelUnlocks = (unit) => {
    if (!unit.levelUnlocks?.length) return '<div class="empty">レベル解放情報がありません。</div>';
    return `<div class="unlock-list">${unit.levelUnlocks.map((item) => `<div class="unlock-row">
      <span class="level">Lv.${formatNumber(item.level)}</span><span class="unlock-text">${escapeHtml(item.description || '—')}</span>
    </div>`).join('')}</div>`;
  };

  const renderUniqueAbilities = (unit) => {
    const tables = [];
    if (unit.uniqueAbilities?.length) {
      tables.push(`<section class="unique-ability-section"><div class="unique-table-scroll"><table class="unique-ability-table monopoly-ability-table"><colgroup><col class="monopoly-description-column"><col class="monopoly-rate-column"><col class="monopoly-cost-column"></colgroup><thead><tr><th>説明文</th><th>出現率</th><th>コスト</th></tr></thead><tbody>${unit.uniqueAbilities.map((item) => `<tr>
        <td>${escapeHtml(item.description)}</td><td>${formatFixed(item.appearanceRate, 2)}%</td><td>${formatNumber(item.cost)}</td>
      </tr>`).join('')}</tbody></table></div></section>`);
    }
    for (const section of unit.uniqueAbilitySections || []) {
      const columns = section.columns || [];
      const header = columns.map((column) => `<th scope="col">${escapeHtml(column.label)}${column.help ? `<button type="button" class="ability-help-toggle" aria-label="${escapeHtml(column.label)}の説明" aria-expanded="false">?</button><span class="ability-help" hidden>${escapeHtml(column.help)}</span>` : ''}</th>`).join('');
      const body = (section.rows || []).map((row) => `<tr>${columns.map((column) => {
        const value = row[column.key];
        let text = value === null || value === undefined || value === '' ? '－' : `${escapeHtml(value)}${column.suffix || ''}`;
        if (column.format === 'percent') text = Number(value) === 0 && column.zeroDash ? '－' : `${Number(value).toFixed(2)}%`;
        const multiline = (row['宝物名称'] === '完璧なおもちゃ' && column.key === '効果') || (typeof value === 'string' && value.includes('\n'));
        return `<td${multiline ? ' class="treasure-effect-multiline"' : ''}>${text}</td>`;
      }).join('')}</tr>`).join('');
      const table = section.contentLines
        ? `<div class="unique-ability-notes">${section.contentLines.map((line) => `<p>${escapeHtml(line)}</p>`).join('')}</div>`
        : section.image
          ? `<div class="unique-ability-image-wrap"><img class="unique-ability-image" src="${escapeHtml(section.image)}" alt="${escapeHtml(section.imageAlt || section.title || '固有能力の参考画像')}" loading="lazy"></div>`
        : `<div class="unique-table-scroll"><table class="unique-ability-table custom-ability-table cols-${columns.length}"><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table></div>`;
      if (section.accordion || unit.id === 15012) {
        tables.push(`<details class="unique-ability-accordion"><summary>${escapeHtml(section.title || '固有能力')}</summary>${table}</details>`);
      } else {
        tables.push(`<section class="unique-ability-section">${section.title ? `<h3>${escapeHtml(section.title)}</h3>` : ''}${table}</section>`);
      }
    }
    return tables.join('') || '<div class="empty">固有能力データがありません。</div>';
  };

  const renderAwakening = (unit) => unit.awakeningCondition
    ? `<div class="awakening-condition">${escapeHtml(unit.awakeningCondition)}</div>`
    : '<div class="empty">覚醒条件の情報がありません。</div>';

  const renderTreasure = (unit) => {
    if (!unit.treasure) return '<div class="empty">専用財宝データがありません。</div>';
    const effects = unit.treasure.effects || [];
    if (!effects.length) {
      return `<div class="treasure-title"><small>EXCLUSIVE TREASURE</small><h3>${escapeHtml(unit.treasure.name || '専用財宝')}</h3></div><div class="notice">財宝効果データがありません。</div>`;
    }
    const levels = [...new Set(effects.flatMap((effect) => (effect.levels || []).map((item) => item.level)))].sort((a, b) => a - b);
    const rows = levels.map((level) => {
      const descriptions = effects
        .map((effect) => effect.levels?.find((item) => item.level === level)?.description)
        .filter(Boolean);
      const body = descriptions.map((description) => `<div class="altar-effect">${escapeHtml(description)}</div>`).join('') || '—';
      return `<tr><th>祭壇 Lv.${formatNumber(level)}</th><td>${body}</td></tr>`;
    }).join('');
    return `<div class="treasure-title"><small>EXCLUSIVE TREASURE</small><h3>${escapeHtml(unit.treasure.name || '専用財宝')}</h3></div><table class="altar-table"><tbody>${rows}</tbody></table>`;
  };

  const renderTabs = (unit) => {
    const tabs = [['basic', '基本情報'], ['skills', 'スキル'], ['unlocks', 'レベル解放']];
    if (unit.uniqueAbilities?.length || unit.uniqueAbilitySections?.length) tabs.splice(2, 0, ['uniqueAbilities', '固有能力']);
    if (unit.rarity === '神話') tabs.push(['treasure', '財宝']);
    if (unit.rarity === '不滅') tabs.push(['awakening', '覚醒条件']);
    if (!tabs.some(([id]) => id === store.get('detailTab'))) store.set('detailTab', 'basic');
    nav.replaceChildren(...tabs.map(([id, label]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tab-button';
      button.dataset.tab = id;
      button.textContent = label;
      button.setAttribute('aria-selected', String(store.get('detailTab') === id));
      return button;
    }));
  };

  const render = () => {
    if (store.get('view') !== 'detail') return;
    const unit = unitIndex.get(store.get('unitId'));
    if (!unit) {
      heading.replaceChildren();
      content.innerHTML = '<div class="empty">ユニットを選択してください。</div>';
      return;
    }

    const counterpartButtons = (counterpartIndex.get(Number(unit.id)) || [])
      .map((id) => unitIndex.get(Number(id)))
      .filter(Boolean)
      .map((counterpart) => `<button type="button" class="unit-counterpart-button" data-unit-id="${Number(counterpart.id)}" aria-label="${escapeHtml(counterpart.name)}の情報へ切替" title="${escapeHtml(counterpart.name)}">${renderUnitImage(counterpart.id, counterpart.name, 'unit-icon-counterpart')}</button>`)
      .join('');
    heading.innerHTML = `${renderUnitImage(unit.id, unit.name, 'unit-icon-heading')}
      <div class="unit-heading-copy"><div class="unit-subtitle">${escapeHtml(unit.rarity)} UNIT</div><h2>${escapeHtml(unit.name)}</h2></div>
      ${counterpartButtons ? `<div class="unit-counterpart-links" aria-label="対応する神話・不滅ユニット">${counterpartButtons}</div>` : ''}`;
    renderTabs(unit);

    const views = {
      basic: () => renderBasicInfo(unit),
      skills: () => renderSkills(unit),
      uniqueAbilities: () => renderUniqueAbilities(unit),
      unlocks: () => renderLevelUnlocks(unit),
      awakening: () => renderAwakening(unit),
      treasure: () => renderTreasure(unit),
    };
    const tab = store.get('detailTab');
    viewport.dataset.tab = tab;
    content.innerHTML = (views[tab] || views.basic)();
  };

  nav.addEventListener('click', (event) => {
    const button = event.target.closest('[data-tab]');
    if (button) store.set('detailTab', button.dataset.tab);
  });
  heading.addEventListener('click', (event) => {
    const button = event.target.closest('[data-unit-id]');
    if (button) store.set('unitId', Number(button.dataset.unitId));
  });
  content.addEventListener('click', (event) => {
    const button = event.target.closest('.ability-help-toggle');
    if (!button) {
      content.querySelectorAll('.ability-help-toggle[aria-expanded="true"]').forEach((openButton) => {
        openButton.setAttribute('aria-expanded', 'false');
        if (openButton.nextElementSibling) openButton.nextElementSibling.hidden = true;
      });
      return;
    }
    content.querySelectorAll('.ability-help-toggle[aria-expanded="true"]').forEach((openButton) => {
      if (openButton === button) return;
      openButton.setAttribute('aria-expanded', 'false');
      if (openButton.nextElementSibling) openButton.nextElementSibling.hidden = true;
    });
    const help = button.nextElementSibling;
    const expanded = button.getAttribute('aria-expanded') === 'true';
    button.setAttribute('aria-expanded', String(!expanded));
    if (help) help.hidden = expanded;
  });
  document.addEventListener('click', (event) => {
    if (event.target.closest('.ability-help-toggle')) return;
    content.querySelectorAll('.ability-help-toggle[aria-expanded="true"]').forEach((button) => {
      button.setAttribute('aria-expanded', 'false');
      if (button.nextElementSibling) button.nextElementSibling.hidden = true;
    });
  });

  store.subscribe('view', render);
  store.subscribe('unitId', (unitId, previousId) => {
    if (unitId !== previousId) store.set('detailTab', 'basic');
    render();
  });
  store.subscribe('detailTab', render);
  render();
}
