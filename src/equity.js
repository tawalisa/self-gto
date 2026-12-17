import { RANKS, FULL_DECK, handKey, shuffle } from "./cards.js";
import { evaluate7 } from "./evaluator.js";

const SUITS = ["s", "h", "d", "c"];
const ALL_RANKS = RANKS;

function validCombo(combo, boardSet) {
  const c1 = combo.slice(0, 2);
  const c2 = combo.slice(2, 4);
  if (boardSet.has(c1) || boardSet.has(c2)) return false;
  return c1 !== c2;
}

function countCategory(score) {
  return Math.floor(score / 1_000_000);
}

// Fast 7-card evaluator specialized to the board + 2 hole cards, returning a sortable score.
function evaluate7Local(cards) {
  return evaluate7(cards);
}

function expandRange(rangeMap, deadCards) {
  const dead = new Set(deadCards);
  const combos = [];
  for (const [key, weight] of Object.entries(rangeMap)) {
    if (!(weight > 0)) continue;
    const r1 = key[0];
    const r2 = key[1];
    if (r1 === r2) {
      for (let i = 0; i < 4; i++) {
        for (let j = i + 1; j < 4; j++) {
          const combo = r1 + SUITS[i] + r2 + SUITS[j];
          if (validCombo(combo, dead)) combos.push({ combo, weight });
        }
      }
    } else {
      const suited = key[2] === "s";
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 4; j++) {
          if ((i === j) !== suited) continue;
          const combo = r1 + SUITS[i] + r2 + SUITS[j];
          if (validCombo(combo, dead)) combos.push({ combo, weight });
        }
      }
    }
  }
  return combos;
}

function scoreCombo(combo, board) {
  return evaluate7Local([combo.slice(0, 2), combo.slice(2, 4), ...board]);
}

export function equityVsRange(holeCards, board, villainRange) {
  const dead = [...holeCards, ...board];
  const villainCombos = expandRange(villainRange, dead);
  if (!villainCombos.length) return 0.5;
  const boardCards = board.length === 5 ? board : null;
  const known = [...holeCards, ...board];
  const remainingDeck = FULL_DECK.filter((c) => !known.includes(c));

  // Pre-compute each villain combo's two hole cards once.
  const villainHoles = villainCombos.map((v) => [v.combo.slice(0, 2), v.combo.slice(2, 4)]);

  const heroFull = boardCards ? [...holeCards, ...boardCards] : null;
  const heroScore = heroFull ? evaluate7Local(heroFull) : null;
  const villainFullScores = boardCards ? villainHoles.map((vh) => evaluate7Local([...vh, ...boardCards])) : null;

  let wins = 0;
  let ties = 0;
  let total = 0;

  if (boardCards) {
    for (let i = 0; i < villainCombos.length; i++) {
      const w = villainCombos[i].weight;
      const vs = villainFullScores[i];
      if (heroScore > vs) wins += w;
      else if (heroScore === vs) ties += w;
      total += w;
    }
  } else if (board.length === 3) {
    // Turn + river runouts: evaluate once per runout, then score the sampled
    // villain range against it (avoids 990 * rangeSize evaluations per hand).
    for (let a = 0; a < remainingDeck.length; a++) {
      for (let b = a + 1; b < remainingDeck.length; b++) {
        const ca = remainingDeck[a];
        const cb = remainingDeck[b];
        const fullBoard = [...board, ca, cb];
        const hs = evaluate7Local([...holeCards, ...fullBoard]);
        for (let i = 0; i < villainCombos.length; i++) {
          const vCards = villainHoles[i];
          if (vCards[0] === ca || vCards[0] === cb || vCards[1] === ca || vCards[1] === cb) continue;
          const vs = evaluate7Local([...vCards, ...fullBoard]);
          if (hs > vs) wins += villainCombos[i].weight;
          else if (hs === vs) ties += villainCombos[i].weight;
          total += villainCombos[i].weight;
        }
      }
    }
  } else if (board.length === 4) {
    // River runouts (45)
    for (const river of remainingDeck) {
      const fullBoard = [...board, river];
      const hs = evaluate7Local([...holeCards, ...fullBoard]);
      for (let i = 0; i < villainCombos.length; i++) {
        const vCards = villainHoles[i];
        if (vCards[0] === river || vCards[1] === river) continue;
        const vs = evaluate7Local([...vCards, ...fullBoard]);
        if (hs > vs) wins += villainCombos[i].weight;
        else if (hs === vs) ties += villainCombos[i].weight;
        total += villainCombos[i].weight;
      }
    }
  } else {
    return 0.5;
  }

  if (total <= 0) return 0.5;
  return (wins + ties * 0.5) / total;
}

export function equityVsRangeMonteCarlo(holeCards, board, villainRange, iterations = 600, rng = Math.random) {
  if (board.length >= 4) return equityVsRange(holeCards, board, villainRange);
  const dead = [...holeCards, ...board];
  const villainCombos = expandRange(villainRange, dead);
  if (!villainCombos.length) return 0.5;
  const known = new Set(dead);
  const deck = FULL_DECK.filter((c) => !known.has(c));
  const villainHoles = villainCombos.map((v) => [v.combo.slice(0, 2), v.combo.slice(2, 4)]);
  let wins = 0;
  let ties = 0;
  let total = 0;
  for (let it = 0; it < iterations; it++) {
    const v = villainCombos[Math.floor(rng() * villainCombos.length)];
    const vCards = villainHoles[Math.floor(rng() * villainHoles.length)] || [v.combo.slice(0, 2), v.combo.slice(2, 4)];
    const rest = deck.filter((c) => !vCards.includes(c));
    const runout = shuffle(rest, rng).slice(0, 5 - board.length);
    const fullBoard = [...board, ...runout];
    const hs = evaluate7Local([...holeCards, ...fullBoard]);
    const vs = evaluate7Local([...vCards, ...fullBoard]);
    if (hs > vs) wins += v.weight;
    else if (hs === vs) ties += v.weight;
    total += v.weight;
  }
  return (wins + ties * 0.5) / total;
}

export function rangeEquityMatrix(rangeA, rangeB, board, iterations = 400, rng = Math.random) {
  const dead = board;
  const aCombos = expandRange(rangeA, dead);
  const bCombos = expandRange(rangeB, dead);
  if (!aCombos.length || !bCombos.length) return 0.5;
  const known = new Set(board);
  const deck = FULL_DECK.filter((c) => !known.has(c));
  let wins = 0;
  let ties = 0;
  let total = 0;
  for (let it = 0; it < iterations; it++) {
    const a = aCombos[Math.floor(rng() * aCombos.length)];
    const b = bCombos[Math.floor(rng() * bCombos.length)];
    const aCards = [a.combo.slice(0, 2), a.combo.slice(2, 4)];
    const bCards = [b.combo.slice(0, 2), b.combo.slice(2, 4)];
    if (aCards[0] === bCards[0] || aCards[0] === bCards[1] || aCards[1] === bCards[0] || aCards[1] === bCards[1]) continue;
    const rest = deck.filter((c) => !aCards.includes(c) && !bCards.includes(c));
    const runout = shuffle(rest, rng).slice(0, 5 - board.length);
    const fullBoard = [...board, ...runout];
    const as = evaluate7Local([...aCards, ...fullBoard]);
    const bs = evaluate7Local([...bCards, ...fullBoard]);
    const w = a.weight * b.weight;
    if (as > bs) wins += w;
    else if (as === bs) ties += w;
    total += w;
  }
  if (total <= 0) return 0.5;
  return (wins + ties * 0.5) / total;
}

export function boardTexture(board) {
  const rankCounts = {};
  const suitCounts = {};
  for (const c of board) {
    rankCounts[c[0]] = (rankCounts[c[0]] || 0) + 1;
    suitCounts[c[1]] = (suitCounts[c[1]] || 0) + 1;
  }
  const paired = Object.values(rankCounts).some((n) => n >= 2);
  const trips = Object.values(rankCounts).some((n) => n >= 3);
  const flushPossible = Object.values(suitCounts).some((n) => n >= 3);
  const twoTone = Object.values(suitCounts).some((n) => n === 2);
  const connected = board.length >= 3 && new Set(board.map((c) => c[0])).size <= board.length - 1;
  return {
    paired,
    trips,
    flushPossible,
    twoTone,
    connected,
    wet: flushPossible || connected,
    label: paired ? "配对牌面" : flushPossible ? "同花听牌面" : connected ? "连接牌面" : "干燥牌面",
  };
}

export function estimateCategory(holeCards, board) {
  const cards = [...holeCards, ...board];
  if (cards.length < 5) return { made: 0, draw: 0, name: "高牌" };
  const score = evaluate7Local(cards.slice(0, 7));
  return { made: countCategory(score), draw: 0, name: "成牌" };
}
