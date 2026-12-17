// Local data store (localStorage), built so two devices can be merged.
//
// habit: { id, name, emoji, unit, period: 'daily'|'weekly', direction: 'atLeast'|'atMost',
//          step, source: 'manual'|'health'|'strava'|'screentime', archived, goals: [{ from, target, threshold }], t }
// entries[dateKey][habitId] = { value?: number (manual / corrected), auto?: number (imported), t }
// pauses[dateKey] = { p: boolean, t }
// deleted[habitId] = t, layoutT = time the habit order last changed
// Every change carries a timestamp t; when merging, the newer one wins.

const KEY = 'goals-app-v1';
const START = '2026-12-01';

const DEFAULT_HABITS = [
  ['wasser', 'Wasser', '💧', 'L', 'daily', 'atLeast', 2.5, 0.25, 'manual'],
  ['schlaf', 'Schlaf', '😴', 'h', 'daily', 'atLeast', 7.5, 0.25, 'health'],
  ['schritte', 'Schritte', '👟', 'Schritte', 'daily', 'atLeast', 10000, 500, 'health'],
  ['learning', 'Learning', '🎓', 'min', 'daily', 'atLeast', 30, 5, 'manual'],
  ['lesen', 'Lesen', '📖', 'min', 'daily', 'atLeast', 20, 5, 'manual'],
  ['journal', 'Journal', '✍️', 'min', 'daily', 'atLeast', 5, 1, 'manual'],
  ['handy', 'Handyzeit', '📱', 'h', 'daily', 'atMost', 3, 0.25, 'screentime'],
  ['laufen', 'Laufen', '🏃', 'km', 'weekly', 'atLeast', 20, 1, 'strava'],
  ['sport', 'Sport', '🏋️', 'x', 'weekly', 'atLeast', 3, 1, 'manual'],
  ['nachrichten', 'Nachrichten beantworten', '💬', 'x', 'weekly', 'atLeast', 4, 1, 'manual'],
  ['stefan', 'Bewusste Zeit mit Stefan', '❤️', 'x', 'weekly', 'atLeast', 2, 1, 'manual'],
].map(([id, name, emoji, unit, period, direction, target, step, source]) => ({
  id, name, emoji, unit, period, direction, step, source, archived: false,
  goals: [{ from: START, target, threshold: 0.8 }], t: 0,
}));

function fresh() {
  return { version: 1, habits: structuredClone(DEFAULT_HABITS), entries: {}, pauses: {}, deleted: {}, layoutT: 0, resetAt: 0 };
}

// Brings older saved data up to the current shape.
function migrate(s) {
  s.deleted ??= {};
  s.layoutT ??= 0;
  s.resetAt ??= 0;
  s.entries ??= {};
  s.pauses ??= {};
  for (const h of s.habits) h.t ??= 0;
  for (const [d, v] of Object.entries(s.pauses)) if (v === true) s.pauses[d] = { p: true, t: 0 };
  for (const day of Object.values(s.entries)) for (const e of Object.values(day)) e.t ??= 0;
  return s;
}

let state = load();
const listeners = new Set();
const localListeners = new Set();
const now = () => Date.now();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw);
      if (s && s.version === 1 && Array.isArray(s.habits)) return migrate(s);
    }
  } catch (e) {
    console.warn('Daten konnten nicht geladen werden', e);
  }
  return fresh();
}

// local: true when the person changed something here (so it should be uploaded).
function save(local = true) {
  localStorage.setItem(KEY, JSON.stringify(state));
  listeners.forEach((fn) => fn());
  if (local) localListeners.forEach((fn) => fn());
}

export function subscribe(fn) {
  listeners.add(fn);
}

export function onLocalChange(fn) {
  localListeners.add(fn);
}

export function getState() {
  return state;
}

export function activeHabits() {
  return state.habits.filter((h) => !h.archived);
}

export function getHabit(id) {
  return state.habits.find((h) => h.id === id);
}

// ---- entries ----

export function getEntry(day, habitId) {
  const e = state.entries[day]?.[habitId];
  return e && (e.value !== undefined || e.auto !== undefined) ? e : undefined;
}

export function effectiveValue(day, habitId) {
  const e = getEntry(day, habitId);
  if (!e) return undefined;
  return e.value ?? e.auto;
}

export function setValue(day, habitId, value) {
  const v = Math.max(0, Math.round(value * 100) / 100);
  state.entries[day] ??= {};
  state.entries[day][habitId] = { ...state.entries[day][habitId], value: v, t: now() };
  save();
}

export function resetToAuto(day, habitId) {
  const e = state.entries[day]?.[habitId];
  if (!e) return;
  // Keep a record with a timestamp so the reset also reaches other devices.
  state.entries[day][habitId] = { ...(e.auto !== undefined ? { auto: e.auto } : {}), t: now() };
  save();
}

// For later imports (Health, Strava, Screen Time). A manual correction always wins.
export function setAuto(day, habitId, auto) {
  state.entries[day] ??= {};
  state.entries[day][habitId] = { ...state.entries[day][habitId], auto, t: now() };
  save();
}

// ---- pauses ----

export function isPaused(day) {
  const p = state.pauses[day];
  return p === true || !!p?.p;
}

export function setPaused(days, paused) {
  const t = now();
  for (const d of days) state.pauses[d] = { p: paused, t };
  save();
}

// ---- habits ----

export function saveHabit(habit) {
  habit.t = now();
  const i = state.habits.findIndex((h) => h.id === habit.id);
  if (i >= 0) state.habits[i] = habit;
  else { state.habits.push(habit); state.layoutT = habit.t; }
  delete state.deleted[habit.id];
  save();
}

export function deleteHabit(id) {
  state.habits = state.habits.filter((h) => h.id !== id);
  state.deleted[id] = now();
  for (const day of Object.keys(state.entries)) delete state.entries[day][id];
  save();
}

export function moveHabit(id, dir) {
  const i = state.habits.findIndex((h) => h.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= state.habits.length) return;
  [state.habits[i], state.habits[j]] = [state.habits[j], state.habits[i]];
  state.layoutT = now();
  save();
}

// Adds a goal version from a date on; older days keep their old goal.
export function setGoal(habit, from, target, threshold) {
  const goals = habit.goals.filter((g) => g.from !== from);
  goals.push({ from, target, threshold });
  goals.sort((a, b) => a.from.localeCompare(b.from));
  habit.goals = goals;
}

// ---- merging (sync between devices) ----

export function mergeStates(a, b) {
  a = migrate(structuredClone(a));
  b = migrate(structuredClone(b));
  // resetAt: everything logged before this moment was cleared on purpose (on any device).
  const resetAt = Math.max(a.resetAt, b.resetAt);
  const out = { version: 1, entries: {}, pauses: {}, deleted: {}, layoutT: Math.max(a.layoutT, b.layoutT), resetAt };

  for (const src of [a.deleted, b.deleted]) for (const [id, t] of Object.entries(src)) out.deleted[id] = Math.max(out.deleted[id] ?? 0, t);

  // Habits: newer version wins; order comes from whichever side changed it last.
  const byId = new Map();
  for (const h of [...a.habits, ...b.habits]) {
    const cur = byId.get(h.id);
    if (!cur || h.t > cur.t) byId.set(h.id, h);
  }
  const orderSrc = b.layoutT > a.layoutT ? [b, a] : [a, b];
  const ids = [];
  for (const s of orderSrc) for (const h of s.habits) if (!ids.includes(h.id)) ids.push(h.id);
  out.habits = ids.map((id) => byId.get(id)).filter((h) => !(out.deleted[h.id] >= h.t));

  for (const s of [a, b]) {
    for (const [day, items] of Object.entries(s.entries)) {
      out.entries[day] ??= {};
      for (const [hid, e] of Object.entries(items)) {
        if (out.deleted[hid] || e.t <= resetAt) continue;
        const cur = out.entries[day][hid];
        if (!cur || e.t > cur.t) out.entries[day][hid] = e;
      }
    }
    for (const [day, p] of Object.entries(s.pauses)) {
      if (p.t <= resetAt) continue;
      const cur = out.pauses[day];
      if (!cur || p.t > cur.t) out.pauses[day] = p;
    }
  }
  return out;
}

// Clears all logged values and pauses on every device; habits and goals stay.
export function clearEntries() {
  state.entries = {};
  state.pauses = {};
  state.resetAt = now();
  save();
}

// Replaces local data with merged data from the server (does not trigger another upload).
export function applyMerged(merged) {
  state = migrate(merged);
  save(false);
}

// ---- backup ----

export function exportJSON() {
  return JSON.stringify(state, null, 2);
}

export function importJSON(text) {
  const s = JSON.parse(text);
  if (!s || s.version !== 1 || !Array.isArray(s.habits)) throw new Error('Unbekanntes Format');
  // Stamp the backup as the newest version so it also wins on other devices.
  const t = now();
  const m = migrate(s);
  m.habits.forEach((h) => (h.t = t));
  for (const day of Object.values(m.entries)) for (const e of Object.values(day)) e.t = t;
  for (const p of Object.values(m.pauses)) p.t = t;
  m.layoutT = t;
  state = m;
  save();
}

export function newId(name) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'habit';
  let id = base;
  let n = 2;
  while (state.habits.some((h) => h.id === id) || state.deleted[id]) id = `${base}-${n++}`;
  return id;
}
