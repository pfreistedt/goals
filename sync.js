// Sync with Supabase over plain HTTP (no library). The whole data set is stored as one row per person;
// both sides are merged item by item, so phone and Mac can be used offline and catch up later.

import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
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
