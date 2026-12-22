export function createCounterpartIndex(units) {
  const unitById = new Map(units.map((unit) => [Number(unit.id), unit]));
  const parent = new Map(units.map((unit) => [Number(unit.id), Number(unit.id)]));

  const findRoot = (unitId) => {
    let root = parent.get(unitId);
    while (root !== parent.get(root)) root = parent.get(root);
    let current = unitId;
    while (parent.get(current) !== root) {
      const next = parent.get(current);
      parent.set(current, root);
      current = next;
    }
    return root;
  };

  const connect = (firstId, secondId) => {
    const first = Number(firstId);
    const second = Number(secondId);
    if (!parent.has(first) || !parent.has(second)) return;
    const firstRoot = findRoot(first);
    const secondRoot = findRoot(second);
    if (firstRoot !== secondRoot) parent.set(secondRoot, firstRoot);
  };

  for (const unit of units) {
    const unitId = Number(unit.id);
    if (unit.originId !== null && unit.originId !== undefined) connect(unitId, unit.originId);
    for (const nextId of unit.nextIds || []) connect(unitId, nextId);

    // Mythical #### forms pair with Hyper 1#### forms where both are present.
    if (unit.rarity === '神話') connect(unitId, Number(`1${unitId}`));
    if (unit.rarity === '不滅') connect(unitId, Number(String(unitId).slice(1)));
  }

  const idsByRoot = new Map();
  for (const unit of units) {
    const unitId = Number(unit.id);
    const root = findRoot(unitId);
    if (!idsByRoot.has(root)) idsByRoot.set(root, []);
    idsByRoot.get(root).push(unitId);
  }

  const counterpartIndex = new Map();
  for (const relatedIds of idsByRoot.values()) {
    if (relatedIds.length < 2) continue;
    for (const unitId of relatedIds) {
      const candidates = relatedIds
        .filter((candidateId) => candidateId !== unitId && unitById.has(candidateId))
        .sort((leftId, rightId) => leftId - rightId);
      if (candidates.length) counterpartIndex.set(unitId, candidates);
    }
  }

  return counterpartIndex;
}
