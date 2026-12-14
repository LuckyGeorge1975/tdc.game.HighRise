// Tagesdaten für die Statistik. Die Simulation speichert Beträge in Euro und Wartezeiten in Ticks.
export const STATISTICS_DAYS = 7;

function recentDays(history, currentDay, isEntry) {
  if (!Array.isArray(history)) return [];
  const byDay = new Map();
  for (const entry of history) {
    if (Number.isSafeInteger(entry?.day) && entry.day >= Math.max(0, currentDay - STATISTICS_DAYS) &&
        entry.day < currentDay && isEntry(entry)) byDay.set(entry.day, entry);
  }
  return [...byDay.values()].sort((a, b) => a.day - b.day);
}

const financeTotals = entry => [entry?.operating, entry?.construction].every(Number.isSafeInteger);

export function restoreFinanceStats(saved, day, dayStartCash) {
  const history = recentDays(saved?.history, day, entry => financeTotals(entry) &&
    [entry.cashChange, entry.cashChange - entry.operating - entry.construction].every(Number.isSafeInteger));
  const current = saved?.current;
  return { history, current: Number.isSafeInteger(dayStartCash) && current?.day === day && financeTotals(current) ? current : null };
}

export function recordConstruction(state, amount) {
  state.cash += amount;
  state.taxBase = (state.taxBase ?? 0) + amount;
  if (state.financeStats?.current) state.financeStats.current.construction += amount;
}

export function recordOperating(state, amount) {
  state.cash += amount;
  state.taxBase = (state.taxBase ?? 0) + amount;
  if (state.financeStats?.current) state.financeStats.current.operating += amount;
}

export function closeFinanceDay(state, nextDay, cashChange) {
  state.financeStats ??= { history: [], current: null };
  const { current, history } = state.financeStats;
  if (current?.day === nextDay - 1 && Number.isSafeInteger(cashChange)) {
    history.push({ ...current, cashChange });
    if (history.length > STATISTICS_DAYS) history.shift();
  }
  state.financeStats.current = { day: nextDay, operating: 0, construction: 0 };
}

export function newTrafficStats(tick, ticksPerDay) {
  return { firstFullDay: Math.ceil(tick / ticksPerDay), peak: null, history: [] };
}

export function restoreTrafficStats(saved, tick, ticksPerDay, validFloor) {
  const fallback = newTrafficStats(tick, ticksPerDay);
  const day = Math.floor(tick / ticksPerDay);
  const count = value => Number.isSafeInteger(value) && value >= 0;
  const validPeak = peak => peak === null || (validFloor(peak?.floor) && count(peak.waiting) && peak.waiting > 0);
  const history = recentDays(saved?.history, day, entry =>
    [entry.boardings, entry.waitSum, entry.giveUps].every(count) && validPeak(entry.peak));
  const since = saved?.firstFullDay;
  if (!count(since) || since > fallback.firstFullDay || !validPeak(saved.peak)) return { ...fallback, history };
  return { firstFullDay: since, peak: saved.peak, history };
}

export function captureQueuePeak(stats, floor, waiting) {
  if (waiting > (stats.peak?.waiting ?? 0) ||
      (stats.peak && waiting === stats.peak.waiting && floor < stats.peak.floor)) stats.peak = { floor, waiting };
}

export function trafficDayStats(day, { boardings, waitSum, giveUps }, peak) {
  return { day, boardings, waitSum, giveUps, peak };
}

export function closeTrafficDay(stats, day, counters) {
  if (day >= stats.firstFullDay) {
    stats.history.push(trafficDayStats(day, counters, stats.peak));
    if (stats.history.length > STATISTICS_DAYS) stats.history.shift();
  }
  stats.peak = null;
}
