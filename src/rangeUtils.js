import { allHandKeys } from "./cards.js";

export function rangeWeightMap(range) {
  const w = {};
  for (const key of allHandKeys()) w[key] = range[key] || 0;
  return w;
}

export function rangeCombos(range) {
  let count = 0;
  for (const key of allHandKeys()) {
    if ((range[key] || 0) <= 0) continue;
    if (key[0] === key[1]) count += 6;
    else if (key[2] === "s") count += 4;
    else count += 12;
  }
  return count;
}

export function rangePercent(range) {
  return rangeCombos(range) / 1326;
}

export function weightedRangePercent(range, weights = {}) {
  let count = 0;
  for (const key of allHandKeys()) {
    const weight = weights[key] ?? range[key] ?? 0;
    if (weight <= 0) continue;
    const combos = key[0] === key[1] ? 6 : key[2] === "s" ? 4 : 12;
    count += weight * combos;
  }
  return count / 1326;
}

export function strategyForRange(spot, action) {
  const out = {};
  for (const key of allHandKeys()) {
    const strat = spot.strategyByHand[key] || {};
    out[key] = strat[action] || 0;
  }
  return out;
}

export function rangeStrategyMatrix(spot) {
  const matrix = {};
  for (const key of allHandKeys()) matrix[key] = spot.strategyByHand[key] || { fold: 1 };
  return matrix;
}
