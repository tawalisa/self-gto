import { cardLabel, handKey, handKeyCount, allHandKeys, RANKS, SUIT_SYMBOLS } from "./cards.js";
import { POSITIONS, ACTION_LABELS, ACTION_COLORS, formatBB, formatPercent } from "./poker.js";
import {
  PREFLOP_RANGES,
  VS_OPEN,
  getPreflopSpot,
  preflopRangeSummary,
  preflopSpotList,
  scorePreflopChoice,
} from "./preflopRanges.js";
import { dealPreflopScenario, randomPreflopSpot } from "./preflopTrainer.js";
import {
  solvePostflop,
  defaultPostflopSpot,
  postflopSpotKinds,
  parseRangePreset,
  buildRandomPostflopScenario,
  gradePostflopChoice,
} from "./solver.js";
import { rangeEquityMatrix, equityVsRange } from "./equity.js";
import { rangePercent } from "./rangeUtils.js";
import { loadStats, saveStats, recordResult, accuracy, resetStats } from "./storage.js";

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const state = {
  view: "dashboard",
  stats: loadStats(),
  preflop: {
    spots: preflopSpotList(),
    spotId: "open_BTN",
    scenario: null,
    answered: false,
    chosen: null,
    result: null,
  },
  postflop: {
    presetKind: "BTN_vs_BB",
    preset: null,
    solution: null,
    selectedHand: null,
    answered: false,
    trainScenario: null,
    trainAnswered: false,
  },
  ranges: {
    spotId: "open_BTN",
    action: "raise",
  },
};

const GRADE_LABELS = { best: "正确", ok: "可接受", mistake: "失误" };

function toast(message) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => el.classList.remove("show"), 2200);
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function cardHtml(card, small = false) {
  const rank = card[0] === "T" ? "10" : card[0];
  const suit = SUIT_SYMBOLS[card[1]];
  const red = card[1] === "h" || card[1] === "d";
  return `<div class="playing-card ${red ? "red" : ""} ${small ? "small-card" : ""}" title="${cardLabel(card)}"><span class="card-rank">${rank}</span><span class="card-suit">${suit}</span></div>`;
}

function cardsHtml(cards, small = false) {
  return cards.map((c) => cardHtml(c, small)).join("");
}

function actionColor(action) {
  return ACTION_COLORS[action] || "#5b8cff";
}

function actionName(action) {
  if (action.startsWith("bet:")) return `下注 ${Math.round(Number(action.split(":")[1]) * 100)}% 底池`;
  if (action.startsWith("raise:")) return `加注到 ${Number(action.split(":")[1])}BB`;
  return ACTION_LABELS[action] || action;
}

function actionSub(action, pot = 0) {
  if (action.startsWith("bet:")) return `下注 ${(pot * Number(action.split(":")[1])).toFixed(1)}BB`;
  if (action.startsWith("raise:")) return `加注 ${Number(action.split(":")[1])}BB`;
  if (action === "raise") return "加注 / 开池";
  if (action === "3bet") return "再加注";
  if (action === "4bet") return "4-bet";
  if (action === "call") return "跟注";
  if (action === "fold") return "弃牌";
  if (action === "check") return "过牌";
  if (action === "allin") return "全下";
  return "";
}

// ---------- Navigation ----------
function switchView(view) {
  state.view = view;
  $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${view}`));
  $$(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  const titles = { dashboard: "训练总览", preflop: "翻前训练", postflop: "翻后求解", ranges: "范围库", stats: "数据与错题" };
  $("#page-title").textContent = titles[view] || "训练总览";
  if (view === "stats") renderStats();
  if (view === "dashboard") renderDashboard();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function readHashView() {
  const hash = (window.location.hash || "").replace("#", "");
  const valid = ["dashboard", "preflop", "postflop", "ranges", "stats"];
  return valid.includes(hash) ? hash : null;
}

function bindNav() {
  document.addEventListener("click", (e) => {
    const nav = e.target.closest("[data-view]");
    if (nav) {
      e.preventDefault();
      switchView(nav.dataset.view);
      history.replaceState(null, "", `#${nav.dataset.view}`);
      return;
    }
    const action = e.target.closest("[data-action]");
    if (action) {
      if (action.dataset.action === "start-preflop") {
        switchView("preflop");
        history.replaceState(null, "", "#preflop");
        startPreflopRound();
      } else if (action.dataset.action === "start-postflop") {
        switchView("postflop");
        history.replaceState(null, "", "#postflop");
        runPostflop();
      }
    }
  });
  window.addEventListener("hashchange", () => {
    const view = readHashView();
    if (view) switchView(view);
  });
}

// ---------- Dashboard ----------
function renderDashboard() {
  const stats = state.stats;
  const pre = stats.preflop;
  const post = stats.postflop;
  const total = pre.total + post.total;
  const preAcc = accuracy(pre);
  const postAcc = accuracy(post);
  $("#dash-total").textContent = total;
  $("#dash-total-foot").textContent = total ? "继续积累样本" : "等待第一手";
  $("#dash-pre-acc").textContent = formatPercent(preAcc, 0);
  $("#dash-post-acc").textContent = formatPercent(postAcc, 0);
  $("#dash-pre-bar").style.width = `${Math.round(preAcc * 100)}%`;
  $("#dash-post-bar").style.width = `${Math.round(postAcc * 100)}%`;
  $("#dash-best-streak").textContent = Math.max(pre.bestStreak, post.bestStreak);
  $("#top-accuracy-pill").textContent = `正确率 ${formatPercent(total ? (pre.correct + post.correct) / total : 0, 0)}`;
  $("#top-streak-pill").textContent = `连胜 ${Math.max(pre.streak, post.streak)}`;

  const recent = stats.history.slice(-6).reverse();
  const el = $("#recent-list");
  if (!recent.length) {
    el.innerHTML = `<div class="empty-state">还没有训练记录。从翻前训练开始第一手吧。</div>`;
  } else {
    el.innerHTML = recent
      .map(
        (h) => `<div class="recent-row">
          <div class="recent-main"><div class="recent-title">${escapeHtml(h.label || h.spot)} · ${escapeHtml(h.handKey)}</div><div class="recent-sub">${h.mode === "preflop" ? "翻前" : "翻后"} · ${new Date(h.time).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</div></div>
          <span class="grade-chip grade-${h.grade}">${GRADE_LABELS[h.grade]}</span>
          <span class="recent-sub">${escapeHtml(actionName(h.chosen))}</span>
        </div>`
      )
      .join("");
  }
}

// ---------- Preflop trainer ----------
function preflopSpotById(id) {
  return state.preflop.spots.find((s) => s.id === id) || state.preflop.spots[0];
}

function populatePreflopSelects() {
  const select = $("#preflop-spot-select");
  select.innerHTML = state.preflop.spots.map((s) => `<option value="${s.id}">${escapeHtml(s.label)}</option>`).join("");
  select.value = state.preflop.spotId;
  select.addEventListener("change", () => {
    state.preflop.spotId = select.value;
    startPreflopRound();
  });
  $("#preflop-random-spot").addEventListener("click", () => {
    const s = randomPreflopSpot();
    state.preflop.spotId = s.id;
    select.value = s.id;
    startPreflopRound();
  });
  $("#preflop-next").addEventListener("click", () => startPreflopRound());
}

function startPreflopRound() {
  const chosen = preflopSpotById(state.preflop.spotId);
  const spot = getPreflopSpot(chosen.position, chosen.spotType, chosen.opener);
  const scenario = dealPreflopScenario(spot);
  state.preflop.scenario = scenario;
  state.preflop.answered = false;
  state.preflop.chosen = null;
  state.preflop.result = null;
  renderPreflop();
}

function renderPreflop() {
  const scenario = state.preflop.scenario;
  if (!scenario) return;
  const spot = scenario.spot;
  $("#preflop-spot-title").textContent = spot.title;
  $("#preflop-spot-desc").textContent = spot.description;
  $("#preflop-spot-select").value = spot.id;

  $$(".preflop-table .seat").forEach((seat) => {
    seat.classList.remove("active", "folded");
    if (seat.dataset.pos === spot.position) seat.classList.add("active");
    if (spot.spotType === "vs_open" && seat.dataset.pos === spot.opener) seat.classList.add("folded");
  });

  $("#preflop-hero-cards").innerHTML = cardsHtml(scenario.heroCards);
  $("#preflop-hand-key").textContent = `${scenario.heroCards.map(cardLabel).join(" ")} · ${scenario.handKey}`;

  const options = spot.options || ["fold", "raise"];
  const actionsEl = $("#preflop-actions");
  actionsEl.innerHTML = options
    .map((action) => {
      let cls = action;
      if (action === "raise" || action === "3bet" || action === "4bet") cls = action === "raise" ? "raise" : action;
      let selected = "";
      if (state.preflop.answered) {
        if (action === state.preflop.result.bestAction) selected = "correct";
        else if (action === state.preflop.chosen) selected = "wrong";
      }
      return `<button class="action-btn ${cls} ${selected}" data-preflop-action="${action}" ${state.preflop.answered ? "disabled" : ""}>
        <span class="act-label">${actionName(action)}</span><span class="act-sub">${actionSub(action)}</span>
      </button>`;
    })
    .join("");
  actionsEl.querySelectorAll("[data-preflop-action]").forEach((btn) => {
    btn.addEventListener("click", () => answerPreflop(btn.dataset.preflopAction));
  });

  renderStrategyBars($("#preflop-range-bars"), preflopRangeSummary(spot));
  const stratList = Object.entries(scenario.strategy)
    .sort((a, b) => b[1] - a[1])
    .map(
      ([action, p]) => `<div class="strategy-item"><div><div class="strategy-item-name">${actionName(action)}</div><div class="strategy-item-sub">${state.preflop.answered ? "GTO 频率" : "作答后显示"}</div></div><div class="strategy-item-pct" style="color:${actionColor(action)}">${state.preflop.answered ? formatPercent(p, 0) : "—"}</div></div>`
    )
    .join("");
  $("#preflop-strategy-list").innerHTML = stratList;

  const feedback = $("#preflop-feedback");
  if (state.preflop.answered && state.preflop.result) {
    const r = state.preflop.result;
    feedback.className = `feedback ${r.grade}`;
    const text =
      r.grade === "best"
        ? `很好，${actionName(state.preflop.chosen)} 是本节点的最高频动作。`
        : r.grade === "ok"
        ? `可接受：${actionName(state.preflop.chosen)} 有 ${formatPercent(r.chosenProb, 0)} 频率，但 ${actionName(r.bestAction)} 是主频率。`
        : `这手牌更推荐 ${actionName(r.bestAction)}（${formatPercent(r.bestProb, 0)}），你的 ${actionName(state.preflop.chosen)} 只有 ${formatPercent(r.chosenProb, 0)}。`;
    feedback.innerHTML = `<div class="feedback-title">${GRADE_LABELS[r.grade]} · 推荐 ${actionName(r.bestAction)}</div><div class="feedback-desc">${text}</div>`;
  } else {
    feedback.className = "feedback hidden";
    feedback.innerHTML = "";
  }

  renderMiniStats($("#preflop-mini-stats"), state.stats.preflop);
}

function answerPreflop(action) {
  if (state.preflop.answered) return;
  const scenario = state.preflop.scenario;
  const result = scorePreflopChoice(scenario.strategy, action);
  state.preflop.answered = true;
  state.preflop.chosen = action;
  state.preflop.result = result;
  state.stats = recordResult(state.stats, "preflop", {
    ...result,
    chosen: action,
    label: scenario.spot.title,
    spot: scenario.spot.id,
    handKey: scenario.handKey,
  });
  saveStats(state.stats);
  renderPreflop();
  renderDashboard();
}

function renderStrategyBars(el, obj) {
  const entries = Object.entries(obj).filter(([, v]) => v > 0.001).sort((a, b) => b[1] - a[1]);
  if (!entries.length) {
    el.innerHTML = `<div class="empty-state">暂无策略数据</div>`;
    return;
  }
  el.innerHTML = entries
    .map(
      ([action, p]) => `<div class="strategy-bar-row">
        <div class="strategy-bar-top"><span>${actionName(action)}</span><b>${formatPercent(p, 1)}</b></div>
        <div class="strategy-bar-track"><div class="strategy-bar-fill" style="width:${Math.round(p * 100)}%;background:${actionColor(action)}"></div></div>
      </div>`
    )
    .join("");
}

function renderMiniStats(el, bucket) {
  if (!el) return;
  el.innerHTML = `
    <div class="mini-stat"><span>训练手数</span><b>${bucket.total}</b></div>
    <div class="mini-stat"><span>正确率</span><b>${formatPercent(accuracy(bucket), 0)}</b></div>
    <div class="mini-stat"><span>当前连胜</span><b>${bucket.streak}</b></div>
    <div class="mini-stat"><span>失误</span><b>${bucket.mistake}</b></div>`;
}

// ---------- Postflop solver ----------
function populatePostflopPresets() {
  const presets = postflopSpotKinds();
  const select = $("#postflop-preset");
  select.innerHTML = presets.map((p) => `<option value="${p.kind}">${escapeHtml(p.title)}</option>`).join("");
  select.value = state.postflop.presetKind;
  select.addEventListener("change", () => {
    state.postflop.presetKind = select.value;
    state.postflop.preset = defaultPostflopSpot(select.value);
    runPostflop();
  });
  $("#postflop-run").addEventListener("click", () => runPostflop());
  $("#postflop-new-hand").addEventListener("click", () => newPostflopTrainHand());
}

function runPostflop() {
  const preset = defaultPostflopSpot(state.postflop.presetKind);
  state.postflop.preset = preset;
  state.postflop.solution = solvePostflop({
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
  state.postflop.selectedHand = Object.keys(state.postflop.solution.strategyByHand)[0];
  state.postflop.answered = false;
  renderPostflop();
}

function renderPostflop() {
  const preset = state.postflop.preset || defaultPostflopSpot(state.postflop.presetKind);
  const solution = state.postflop.solution;
  if (!solution) return;
  $("#postflop-title").textContent = preset.title;
  $("#postflop-board").innerHTML = cardsHtml(solution.board);
  $("#postflop-board-meta").innerHTML = `
    <span class="meta-chip">${solution.texture.label}</span>
    <span class="meta-chip">底池 ${solution.pot}BB</span>
    <span class="meta-chip">${solution.isIP ? "有位置 IP" : "无位置 OOP"}</span>
    <span class="meta-chip">${solution.iterations} 次迭代</span>`;
  $("#postflop-hero-equity").textContent = formatPercent(solution.heroEquity, 1);
  $("#postflop-villain-equity").textContent = formatPercent(solution.villainEquity, 1);
  $("#postflop-hero-ev").textContent = formatBB(solution.heroEV);
  $("#postflop-exploit").textContent = formatPercent(solution.exploitability, 1);
  $("#postflop-explanation").textContent = solution.explanation;

  const actionsEl = $("#postflop-actions");
  actionsEl.innerHTML = solution.actions
    .map((action) => {
      const prob = solution.overall[action] || 0;
      return `<button class="action-btn ${action.startsWith("bet:") ? "bet" : "check"}" data-postflop-action="${action}">
        <span class="act-label">${actionName(action)}</span><span class="act-sub">${formatPercent(prob, 0)} 频率 · ${actionSub(action, solution.pot)}</span>
      </button>`;
    })
    .join("");
  actionsEl.querySelectorAll("[data-postflop-action]").forEach((btn) => {
    btn.addEventListener("click", () => answerPostflop(btn.dataset.postflopAction));
  });

  const handSelect = $("#postflop-hand-select");
  const hands = Object.keys(solution.strategyByHand);
  handSelect.innerHTML = hands.map((h) => `<option value="${h}">${h}</option>`).join("");
  if (!state.postflop.selectedHand || !hands.includes(state.postflop.selectedHand)) state.postflop.selectedHand = hands[0];
  handSelect.value = state.postflop.selectedHand;
  handSelect.onchange = () => {
    state.postflop.selectedHand = handSelect.value;
    renderPostflopHandStrategy();
  };
  renderPostflopHandStrategy();

  const params = $("#postflop-params");
  params.innerHTML = `
    <div class="param-row"><span>牌面</span><b>${solution.board.map(cardLabel).join(" ")}</b></div>
    <div class="param-row"><span>底池</span><b>${solution.pot}BB</b></div>
    <div class="param-row"><span>有效筹码</span><b>${solution.stack}BB</b></div>
    <div class="param-row"><span>下注尺度</span><b>${preset.betSizes.map((s) => `${Math.round(s * 100)}%`).join(" / ")}</b></div>
    <div class="param-row"><span>行动顺序</span><b>${solution.isIP ? "HERO 后行动（IP）" : "HERO 先行动（OOP）"}</b></div>`;
  $("#postflop-ranges-summary").innerHTML = `
    <div class="param-row"><span>HERO 范围</span><b>${rangePercent(preset.heroRange).toFixed(1)}%</b></div>
    <div class="param-row"><span>VILLAIN 范围</span><b>${rangePercent(preset.villainRange).toFixed(1)}%</b></div>
    <div class="param-row"><span>范围权益</span><b>${formatPercent(solution.heroEquity, 1)} vs ${formatPercent(solution.villainEquity, 1)}</b></div>`;

  renderMiniStats($("#postflop-mini-stats"), state.stats.postflop);
  renderPostflopTraining();
}

function renderPostflopHandStrategy() {
  const solution = state.postflop.solution;
  const hand = state.postflop.selectedHand;
  const strategy = solution?.strategyByHand?.[hand];
  if (!strategy) return;
  const el = $("#postflop-hand-strategy");
  el.innerHTML = Object.entries(strategy)
    .sort((a, b) => b[1] - a[1])
    .map(
      ([action, p]) => `<div class="strategy-item"><div><div class="strategy-item-name">${actionName(action)}</div><div class="strategy-item-sub">${actionSub(action, solution.pot)}</div></div><div class="strategy-item-pct" style="color:${actionColor(action)}">${formatPercent(p, 0)}</div></div>`
    )
    .join("");
  const eq = solution.handEquity?.[hand];
  const paramsEl = $("#postflop-hand-params");
  if (paramsEl) {
    paramsEl.innerHTML = `
      <div class="param-row"><span>手牌</span><b>${hand}</b></div>
      <div class="param-row"><span>对范围权益</span><b>${eq === undefined ? "—" : formatPercent(eq, 1)}</b></div>
      <div class="param-row"><span>推荐动作</span><b>${actionName(solution.strategyByHand[hand] ? bestActionOf(strategy) : "check")}</b></div>
      <div class="param-row"><span>该手牌权重</span><b>${handKeyCount(hand)} 个组合</b></div>`;
  }
}

function bestActionOf(strategy) {
  return Object.entries(strategy).sort((a, b) => b[1] - a[1])[0]?.[0] || "check";
}

function answerPostflop(action) {
  const solution = state.postflop.solution;
  if (!solution) return;
  const result = gradePostflopChoice(solution.overall, action);
  const feedback = $("#postflop-feedback");
  feedback.className = `feedback ${result.grade}`;
  const chosenP = solution.overall[action] || 0;
  feedback.innerHTML = `<div class="feedback-title">${GRADE_LABELS[result.grade]} · 你选择 ${actionName(action)}（${formatPercent(chosenP, 0)}）</div><div class="feedback-desc">整体范围的主频率是 ${actionName(result.bestAction)}（${formatPercent(result.bestProb, 0)}）。翻后决策要看整个范围的权益分布，而不是只看单手牌的绝对牌力。</div>`;
  state.stats = recordResult(state.stats, "postflop", {
    ...result,
    chosen: action,
    label: state.postflop.preset?.title || "翻后求解",
    spot: state.postflop.presetKind,
    handKey: "RANGE",
  });
  saveStats(state.stats);
  renderDashboard();
}

function newPostflopTrainHand() {
  const scenario = buildRandomPostflopScenario();
  state.postflop.trainScenario = scenario;
  state.postflop.trainAnswered = false;
  renderPostflopTraining();
}

function renderPostflopTraining() {
  const scenario = state.postflop.trainScenario;
  if (!scenario) return;
  const preset = scenario.preset;
  $("#postflop-hero-cards").innerHTML = cardsHtml(scenario.heroCards, true);
  $("#postflop-hand-key").textContent = `${scenario.heroCards.map(cardLabel).join(" ")} · ${scenario.handKey}`;
  const actionsEl = $("#postflop-train-actions");
  const strategy = scenario.strategyForHand || scenario.strategy.overall;
  const options = Object.keys(strategy).filter((a) => a === "check" || a.startsWith("bet:"));
  actionsEl.innerHTML = options
    .map((action) => `<button class="action-btn ${action.startsWith("bet:") ? "bet" : "check"}" data-postflop-train-action="${action}" ${state.postflop.trainAnswered ? "disabled" : ""}><span class="act-label">${actionName(action)}</span></button>`)
    .join("");
  actionsEl.querySelectorAll("[data-postflop-train-action]").forEach((btn) => {
    btn.addEventListener("click", () => answerPostflopTrain(btn.dataset.postflopTrainAction));
  });
  const feedback = $("#postflop-train-feedback");
  if (state.postflop.trainAnswered && state.postflop.trainResult) {
    const r = state.postflop.trainResult;
    feedback.className = `feedback ${r.grade}`;
    feedback.innerHTML = `<div class="feedback-title">${GRADE_LABELS[r.grade]} · 推荐 ${actionName(r.bestAction)}</div><div class="feedback-desc">这手牌在 ${scenario.handKey} 的近似策略中，${actionName(r.bestAction)} 频率最高（${formatPercent(r.bestProb, 0)}）；你的选择 ${actionName(state.postflop.trainChosen)} 频率为 ${formatPercent(r.chosenProb, 0)}。</div>`;
  } else {
    feedback.className = "feedback hidden";
    feedback.innerHTML = "";
  }
}

function answerPostflopTrain(action) {
  if (state.postflop.trainAnswered) return;
  const scenario = state.postflop.trainScenario;
  const strategy = scenario.strategyForHand || scenario.strategy.overall;
  const result = gradePostflopChoice(strategy, action);
  state.postflop.trainAnswered = true;
  state.postflop.trainChosen = action;
  state.postflop.trainResult = result;
  state.stats = recordResult(state.stats, "postflop", {
    ...result,
    chosen: action,
    label: scenario.preset.title,
    spot: scenario.kind,
    handKey: scenario.handKey,
  });
  saveStats(state.stats);
  renderPostflopTraining();
  renderDashboard();
}

// ---------- Range library ----------
function populateRangeSelects() {
  const select = $("#ranges-spot-select");
  select.innerHTML = state.preflop.spots.map((s) => `<option value="${s.id}">${escapeHtml(s.label)}</option>`).join("");
  select.value = state.ranges.spotId;
  select.addEventListener("change", () => {
    state.ranges.spotId = select.value;
    renderRanges();
  });
  const actionSelect = $("#ranges-action-select");
  actionSelect.addEventListener("change", () => {
    state.ranges.action = actionSelect.value;
    renderRanges();
  });
}

function rangeForSpot(spot, action) {
  const out = {};
  for (const key of allHandKeys()) {
    const strat = spot.strategyByHand[key] || {};
    out[key] = strat[action] || 0;
  }
  return out;
}

function renderRanges() {
  const chosen = preflopSpotById(state.ranges.spotId);
  const spot = getPreflopSpot(chosen.position, chosen.spotType, chosen.opener);
  const actions = spot.options || ["raise", "fold"];
  const actionSelect = $("#ranges-action-select");
  if (!actions.includes(state.ranges.action)) state.ranges.action = actions[0];
  actionSelect.innerHTML = actions.map((a) => `<option value="${a}">${actionName(a)}</option>`).join("");
  actionSelect.value = state.ranges.action;
  $("#ranges-title").textContent = `${spot.title} · ${actionName(state.ranges.action)}`;

  const matrix = rangeForSpot(spot, state.ranges.action);
  const color = actionColor(state.ranges.action);
  const legend = `<div class="legend-item"><span class="legend-dot" style="background:${color}"></span>${actionName(state.ranges.action)} 频率</div>
    <div class="legend-item"><span class="legend-dot" style="background:#202c40"></span>不在范围 / 0%</div>
    <div class="legend-item">范围宽度 ${formatPercent(rangePercent(matrix), 1)}</div>`;
  $("#ranges-legend").innerHTML = legend;

  const grid = $("#ranges-grid");
  const cells = [];
  for (const rowRank of [...RANKS].reverse()) {
    for (const colRank of [...RANKS].reverse()) {
      let key;
      if (rowRank === colRank) key = rowRank + colRank;
      else if (RANKS.indexOf(rowRank) > RANKS.indexOf(colRank)) key = rowRank + colRank + "s";
      else key = colRank + rowRank + "o";
      const weight = matrix[key] || 0;
      const alpha = Math.min(1, 0.12 + weight * 0.88);
      const bg = weight > 0 ? `rgba(52, 211, 153, ${alpha})` : "#182337";
      const light = weight > 0.55;
      cells.push(`<div class="range-cell ${light ? "light" : ""}" style="background:${bg}" title="${key} · ${formatPercent(weight, 0)}"><span>${key}</span><span class="range-count">${handKeyCount(key)}</span></div>`);
    }
  }
  grid.innerHTML = cells.join("");

  const summary = {};
  for (const key of allHandKeys()) {
    const strat = spot.strategyByHand[key] || {};
    for (const [a, p] of Object.entries(strat)) summary[a] = (summary[a] || 0) + p * handKeyCount(key);
  }
  for (const a of Object.keys(summary)) summary[a] /= 1326;
  renderStrategyBars($("#ranges-summary"), summary);
  $("#ranges-note").textContent = `${spot.description} 当前动作范围宽度为 ${formatPercent(rangePercent(matrix), 1)}。右上三角为同花组合，左下三角为非同花组合。`;
}

// ---------- Stats ----------
function renderStats() {
  const stats = state.stats;
  const pre = stats.preflop;
  const post = stats.postflop;
  const total = pre.total + post.total;
  $("#stats-total").textContent = total;
  $("#stats-best-streak").textContent = Math.max(pre.bestStreak, post.bestStreak);
  $("#stats-pre-acc").textContent = formatPercent(accuracy(pre), 0);
  $("#stats-post-acc").textContent = formatPercent(accuracy(post), 0);
  $("#stats-mode-cards").innerHTML = [
    ["翻前训练", pre],
    ["翻后训练", post],
  ]
    .map(
      ([name, b]) => `<div class="mode-stat">
        <div class="mode-stat-title">${name}</div>
        <div class="mode-stat-line"><span>总手数</span><b>${b.total}</b></div>
        <div class="mode-stat-line"><span>正确</span><b>${b.correct}</b></div>
        <div class="mode-stat-line"><span>可接受</span><b>${b.ok}</b></div>
        <div class="mode-stat-line"><span>失误</span><b>${b.mistake}</b></div>
        <div class="mode-stat-line"><span>正确率</span><b>${formatPercent(accuracy(b), 0)}</b></div>
        <div class="mode-stat-line"><span>当前连胜</span><b>${b.streak}</b></div>
      </div>`
    )
    .join("");

  const mistakes = stats.mistakes.slice().reverse();
  const el = $("#stats-mistakes");
  if (!mistakes.length) {
    el.innerHTML = `<div class="empty-state">暂无错题。继续保持！</div>`;
  } else {
    el.innerHTML = mistakes
      .map(
        (m) => `<div class="mistake-row">
          <div class="mistake-main"><div class="mistake-title">${escapeHtml(m.label || m.spot)} · ${escapeHtml(m.handKey)}</div><div class="mistake-sub">${m.mode === "preflop" ? "翻前" : "翻后"} · 你选 ${escapeHtml(actionName(m.chosen))}，推荐 ${escapeHtml(actionName(m.best))}（${formatPercent(m.chosenProb, 0)}）</div></div>
          <span class="grade-chip grade-mistake">失误</span>
        </div>`
      )
      .join("");
  }
}

// ---------- Init ----------
function init() {
  bindNav();
  populatePreflopSelects();
  populatePostflopPresets();
  populateRangeSelects();
  startPreflopRound();
  state.postflop.preset = defaultPostflopSpot(state.postflop.presetKind);
  runPostflop();
  newPostflopTrainHand();
  renderRanges();
  renderDashboard();
  renderStats();

  const initial = readHashView();
  if (initial) switchView(initial);

  $("#stats-clear").addEventListener("click", () => {
    state.stats = resetStats();
    saveStats(state.stats);
    renderDashboard();
    renderStats();
    renderPreflop();
    renderPostflop();
    toast("训练记录已清空");
  });
}

document.addEventListener("DOMContentLoaded", init);
