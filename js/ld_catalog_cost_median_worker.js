const distributionCache = new Map();

function attemptsDistribution(step) {
  const values = [];
  let survival = 1;
  for (let failures = 0; failures < 2000; failures += 1) {
    const chance = Math.min(1, step.chance + failures * step.bonus);
    values.push({ attempts: failures + 1, probability: survival * chance });
    survival *= 1 - chance;
    if (chance >= 1 || survival < 1e-13) break;
  }
  const total = values.reduce((sum, item) => sum + item.probability, 0);
  return values.map((item) => ({ ...item, probability: item.probability / total }));
}

function medianTotal(steps, costKey, scope) {
  const cacheKey = `${scope}|${costKey}`;
  const stepKey = (step) => `${step.from}:${step.chance}:${step.bonus}:${step[costKey]}`;
  const cached = distributionCache.get(cacheKey);
  let distribution = new Map([[0, 1]]);
  let startIndex = 0;
  if (cached && cached.length <= steps.length) {
    const prefix = steps.slice(0, cached.length).map(stepKey).join(';');
    if (prefix === cached.prefix) {
      distribution = cached.distribution;
      startIndex = cached.length;
    }
  }

  for (let index = startIndex; index < steps.length; index += 1) {
    const step = steps[index];
    const next = new Map();
    const attempts = attemptsDistribution(step);
    for (const [existingCost, existingProbability] of distribution) {
      for (const item of attempts) {
        const amount = existingCost + step[costKey] * item.attempts;
        next.set(amount, (next.get(amount) || 0) + existingProbability * item.probability);
      }
    }
    distribution = next;
  }

  distributionCache.set(cacheKey, { length: steps.length, prefix: steps.map(stepKey).join(';'), distribution });
  let cumulative = 0;
  const ordered = [...distribution.entries()].sort((a, b) => a[0] - b[0]);
  for (const [amount, probability] of ordered) {
    cumulative += probability;
    if (cumulative >= 0.5) return amount;
  }
  return ordered.at(-1)?.[0] || 0;
}

self.addEventListener('message', (event) => {
  const { id, scope, steps } = event.data;
  try {
    self.postMessage({
      id,
      result: {
        rankCost: medianTotal(steps, 'rankCost', scope),
        goldCost: medianTotal(steps, 'goldCost', scope),
      },
    });
  } catch (error) {
    self.postMessage({ id, error: String(error?.message || error) });
  }
});
