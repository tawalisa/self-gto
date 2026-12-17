export const STORAGE_KEY = "gto-poker-trainer-v1";

export function defaultStats() {
  return {
    sessions: 0,
    preflop: { total: 0, correct: 0, ok: 0, mistake: 0, streak: 0, bestStreak: 0 },
    postflop: { total: 0, correct: 0, ok: 0, mistake: 0, streak: 0, bestStreak: 0 },
    history: [],
    mistakes: [],
  };
}

export function loadStats() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultStats();
    const parsed = JSON.parse(raw);
    return normalizeStats(parsed);
  } catch {
    return defaultStats();
  }
}

export function normalizeStats(input) {
  const base = defaultStats();
  const out = {
    ...base,
    ...input,
    preflop: { ...base.preflop, ...(input?.preflop || {}) },
    postflop: { ...base.postflop, ...(input?.postflop || {}) },
    history: Array.isArray(input?.history) ? input.history.slice(-200) : [],
    mistakes: Array.isArray(input?.mistakes) ? input.mistakes.slice(-100) : [],
  };
  return out;
}

export function saveStats(stats) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // Storage can be unavailable in private mode; training still works in memory.
  }
}

export function recordResult(stats, mode, result) {
  const next = JSON.parse(JSON.stringify(stats));
  next.sessions += 1;
  const bucket = next[mode] || next.preflop;
  bucket.total += 1;
  if (result.grade === "best") {
    bucket.correct += 1;
    bucket.streak += 1;
    bucket.bestStreak = Math.max(bucket.bestStreak, bucket.streak);
  } else {
    bucket.streak = 0;
    if (result.grade === "ok") bucket.ok += 1;
    else bucket.mistake += 1;
  }
  next.history.push({
    time: Date.now(),
    mode,
    grade: result.grade,
    label: result.label || "",
    spot: result.spot || "",
    handKey: result.handKey || "",
    chosen: result.chosen || "",
    best: result.bestAction || "",
    chosenProb: result.chosenProb || 0,
  });
  if (result.grade === "mistake") {
    next.mistakes.push(next.history[next.history.length - 1]);
  }
  next.history = next.history.slice(-200);
  next.mistakes = next.mistakes.slice(-100);
  return next;
}

export function accuracy(bucket) {
  if (!bucket || !bucket.total) return 0;
  return bucket.correct / bucket.total;
}

export function resetStats() {
  return defaultStats();
}
