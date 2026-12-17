import * as S from './store.js';
import * as D from './dates.js';
import * as Sync from './sync.js';
import { goalFor, ratio, dailyScore, weeklyProgress, dayScore, weekScore, habitAverage, isCorrected, rangeScore, rangeValue } from './scoring.js';

const app = document.getElementById('app');
const ui = {
  view: 'heute',
  day: D.todayKey(),
  week: D.todayKey(),
  hist: { habit: 'all', gran: 'week', metric: 'pct', offset: 0, sel: null },
  cal: { mode: 'month', anchor: D.todayKey() },
  editId: null, // habit id, 'new', or null
  draft: null,
  editing: null, // habitId of the value currently typed in
};

const SOURCES = { manual: 'Manuell', health: 'Apple Health', strava: 'Strava', screentime: 'Bildschirmzeit' };
const SOURCE_TAG = { health: 'Health', strava: 'Strava', screentime: 'Bildschirmzeit' };

// ---------- helpers ----------

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v) => (v ?? 0).toLocaleString('de-DE', { maximumFractionDigits: 2 });
const pct = (s) => (s === null || s === undefined ? '–' : `${Math.round(s * 100)}%`);
const unitText = (h) => (h.unit === 'x' ? 'mal' : h.unit);
const fmtTarget = (h, t) => fmt(h.unit === 'x' ? Math.max(1, Math.round(t)) : Math.round(t * 10) / 10);
const level = (s) => (s === null ? 'none' : s >= 1 ? 'l4' : s >= 0.7 ? 'l3' : s >= 0.4 ? 'l2' : s > 0 ? 'l1' : 'l0');

function ring(score, size = 62) {
  const r = size / 2 - 6;
  const c = 2 * Math.PI * r;
  const off = c * (1 - (score ?? 0));
  return `<div class="ring" style="width:${size}px;height:${size}px">
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--soft)" stroke-width="6"/>
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${score >= 1 ? 'var(--b600)' : 'var(--b400)'}" stroke-width="6"
        stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
    </svg><div class="p">${pct(score)}</div></div>`;
}

function bar(h, value, target, threshold) {
  const r = h.direction === 'atMost' ? (target ? value / target : 0) : ratio(h, value, target);
  const w = Math.min(100, Math.round(r * 100));
  const over = h.direction === 'atMost' && value > target;
  const mark = h.direction === 'atMost' ? '' : `<div class="mark" style="left:${Math.round(threshold * 100)}%"></div>`;
  return `<div class="bar"><div class="fill${over ? ' over' : ''}" style="width:${w}%"></div>${mark}</div>`;
}

function stepper(h, day) {
  const v = S.effectiveValue(day, h.id);
  const valHtml = ui.editing === h.id
    ? `<input type="number" inputmode="decimal" step="any" min="0" value="${v ?? ''}" data-input="${h.id}" aria-label="Wert für ${esc(h.name)}">`
    : `<button class="val" data-act="edit" data-id="${h.id}" aria-label="Wert eintippen">${v === undefined ? '–' : fmt(v)}</button>`;
  return `<div class="stepper">
    ${h.period === 'weekly' ? '<span class="lbl">heute</span>' : ''}
    <button data-act="dec" data-id="${h.id}" aria-label="weniger">−</button>${valHtml}<button data-act="inc" data-id="${h.id}" aria-label="mehr">+</button>
  </div>`;
}

function sourceTag(h, day) {
  if (h.source === 'manual') return '';
  if (isCorrected(day, h.id)) return `<span class="tag grey">korrigiert</span>`;
  return `<span class="tag">${SOURCE_TAG[h.source]}</span>`;
}

// ---------- view: today ----------

function dailyRow(h, day, paused) {
  const goal = goalFor(h, day);
  if (!goal) return '';
  const value = S.effectiveValue(day, h.id) ?? 0;
  const score = dailyScore(h, day);
  const done = score !== null && score >= 1;
  const entry = S.getEntry(day, h.id);
  let hint = '';
  if (isCorrected(day, h.id)) {
    hint = `<div class="hint">Importiert: ${fmt(entry.auto)} ${unitText(h)} · <button class="link" data-act="reset" data-id="${h.id}">zurücksetzen</button></div>`;
  } else if (entry?.auto !== undefined && entry.value === undefined && h.direction === 'atLeast' && entry.auto < goal.target * 0.5) {
    hint = `<div class="hint warn">Ungewöhnlich wenig. Stimmt das? Tippe auf den Wert, um ihn zu korrigieren.</div>`;
  } else if (h.direction === 'atMost' && value > goal.target) {
    hint = `<div class="hint">Etwas drüber, passiert. Morgen ist ein neuer Tag.</div>`;
  }
  return `<div class="habit${done ? ' done' : ''}${paused ? ' dim' : ''}">
    <div class="habit-top">
      <span class="emoji">${esc(h.emoji || '•')}</span>
      <div class="habit-main">
        <div class="name">${esc(h.name)}${done ? '<span class="ok">✓</span>' : ''}</div>
        <div class="sub">${fmt(value)} / ${h.direction === 'atMost' ? 'max. ' : ''}${fmt(goal.target)} ${unitText(h)} ${sourceTag(h, day)}</div>
      </div>
      ${stepper(h, day)}
    </div>
    ${bar(h, value, goal.target, goal.threshold)}
    ${hint}
  </div>`;
}

function weeklyRow(h, day) {
  const w = weeklyProgress(h, day);
  if (!w) return '';
  const done = w.score !== null && w.score >= 1;
  const days = D.weekDays(day);
  const daysLeft = days.filter((d) => d >= D.todayKey() && !S.isPaused(d)).length;
  let hint;
  if (w.paused) hint = 'Diese Woche ist pausiert.';
  else if (done) hint = 'Geschafft. Alles darüber ist Bonus.';
  else if (days[6] < D.todayKey()) hint = `${pct(w.score)} erreicht. Jeder Teil zählt.`;
  else {
    const need = h.unit === 'x' ? Math.ceil(w.need - 0.001) : Math.round(w.need * 10) / 10;
    hint = `Noch ${fmt(need)} ${unitText(h)} bis Sonntag${daysLeft > 1 ? `, ${daysLeft} Tage Zeit` : ''}.`;
  }
  const reduced = w.target < w.goal.target - 0.001 ? ` <span class="tag grey">wegen Pause angepasst</span>` : '';
  return `<div class="habit${done ? ' done' : ''}">
    <div class="habit-top">
      <span class="emoji">${esc(h.emoji || '•')}</span>
      <div class="habit-main">
        <div class="name">${esc(h.name)}${done ? '<span class="ok">✓</span>' : ''}</div>
        <div class="sub">${fmt(Math.round(w.sum * 100) / 100)} / ${fmtTarget(h, w.target)} ${unitText(h)} diese Woche ${sourceTag(h, day)}${reduced}</div>
      </div>
      ${stepper(h, day)}
    </div>
    ${bar(h, w.sum, w.target, w.goal.threshold)}
    <div class="hint">${hint}</div>
  </div>`;
}

function viewToday() {
  const day = ui.day;
  const isToday = day === D.todayKey();
  const paused = S.isPaused(day);
  const habits = S.activeHabits();
  const daily = habits.filter((h) => h.period === 'daily');
  const weekly = habits.filter((h) => h.period === 'weekly');
  const week = D.weekDays(day);
  const weekPaused = week.every((d) => S.isPaused(d));
  const score = dayScore(day);
  const title = isToday ? 'Heute' : day === D.addDays(D.todayKey(), -1) ? 'Gestern' : D.shortDate(day);

  return `
  <div class="head">
    <button class="icon-btn" data-act="day" data-n="-1" aria-label="Vorheriger Tag">‹</button>
    <div class="grow">
      <div class="muted">${D.longDate(day)}</div>
      <h1>${title}</h1>
    </div>
    ${!isToday ? `<button class="btn" data-act="today">Heute</button>` : ''}
    <button class="icon-btn" data-act="day" data-n="1" ${isToday ? 'disabled' : ''} aria-label="Nächster Tag">›</button>
    ${paused ? '' : ring(score)}
  </div>
  ${paused ? `<div class="banner"><span>☾</span><div class="grow">Dieser Tag ist pausiert. Er zählt weder für noch gegen dich.</div><button class="btn" data-act="pause-day">Fortsetzen</button></div>` : ''}
  <div class="sec">Täglich</div>
  ${daily.map((h) => dailyRow(h, day, paused)).join('') || '<div class="muted">Keine täglichen Habits.</div>'}
  <div class="sec">Diese Woche</div>
  ${weekly.map((h) => weeklyRow(h, day)).join('') || '<div class="muted">Keine Wochenziele.</div>'}
  <div class="pausebox">
    <p>Krank, Urlaub oder eine stressige Phase? Pausierte Tage zählen weder für noch gegen dich. Wochenziele werden dann anteilig kleiner.</p>
    <div class="row-btns">
      <button class="btn" data-act="pause-day">${paused ? 'Tag fortsetzen' : 'Diesen Tag pausieren'}</button>
      <button class="btn" data-act="pause-week">${weekPaused ? 'Woche fortsetzen' : 'Ganze Woche pausieren'}</button>
    </div>
  </div>`;
}

// ---------- view: week ----------

function viewWeek() {
  const days = D.weekDays(ui.week);
  const today = D.todayKey();
  const ws = weekScore(ui.week);
  const scores = days.map((d) => dayScore(d));
  const counted = scores.filter((s) => s !== null);
  const good = counted.filter((s) => s >= 0.8).length;
  const pausedCount = days.filter((d) => S.isPaused(d)).length;
  const habits = S.activeHabits();
  const isCurrent = days.includes(today);
  const weekPaused = days.every((d) => S.isPaused(d));

  const dayBars = days.map((d, i) => {
    const s = scores[i];
    let cls = 'colfill';
    let style = '';
    if (S.isPaused(d)) cls += ' paused';
    else if (s === null) cls += ' empty';
    else { style = `height:${Math.max(4, Math.round(s * 100))}%`; if (s >= 1) cls += ' full'; }
    return `<div class="daybar${d === today ? ' today' : ''}" data-act="goto-day" data-day="${d}">
      <div class="col"><div class="${cls}" style="${style}"></div></div>
      <div class="d">${D.SHORT_DAYS[i]}${s !== null && !S.isPaused(d) ? ` · ${Math.round(s * 100)}` : ''}</div></div>`;
  }).join('');

  const dailyGrid = habits.filter((h) => h.period === 'daily').map((h) => {
    const cells = days.map((d) => {
      if (S.isPaused(d)) return `<div class="cell paused" title="Pause"></div>`;
      const s = dailyScore(h, d);
      return `<div class="cell ${level(s)}" title="${D.shortDate(d)}: ${pct(s)}"></div>`;
    }).join('');
    return `<div class="hn">${esc(h.emoji)} ${esc(h.name)}</div>${cells}`;
  }).join('');

  const weeklyRows = habits.filter((h) => h.period === 'weekly').map((h) => {
    const w = weeklyProgress(h, ui.week);
    if (!w) return '';
    return `<div class="wk-row"><div class="hn">${esc(h.emoji)} ${esc(h.name)} <span class="muted">${fmt(Math.round(w.sum * 10) / 10)} / ${fmtTarget(h, w.target)} ${unitText(h)}</span></div>
      <div class="${w.score >= 1 ? 'habit done' : ''}" style="background:none;box-shadow:none;padding:0;margin:0">${bar(h, w.sum, w.target, w.goal.threshold)}</div></div>`;
  }).join('');

  return `
  <div class="head">
    <button class="icon-btn" data-act="week" data-n="-7" aria-label="Vorherige Woche">‹</button>
    <div class="grow"><div class="muted">${D.shortDate(days[0])} – ${D.shortDate(days[6])}</div><h1>KW ${D.isoWeek(days[0])}</h1></div>
    ${!isCurrent ? `<button class="btn" data-act="this-week">Diese Woche</button>` : ''}
    <button class="icon-btn" data-act="week" data-n="7" ${isCurrent ? 'disabled' : ''} aria-label="Nächste Woche">›</button>
  </div>
  <div class="metrics">
    <div class="metric"><div class="muted">Wochenschnitt</div><div class="v">${weekPaused ? '☾' : pct(ws)}</div></div>
    <div class="metric"><div class="muted">Gute Tage (ab 80%)</div><div class="v">${good} / ${counted.length}</div></div>
    <div class="metric"><div class="muted">Pausentage</div><div class="v">${pausedCount}</div></div>
  </div>
  <div class="card">
    <h2>Tage</h2>
    <div class="daybars">${dayBars}</div>
  </div>
  <div class="card">
    <h2 style="margin-bottom:10px">Täglich</h2>
    <div class="grid"><div></div>${D.SHORT_DAYS.map((d) => `<div class="dh">${d}</div>`).join('')}${dailyGrid}</div>
    ${weeklyRows ? `<h2 style="margin:18px 0 0">Wochenziele</h2>${weeklyRows}` : ''}
  </div>
  <div class="row-btns"><button class="btn" data-act="pause-week-of">${weekPaused ? 'Pause für diese Woche aufheben' : 'Diese Woche pausieren'}</button></div>`;
}

// ---------- view: history ----------

const GRAN = { day: ['Tage', 30], week: ['Wochen', 12], month: ['Monate', 12], year: ['Jahre', 6] };
const MONTHS_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

// The periods shown in the chart, oldest first.
function chartPeriods(gran, offset) {
  const today = D.todayKey();
  const n = GRAN[gran][1];
  const out = [];
  if (gran === 'day') {
    const end = D.addDays(today, -offset * n);
    for (let i = n - 1; i >= 0; i--) { const d = D.addDays(end, -i); out.push({ start: d, end: d, label: D.shortDate(d), long: D.longDate(d) }); }
  } else if (gran === 'week') {
    const end = D.addDays(D.weekStart(today), -offset * n * 7);
    for (let i = n - 1; i >= 0; i--) {
      const s = D.addDays(end, -i * 7);
      out.push({ start: s, end: D.addDays(s, 6), label: `KW${D.isoWeek(s)}`, long: `KW ${D.isoWeek(s)} · ${D.shortDate(s)} – ${D.shortDate(D.addDays(s, 6))}` });
    }
  } else if (gran === 'month') {
    const now = new Date();
    for (let i = n - 1; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - offset * n - i, 1);
      const days = D.monthDays(dt.getFullYear(), dt.getMonth());
      out.push({ start: days[0], end: days[days.length - 1], label: MONTHS_SHORT[dt.getMonth()], long: `${D.MONTHS[dt.getMonth()]} ${dt.getFullYear()}` });
    }
  } else {
    const y = new Date().getFullYear() - offset * n;
    for (let i = n - 1; i >= 0; i--) out.push({ start: `${y - i}-01-01`, end: `${y - i}-12-31`, label: String(y - i), long: String(y - i) });
  }
  return out.filter((p) => p.start <= today);
}

function lineChart(points, opts) {
  const W = Math.max(280, (app.clientWidth || 700) - 40);
  const H = 190;
  const pad = { l: 38, r: 22, t: 12, b: 24 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const n = points.length;
  const x = (i) => pad.l + (n <= 1 ? iw / 2 : (i * iw) / (n - 1));
  const vals = points.map((p) => p.v).filter((v) => v !== null);
  const goals = points.map((p) => p.goal ?? null).filter((v) => v !== null);
  const max = opts.pct ? 1 : Math.max(1e-9, ...vals, ...goals) * 1.15;
  const y = (v) => pad.t + ih - (v / max) * ih;
  const ticks = opts.pct ? [0, 0.5, 1] : [0, max / 2 / 1.15, max / 1.15].map((t) => Math.round(t * 10) / 10);
  const tickLabel = (t) => (opts.pct ? `${Math.round(t * 100)}%` : fmt(t));

  let svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.aria)}">`;
  for (const t of ticks) svg += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(t)}" y2="${y(t)}" stroke="var(--line)"/><text x="${pad.l - 6}" y="${y(t) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${tickLabel(t)}</text>`;

  // goal line (values mode): steps when the goal changed
  if (!opts.pct && goals.length) {
    let d = '';
    points.forEach((p, i) => { if (p.goal != null) d += `${d ? 'L' : 'M'}${x(i)},${y(p.goal)} `; });
    svg += `<path d="${d}" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="4 4"/>`;
  }

  // line with gaps for periods without data
  let path = '';
  let pen = false;
  points.forEach((p, i) => {
    if (p.v === null) { pen = false; return; }
    path += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)} `;
    pen = true;
  });
  svg += `<path d="${path}" fill="none" stroke="var(--b400)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;

  const step = Math.ceil(n / Math.max(2, Math.floor(iw / 48)));
  points.forEach((p, i) => {
    if ((n - 1 - i) % step === 0) svg += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" font-size="11" fill="var(--muted)">${p.label}</text>`;
    if (p.v !== null) {
      const full = opts.pct ? p.v >= 1 : p.goal != null && p.v >= p.goal;
      const sel = ui.hist.sel === i;
      svg += `<circle cx="${x(i)}" cy="${y(p.v)}" r="${sel ? 6 : n > 20 ? 3 : 4}" fill="${full ? 'var(--b600)' : 'var(--card)'}" stroke="${full ? 'var(--b600)' : 'var(--b400)'}" stroke-width="2"/>`;
    }
    svg += `<rect x="${x(i) - iw / n / 2}" y="${pad.t}" width="${iw / Math.max(1, n)}" height="${ih}" fill="transparent" data-act="pt" data-i="${i}" style="cursor:pointer"><title>${esc(p.long)}</title></rect>`;
  });
  return `${svg}</svg>`;
}

function chartCard() {
  const hs = ui.hist;
  const habits = S.activeHabits();
  const habit = hs.habit === 'all' ? null : S.getHabit(hs.habit);
  // A weekly goal has no meaningful value per day.
  const gran = habit && habit.period === 'weekly' && hs.gran === 'day' ? 'week' : hs.gran;
  const pctMode = !habit || hs.metric === 'pct';
  const periods = chartPeriods(gran, hs.offset);
  const points = periods.map((p) => {
    if (pctMode) return { ...p, v: rangeScore(habit, p.start, p.end) };
    const r = rangeValue(habit, p.start, p.end);
    return { ...p, v: r ? r.value : null, goal: r ? r.goal : null };
  });
  const vals = points.map((p) => p.v).filter((v) => v !== null);
  const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  const sel = hs.sel !== null && points[hs.sel] ? points[hs.sel] : null;
  const unitLabel = habit ? (habit.period === 'weekly' ? `${unitText(habit)} pro Woche` : `${unitText(habit)} pro Tag`) : '';
  const show = (v) => (v === null ? '–' : pctMode ? pct(v) : `${fmt(Math.round(v * 10) / 10)} ${unitLabel}`);
  const msg = !pctMode || avg === null ? '' : avg >= 0.8 ? 'Sehr beständig. Genau so baut man Gewohnheiten.' : avg >= 0.6 ? 'Solide. Du bleibst dran, und das zählt am meisten.' : 'Jeder Schritt zählt. Kleinere Ziele sind völlig okay.';
  const seg = (act, cur, opts) => `<div class="seg">${opts.map(([v, l, dis]) => `<button data-act="${act}" data-v="${v}" class="${cur === v ? 'on' : ''}" ${dis ? 'disabled title="Bei Wochenzielen gibt es keinen Tageswert"' : ''}>${l}</button>`).join('')}</div>`;
  const withData = points.filter((p) => p.v !== null);
  const first = withData[0];
  const last = withData[withData.length - 1];

  return `<div class="card">
    <div class="chart-ctrl">
      <select data-input="hist-habit" aria-label="Habit">
        <option value="all">Alle Habits</option>
        ${habits.map((h) => `<option value="${h.id}" ${hs.habit === h.id ? 'selected' : ''}>${esc(h.emoji)} ${esc(h.name)}</option>`).join('')}
      </select>
      ${habit ? seg('metric', hs.metric, [['pct', 'Erfüllung %'], ['value', 'Werte']]) : ''}
    </div>
    ${seg('gran', gran, Object.entries(GRAN).map(([k, [l]]) => [k, l, habit && habit.period === 'weekly' && k === 'day']))}
    <div class="chart-head">
      <div>
        <div class="big">${sel ? show(sel.v) : show(avg)}</div>
        <div class="muted">${sel ? esc(sel.long) : `Ø ${first ? (first === last ? first.label : `${first.label} – ${last.label}`) : ''}`}${!pctMode && sel && sel.goal != null ? ` · Ziel ${fmt(sel.goal)}` : ''}</div>
      </div>
      <div class="row-btns">
        <button class="icon-btn" data-act="hist-nav" data-n="1" ${gran === 'year' ? 'disabled' : ''} aria-label="Früher">‹</button>
        <button class="icon-btn" data-act="hist-nav" data-n="-1" ${hs.offset === 0 ? 'disabled' : ''} aria-label="Später">›</button>
      </div>
    </div>
    ${vals.length ? lineChart(points, { pct: pctMode, aria: `Verlauf ${habit ? habit.name : 'alle Habits'}` }) : '<div class="empty-chart">Für diesen Zeitraum gibt es noch keine Einträge.</div>'}
    <div class="muted">${msg}${!pctMode ? ' Gestrichelt: dein Ziel zu der Zeit.' : ''}${!habit && gran === 'day' ? ' Tageswerte enthalten nur die täglichen Habits.' : ''}</div>
  </div>`;
}

function calCell(d, today, extra = '') {
  if (S.isPaused(d)) return `<div class="c cell paused" data-act="goto-day" data-day="${d}" title="${D.shortDate(d)}: Pause">${extra}</div>`;
  const s = d > today ? null : dayScore(d);
  return `<div class="c ${s === null ? 'cell none' : level(s)}${d === today ? ' today' : ''}" data-act="goto-day" data-day="${d}" title="${D.shortDate(d)}: ${pct(s)}">${extra}</div>`;
}

function calendarCard() {
  const today = D.todayKey();
  const { mode, anchor } = ui.cal;
  const avgOf = (days) => {
    const sc = days.filter((d) => !S.isPaused(d) && d <= today).map((d) => dayScore(d)).filter((s) => s !== null);
    return { avg: sc.length ? sc.reduce((a, b) => a + b, 0) / sc.length : null, n: sc.length };
  };
  const a = D.fromKey(anchor);
  let title;
  let body;
  let days;
  let atEnd;
  if (mode === 'week') {
    days = D.weekDays(anchor);
    title = `KW ${D.isoWeek(days[0])} · ${D.shortDate(days[0])} – ${D.shortDate(days[6])}`;
    atEnd = days.includes(today);
    body = `<div class="cal cal-week">${days.map((d, i) => {
      const s = S.isPaused(d) ? null : d > today ? null : dayScore(d);
      return `<div><div class="muted" style="text-align:center;font-size:11px">${D.SHORT_DAYS[i]}</div>${calCell(d, today, S.isPaused(d) ? '☾' : s === null ? '' : Math.round(s * 100))}</div>`;
    }).join('')}</div>`;
  } else if (mode === 'month') {
    days = D.monthDays(a.getFullYear(), a.getMonth());
    title = `${D.MONTHS[a.getMonth()]} ${a.getFullYear()}`;
    atEnd = days.includes(today);
    const offset = (D.fromKey(days[0]).getDay() + 6) % 7;
    body = `<div class="cal">${D.SHORT_DAYS.map((d) => `<div class="muted" style="text-align:center;font-size:11px">${d}</div>`).join('')}${'<div></div>'.repeat(offset)}${days.map((d) => calCell(d, today, D.fromKey(d).getDate())).join('')}</div>`;
  } else {
    const y = a.getFullYear();
    title = String(y);
    atEnd = y === new Date().getFullYear();
    days = [];
    body = `<div class="year">${Array.from({ length: 12 }, (_, m) => {
      const md = D.monthDays(y, m);
      days.push(...md);
      const off = (D.fromKey(md[0]).getDay() + 6) % 7;
      const st = avgOf(md);
      return `<div class="ym" data-act="open-month" data-day="${md[0]}"><div class="ymh"><span>${D.MONTHS[m]}</span><span class="muted">${st.n ? pct(st.avg) : ''}</span></div>
        <div class="cal mini-cal">${'<div></div>'.repeat(off)}${md.map((d) => calCell(d, today)).join('')}</div></div>`;
    }).join('')}</div>`;
  }
  const st = avgOf(days);
  const seg = `<div class="seg">${[['week', 'Woche'], ['month', 'Monat'], ['year', 'Jahr']].map(([v, l]) => `<button data-act="cal-mode" data-v="${v}" class="${mode === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  return `<div class="card">
    ${seg}
    <div class="head" style="margin:12px 0 0">
      <button class="icon-btn" data-act="cal-nav" data-n="-1" aria-label="Zurück">‹</button>
      <div class="grow"><h2>${title}</h2><div class="muted">Ø ${pct(st.avg)} an ${st.n} Tagen</div></div>
      <button class="icon-btn" data-act="cal-nav" data-n="1" ${atEnd ? 'disabled' : ''} aria-label="Weiter">›</button>
    </div>
    ${body}
    <div class="legend">weniger <span class="cell l0"></span><span class="cell l1"></span><span class="cell l2"></span><span class="cell l3"></span><span class="cell l4"></span> mehr · <span class="cell paused"></span> Pause</div>
  </div>`;
}

function viewHistory() {
  const thisWeek = D.weekStart(D.todayKey());
  const weeks = Array.from({ length: 8 }, (_, i) => D.addDays(thisWeek, (i - 7) * 7));
  const habitRows = S.activeHabits().map((h) => {
    const a = habitAverage(h, weeks.slice(-4));
    const mini = weeks.map((w) => {
      const s = habitAverage(h, [w]);
      return `<div class="${s === null ? 'none' : s >= 1 ? 'full' : ''}" style="height:${s === null ? 8 : Math.max(8, Math.round(s * 100))}%"></div>`;
    }).join('');
    return `<div class="hrow" data-act="chart-habit" data-id="${h.id}" style="cursor:pointer"><span class="emoji" style="font-size:18px">${esc(h.emoji)}</span><div class="hn">${esc(h.name)}<div class="muted">${h.period === 'weekly' ? 'pro Woche' : 'täglich'}</div></div><div class="mini">${mini}</div><div class="pct">${pct(a)}</div></div>`;
  }).join('');

  return `
  <div class="head"><div class="grow"><h1>Verlauf</h1></div></div>
  ${chartCard()}
  ${calendarCard()}
  <div class="card">
    <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:6px"><h2>Pro Habit</h2><span class="muted">Ø 4 Wochen · tippen für Verlauf</span></div>
    ${habitRows}
  </div>`;
}

// ---------- view: settings ----------

function goalSummary(h) {
  const g = goalFor(h, D.todayKey()) ?? h.goals[0];
  const next = h.goals.find((x) => x.from > D.todayKey());
  return `${h.direction === 'atMost' ? 'max. ' : ''}${fmt(g.target)} ${unitText(h)} ${h.period === 'weekly' ? 'pro Woche' : 'täglich'} · geschafft ab ${Math.round(g.threshold * 100)}%${next ? ` · ab ${D.shortDate(next.from)}: ${fmt(next.target)} ${unitText(h)}` : ''}`;
}

function viewSettings() {
  if (ui.editId) return viewEdit();
  const habits = S.getState().habits;
  const active = habits.filter((h) => !h.archived);
  const archived = habits.filter((h) => h.archived);
  const item = (h) => `<div class="item">
    <span class="emoji">${esc(h.emoji)}</span>
    <div class="grow"><div>${esc(h.name)}</div><div class="muted">${goalSummary(h)}${h.source !== 'manual' ? ` · ${SOURCES[h.source]}` : ''}</div></div>
    ${h.archived ? `<button class="btn" data-act="unarchive" data-id="${h.id}">Reaktivieren</button>`
      : `<button class="icon-btn" data-act="up" data-id="${h.id}" aria-label="nach oben">↑</button><button class="icon-btn" data-act="down" data-id="${h.id}" aria-label="nach unten">↓</button>`}
    <button class="btn" data-act="open-edit" data-id="${h.id}">Bearbeiten</button>
  </div>`;
  return `
  <div class="head"><div class="grow"><h1>Einstellungen</h1></div><button class="btn primary" data-act="new-habit">+ Neuer Habit</button></div>
  <div class="sec">Täglich</div>
  <div class="card slist">${active.filter((h) => h.period === 'daily').map(item).join('') || '<div class="muted">Keine</div>'}</div>
  <div class="sec">Pro Woche</div>
  <div class="card slist">${active.filter((h) => h.period === 'weekly').map(item).join('') || '<div class="muted">Keine</div>'}</div>
  ${archived.length ? `<div class="sec">Archiviert</div><div class="card slist">${archived.map(item).join('')}</div>` : ''}
  <div class="sec">Sync zwischen Geräten</div>
  ${syncCard()}
  ${Sync.configured() && Sync.session() ? `<div class="sec">Verbundene Apps</div>${stravaCard()}${healthCard()}` : ''}
  <div class="sec">Backup</div>
  <div class="card">
    <p class="muted" style="margin-top:0">Eine Kopie all deiner Daten als Datei. Gut für alle Fälle, auch mit Sync.</p>
    <div class="row-btns">
      <button class="btn" data-act="export">Backup herunterladen</button>
      <label class="btn" style="display:inline-block">Backup laden<input type="file" accept="application/json" data-input="import" hidden></label>
    </div>
  </div>
  <div class="sec">Neu anfangen</div>
  <div class="card">
    <p class="muted" style="margin-top:0">Löscht alle eingetragenen Werte und Pausen, auf allen Geräten. Deine Habits und Ziele bleiben. Läufe aus Strava (letzte 14 Tage) und die Werte vom Kurzbefehl kommen beim nächsten Abruf wieder.</p>
    <button class="btn danger" data-act="clear-entries">Alle Einträge löschen</button>
  </div>`;
}

function syncCard() {
  if (!Sync.configured()) {
    return `<div class="card"><p class="muted" style="margin:0">Der Sync ist noch nicht eingerichtet. Deine Daten liegen nur auf diesem Gerät.</p></div>`;
  }
  const s = Sync.session();
  if (!s) {
    return `<div class="card">
      <p class="muted" style="margin-top:0">Melde dich auf jedem Gerät mit demselben Konto an. Dann sind Handy und Mac immer auf demselben Stand, auch wenn du mal offline einträgst.</p>
      <form class="form" id="auth-form" onsubmit="return false">
        <div><label for="auth-email">E-Mail</label><input type="email" id="auth-email" autocomplete="username" style="width:100%;height:38px;border-radius:10px;border:0.5px solid var(--line-strong);background:var(--soft);padding:0 10px"></div>
        <div><label for="auth-pw">Passwort</label><input type="password" id="auth-pw" autocomplete="current-password" style="width:100%;height:38px;border-radius:10px;border:0.5px solid var(--line-strong);background:var(--soft);padding:0 10px"></div>
      </form>
      <div id="auth-msg" class="err" style="color:var(--muted)"></div>
      <div class="row-btns" style="margin-top:12px"><button class="btn primary" data-act="sign-in">Anmelden</button><button class="btn" data-act="sign-up">Konto erstellen</button></div>
    </div>`;
  }
  const st = Sync.status;
  const time = st.at ? st.at.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : null;
  const line = st.state === 'syncing' ? 'Synchronisiere…'
    : st.state === 'ok' ? `Synchronisiert um ${time}`
      : st.state === 'offline' || st.state === 'error' ? st.message
        : time ? `Zuletzt synchronisiert um ${time}` : 'Bereit';
  return `<div class="card">
    <div style="display:flex;align-items:center;gap:10px">
      <span class="sync-dot ${st.state}"></span>
      <div class="grow" style="flex:1;min-width:0"><div>${esc(s.user.email)}</div><div class="muted">${esc(line)}</div></div>
    </div>
    <div class="row-btns" style="margin-top:12px"><button class="btn" data-act="sync-now">Jetzt synchronisieren</button><button class="btn" data-act="sign-out">Abmelden</button></div>
  </div>`;
}

function stravaCard() {
  const st = Sync.strava;
  const msg = ui.stravaMsg ? `<div class="banner" style="margin:0 0 12px">${esc(ui.stravaMsg)}</div>` : '';
  const habits = S.activeHabits().filter((h) => h.source === 'strava');
  const uses = habits.length ? `Wird übernommen in: ${habits.map((h) => esc(h.name)).join(', ')}.` : 'Noch kein Habit nutzt Strava als Datenquelle. Stell das unter "Bearbeiten → Datenquelle" ein.';
  let body;
  if (st.connected === null) body = `<div class="muted">Status wird geladen…</div>`;
  else if (st.connected) {
    const when = st.lastSync ? st.lastSync.toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'noch nie';
    body = `<div style="display:flex;align-items:center;gap:10px"><span class="sync-dot ok"></span><div style="flex:1;min-width:0"><div>Strava${st.name ? ` · ${esc(st.name)}` : ''}</div><div class="muted">Zuletzt abgerufen: ${when}</div></div></div>
      <p class="muted">${uses} Neue Aktivitäten werden beim Öffnen der App geholt, höchstens alle 10 Minuten.</p>
      <div class="row-btns"><button class="btn" data-act="strava-sync">Jetzt abrufen</button><button class="btn" data-act="strava-disconnect">Trennen</button></div>`;
  } else {
    body = `<p class="muted" style="margin-top:0">Verbinde Strava, damit deine Läufe automatisch eingetragen werden. ${uses}</p>
      <button class="btn primary" data-act="strava-connect">Mit Strava verbinden</button>`;
  }
  return `<div class="card">${msg}${body}${st.error ? `<div class="err">${esc(st.error)}</div>` : ''}</div>`;
}

function healthCard() {
  const h = Sync.health;
  const used = S.activeHabits().filter((x) => x.source === 'health' || x.source === 'screentime');
  const uses = used.length ? `Wird übernommen in: ${used.map((x) => esc(x.name)).join(', ')}.` : 'Noch kein Habit nutzt Apple Health oder Bildschirmzeit als Datenquelle.';
  const when = h.lastUsed ? h.lastUsed.toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'noch nie';
  const fresh = ui.healthToken
    ? `<div class="keybox">
        <div class="muted">Dein Schlüssel. Er wird nur jetzt angezeigt. Trag ihn im Kurzbefehl ein.</div>
        <div class="keyrow"><code>${esc(ui.healthToken.token)}</code><button class="btn" data-act="copy" data-text="${esc(ui.healthToken.token)}">Kopieren</button></div>
        <div class="muted">Adresse für den Kurzbefehl:</div>
        <div class="keyrow"><code>${esc(ui.healthToken.url)}</code><button class="btn" data-act="copy" data-text="${esc(ui.healthToken.url)}">Kopieren</button></div>
      </div>`
    : '';
  let body;
  if (h.hasToken === null) body = `<div class="muted">Status wird geladen…</div>`;
  else if (h.hasToken) {
    body = `<div style="display:flex;align-items:center;gap:10px"><span class="sync-dot ${h.lastUsed ? 'ok' : 'idle'}"></span><div style="flex:1;min-width:0"><div>Apple Health und Bildschirmzeit</div><div class="muted">Letzte Lieferung vom Kurzbefehl: ${when}</div></div></div>
      <p class="muted">${uses}</p>${fresh}
      <div class="row-btns"><button class="btn" data-act="health-token">Neuen Schlüssel erstellen</button></div>`;
  } else {
    body = `<p class="muted" style="margin-top:0">Ein iPhone-Kurzbefehl kann jeden Morgen Schritte, Schlaf und Bildschirmzeit hierher schicken. Erstelle dafür einen persönlichen Schlüssel. ${uses}</p>${fresh}
      <button class="btn primary" data-act="health-token">Schlüssel für Kurzbefehl erstellen</button>`;
  }
  return `<div class="card">${body}${h.error ? `<div class="err">${esc(h.error)}</div>` : ''}</div>`;
}

async function authAction(kind) {
  const email = document.getElementById('auth-email').value.trim();
  const pw = document.getElementById('auth-pw').value;
  const msg = document.getElementById('auth-msg');
  msg.style.color = '';
  if (!email || !pw) { msg.textContent = 'Gib E-Mail und Passwort ein.'; return; }
  msg.style.color = 'var(--muted)';
  msg.textContent = kind === 'up' ? 'Konto wird erstellt…' : 'Anmelden…';
  try {
    if (kind === 'up') {
      const r = await Sync.signUp(email, pw);
      if (r === 'confirm') { msg.textContent = 'Fast geschafft: Bestätige den Link in deiner E-Mail und melde dich dann hier an.'; return; }
    } else {
      await Sync.signIn(email, pw);
    }
    Sync.stravaStatus();
    Sync.healthStatus();
    render();
  } catch (e) {
    msg.style.color = '';
    msg.textContent = e instanceof TypeError ? 'Keine Verbindung. Bist du online?' : e.message;
  }
}

function newDraft() {
  return { id: null, name: '', emoji: '⭐️', unit: 'min', period: 'daily', direction: 'atLeast', step: 5, source: 'manual', metric: 'sleep', target: 10, threshold: 0.8, from: 'today' };
}

// Which Health value a habit uses (same rule as the server function).
function metricOf(h) {
  if (h.metric) return h.metric;
  if (h.source === 'screentime') return 'screentime';
  return /schritt|step/i.test(String(h.unit)) ? 'steps' : 'sleep';
}

function draftFromHabit(h) {
  const g = h.goals[h.goals.length - 1];
  return { id: h.id, name: h.name, emoji: h.emoji, unit: h.unit, period: h.period, direction: h.direction, step: h.step, source: h.source, metric: metricOf(h), target: g.target, threshold: g.threshold, from: h.period === 'weekly' ? 'thisMonday' : 'today' };
}

function viewEdit() {
  const d = ui.draft;
  const h = d.id ? S.getHabit(d.id) : null;
  const seg = (field, opts) => `<div class="seg">${opts.map(([v, l]) => `<button type="button" data-act="seg" data-field="${field}" data-v="${v}" class="${d[field] === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const thrText = `${Math.round(d.threshold * 100)}% = ${fmt(Math.round(d.target * d.threshold * 100) / 100)} ${d.unit === 'x' ? 'mal' : esc(d.unit)}`;
  const today = D.todayKey();
  const history = h ? h.goals.map((g, i, arr) => {
    const end = arr[i + 1] ? D.addDays(arr[i + 1].from, -1) : null;
    const label = g.from > today ? `ab ${D.shortDate(g.from)} (geplant)` : !end || end >= today ? `${D.shortDate(g.from)} – heute` : `${D.shortDate(g.from)} – ${D.shortDate(end)}`;
    const current = g.from <= today && (!end || end >= today);
    return { g, html: `<div><span><span class="tag ${current || g.from > today ? '' : 'grey'}">${label}</span> ${h.direction === 'atMost' ? 'max. ' : ''}${fmt(g.target)} ${unitText(h)} · ab ${Math.round(g.threshold * 100)}%</span>
      ${arr.length > 1 ? `<button class="link" data-act="del-goal" data-from="${g.from}">entfernen</button>` : ''}</div>` };
  }).reverse().map((x) => x.html).join('') : '';

  return `
  <div class="head"><button class="icon-btn" data-act="close-edit" aria-label="Zurück">‹</button><div class="grow"><h1>${h ? 'Habit bearbeiten' : 'Neuer Habit'}</h1></div></div>
  <div class="card">
    <div class="form">
      <div><label>Emoji</label><input type="text" maxlength="4" value="${esc(d.emoji)}" data-field="emoji"></div>
      <div><label>Name</label><input type="text" value="${esc(d.name)}" data-field="name" placeholder="Meditieren"></div>
      <div><label>Rhythmus</label>${seg('period', [['daily', 'Täglich'], ['weekly', 'Pro Woche']])}</div>
      <div><label>Art</label>${seg('direction', [['atLeast', 'Mindestens'], ['atMost', 'Höchstens']])}</div>
      <div><label>Ziel</label><input type="number" inputmode="decimal" step="any" min="0" value="${d.target}" data-field="target"></div>
      <div><label>Einheit (z.B. min, km, L, x)</label><input type="text" value="${esc(d.unit)}" data-field="unit"></div>
      <div><label>Schrittweite für + und −</label><input type="number" inputmode="decimal" step="any" min="0" value="${d.step}" data-field="step"></div>
      <div><label>Datenquelle</label><select data-field="source">${Object.entries(SOURCES).map(([v, l]) => `<option value="${v}" ${d.source === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      ${d.source === 'health' ? `<div><label>Wert aus Apple Health</label>${seg('metric', [['steps', 'Schritte'], ['sleep', 'Schlaf']])}</div>` : ''}
      <div class="full"><label>${d.direction === 'atMost' ? 'Gilt als geschafft ab (Toleranz)' : 'Gilt als geschafft ab'}</label>
        <div class="range"><input type="range" min="0.5" max="1" step="0.05" value="${d.threshold}" data-field="threshold"><span id="thr">${thrText}</span></div></div>
      ${h ? `<div class="full"><label>Neues Ziel gilt ab</label>${seg('from', [['today', 'Heute'], ['thisMonday', 'Diese Woche'], ['nextMonday', 'Nächste Woche'], ['always', 'Für immer']])}
        <div class="muted" style="margin-top:6px">${d.from === 'always' ? 'Achtung: Alle vergangenen Tage werden mit dem neuen Ziel neu bewertet.' : 'Vergangene Tage behalten ihr altes Ziel und werden nicht schlechter.'}</div></div>` : ''}
    </div>
    <div id="form-err" class="err"></div>
    <div class="row-btns" style="margin-top:16px"><button class="btn primary" data-act="save-habit">Speichern</button><button class="btn" data-act="close-edit">Abbrechen</button></div>
  </div>
  ${h ? `<div class="card"><h2 style="margin-bottom:8px">Zielverlauf</h2><div class="history">${history}</div></div>
  <div class="row-btns">
    <button class="btn" data-act="archive" data-id="${h.id}">${h.archived ? 'Reaktivieren' : 'Archivieren (Verlauf bleibt)'}</button>
    <button class="btn danger" data-act="delete" data-id="${h.id}">Endgültig löschen</button>
  </div>` : ''}`;
}

function saveDraft() {
  const d = ui.draft;
  const err = document.getElementById('form-err');
  const target = Number(d.target);
  const step = Number(d.step);
  if (!d.name.trim()) { err.textContent = 'Gib dem Habit einen Namen.'; return; }
  if (!(target > 0)) { err.textContent = 'Das Ziel muss größer als 0 sein.'; return; }
  if (!(step > 0)) { err.textContent = 'Die Schrittweite muss größer als 0 sein.'; return; }
  const today = D.todayKey();
  const fromMap = { today, thisMonday: D.weekStart(today), nextMonday: D.addDays(D.weekStart(today), 7) };
  const base = { name: d.name.trim(), emoji: d.emoji.trim() || '•', unit: d.unit.trim() || 'x', period: d.period, direction: d.direction, step, source: d.source, metric: d.source === 'health' ? d.metric : d.source === 'screentime' ? 'screentime' : undefined };

  if (d.id) {
    const h = S.getHabit(d.id);
    const updated = { ...h, ...base, goals: h.goals.slice() };
    const cur = h.goals[h.goals.length - 1];
    if (d.from === 'always') {
      updated.goals = [{ from: h.goals[0].from, target, threshold: d.threshold }];
    } else if (cur.target !== target || cur.threshold !== d.threshold) {
      S.setGoal(updated, fromMap[d.from], target, d.threshold);
    }
    S.saveHabit(updated);
  } else {
    const from = d.period === 'weekly' ? D.weekStart(today) : today;
    S.saveHabit({ id: S.newId(base.name), ...base, archived: false, goals: [{ from, target, threshold: d.threshold }] });
  }
  ui.editId = null;
  ui.draft = null;
  render();
}

// ---------- render & events ----------

function render() {
  const views = { heute: viewToday, woche: viewWeek, verlauf: viewHistory, einstellungen: viewSettings };
  app.innerHTML = views[ui.view]();
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.view === ui.view));
  if (ui.editing) {
    const inp = app.querySelector(`[data-input="${ui.editing}"]`);
    if (inp) { inp.focus(); inp.select(); }
  }
}

const STRAVA_RESULT = {
  ok: 'Strava ist verbunden. Deine Aktivitäten der letzten 60 Tage werden übernommen.',
  abgebrochen: 'Die Verbindung mit Strava wurde abgebrochen.',
  rechte: 'Bitte erlaube beim Verbinden den Zugriff auf deine Aktivitäten.',
};

function route() {
  const [v0, query] = location.hash.replace('#', '').split('?');
  const v = v0 || 'heute';
  const result = new URLSearchParams(query ?? '').get('strava');
  if (result) {
    ui.stravaMsg = STRAVA_RESULT[result] ?? '';
    history.replaceState(null, '', `${location.pathname}#einstellungen`);
    if (result === 'ok') Sync.stravaSyncNow();
  }
  ui.view = ['heute', 'woche', 'verlauf', 'einstellungen'].includes(v) ? v : 'heute';
  if (ui.view === 'einstellungen' && Sync.session() && Sync.strava.connected === null) { Sync.stravaStatus(); Sync.healthStatus(); }
  ui.editing = null;
  render();
  window.scrollTo(0, 0);
}

function commitInput(inp) {
  const id = inp.dataset.input;
  const raw = inp.value.replace(',', '.').trim();
  ui.editing = null;
  if (raw === '') { render(); return; }
  const v = Number(raw);
  if (Number.isFinite(v) && v >= 0) S.setValue(ui.day, id, v);
  else render();
}

app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const id = el.dataset.id;
  const h = id ? S.getHabit(id) : null;
  switch (act) {
    case 'inc':
    case 'dec': {
      const cur = S.effectiveValue(ui.day, id) ?? 0;
      S.setValue(ui.day, id, cur + (act === 'inc' ? h.step : -h.step));
      break;
    }
    case 'edit': ui.editing = id; render(); break;
    case 'reset': S.resetToAuto(ui.day, id); break;
    case 'day': {
      const next = D.addDays(ui.day, Number(el.dataset.n));
      if (next <= D.todayKey()) { ui.day = next; ui.editing = null; render(); }
      break;
    }
    case 'today': ui.day = D.todayKey(); render(); break;
    case 'pause-day': S.setPaused([ui.day], !S.isPaused(ui.day)); break;
    case 'pause-week': {
      const days = D.weekDays(ui.day);
      S.setPaused(days, !days.every((d) => S.isPaused(d)));
      break;
    }
    case 'pause-week-of': {
      const days = D.weekDays(ui.week);
      S.setPaused(days, !days.every((d) => S.isPaused(d)));
      break;
    }
    case 'week': {
      const next = D.addDays(ui.week, Number(el.dataset.n));
      if (D.weekStart(next) <= D.weekStart(D.todayKey())) { ui.week = next; render(); }
      break;
    }
    case 'this-week': ui.week = D.todayKey(); render(); break;
    case 'goto-day':
      if (el.dataset.day <= D.todayKey()) { ui.day = el.dataset.day; location.hash = 'heute'; }
      break;
    case 'goto-week': ui.week = el.dataset.day; location.hash = 'woche'; break;
    case 'gran': ui.hist.gran = el.dataset.v; ui.hist.offset = 0; ui.hist.sel = null; render(); break;
    case 'metric': ui.hist.metric = el.dataset.v; ui.hist.sel = null; render(); break;
    case 'hist-nav': ui.hist.offset = Math.max(0, ui.hist.offset + Number(el.dataset.n)); ui.hist.sel = null; render(); break;
    case 'pt': ui.hist.sel = ui.hist.sel === Number(el.dataset.i) ? null : Number(el.dataset.i); render(); break;
    case 'chart-habit': ui.hist.habit = id; ui.hist.sel = null; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); break;
    case 'cal-mode': ui.cal.mode = el.dataset.v; render(); break;
    case 'open-month': ui.cal = { mode: 'month', anchor: el.dataset.day }; render(); break;
    case 'cal-nav': {
      const n = Number(el.dataset.n);
      const a = D.fromKey(ui.cal.anchor);
      let next;
      if (ui.cal.mode === 'week') next = D.addDays(ui.cal.anchor, 7 * n);
      else if (ui.cal.mode === 'month') next = D.toKey(new Date(a.getFullYear(), a.getMonth() + n, 1));
      else next = D.toKey(new Date(a.getFullYear() + n, 0, 1));
      ui.cal.anchor = next > D.todayKey() ? D.todayKey() : next;
      render();
      break;
    }
    case 'up': S.moveHabit(id, -1); break;
    case 'down': S.moveHabit(id, 1); break;
    case 'new-habit': ui.editId = 'new'; ui.draft = newDraft(); render(); window.scrollTo(0, 0); break;
    case 'open-edit': ui.editId = id; ui.draft = draftFromHabit(h); render(); window.scrollTo(0, 0); break;
    case 'close-edit': ui.editId = null; ui.draft = null; render(); break;
    case 'seg': {
      ui.draft[el.dataset.field] = el.dataset.v;
      if (el.dataset.field === 'period' && ui.draft.id) ui.draft.from = el.dataset.v === 'weekly' ? 'thisMonday' : 'today';
      render();
      break;
    }
    case 'save-habit': saveDraft(); break;
    case 'del-goal': {
      const hh = S.getHabit(ui.draft.id);
      hh.goals = hh.goals.filter((g) => g.from !== el.dataset.from);
      S.saveHabit(hh);
      ui.draft = draftFromHabit(hh);
      render();
      break;
    }
    case 'archive':
    case 'unarchive':
      S.saveHabit({ ...h, archived: act === 'unarchive' ? false : !h.archived });
      ui.editId = null;
      render();
      break;
    case 'delete':
      if (confirm(`„${h.name}" endgültig löschen? Alle Einträge dieses Habits gehen verloren. Archivieren behält den Verlauf.`)) {
        S.deleteHabit(id);
        ui.editId = null;
        render();
      }
      break;
    case 'sign-in': authAction('in'); break;
    case 'sign-up': authAction('up'); break;
    case 'sign-out':
      if (confirm('Abmelden? Deine Daten bleiben auf diesem Gerät, werden aber nicht mehr abgeglichen.')) { Sync.signOut(); render(); }
      break;
    case 'sync-now': Sync.syncNow(); break;
    case 'health-token':
      if (Sync.health.hasToken && !confirm('Neuen Schlüssel erstellen? Der alte funktioniert dann nicht mehr und muss im Kurzbefehl ersetzt werden.')) break;
      Sync.createHealthToken().then((r) => { ui.healthToken = r; render(); }).catch((err) => { Sync.health.error = err.message; render(); });
      break;
    case 'copy':
      navigator.clipboard?.writeText(el.dataset.text).then(() => { el.textContent = 'Kopiert'; setTimeout(() => { el.textContent = 'Kopieren'; }, 1500); });
      break;
    case 'strava-connect':
      Sync.stravaConnect().catch((err) => { Sync.strava.error = err.message; render(); });
      break;
    case 'strava-sync': ui.stravaMsg = ''; Sync.stravaSyncNow().then(render); break;
    case 'strava-disconnect':
      if (confirm('Strava trennen? Bereits übernommene Werte bleiben erhalten.')) { ui.stravaMsg = ''; Sync.stravaDisconnect().catch((err) => { Sync.strava.error = err.message; render(); }); }
      break;
    case 'clear-entries':
      if (confirm('Wirklich alle Einträge und Pausen löschen? Das gilt für alle Geräte und lässt sich nur mit einem Backup rückgängig machen. Tipp: Lade vorher ein Backup herunter.')) {
        S.clearEntries();
        if (Sync.session()) Sync.syncNow().then(() => { if (Sync.strava.connected) return Sync.stravaSyncNow(); }).finally(render);
        alert('Alle Einträge wurden gelöscht.');
      }
      break;
    case 'export': {
      const blob = new Blob([S.exportJSON()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `goals-backup-${D.todayKey()}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      break;
    }
  }
});

app.addEventListener('keydown', (e) => {
  if (e.target.matches('.stepper input')) {
    if (e.key === 'Enter') e.target.blur();
    if (e.key === 'Escape') { ui.editing = null; render(); }
  }
});

app.addEventListener('focusout', (e) => {
  if (e.target.matches('.stepper input') && ui.editing) commitInput(e.target);
});

app.addEventListener('input', (e) => {
  const f = e.target.dataset.field;
  if (!f || !ui.draft) return;
  ui.draft[f] = f === 'threshold' ? Number(e.target.value) : e.target.value;
  if (f === 'threshold' || f === 'target') {
    const t = document.getElementById('thr');
    const target = Number(ui.draft.target) || 0;
    if (t) t.textContent = `${Math.round(ui.draft.threshold * 100)}% = ${fmt(Math.round(target * ui.draft.threshold * 100) / 100)} ${ui.draft.unit === 'x' ? 'mal' : ui.draft.unit}`;
  }
  if (f === 'direction' || f === 'source') render();
});

app.addEventListener('change', async (e) => {
  if (e.target.dataset.field === 'source') ui.draft.source = e.target.value;
  if (e.target.dataset.input === 'hist-habit') { ui.hist.habit = e.target.value; ui.hist.sel = null; render(); return; }
  if (e.target.dataset.input === 'import') {
    const file = e.target.files[0];
    if (!file) return;
    if (!confirm('Backup laden? Deine aktuellen Daten auf diesem Gerät werden ersetzt.')) return;
    try { S.importJSON(await file.text()); alert('Backup geladen.'); } catch (err) { alert(`Das Backup konnte nicht geladen werden: ${err.message}`); }
  }
});

S.subscribe(() => { if (!app.contains(document.activeElement) || !document.activeElement.matches('input, select')) render(); });
Sync.onStatus(() => { if (ui.view === 'einstellungen' && !ui.editId) render(); });
Sync.startAutoSync();
window.addEventListener('hashchange', route);

// Re-render when the day changes while the app stays open.
let lastToday = D.todayKey();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && D.todayKey() !== lastToday) {
    if (ui.day === lastToday) ui.day = D.todayKey();
    lastToday = D.todayKey();
    render();
  }
});

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

route();
