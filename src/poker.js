export const POSITIONS = ["UTG", "HJ", "CO", "BTN", "SB", "BB"];

export const POSITION_LABELS = {
  UTG: "枪口位",
  HJ: "劫位",
  CO: "关位",
  BTN: "庄位",
  SB: "小盲",
  BB: "大盲",
};

export const ACTION_LABELS = {
  fold: "弃牌",
  call: "跟注",
  check: "过牌",
  bet: "下注",
  raise: "加注",
  "3bet": "3-bet",
  "4bet": "4-bet",
  allin: "全下",
};

export const ACTION_COLORS = {
  fold: "#5d6475",
  call: "#4f8cff",
  check: "#4f8cff",
  bet: "#e35d6a",
  raise: "#e35d6a",
  "3bet": "#e35d6a",
  "4bet": "#e35d6a",
  allin: "#d99a2b",
};

export function formatBB(n) {
  if (!Number.isFinite(n)) return "-";
  if (Math.abs(n) >= 100) return `${n.toFixed(0)}BB`;
  if (Math.abs(n) >= 10) return `${n.toFixed(1)}BB`;
  return `${n.toFixed(2).replace(/\.00$/, "")}BB`;
}

export function formatPercent(v, digits = 1) {
  return `${(v * 100).toFixed(digits)}%`;
}

export function potOdds(callAmount, pot) {
  return callAmount / (pot + callAmount);
}

export function requiredEquity(callAmount, pot) {
  return potOdds(callAmount, pot);
}

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function normalizeWeights(weights) {
  const total = Object.values(weights).reduce((s, v) => s + v, 0);
  if (total <= 0) return {};
  const out = {};
  for (const [k, v] of Object.entries(weights)) out[k] = v / total;
  return out;
}

export function actionLabel(action) {
  return ACTION_LABELS[action] || action;
}

export function streetLabel(street) {
  return { preflop: "翻前", flop: "翻牌圈", turn: "转牌圈", river: "河牌圈" }[street] || street;
}

export function clampChip(amount, min, max) {
  return Math.max(min, Math.min(max, amount));
}

export function fmtNumber(n, digits = 1) {
  if (!Number.isFinite(n)) return "-";
  return Number(n).toFixed(digits);
}
