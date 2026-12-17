export const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"];
export const SUITS = ["s", "h", "d", "c"];
export const SUIT_SYMBOLS = { s: "♠", h: "♥", d: "♦", c: "♣" };
export const RANK_LABELS = { T: "10", J: "J", Q: "Q", K: "K", A: "A" };

export const FULL_DECK = RANKS.flatMap((r) => SUITS.map((s) => r + s));

export function makeDeck(excluded = []) {
  const used = new Set(excluded);
  return FULL_DECK.filter((c) => !used.has(c));
}

export function shuffle(array, rng = Math.random) {
  const a = array.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function rankOf(card) {
  return RANKS.indexOf(card[0]);
}

export function suitOf(card) {
  return card[1];
}

export function cardLabel(card) {
  if (!card) return "";
  return `${RANK_LABELS[card[0]] || card[0]}${SUIT_SYMBOLS[card[1]] || card[1]}`;
}

export function handKey(cards) {
  if (!cards || cards.length !== 2) return "";
  const [a, b] = cards.slice().sort((x, y) => rankOf(y) - rankOf(x));
  if (a[0] === b[0]) return `${a[0]}${b[0]}`;
  return `${a[0]}${b[0]}${a[1] === b[1] ? "s" : "o"}`;
}

export function comboToHandKey(combo) {
  const cards = [combo.slice(0, 2), combo.slice(2, 4)];
  return handKey(cards);
}

export function handKeyCards(key) {
  const r1 = key[0];
  const r2 = key[1];
  if (r1 === r2) {
    const out = [];
    for (let i = 0; i < SUITS.length; i++) {
      for (let j = i + 1; j < SUITS.length; j++) out.push(r1 + SUITS[i] + r2 + SUITS[j]);
    }
    return out;
  }
  const out = [];
  for (const s1 of SUITS) {
    for (const s2 of SUITS) {
      if (key[2] === "s" && s1 !== s2) continue;
      if (key[2] === "o" && s1 === s2) continue;
      out.push(r1 + s1 + r2 + s2);
    }
  }
  return out;
}

export function handKeyCount(key) {
  if (key[0] === key[1]) return 6;
  return key[2] === "s" ? 4 : 12;
}

export function allHandKeys() {
  const keys = [];
  for (let i = RANKS.length - 1; i >= 0; i--) {
    for (let j = RANKS.length - 1; j >= 0; j--) {
      if (i === j) keys.push(RANKS[i] + RANKS[j]);
      else if (i > j) keys.push(RANKS[i] + RANKS[j] + "s");
      else keys.push(RANKS[j] + RANKS[i] + "o");
    }
  }
  return keys;
}

export function expandRange(rangeMap, weights = {}, deadCards = []) {
  const dead = new Set(deadCards);
  const combos = [];
  for (const key of allHandKeys()) {
    const weight = weights[key] ?? rangeMap[key] ?? 0;
    if (weight <= 0) continue;
    for (const combo of handKeyCards(key)) {
      if (dead.has(combo.slice(0, 2)) || dead.has(combo.slice(2, 4))) continue;
      combos.push({ combo, key, weight });
    }
  }
  return combos;
}

export function rangePercent(weights) {
  let total = 0;
  for (const key of allHandKeys()) total += (weights[key] || 0) * handKeyCount(key);
  return total / 1326;
}

export function comboKeyOfCards(cards) {
  return handKey(cards);
}

export function cardsFromCombo(combo) {
  return [combo.slice(0, 2), combo.slice(2, 4)];
}
