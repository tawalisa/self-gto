import { makeDeck, shuffle, handKey } from "./cards.js";
import { bestAction, getPreflopSpot, preflopSpotList, scorePreflopChoice, strategyForHand } from "./preflopRanges.js";

export function randomPreflopSpot(rng = Math.random) {
  const spots = preflopSpotList();
  const chosen = spots[Math.floor(rng() * spots.length)];
  return getPreflopSpot(chosen.position, chosen.spotType, chosen.opener);
}

export function dealPreflopScenario(spot, rng = Math.random) {
  const deck = shuffle(makeDeck(), rng);
  const heroCards = [deck[0], deck[1]];
  const board = [deck[2], deck[3], deck[4]];
  const key = handKey(heroCards);
  const strategy = strategyForHand(spot, key);
  return {
    spot,
    heroCards,
    board,
    handKey: key,
    strategy,
    best: bestAction(strategy),
  };
}

export function gradePreflop(scenario, chosen) {
  return scorePreflopChoice(scenario.strategy, chosen);
}

export function preflopHandEVGuess(strategy, pot = 3.5) {
  // 仅用于 UI 的粗略说明，不是精确 EV：用最优动作概率和范围位置做一个展示性估计。
  const bestP = Math.max(...Object.values(strategy));
  return pot * 0.5 * bestP;
}
