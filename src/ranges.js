import { RANKS } from "./cards.js";

export function preflopRange(spot, action) {
  const range = {};
  for (const [key, strat] of Object.entries(spot.strategyByHand)) {
    if ((strat[action] || 0) > 0) range[key] = strat[action];
  }
  return range;
}

export function getPreflopRangeForLine(spot, action) {
  if (spot.spotType === "open") {
    return action === "raise" ? preflopRange(spot, "raise") : {};
  }
  if (spot.spotType === "vs_open") {
    if (action === "3bet") return preflopRange(spot, "3bet");
    if (action === "call") return preflopRange(spot, "call");
    return {};
  }
  if (spot.spotType === "vs_3bet") {
    if (action === "4bet") return preflopRange(spot, "4bet");
    if (action === "call") return preflopRange(spot, "call");
    return {};
  }
  return {};
}

export function comboWeight(range, combo) {
  const key = handKeyFromCombo(combo);
  return range[key] || 0;
}

export function handKeyFromCombo(combo) {
  const [a, b] = [combo.slice(0, 2), combo.slice(2, 4)];
  const ra = RANKS.indexOf(a[0]);
  const rb = RANKS.indexOf(b[0]);
  if (ra === rb) return a[0] + b[0];
  const hi = ra > rb ? a[0] : b[0];
  const lo = ra > rb ? b[0] : a[0];
  return hi + lo + (a[1] === b[1] ? "s" : "o");
}

export function preflopRangeText(range) {
  const pairs = [];
  const suited = [];
  const offsuit = [];
  for (const key of Object.keys(range)) {
    if (key[0] === key[1]) pairs.push(key);
    else if (key[2] === "s") suited.push(key);
    else offsuit.push(key);
  }
  return [...pairs, ...suited, ...offsuit].join(" ");
}
