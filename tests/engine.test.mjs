import test from "node:test";
import assert from "node:assert/strict";
import { RANKS, handKey, handKeyCards, expandRange, rangePercent, allHandKeys } from "../src/cards.js";
import { evaluate7, categoryName, CATEGORY_NAMES } from "../src/evaluator.js";
import { equityVsRange, equityVsRangeMonteCarlo, rangeEquityMatrix, boardTexture } from "../src/equity.js";
import { getPreflopSpot, preflopRangeSummary, preflopSpotList, scorePreflopChoice, bestAction } from "../src/preflopRanges.js";
import { solvePostflop, gradePostflopChoice, parseRangePreset, defaultPostflopSpot } from "../src/solver.js";

test("handKey classifies pairs, suited and offsuit", () => {
  assert.equal(handKey(["As", "Ah"]), "AA");
  assert.equal(handKey(["As", "Ks"]), "AKs");
  assert.equal(handKey(["As", "Kh"]), "AKo");
  assert.equal(handKey(["2c", "7d"]), "72o");
  assert.equal(handKeyCards("AA").length, 6);
  assert.equal(handKeyCards("AKs").length, 4);
  assert.equal(handKeyCards("AKo").length, 12);
  assert.equal(allHandKeys().length, 169);
});

test("range expansion respects dead cards", () => {
  const combos = expandRange({ AA: 1 }, {}, ["As", "Ah"]);
  assert.equal(combos.length, 1);
  assert.equal(combos[0].combo, "AdAc");
  const pct = rangePercent({ AA: 1, KK: 1 });
  assert.ok(Math.abs(pct - 12 / 1326) < 1e-9);
});

test("seven-card evaluator ranks core categories", () => {
  const sf = evaluate7(["As", "Ks", "Qs", "Js", "Ts", "2c", "3d"]);
  assert.equal(categoryName(sf), "同花顺");
  const quads = evaluate7(["Ah", "As", "Ad", "Ac", "Ks", "Qd", "2c"]);
  assert.equal(categoryName(quads), "四条");
  const full = evaluate7(["Kh", "Ks", "Kd", "Qc", "Qd", "7h", "2c"]);
  assert.equal(categoryName(full), "葫芦");
  const flush = evaluate7(["Ah", "9h", "6h", "3h", "2h", "Ks", "Qd"]);
  assert.equal(categoryName(flush), "同花");
  const straight = evaluate7(["9c", "8d", "7h", "6s", "5c", "As", "Kd"]);
  assert.equal(categoryName(straight), "顺子");
  const wheel = evaluate7(["Ac", "2d", "3h", "4s", "5c", "9d", "Kh"]);
  assert.equal(categoryName(wheel), "顺子");
  const trips = evaluate7(["8h", "8s", "8d", "Kc", "Qd", "2s", "3c"]);
  assert.equal(categoryName(trips), "三条");
  const twoPair = evaluate7(["Kh", "Ks", "7d", "7c", "As", "3d", "2c"]);
  assert.equal(categoryName(twoPair), "两对");
  const pair = evaluate7(["Ah", "As", "Kd", "Qc", "9s", "3d", "2c"]);
  assert.equal(categoryName(pair), "一对");
  const high = evaluate7(["Ah", "Kd", "Qc", "9s", "7d", "3c", "2h"]);
  assert.equal(categoryName(high), "高牌");
  assert.ok(sf > quads && quads > full && full > flush && flush > straight && straight > trips && trips > twoPair && twoPair > pair && pair > high);
});

test("equity calculation returns sane values", () => {
  // AA on a dry K-high flop vs KK+QQ: villain already has a set with KK, so
  // hero is drawing thin; equity must be small but non-zero (backdoor equity).
  const eq = equityVsRange(["As", "Ah"], ["Ks", "Kh", "Qd"], { KK: 1, QQ: 1 });
  assert.ok(eq > 0.05 && eq < 0.3, `AA equity ${eq}`);
  const board = ["Ks", "Qs", "Js", "Ts", "2d"];
  const royal = equityVsRange(["As", "Kh"], board, { QQ: 1 });
  assert.ok(royal > 0.99, `royal equity ${royal}`);
  const texture = boardTexture(["As", "7s", "2s"]);
  assert.equal(texture.flushPossible, true);
  const matrixEq = rangeEquityMatrix({ AA: 1, KK: 1 }, { QQ: 1, JJ: 1 }, ["2c", "7d", "9h"], 80);
  assert.ok(matrixEq > 0.5 && matrixEq < 1);
});

test("equity enumeration matches monte carlo and respects board", () => {
  const board = ["As", "7h", "2c"];
  // 22 has flopped a set against QQ's overpair -> dominant.
  const setEquity = equityVsRange(["2s", "2h"], board, { QQ: 1 });
  assert.ok(setEquity > 0.85, `22 vs QQ equity ${setEquity}`);
  // AA is a huge overpair against QQ on this dry board.
  const overpair = equityVsRange(["As", "Ah"], board, { QQ: 1 });
  assert.ok(overpair > 0.85, `AA vs QQ equity ${overpair}`);
  // Exact enumeration must agree with sampling.
  const mc = equityVsRangeMonteCarlo(["As", "Ah"], board, { QQ: 1 }, 20000);
  assert.ok(Math.abs(overpair - mc) < 0.02, `exact ${overpair} vs mc ${mc}`);
  // A five-card board compares directly (no runouts).
  const river = equityVsRange(["As", "Kh"], ["Ks", "Qs", "Js", "Ts", "2d"], { QQ: 1 });
  assert.ok(river > 0.99, `royal on river ${river}`);
});

test("range preset parsing expands shorthand notation", () => {
  const preset = parseRangePreset("22+ A2s+ K9s+ AJo+");
  // 22+ -> 13 pairs, A2s+ -> 12 suited, K9s+ -> 4 suited, AJo+ -> 3 offsuit.
  assert.equal(Object.keys(preset).length, 13 + 12 + 4 + 3);
  assert.ok(preset.AA === 1 && preset.AKs === 1 && preset.AKo === 1 && preset.A5s === 1);
  assert.ok(preset["22"] === 1 && preset["AA"] === 1 && preset["TT"] === 1);
  assert.ok(preset["32"] === undefined, "22+ must not include hands weaker than 22");
  assert.ok(preset.A9s === 1 && preset.A8s === 1);
  assert.ok(preset.K9s === 1 && preset.KTs === 1);
  assert.ok(preset.AJo === 1 && preset.AQo === 1);
});

test("preflop spots generate normalized strategies", () => {
  const spot = getPreflopSpot("BTN", "open");
  assert.deepEqual(Object.keys(spot.strategyByHand).length, 169);
  const aa = spot.strategyByHand.AA;
  assert.equal(aa.raise, 1);
  const sum = preflopRangeSummary(spot);
  const total = Object.values(sum).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(total - 1) < 1e-9);
  assert.ok(sum.raise > 0.3);
  const spots = preflopSpotList();
  assert.ok(spots.length > 20);
  const vs = getPreflopSpot("BB", "vs_open", "CO");
  assert.ok(Object.keys(vs.strategyByHand).length === 169);
  const result = scorePreflopChoice({ raise: 0.9, fold: 0.1 }, "fold");
  assert.equal(result.grade, "mistake");
  assert.equal(result.bestAction, "raise");
});

test("postflop solver produces coherent mixed strategies", () => {
  const preset = defaultPostflopSpot("BTN_vs_BB");
  const solution = solvePostflop({
    board: preset.board,
    pot: preset.pot,
    stack: preset.stack,
    heroRange: preset.heroRange,
    villainRange: preset.villainRange,
    isIP: preset.isIP,
    betSizes: preset.betSizes,
    iterations: 60,
    seed: 3,
  });
  assert.ok(solution.actions.includes("check"));
  assert.ok(solution.actions.some((a) => a.startsWith("bet:")));
  const total = Object.values(solution.overall).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(total - 1) < 1e-9);
  assert.ok(solution.heroEquity > 0 && solution.heroEquity < 1);
  assert.ok(solution.heroEV > 0);
  assert.ok(solution.exploitability >= 0 && solution.exploitability <= 1);
  const hand = Object.keys(solution.strategyByHand)[0];
  const hTotal = Object.values(solution.strategyByHand[hand]).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(hTotal - 1) < 1e-9);
  const grade = gradePostflopChoice(solution.overall, "check");
  assert.ok(["best", "ok", "mistake"].includes(grade.grade));
  const parsed = parseRangePreset("AA KK AKs AKo");
  assert.equal(Object.keys(parsed).length, 4);
});

test("postflop solver mixes actions and differentiates hands", () => {
  const preset = defaultPostflopSpot("BTN_vs_BB");
  const solution = solvePostflop({
    board: preset.board,
    pot: preset.pot,
    stack: preset.stack,
    heroRange: preset.heroRange,
    villainRange: preset.villainRange,
    isIP: preset.isIP,
    betSizes: preset.betSizes,
    iterations: 180,
    seed: 11,
  });
  // Overall strategy must be a genuine mix, not a single action at 100%.
  const values = Object.values(solution.overall);
  assert.ok(Math.max(...values) < 0.95, `max action ${Math.max(...values)}`);
  assert.ok(Math.max(...values) > 0.2, `max action ${Math.max(...values)}`);
  // Different hands must get different recommendations.
  const strong = solution.strategyByHand.AA;
  const weak = solution.strategyByHand.T9s;
  assert.ok(strong && weak, "expected AA and T9s in the solver range");
  assert.notDeepEqual(
    Object.values(strong).map((v) => Math.round(v * 100)),
    Object.values(weak).map((v) => Math.round(v * 100))
  );
  // At least one hand should show a mixed line.
  const mixed = Object.values(solution.strategyByHand).some((s) => {
    const arr = Object.values(s);
    return arr.some((v) => v > 0.05 && v < 0.95);
  });
  assert.ok(mixed, "expected at least one mixed hand strategy");
  // Per-hand equity map should be populated and spread out.
  const equities = Object.values(solution.handEquity);
  assert.ok(equities.length > 20);
  assert.ok(Math.max(...equities) - Math.min(...equities) > 0.3, "equity map should spread");
});
