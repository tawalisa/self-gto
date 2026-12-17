import { rankOf } from "./cards.js";

const CATEGORY = {
  HIGH_CARD: 0,
  PAIR: 1,
  TWO_PAIR: 2,
  TRIPS: 3,
  STRAIGHT: 4,
  FLUSH: 5,
  FULL_HOUSE: 6,
  QUADS: 7,
  STRAIGHT_FLUSH: 8,
};

export const CATEGORY_NAMES = [
  "高牌",
  "一对",
  "两对",
  "三条",
  "顺子",
  "同花",
  "葫芦",
  "四条",
  "同花顺",
];

export const CATEGORY_NAMES_EN = [
  "High Card",
  "One Pair",
  "Two Pair",
  "Three of a Kind",
  "Straight",
  "Flush",
  "Full House",
  "Four of a Kind",
  "Straight Flush",
];

function straightHigh(rankMask) {
  if ((rankMask & (1 << 12)) && (rankMask & (1 << 11)) && (rankMask & (1 << 10)) && (rankMask & (1 << 9)) && (rankMask & (1 << 8))) {
    return 12;
  }
  if ((rankMask & (1 << 12)) && (rankMask & (1 << 11)) && (rankMask & (1 << 10)) && (rankMask & (1 << 9)) && (rankMask & 1)) {
    return 12;
  }
  return -1;
}

function bestStraightHigh(rankMask) {
  // Check A-high first, then 5-high wheel, then K-high down to 6-high.
  if (straightHigh(rankMask) === 12) {
    if (rankMask & (1 << 8)) return 12;
    if (rankMask & 1) return 12;
  }
  for (let high = 12; high >= 4; high--) {
    const mask = 0b11111 << (high - 4);
    if ((rankMask & mask) === mask) return high;
  }
  return -1;
}

function evaluate5(cards) {
  const ranks = cards.map((c) => rankOf(c));
  const counts = new Map();
  for (const r of ranks) counts.set(r, (counts.get(r) || 0) + 1);
  const grouped = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const flush = cards.every((c) => c[1] === cards[0][1]);
  const uniqueRanks = [...new Set(ranks)].sort((a, b) => b - a);
  let straightHigh = -1;
  if (uniqueRanks.length === 5) {
    if (uniqueRanks[0] - uniqueRanks[4] === 4) straightHigh = uniqueRanks[0];
    else if (uniqueRanks[0] === 12 && uniqueRanks[1] === 3 && uniqueRanks[4] === 0) straightHigh = 3;
  }

  let category;
  let kickers;
  if (flush && straightHigh >= 0) {
    category = CATEGORY.STRAIGHT_FLUSH;
    kickers = [straightHigh];
  } else if (grouped[0][1] === 4) {
    category = CATEGORY.QUADS;
    kickers = [grouped[0][0], grouped[1][0]];
  } else if (grouped[0][1] === 3 && grouped[1][1] === 2) {
    category = CATEGORY.FULL_HOUSE;
    kickers = [grouped[0][0], grouped[1][0]];
  } else if (flush) {
    category = CATEGORY.FLUSH;
    kickers = uniqueRanks;
  } else if (straightHigh >= 0) {
    category = CATEGORY.STRAIGHT;
    kickers = [straightHigh];
  } else if (grouped[0][1] === 3) {
    category = CATEGORY.TRIPS;
    kickers = [grouped[0][0], grouped[1][0], grouped[2][0]];
  } else if (grouped[0][1] === 2 && grouped[1][1] === 2) {
    category = CATEGORY.TWO_PAIR;
    kickers = [grouped[0][0], grouped[1][0], grouped[2][0]];
  } else if (grouped[0][1] === 2) {
    category = CATEGORY.PAIR;
    kickers = [grouped[0][0], grouped[1][0], grouped[2][0], grouped[3][0]];
  } else {
    category = CATEGORY.HIGH_CARD;
    kickers = uniqueRanks;
  }
  let score = category * 1_000_000;
  for (let i = 0; i < kickers.length; i++) score += kickers[i] * Math.pow(15, 4 - i);
  return score;
}

const RANK_INDEX = {};
for (let i = 0; i < 13; i++) RANK_INDEX["23456789TJQKA"[i]] = i;
const SUIT_INDEX = { s: 0, h: 1, d: 2, c: 3 };
const STRAIGHT_MASKS = [];
for (let hi = 12; hi >= 4; hi--) STRAIGHT_MASKS.push([hi, 0b11111 << (hi - 4)]);
const KICKER_WEIGHTS = [50625, 3375, 225, 15, 1];

export function evaluate7(cards) {
  if (cards.length !== 7) throw new Error("evaluate7 expects 7 cards");
  let rankMask = 0;
  const suitCounts = [0, 0, 0, 0];
  const suitMasks = [0, 0, 0, 0];
  const rankCounts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 7; i++) {
    const c = cards[i];
    const r = RANK_INDEX[c[0]];
    const s = SUIT_INDEX[c[1]];
    rankMask |= 1 << r;
    suitCounts[s]++;
    suitMasks[s] |= 1 << r;
    rankCounts[r]++;
  }
  let flushSuit = -1;
  for (let s = 0; s < 4; s++) if (suitCounts[s] >= 5) flushSuit = s;
  if (flushSuit >= 0) {
    const fm = suitMasks[flushSuit];
    for (let i = 0; i < STRAIGHT_MASKS.length; i++) {
      const [hi, mask] = STRAIGHT_MASKS[i];
      if ((fm & mask) === mask) return 8_000_000 + hi * 50_625;
    }
    if ((fm & 0x100f) === 0x100f) return 8_000_000 + 3 * 50_625;
  }
  let quad = -1;
  const trips = [];
  const pairs = [];
  for (let r = 12; r >= 0; r--) {
    const n = rankCounts[r];
    if (n === 4) quad = r;
    else if (n === 3) trips.push(r);
    else if (n === 2) pairs.push(r);
  }
  if (quad >= 0) {
    let k = 12;
    while (k >= 0 && (k === quad || rankCounts[k] === 0)) k--;
    return 7_000_000 + quad * 50_625 + k * 3_375;
  }
  if (trips.length >= 1 && (trips.length >= 2 || pairs.length >= 1)) {
    const t = trips[0];
    const p = trips.length >= 2 ? trips[1] : pairs[0];
    return 6_000_000 + t * 50_625 + p * 3_375;
  }
  let straightHigh = -1;
  for (let i = 0; i < STRAIGHT_MASKS.length; i++) {
    const [hi, mask] = STRAIGHT_MASKS[i];
    if ((rankMask & mask) === mask) {
      straightHigh = hi;
      break;
    }
  }
  if (straightHigh < 0 && (rankMask & 0x100f) === 0x100f) straightHigh = 3;
  if (flushSuit >= 0) {
    const fm = suitMasks[flushSuit];
    let score = 5_000_000;
    let need = 5;
    for (let r = 12; r >= 0 && need > 0; r--) {
      if (fm & (1 << r)) {
        score += r * KICKER_WEIGHTS[5 - need];
        need--;
      }
    }
    return score;
  }
  if (straightHigh >= 0) return 4_000_000 + straightHigh * 50_625;
  if (trips.length >= 1) {
    let score = 3_000_000 + trips[0] * 50_625;
    let k = 0;
    for (let r = 12; r >= 0 && k < 2; r--) {
      if (r !== trips[0] && rankCounts[r] >= 1) {
        score += r * (k === 0 ? 3_375 : 225);
        k++;
      }
    }
    return score;
  }
  if (pairs.length >= 2) {
    const [a, b] = pairs;
    let k = 12;
    while (k >= 0 && (k === a || k === b || rankCounts[k] === 0)) k--;
    return 2_000_000 + a * 50_625 + b * 3_375 + k * 225;
  }
  if (pairs.length === 1) {
    let score = 1_000_000 + pairs[0] * 50_625;
    let k = 0;
    for (let r = 12; r >= 0 && k < 3; r--) {
      if (r !== pairs[0] && rankCounts[r] >= 1) {
        score += r * (k === 0 ? 3_375 : k === 1 ? 225 : 15);
        k++;
      }
    }
    return score;
  }
  let score = 0;
  let k = 0;
  for (let r = 12; r >= 0 && k < 5; r--) {
    if (rankCounts[r] >= 1) {
      score += r * KICKER_WEIGHTS[k];
      k++;
    }
  }
  return score;
}

export function evaluate7Fast(cards) {
  return evaluate7(cards);
}

export function categoryOf(score) {
  return Math.floor(score / 1_000_000);
}

export function categoryName(score, english = false) {
  const c = categoryOf(score);
  return english ? CATEGORY_NAMES_EN[c] : CATEGORY_NAMES[c];
}

export function scoreTuple(score) {
  return [
    Math.floor(score / 1_000_000),
    Math.floor((score % 1_000_000) / 50_625),
    Math.floor((score % 50_625) / 3_375),
    Math.floor((score % 3_375) / 225),
    Math.floor((score % 225) / 15),
    score % 15,
  ];
}

export function compareScores(a, b) {
  return a === b ? 0 : a > b ? 1 : -1;
}

export function fullHouseScore(tripsRank, pairRank) {
  return CATEGORY.FULL_HOUSE * 1_000_000 + tripsRank * 50_625 + pairRank * 3_375;
}

export function quadsScore(quadRank, kickerRank) {
  return CATEGORY.QUADS * 1_000_000 + quadRank * 50_625 + kickerRank * 3_375;
}

export function tripsScore(tripsRank, k1, k2) {
  return CATEGORY.TRIPS * 1_000_000 + tripsRank * 50_625 + k1 * 3_375 + k2 * 225;
}

export function twoPairScore(highPair, lowPair, kicker) {
  return CATEGORY.TWO_PAIR * 1_000_000 + highPair * 50_625 + lowPair * 3_375 + kicker * 225;
}

export function pairScore(pairRank, k1, k2, k3) {
  return CATEGORY.PAIR * 1_000_000 + pairRank * 50_625 + k1 * 3_375 + k2 * 225 + k3 * 15;
}

export function highCardScore(k1, k2, k3, k4, k5) {
  return CATEGORY.HIGH_CARD * 1_000_000 + k1 * 50_625 + k2 * 3_375 + k3 * 225 + k4 * 15 + k5;
}

export function flushScore(ranks) {
  let s = CATEGORY.FLUSH * 1_000_000;
  const weights = [50_625, 3_375, 225, 15, 1];
  for (let i = 0; i < 5; i++) s += ranks[i] * weights[i];
  return s;
}

export function straightScore(high) {
  return CATEGORY.STRAIGHT * 1_000_000 + high * 50_625;
}

export function straightFlushScore(high) {
  return CATEGORY.STRAIGHT_FLUSH * 1_000_000 + high * 50_625;
}

export function categoryScore(category, ...kickers) {
  let s = category * 1_000_000;
  const weights = [50_625, 3_375, 225, 15, 1];
  for (let i = 0; i < kickers.length; i++) s += kickers[i] * weights[i];
  return s;
}

export function evaluateBestName(cards) {
  const score = evaluate7(cards);
  return categoryName(score);
}

export function evaluateCards5(cards) {
  return evaluate5(cards);
}

export function bestHandDescription(cards) {
  const score = evaluate7(cards);
  const c = categoryOf(score);
  const name = CATEGORY_NAMES[c];
  return name;
}

export function isMadeHand(score) {
  return categoryOf(score) >= CATEGORY.PAIR;
}

export function isStrongMadeHand(score) {
  return categoryOf(score) >= CATEGORY.TWO_PAIR;
}

export function isStraightOrBetter(score) {
  return categoryOf(score) >= CATEGORY.STRAIGHT;
}

export function isFlushOrBetter(score) {
  return categoryOf(score) >= CATEGORY.FLUSH;
}

export function drawCategory(hole, board, turn = null) {
  const cards = [...hole, ...board, ...(turn ? [turn] : [])];
  const counts = {};
  for (const c of cards) counts[c[1]] = (counts[c[1]] || 0) + 1;
  return {
    flushDraw: Object.values(counts).some((n) => n === 4),
    straightDraw: false,
  };
}
