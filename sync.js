// Sync with Supabase over plain HTTP (no library). The whole data set is stored as one row per person;
// both sides are merged item by item, so phone and Mac can be used offline and catch up later.

import * as CONFIG from './config.js';

// Read with fallbacks, so an outdated cached config.js can never stop the app from starting.
const SUPABASE_URL = CONFIG.SUPABASE_URL ?? '';
const SUPABASE_KEY = CONFIG.SUPABASE_KEY ?? '';
const STRAVA_FUNCTION = CONFIG.STRAVA_FUNCTION ?? 'strava';
import * as S from './store.js';

const AUTH_KEY = 'goals-auth';
const TABLE = 'goals_state';
const listeners = new Set();

export const status = { state: 'off', at: null, message: '' }; // off | idle | syncing | ok | offline | error

export const configured = () => !!(SUPABASE_URL && SUPABASE_KEY);

export function onStatus(fn) {
  listeners.add(fn);
}

function setStatus(state, message = '') {
  status.state = state;
  status.message = message;
  if (state === 'ok') status.at = new Date();
  listeners.forEach((fn) => fn());
}

export function session() {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY)); } catch { return null; }
}

function saveSession(s) {
  if (s) localStorage.setItem(AUTH_KEY, JSON.stringify(s));
  else localStorage.removeItem(AUTH_KEY);
}

function toSession(json) {
  return {
    access_token: json.access_token,
    refresh_token: json.refresh_token,
    expires_at: Date.now() + (json.expires_in ?? 3600) * 1000,
    user: { id: json.user.id, email: json.user.email },
  };
}

async function call(path, { method = 'GET', body, token, headers = {} } = {}) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${token ?? SUPABASE_KEY}`,
      'Content-Type': 'application/json',
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const msg = json?.msg || json?.error_description || json?.message || json?.error || `Fehler ${res.status}`;
    const err = new Error(translate(msg));
    err.status = res.status;
    throw err;
  }
  return json;
}

function translate(msg) {
  const m = String(msg);
  if (/invalid login credentials/i.test(m)) return 'E-Mail oder Passwort stimmt nicht.';
  if (/email not confirmed/i.test(m)) return 'Bitte bestätige zuerst deine E-Mail (Link im Postfach).';
  if (/already registered|already been registered/i.test(m)) return 'Für diese E-Mail gibt es schon ein Konto. Melde dich an.';
  if (/password should be at least/i.test(m)) return 'Das Passwort muss mindestens 6 Zeichen haben.';
  if (/rate limit/i.test(m)) return 'Zu viele Versuche. Warte kurz und probier es nochmal.';
  return m;
}

async function validToken() {
  let s = session();
  if (!s) return null;
  if (Date.now() > s.expires_at - 60_000) {
    try {
      s = toSession(await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh_token } }));
      saveSession(s);
    } catch (e) {
      if (e.status === 400 || e.status === 401) { saveSession(null); setStatus('error', 'Bitte melde dich erneut an.'); }
      throw e;
    }
  }
  return s;
}

// ---- account ----

export async function signUp(email, password) {
  const json = await call('/auth/v1/signup', { method: 'POST', body: { email, password } });
  if (json?.access_token) {
    saveSession(toSession(json));
    await syncNow();
    return 'signedIn';
  }
  return 'confirm'; // e-mail confirmation needed first
}

export async function signIn(email, password) {
  const json = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
  saveSession(toSession(json));
  await syncNow();
}

export function signOut() {
  saveSession(null);
  localStorage.removeItem('goals-strava');
  setStatus('off');
}

// ---- sync ----

let running = null;
let again = false;

export function syncNow() {
  if (!configured() || !session()) return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    setStatus('syncing');
    try {
      const s = await validToken();
      if (!s) return;
      await stravaAutoSync(s);
      const rows = await call(`/rest/v1/${TABLE}?select=data&user_id=eq.${s.user.id}`, { token: s.access_token });
      const remote = rows?.[0]?.data;
      const merged = remote ? S.mergeStates(S.getState(), remote) : S.getState();
      if (remote) S.applyMerged(merged);
      await call(`/rest/v1/${TABLE}`, {
        method: 'POST',
        token: s.access_token,
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: { user_id: s.user.id, data: S.getState(), updated_at: new Date().toISOString() },
      });
      setStatus('ok');
    } catch (e) {
      if (!navigator.onLine || e instanceof TypeError) setStatus('offline', 'Offline. Wird später nachgeholt.');
      else if (status.state !== 'error') setStatus('error', e.message);
      console.warn('Sync fehlgeschlagen', e);
    } finally {
      running = null;
      if (again) { again = false; syncNow(); }
    }
  })();
  return running;
}

let timer = null;
export function startAutoSync() {
  if (!configured()) return;
  if (session()) setStatus('idle');
  // Upload shortly after each change, and catch up whenever the app comes back to the front.
  S.onLocalChange(() => {
    clearTimeout(timer);
    timer = setTimeout(syncNow, 1500);
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
  window.addEventListener('online', () => syncNow());
  setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 5 * 60_000);
  syncNow();
}

// ---- Strava (via the Supabase function "strava") ----

const STRAVA_KEY = 'goals-strava';
const STRAVA_EVERY = 10 * 60_000;
export const strava = { connected: null, name: null, lastSync: null, error: '' };

function stravaLocal() {
  try { return JSON.parse(localStorage.getItem(STRAVA_KEY)) ?? {}; } catch { return {}; }
}

function stravaRemember(patch) {
  localStorage.setItem(STRAVA_KEY, JSON.stringify({ ...stravaLocal(), ...patch }));
}

async function stravaCall(route, method = 'POST', body) {
  const s = await validToken();
  if (!s) throw new Error('Bitte melde dich zuerst an.');
  return call(`/functions/v1/${STRAVA_FUNCTION}/${route}`, { method, body, token: s.access_token });
}

// Runs before each sync: asks the server to fetch new activities (at most every 10 minutes).
async function stravaAutoSync(s, force = false) {
  const local = stravaLocal();
  if (!local.connected) return;
  if (!force && local.at && Date.now() - local.at < STRAVA_EVERY) return;
  try {
    const r = await call(`/functions/v1/${STRAVA_FUNCTION}/sync`, { method: 'POST', token: s.access_token });
    stravaRemember({ connected: !!r?.connected, at: Date.now() });
    strava.error = '';
  } catch (e) {
    strava.error = e.message;
    console.warn('Strava-Abruf fehlgeschlagen', e);
  }
}

export async function stravaStatus() {
  if (!configured() || !session()) return strava;
  try {
    const r = await stravaCall('status', 'GET');
    Object.assign(strava, { connected: r.connected, name: r.athlete_name, lastSync: r.last_sync ? new Date(r.last_sync) : null, error: '' });
    stravaRemember({ connected: r.connected });
  } catch (e) {
    strava.connected = stravaLocal().connected ?? false;
    strava.error = /404|not found/i.test(e.message) ? 'Die Strava-Funktion ist in Supabase noch nicht eingerichtet.' : e.message;
  }
  listeners.forEach((fn) => fn());
  return strava;
}

export async function stravaConnect() {
  const r = await stravaCall('start', 'POST', { return_to: location.origin + location.pathname });
  location.href = r.url;
}

export async function stravaDisconnect() {
  await stravaCall('disconnect');
  stravaRemember({ connected: false });
  strava.connected = false;
  strava.name = null;
  listeners.forEach((fn) => fn());
}

// ---- Apple Health / Screen Time shortcut key ----

export const health = { hasToken: null, lastUsed: null, url: null, error: '' };

export async function healthStatus() {
  if (!configured() || !session()) return health;
  try {
    const r = await stravaCall('health-status', 'GET');
    Object.assign(health, { hasToken: r.has_token, lastUsed: r.last_used ? new Date(r.last_used) : null, url: r.url, error: '' });
  } catch (e) {
    health.hasToken = false;
    health.error = /404|not found|unbekannte/i.test(e.message) ? 'Bitte aktualisiere zuerst die Funktion in Supabase (siehe HEALTH.md).' : e.message;
  }
  listeners.forEach((fn) => fn());
  return health;
}

// Creates a new key; an older key stops working.
export async function createHealthToken() {
  const r = await stravaCall('health-token');
  Object.assign(health, { hasToken: true, url: r.url, error: '' });
  return r;
}

export async function stravaSyncNow() {
  const s = await validToken();
  if (!s) return;
  stravaRemember({ connected: true });
  await stravaAutoSync(s, true);
  await syncNow();
  await stravaStatus();
}
