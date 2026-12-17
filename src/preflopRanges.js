import { RANKS, allHandKeys, handKey, handKeyCount, expandRange, rangePercent } from "./cards.js";
import { POSITIONS } from "./poker.js";

function rngExpand(str) {
  const out = [];
  for (const part of str.trim().split(/\s+/)) {
    if (!part) continue;
    const m = part.match(/^([2-9TJQKA])([2-9TJQKA])([+-])$/);
    if (m) {
      const hi = RANKS.indexOf(m[1]);
      const lo = RANKS.indexOf(m[2]);
      const step = m[3] === "+" ? 1 : -1;
      if (step === 1) {
        for (let r = lo; r <= hi; r++) out.push(m[1] + RANKS[r]);
      } else {
        for (let r = lo; r >= hi; r--) out.push(m[1] + RANKS[r]);
      }
      continue;
    }
    out.push(part);
  }
  return out;
}

function setWeights(keys, weights) {
  for (const key of keys) {
    if (weights[key] === undefined) weights[key] = 1;
  }
  return weights;
}

function rangeFromList(list, weight = 1) {
  const w = {};
  for (const key of list) w[key] = weight;
  return w;
}

export function parseSimpleRange(str) {
  // Supports pairs: "22+", "TT-99"; suited: "ATs+", "K9s-K5s"; offsuit: "ATo+", "K9o-K5o"; explicit "A5s", "AK".
  const out = {};
  for (const token of str.trim().split(/\s+/)) {
    if (!token) continue;
    const chars = [...token];
    const rankRe = /^[2-9TJQKA]$/;
    if (chars.length === 3 && chars[2] === "+" && rankRe.test(chars[0]) && rankRe.test(chars[1]) && chars[0] === chars[1]) {
      const r = RANKS.indexOf(chars[0]);
      for (let i = r; i < RANKS.length; i++) out[RANKS[i] + RANKS[i]] = 1;
      continue;
    }
    if (chars.length === 4 && chars[3] === "+" && rankRe.test(chars[0]) && rankRe.test(chars[1]) && (chars[2] === "s" || chars[2] === "o")) {
      const hi = RANKS.indexOf(chars[0]);
      const lo = RANKS.indexOf(chars[1]);
      for (let r = lo; r < hi; r++) out[chars[0] + RANKS[r] + chars[2]] = 1;
      continue;
    }
    if (chars.length === 7 && chars[2] === "-" && (chars[3] === "s" || chars[3] === "o") && rankRe.test(chars[0]) && rankRe.test(chars[1]) && rankRe.test(chars[4]) && rankRe.test(chars[5])) {
      const hi1 = RANKS.indexOf(chars[0]);
      const lo1 = RANKS.indexOf(chars[1]);
      const hi2 = RANKS.indexOf(chars[4]);
      const lo2 = RANKS.indexOf(chars[5]);
      const suffix = chars[3];
      if (hi1 === hi2) {
        const loStart = Math.min(lo1, lo2);
        const loEnd = Math.max(lo1, lo2);
        for (let lo = loStart; lo <= loEnd; lo++) out[RANKS[hi1] + RANKS[lo] + suffix] = 1;
      } else {
        for (let lo = lo2; lo <= lo1; lo++) out[RANKS[hi1] + RANKS[lo] + suffix] = 1;
      }
      continue;
    }
    if (chars.length === 3 && chars[1] === "-" && rankRe.test(chars[0]) && rankRe.test(chars[2])) {
      const a = RANKS.indexOf(chars[0]);
      const b = RANKS.indexOf(chars[2]);
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out[RANKS[i] + RANKS[i]] = 1;
      continue;
    }
    if ((chars.length === 2 || chars.length === 3) && rankRe.test(chars[0]) && rankRe.test(chars[1]) && (chars.length === 2 || chars[2] === "s" || chars[2] === "o")) {
      if (chars[0] === chars[1]) out[chars[0] + chars[1]] = 1;
      else if (chars.length === 3) out[chars[0] + chars[1] + chars[2]] = 1;
      else {
        out[chars[0] + chars[1] + "s"] = 1;
        out[chars[0] + chars[1] + "o"] = 1;
      }
      continue;
    }
    throw new Error(`无法解析范围片段: ${token}`);
  }
  return out;
}

export const PREFLOP_RANGES = {
  UTG: {
    open: parseSimpleRange("22+ A2s+ AJo+ K9s+ KJo+ Q9s+ QJo J9s+ T9s 98s 87s 76s"),
  },
  HJ: {
    open: parseSimpleRange("22+ A2s+ ATo+ K8s+ KTo+ Q8s+ QTo J8s+ T8s+ 98s 87s 76s 65s 54s"),
  },
  CO: {
    open: parseSimpleRange("22+ A2s+ A9o+ K7s+ K9o+ Q7s+ Q9o+ J7s+ J9o+ T8s+ T9o 98s 87s 76s 65s 54s"),
  },
  BTN: {
    open: parseSimpleRange("22+ A2s+ A2o+ K2s+ K5o+ Q2s+ Q7o+ J4s+ J8o+ T6s+ T8o+ 95s+ 97o+ 85s+ 87o 74s+ 76o 64s+ 54s 43s"),
  },
  SB: {
    open: parseSimpleRange("22+ A2s+ A2o+ K2s+ K2o+ Q2s+ Q4o+ J2s+ J6o+ T4s+ T7o+ 94s+ 96o+ 84s+ 86o 74s+ 75o 64s+ 54s 53s 43s"),
  },
  BB: {
    open: {},
  },
};

// 简化 100BB 单加注底池的翻前响应策略。
// 对手范围按开池位置做近似处理；按钮位面对盲注位置时，盲注开池范围略宽。
function buildVsOpen(heroPos, openerPos) {
  const openerRange = PREFLOP_RANGES[openerPos]?.open || {};
  const premium3bet = parseSimpleRange("AA KK QQ JJ TT 99 AKo AQo AJs AQs AKs KQs");
  const suited3bet = parseSimpleRange("88 77 66 A5s A4s A3s A2s KJs KTs QJs JTs T9s 98s 87s");
  const callRange = parseSimpleRange("22+ A2s+ ATo+ K9s+ KJo+ Q9s+ QJo J9s+ T9s 98s 87s 76s 65s 54s");

  const threeBet = {};
  const call = {};
  const fold = {};

  for (const key of allHandKeys()) {
    const inOpener = openerRange[key] || 0;
    if (heroPos === "BB") {
      // BB 面对开池：高频防守，强牌 3-bet，较宽跟注，其余弃牌。
      if (premium3bet[key] || suited3bet[key]) threeBet[key] = 1;
      else if (inOpener || callRange[key]) call[key] = 1;
      else fold[key] = 1;
    } else {
      // 有位置/非盲注位面对开池：收紧到 3-bet 或跟注，避免冷跟过多。
      if (premium3bet[key]) threeBet[key] = 0.8;
      else if (suited3bet[key] && inOpener) threeBet[key] = 0.35;
      if (callRange[key] && inOpener) call[key] = premium3bet[key] ? 0 : 0.55;
      if ((threeBet[key] || 0) + (call[key] || 0) < 1) fold[key] = 1 - (threeBet[key] || 0) - (call[key] || 0);
    }
  }

  return { threeBet, call, fold, openerRange };
}

export const VS_OPEN = {};
for (const hero of POSITIONS) {
  for (const opener of POSITIONS) {
    if (hero === opener) continue;
    if (opener === "BB") continue;
    VS_OPEN[`${hero}_vs_${opener}`] = buildVsOpen(hero, opener);
  }
}

function normalizeStrategy(strategy) {
  const out = {};
  const actions = Object.keys(strategy);
  let total = 0;
  for (const a of actions) total += strategy[a] || 0;
  if (total <= 0) return { fold: 1 };
  for (const a of actions) {
    const v = strategy[a] || 0;
    if (v > 0) out[a] = v / total;
  }
  return out;
}

export function getPreflopSpot(position, spotType, opener = "CO") {
  if (spotType === "open") {
    const range = PREFLOP_RANGES[position]?.open || {};
    const strategyByHand = {};
    for (const key of allHandKeys()) {
      strategyByHand[key] = range[key] ? { raise: 1 } : { fold: 1 };
    }
    return {
      id: `open_${position}`,
      position,
      spotType,
      title: `${position} 率先开池`,
      description: `${position}（${position === "BTN" ? "庄位" : position}）前面无人入池，100BB 现金局。`,
      strategyByHand,
      range,
      options: ["raise", "fold"],
    };
  }

  if (spotType === "vs_open") {
    const vs = VS_OPEN[`${position}_vs_${opener}`];
    const strategyByHand = {};
    for (const key of allHandKeys()) {
      const strat = {
        "3bet": vs.threeBet[key] || 0,
        call: vs.call[key] || 0,
        fold: vs.fold[key] || 0,
      };
      strategyByHand[key] = normalizeStrategy(strat);
    }
    return {
      id: `vs_${opener}_${position}`,
      position,
      opener,
      spotType,
      title: `${opener} 开池，${position} 行动`,
      description: `${opener} 率先加注到 2.5BB，轮到 ${position}。100BB 现金局，单加注底池。`,
      strategyByHand,
      range: vs,
      options: ["3bet", "call", "fold"],
    };
  }

  if (spotType === "vs_3bet") {
    // 简化：原始开池者面对 3-bet，只给 4-bet / call / fold 三种动作。
    const openRange = PREFLOP_RANGES[position]?.open || {};
    const strategyByHand = {};
    const fourBetKeys = parseSimpleRange("AA KK QQ AKs AKo AQs");
    const callKeys = parseSimpleRange("JJ TT 99 88 AQo AJs KQs ATs KJs QJs JTs 76s 65s 54s");
    for (const key of allHandKeys()) {
      if (!openRange[key]) {
        strategyByHand[key] = { fold: 1 };
        continue;
      }
      if (fourBetKeys[key]) strategyByHand[key] = { "4bet": 0.85, call: 0.15 };
      else if (callKeys[key]) strategyByHand[key] = { "4bet": 0.1, call: 0.9 };
      else strategyByHand[key] = { fold: 1 };
    }
    return {
      id: `vs3bet_${position}`,
      position,
      opener: position,
      spotType,
      title: `${position} 开池后面对 3-bet`,
      description: `${position} 加注到 2.5BB，对手 3-bet 到 9BB。轮到你（${position}）行动。`,
      strategyByHand,
      range: { fourBetKeys, callKeys, openRange },
      options: ["4bet", "call", "fold"],
    };
  }

  throw new Error(`未知的翻前场景: ${spotType}`);
}

export function strategyForHand(spot, key) {
  return spot.strategyByHand[key] || { fold: 1 };
}

export function bestAction(strategy) {
  let best = "fold";
  let bestP = -1;
  for (const [action, p] of Object.entries(strategy)) {
    if (p > bestP) {
      best = action;
      bestP = p;
    }
  }
  return best;
}

export function scorePreflopChoice(strategy, chosen) {
  const p = strategy[chosen] || 0;
  const best = bestAction(strategy);
  const bestP = strategy[best] || 0;
  let grade;
  if (chosen === best || p >= 0.55) grade = "best";
  else if (p >= 0.2) grade = "ok";
  else grade = "mistake";
  return { grade, chosenProb: p, bestAction: best, bestProb: bestP };
}

export function preflopRangeSummary(spot) {
  const summary = {};
  for (const key of allHandKeys()) {
    const strat = spot.strategyByHand[key] || { fold: 1 };
    for (const [action, p] of Object.entries(strat)) {
      summary[action] = (summary[action] || 0) + p * handKeyCount(key);
    }
  }
  const total = 1326;
  for (const action of Object.keys(summary)) summary[action] /= total;
  return summary;
}

export function preflopSpotList() {
  const spots = [];
  for (const position of POSITIONS) {
    spots.push({ id: `open_${position}`, label: `${position} 开池`, position, spotType: "open" });
  }
  const openerOrder = ["UTG", "HJ", "CO", "BTN", "SB"];
  for (const opener of openerOrder) {
    for (const hero of POSITIONS) {
      if (hero === opener) continue;
      if (opener === "SB" && hero === "BB") continue;
      spots.push({
        id: `vs_${opener}_${hero}`,
        label: `${opener} 开池 → ${hero}`,
        position: hero,
        opener,
        spotType: "vs_open",
      });
    }
  }
  for (const position of ["UTG", "HJ", "CO", "BTN", "SB"]) {
    spots.push({ id: `vs3bet_${position}`, label: `${position} 面对 3-bet`, position, spotType: "vs_3bet" });
  }
  return spots;
}

export function openRangeForPosition(position) {
  return PREFLOP_RANGES[position]?.open || {};
}

export function rangePercentOfSpot(spot) {
  if (spot.spotType === "open") return rangePercent(spot.range);
  if (spot.spotType === "vs_open") {
    const { threeBet, call } = spot.range;
    return rangePercent(threeBet) + rangePercent(call);
  }
  return rangePercent(spot.range.openRange);
}
