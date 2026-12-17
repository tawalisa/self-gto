import { handKey, expandRange } from "./cards.js";
import { parseSimpleRange } from "./preflopRanges.js";
import { equityVsRange, rangeEquityMatrix, boardTexture } from "./equity.js";
import { FULL_DECK, shuffle } from "./cards.js";
import { cardLabel } from "./cards.js";
import { evaluate7Fast } from "./evaluator.js";

function normalizeRange(range) {
  const out = {};
  for (const [k, v] of Object.entries(range)) if (v > 0) out[k] = v;
  return out;
}

function handKeyWeight(key) {
  return key[0] === key[1] ? 6 : key[2] === "s" ? 4 : 12;
}

function seededRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

function comboOf(key, index = 0) {
  const combos = expandRange({ [key]: 1 }, {});
  if (!combos.length) return null;
  return combos[index % combos.length].combo;
}

/** Representative combo for a hand class that does not collide with the board. */
function representativeHole(key, board, index = 0) {
  const combos = expandRange({ [key]: 1 }, {}, board);
  if (!combos.length) return null;
  const combo = combos[index % combos.length].combo;
  return [combo.slice(0, 2), combo.slice(2, 4)];
}

/** Equity for every hand class in `range` against `villainRange` on `board`. */
function comboEquitiesAgainstRange(range, villainRange, board, maxCombosPerHand = 1) {
  const out = {};
  for (const key of Object.keys(range)) {
    const holes = [];
    for (let i = 0; i < maxCombosPerHand; i++) {
      const hole = representativeHole(key, board, i);
      if (hole) holes.push(hole);
    }
    let eq = 0;
    for (const hole of holes) eq += equityVsRange(hole, board, villainRange);
    out[key] = holes.length ? eq / holes.length : 0.5;
  }
  return out;
}

/**
 * Fast per-combo equity sampling: pick a villain combo, then run out the
 * remaining board cards a small number of times. Used for the solver's
 * per-hand strength map so a solve stays interactive in the browser.
 */
function fastHandEquities(range, villainRange, board, rng, samples = 48) {
  const out = {};
  const villainCombos = expandRange(villainRange, {}, board);
  if (!villainCombos.length) return out;
  const villainHoles = villainCombos.map((v) => [v.combo.slice(0, 2), v.combo.slice(2, 4)]);
  const boardSet = new Set(board);
  for (const key of Object.keys(range)) {
    const holes = expandRange({ [key]: 1 }, {}, board);
    if (!holes.length) {
      out[key] = 0.5;
      continue;
    }
    const hole = [holes[0].combo.slice(0, 2), holes[0].combo.slice(2, 4)];
    const dead = new Set([...hole, ...boardSet]);
    const deck = FULL_DECK.filter((c) => !dead.has(c));
    let wins = 0;
    let ties = 0;
    let total = 0;
    for (let s = 0; s < samples; s++) {
      const vh = villainHoles[Math.floor(rng() * villainHoles.length)];
      const rest = deck.filter((c) => c !== vh[0] && c !== vh[1]);
      const runout = shuffle(rest, rng).slice(0, 5 - board.length);
      const fullBoard = [...board, ...runout];
      const hs = evaluate7Fast([...hole, ...fullBoard]);
      const vs = evaluate7Fast([...vh, ...fullBoard]);
      if (hs > vs) wins++;
      else if (hs === vs) ties++;
      total++;
    }
    out[key] = total ? (wins + ties * 0.5) / total : 0.5;
  }
  return out;
}

/**
 * Solve a simplified postflop node with regret matching over a
 * check / bet(size1) / bet(size2) root action set.
 *
 * Model:
 *  - Each hand class gets a strength s in [0, 1] from its equity vs the
 *    opponent range.
 *  - Villain's response to a bet is derived from their range strength and the
 *    bet size: stronger ranges call more, larger sizes fold out more.
 *  - Hero's value for checking vs betting comes from a simple one-street EV
 *    with fold equity + equity realization.
 *  - Regret matching mixes hands that are close in EV.
 *
 * This is a transparent approximate GTO training model, not a full game-tree solver.
 */
export function solvePostflop(config) {
  const {
    board = [],
    pot = 6.5,
    stack = 100,
    heroRange = {},
    villainRange = {},
    isIP = true,
    betSizes = [0.33, 0.75],
    iterations = 160,
    seed = 7,
  } = config;
  const rng = seededRng(seed);
  const texture = boardTexture(board);
  const hero = normalizeRange(heroRange);
  const villain = normalizeRange(villainRange);
  if (!board.length || !Object.keys(hero).length || !Object.keys(villain).length) {
    throw new Error("翻后求解需要牌面和双方范围");
  }
  const heroKeys = Object.keys(hero);
  const nodeActions = ["check", ...betSizes.map((s) => `bet:${s}`)];

  // Equity maps per hand class (fast sampled; keeps a solve interactive).
  const heroEq = fastHandEquities(hero, villain, board, rng, 48);
  const villainEq = fastHandEquities(villain, hero, board, rng, 48);

  // Range-vs-range equity for the overall metrics.
  const rangeEq = rangeEquityMatrix(hero, villain, board, 500, rng);
  const heroRangeEq = rangeEq;
  const villainRangeEq = 1 - rangeEq;

  // Range-average strength of the villain (their own equity vs hero).
  const villainStrength = averageStrength(villain, villainEq);
  const heroStrength = averageStrength(hero, heroEq);

  const betSizeOf = (action) => (action.startsWith("bet:") ? Number(action.split(":")[1]) : 0);

  // Villain calling frequency as a function of their strength and bet size.
  // A high equilibrium call frequency makes bluffing expensive (air loses
  // money when called), while value hands profit from betting; medium hands
  // mix. Larger sizes fold out more weak hands, raising call frequency.
  const callFrequencyFor = (size) =>
    clamp(0.88 + (villainStrength - 0.5) * 0.4 + size * 0.08, 0.45, 0.98);

  // Hero's EV (in pot units) for each action given their hand equity `eq`.
  // Checking keeps the pot small but gives the opponent a free chance to
  // improve: it realizes equity at a discount. Betting wins the pot outright
  // on folds and realizes equity against the calling range. Air (eq ~ 0)
  // loses money when it bets and is called, so it prefers to check; strong
  // hands profit from betting; medium hands mix.
  const checkRealization = 0.78 + (isIP ? 0.03 : 0);
  const valueOfAction = (action, eq) => {
    const size = betSizeOf(action);
    if (action === "check") {
      const pressure = 0.04 + Math.max(0, villainStrength - 0.5) * 0.12;
      return pot * eq * (checkRealization - pressure);
    }
    const bet = Math.min(pot * size, stack);
    const callProb = callFrequencyFor(size);
    const foldProb = 1 - callProb;
    // When called, hero realizes equity against villain's continuing range
    // (slightly stronger than the full range), and wins/loses bet.
    const realized = eq * (1 - 0.04 * size);
    const calledValue = realized * (pot + 2 * bet) - bet;
    return foldProb * pot + callProb * calledValue;
  };

  // Regret matching over the root action set for each hand class.
  // Utilities are normalised to pot units and smoothed with a logit-style
  // temperature so hands near an indifference point mix instead of snapping
  // to a pure action.
  const TEMPERATURE = 0.09;
  const regret = Object.fromEntries(heroKeys.map((k) => [k, nodeActions.map(() => 0)]));
  const strategySum = Object.fromEntries(heroKeys.map((k) => [k, nodeActions.map(() => 0)]));

  const iterationsToRun = Math.max(20, Math.min(600, iterations));
  for (let it = 0; it < iterationsToRun; it++) {
    for (const key of heroKeys) {
      const eq = heroEq[key] ?? heroRangeEq;
      const values = nodeActions.map((action) => valueOfAction(action, eq));
      const maxV = Math.max(...values);
      const regrets = regret[key];
      // Softmax over (value - max) / temperature gives a mixed strategy that
      // still converges toward the best response as the iteration count grows.
      const exps = values.map((v) => Math.exp((v - maxV) / (pot * TEMPERATURE)));
      const sumExp = exps.reduce((s, v) => s + v, 0);
      const probs = exps.map((e) => e / sumExp);
      for (let a = 0; a < nodeActions.length; a++) {
        regrets[a] += probs[a];
      }
      const sums = strategySum[key];
      for (let a = 0; a < nodeActions.length; a++) sums[a] += probs[a];
    }
  }

  const strategyByHand = {};
  const overall = Object.fromEntries(nodeActions.map((a) => [a, 0]));
  let weightedTotal = 0;
  for (const key of heroKeys) {
    const sums = strategySum[key];
    const total = sums.reduce((s, v) => s + v, 0) || 1;
    const strat = {};
    for (let a = 0; a < nodeActions.length; a++) strat[nodeActions[a]] = sums[a] / total;
    strategyByHand[key] = strat;
    const w = hero[key] * handKeyWeight(key);
    weightedTotal += w;
    for (const action of nodeActions) overall[action] += strat[action] * w;
  }
  for (const action of nodeActions) overall[action] = weightedTotal ? overall[action] / weightedTotal : 0;

  // EV of the root strategy (weighted over hero range, in BB).
  let heroEV = 0;
  for (const key of heroKeys) {
    const eq = heroEq[key] ?? heroRangeEq;
    const strat = strategyByHand[key];
    let ev = 0;
    for (const action of nodeActions) ev += strat[action] * valueOfAction(action, eq);
    heroEV += ev * hero[key] * handKeyWeight(key);
  }
  heroEV = weightedTotal ? heroEV / weightedTotal : 0;
  const villainEV = pot - heroEV;

  // Exploitability proxy: how much EV a best response could gain by deviating
  // from the mixed strategy, as a fraction of the pot.
  let exploitabilityBB = 0;
  for (const key of heroKeys) {
    const eq = heroEq[key] ?? heroRangeEq;
    const strat = strategyByHand[key];
    const values = nodeActions.map((action) => valueOfAction(action, eq));
    const bestV = Math.max(...values);
    const mixedV = values.reduce((s, v, i) => s + v * strat[nodeActions[i]], 0);
    exploitabilityBB += (bestV - mixedV) * hero[key] * handKeyWeight(key);
  }
  const exploitability = Math.min(0.5, exploitabilityBB / Math.max(1, weightedTotal) / pot);

  const bestResponse = nodeActions.reduce((best, a) => (overall[a] > overall[best] ? a : best), nodeActions[0]);

  return {
    actions: nodeActions,
    overall,
    strategyByHand,
    heroEquity: heroRangeEq,
    villainEquity: villainRangeEq,
    heroEV,
    villainEV,
    pot,
    stack,
    board,
    texture,
    isIP,
    exploitability,
    iterations: iterationsToRun,
    bestAction: bestResponse,
    handEquity: heroEq,
    explanation: buildExplanation(texture, overall, heroRangeEq, isIP),
  };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function averageStrength(range, eqMap) {
  let sum = 0;
  let total = 0;
  for (const [key, w] of Object.entries(range)) {
    const weight = w * handKeyWeight(key);
    sum += (eqMap[key] ?? 0.5) * weight;
    total += weight;
  }
  return total ? sum / total : 0.5;
}

function buildExplanation(texture, overall, equity, isIP) {
  const bet = Object.entries(overall)
    .filter(([a]) => a.startsWith("bet:"))
    .reduce((s, [, p]) => s + p, 0);
  const check = overall.check || 0;
  const parts = [];
  parts.push(`${texture.label}，${isIP ? "有位置" : "无位置"}一方范围权益约 ${(equity * 100).toFixed(1)}%。`);
  if (bet > check + 0.08) parts.push("整体策略偏进攻：高频下注以争取底池并保护权益。");
  else if (check > bet + 0.12) parts.push("整体策略偏控制底池：过牌保留范围强度并诱导对手犯错。");
  else parts.push("整体策略接近混合：下注与过牌频率较均衡。");
  return parts.join(" ");
}

export function evaluateActionEV(strategy, action, pot, equity) {
  const p = strategy[action] || 0;
  const base = pot * equity;
  if (action === "check") return base * 0.72;
  const size = Number(action.split(":")[1] || 0.5);
  const bet = pot * size;
  return (1 - 0.4) * bet * 0 + base + p * bet * 0.35;
}

export function parsePostflopAction(action) {
  if (!action) return { type: "check", size: 0 };
  if (action.startsWith("bet:")) return { type: "bet", size: Number(action.split(":")[1]) };
  if (action.startsWith("raise:")) return { type: "raise", size: Number(action.split(":")[1]) };
  return { type: action, size: 0 };
}

export function gradePostflopChoice(strategy, chosen) {
  const p = strategy[chosen] || 0;
  const best = Object.entries(strategy).sort((a, b) => b[1] - a[1])[0]?.[0] || "check";
  const bestP = strategy[best] || 0;
  let grade;
  if (chosen === best || p >= 0.55) grade = "best";
  else if (p >= 0.2) grade = "ok";
  else grade = "mistake";
  return { grade, chosenProb: p, bestAction: best, bestProb: bestP };
}

export function randomBoard(rng = Math.random) {
  const deck = shuffle(FULL_DECK, rng);
  return { board: [deck[0], deck[1], deck[2]], deck };
}

export function defaultPostflopSpot(kind = "BTN_vs_BB") {
  const board = ["As", "7h", "2c"];
  const presets = {
    BTN_vs_BB: {
      title: "BTN vs BB · A72 彩虹面",
      board,
      pot: 5.5,
      stack: 100,
      isIP: true,
      heroRange: parseRangePreset("22+ A2s+ ATo+ K9s+ KJo+ Q9s+ QJo J9s+ T9s 98s 87s 76s 65s 54s"),
      villainRange: parseRangePreset("22+ A2s+ A2o+ K2s+ K5o+ Q2s+ Q7o+ J4s+ J8o+ T6s+ T8o+ 95s+ 97o+ 85s+ 87o 74s+ 76o 64s+ 54s 43s"),
      betSizes: [0.33, 0.75],
    },
    CO_vs_BTN: {
      title: "CO vs BTN · KQJ 双同花面",
      board: ["Ks", "Qh", "Jh"],
      pot: 6.5,
      stack: 100,
      isIP: false,
      heroRange: parseRangePreset("22+ A2s+ A9o+ K7s+ K9o+ Q7s+ Q9o+ J7s+ J9o+ T8s+ T9o 98s 87s 76s 65s 54s"),
      villainRange: parseRangePreset("22+ A2s+ A2o+ K2s+ K5o+ Q2s+ Q7o+ J4s+ J8o+ T6s+ T8o+ 95s+ 97o+ 85s+ 87o 74s+ 76o 64s+ 54s 43s"),
      betSizes: [0.33, 0.75],
    },
    SB_vs_BB: {
      title: "SB vs BB · 862 同花面",
      board: ["8s", "6s", "2s"],
      pot: 5.5,
      stack: 100,
      isIP: false,
      heroRange: parseRangePreset("22+ A2s+ A2o+ K2s+ K2o+ Q2s+ Q4o+ J2s+ J6o+ T4s+ T7o+ 94s+ 96o+ 84s+ 86o 74s+ 75o 64s+ 54s 53s 43s"),
      villainRange: parseRangePreset("22+ A2s+ A2o+ K2s+ K5o+ Q2s+ Q7o+ J4s+ J8o+ T6s+ T8o+ 95s+ 97o+ 85s+ 87o 74s+ 76o 64s+ 54s 43s"),
      betSizes: [0.25, 0.66],
    },
    UTG_vs_BB: {
      title: "UTG vs BB · QT5 彩虹面",
      board: ["Qs", "Th", "5c"],
      pot: 7.5,
      stack: 100,
      isIP: true,
      heroRange: parseRangePreset("22+ A2s+ AJo+ K9s+ KJo+ Q9s+ QJo J9s+ T9s 98s 87s 76s"),
      villainRange: parseRangePreset("22+ A2s+ A2o+ K2s+ K5o+ Q2s+ Q7o+ J4s+ J8o+ T6s+ T8o+ 95s+ 97o+ 85s+ 87o 74s+ 76o 64s+ 54s 43s"),
      betSizes: [0.33, 0.75],
    },
  };
  return presets[kind] || presets.BTN_vs_BB;
}

export function parseRangePreset(str) {
  return parseSimpleRange(str);
}

export function buildRandomPostflopScenario(rng = Math.random) {
  const presets = ["BTN_vs_BB", "CO_vs_BTN", "SB_vs_BB", "UTG_vs_BB"];
  const kind = presets[Math.floor(rng() * presets.length)];
  const preset = defaultPostflopSpot(kind);
  const deck = shuffle(FULL_DECK.filter((c) => !preset.board.includes(c)), rng);
  const heroCards = [deck[0], deck[1]];
  const key = handKey(heroCards);
  const strategy = solvePostflop({
    board: preset.board,
    pot: preset.pot,
    stack: preset.stack,
    heroRange: preset.heroRange,
    villainRange: preset.villainRange,
    isIP: preset.isIP,
    betSizes: preset.betSizes,
    iterations: 140,
    seed: Math.floor(rng() * 1e9) + 1,
  });
  return {
    kind,
    preset,
    heroCards,
    handKey: key,
    strategy,
    strategyForHand: strategy.strategyByHand[key] || strategy.overall,
  };
}

export function postflopSpotKinds() {
  return ["BTN_vs_BB", "CO_vs_BTN", "SB_vs_BB", "UTG_vs_BB"].map((kind) => ({ kind, ...defaultPostflopSpot(kind) }));
}
