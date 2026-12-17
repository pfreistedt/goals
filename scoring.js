// Scoring: partial progress always counts. A score of 1 means "enough" (reached the threshold).
// Paused days and days before a habit existed are left out, never counted as missed.

import { activeHabits, effectiveValue, getEntry, isPaused } from './store.js';
import { todayKey, weekDays, weekStart, addDays } from './dates.js';

export function goalFor(habit, day) {
  let g = null;
  for (const goal of habit.goals) if (goal.from <= day) g = goal;
  return g;
}

// Raw fraction of the target, 0..∞ (atMost: 1 while under the limit, falling when over).
export function ratio(habit, value, target) {
  if (!target) return 0;
  if (habit.direction === 'atMost') return value <= target ? 1 : Math.max(0, 1 - (value - target) / target);
  return value / target;
}

export function scoreFromRatio(r, threshold) {
  return Math.min(1, r / (threshold || 1));
}

// Score of a daily habit on one day, or null when it does not count.
export function dailyScore(habit, day) {
  if (day > todayKey() || isPaused(day)) return null;
  const goal = goalFor(habit, day);
  if (!goal) return null;
  let value = effectiveValue(day, habit.id);
  if (value === undefined) {
    // No data: imported or "at most" habits are unknown, not failed. Manual ones count as 0.
    if (habit.source !== 'manual' || habit.direction === 'atMost') return null;
    value = 0;
  }
  return scoreFromRatio(ratio(habit, value, goal.target), goal.threshold);
}

// Weekly habit: target is reduced pro rata for paused days.
export function weeklyProgress(habit, anyDayInWeek) {
  const days = weekDays(anyDayInWeek);
  const goal = goalFor(habit, days[6]) ?? null;
  if (!goal) return null;
  const firstGoalDay = habit.goals[0].from;
  const activeDays = days.filter((d) => !isPaused(d) && d >= firstGoalDay).length;
  if (activeDays === 0) return { paused: true, sum: 0, target: 0, score: null, goal };
  const target = (goal.target * activeDays) / 7;
  const sum = days.reduce((s, d) => s + (effectiveValue(d, habit.id) ?? 0), 0);
  const score = scoreFromRatio(ratio(habit, sum, target), goal.threshold);
  return { paused: false, sum, target, score, goal, need: Math.max(0, target * goal.threshold - sum) };
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function dayScore(day) {
  const scores = activeHabits()
    .filter((h) => h.period === 'daily')
    .map((h) => dailyScore(h, day))
    .filter((s) => s !== null);
  return mean(scores);
}

// Week score: each daily habit's average plus each weekly habit's score, averaged.
export function weekScore(anyDayInWeek) {
  const days = weekDays(anyDayInWeek);
  const parts = [];
  for (const h of activeHabits()) {
    if (h.period === 'daily') {
      const m = mean(days.map((d) => dailyScore(h, d)).filter((s) => s !== null));
      if (m !== null) parts.push(m);
    } else {
      const w = weeklyProgress(h, anyDayInWeek);
      if (w && w.score !== null && days[0] <= todayKey()) parts.push(w.score);
    }
  }
  return mean(parts);
}

// Average score of one habit over the given weeks (for "how consistent am I with X").
export function habitAverage(habit, weekStarts) {
  const vals = [];
  for (const ws of weekStarts) {
    if (habit.period === 'daily') {
      for (const d of weekDays(ws)) {
        const s = dailyScore(habit, d);
        if (s !== null) vals.push(s);
      }
    } else {
      const w = weeklyProgress(habit, ws);
      if (w && w.score !== null && ws <= todayKey()) vals.push(w.score);
    }
  }
  return mean(vals);
}

export function isCorrected(day, habitId) {
  const e = getEntry(day, habitId);
  return !!e && e.auto !== undefined && e.value !== undefined;
}

// ---- ranges (for the history chart) ----

function daysBetween(start, end) {
  const out = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

function weekStartsIn(start, end) {
  const out = [];
  for (let w = weekStart(start); w <= end; w = addDays(w, 7)) if (w <= todayKey()) out.push(w);
  return out;
}

// Fulfilment of one habit (or all, when habit is null) between two days, 0..1 or null.
export function rangeScore(habit, start, end) {
  const days = daysBetween(start, end);
  const habits = habit ? [habit] : activeHabits();
  const parts = [];
  for (const h of habits) {
    if (h.period === 'daily') {
      const m = mean(days.map((d) => dailyScore(h, d)).filter((s) => s !== null));
      if (m !== null) parts.push(m);
    } else {
      const m = mean(weekStartsIn(start, end).map((w) => weeklyProgress(h, w)?.score ?? null).filter((s) => s !== null));
      if (m !== null) parts.push(m);
    }
  }
  return mean(parts);
}

// Average amount: per day for daily habits, per week for weekly ones. Also returns the goal at the end of the range.
export function rangeValue(habit, start, end) {
  const today = todayKey();
  const last = end < today ? end : today;
  if (start > today) return null;
  if (habit.period === 'daily') {
    const vals = [];
    for (const d of daysBetween(start, last)) {
      if (isPaused(d) || !goalFor(habit, d)) continue;
      const v = effectiveValue(d, habit.id);
      if (v !== undefined) vals.push(v);
      else if (habit.source === 'manual' && habit.direction === 'atLeast' && d < today) vals.push(0);
    }
    const g = goalFor(habit, last);
    return vals.length ? { value: mean(vals), goal: g?.target ?? null } : null;
  }
  const sums = weekStartsIn(start, end).filter((w) => goalFor(habit, addDays(w, 6))).map((w) => weekDays(w).reduce((s, d) => s + (effectiveValue(d, habit.id) ?? 0), 0));
  const g = goalFor(habit, addDays(weekStart(last), 6));
  return sums.length ? { value: mean(sums), goal: g?.target ?? null } : null;
}
