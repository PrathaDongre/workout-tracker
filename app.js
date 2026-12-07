'use strict';
/* Workout Tracker: plan, log, history and progress. Everything is kept on this device (localStorage). */

const KEY = 'workout-tracker.v1';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const touch = matchMedia('(pointer: coarse)').matches;

/* ---------- storage ---------- */
// Nothing personal is in the code: your plan and workouts come from your Google Drive (or a backup file).
function seedData() { return { v: 1, days: [], rules: '', sessions: [] }; }
const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
let S = load();
function load() {
  try { const j = JSON.parse(localStorage.getItem(KEY)); if (j && j.v) return j; } catch (e) {}
  return seedData();
}
function save() { stamp(); saveLocal(); G.schedule(); }
function saveLocal() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Could not save on this device'); } }

/* Change times, so two devices can be merged: each workout carries `mod` (when it last changed), the plan carries
 * `planAt`, and deleted workouts leave a note in `deleted` so they don't come back from the other device. */
const snap = {};
function snapKey(s) { const { mod, ...rest } = s; return JSON.stringify(rest); }
function resetSnap() {
  for (const k in snap) delete snap[k];
  S.sessions.forEach(s => snap[s.id] = snapKey(s));
  if (S.days.length && !S.planAt) S.planAt = 1; // older data had no plan time; anything beats an empty plan
  snap['#plan'] = JSON.stringify([S.days, S.rules]);
}
function forget(...list) { S.deleted ||= {}; const now = Date.now(); list.forEach(s => { S.deleted[s.id] = now; delete snap[s.id]; }); }
function stamp() {
  const now = Date.now(), seen = new Set();
  S.deleted ||= {};
  for (const s of S.sessions) {
    seen.add(s.id);
    const k = snapKey(s);
    if (snap[s.id] !== k) {
      if (snap[s.id] !== undefined || S.deleted[s.id] || !s.mod) s.mod = now;
      delete S.deleted[s.id];
      snap[s.id] = k;
    }
  }
  // Deletions are only recorded by forget(), when you delete a workout yourself, so nothing else can ever wipe one.
  for (const id of Object.keys(snap)) if (id !== '#plan' && !seen.has(id)) delete snap[id];
  const p = JSON.stringify([S.days, S.rules]);
  if (snap['#plan'] !== p) { S.planAt = now; snap['#plan'] = p; }
}

/* ---------- dates ---------- */
const iso = d => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 6e4); return z.toISOString().slice(0, 10); };
const todayISO = () => iso(new Date());
const pd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
function fmtDate(s, dow = true) {
  const d = pd(s), y = d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '';
  return (dow ? DOW[d.getDay()] + ' ' : '') + d.getDate() + ' ' + MON[d.getMonth()] + y;
}
// Session length: from your first finished set to tapping Finish.
const fmtDur = ms => { const m = Math.max(1, Math.round(ms / 6e4)); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : ''); };
const durOf = s => s.start && s.end && s.end > s.start ? fmtDur(s.end - s.start) : '';
const clock = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
function ago(s) {
  const n = Math.round((pd(todayISO()) - pd(s)) / 864e5);
  return n === 0 ? 'today' : n === 1 ? 'yesterday' : n < 14 ? n + ' days ago' : n < 60 ? Math.round(n / 7) + ' weeks ago' : Math.round(n / 30) + ' months ago';
}

/* ---------- plan helpers ---------- */
function exMap() { const m = {}; S.days.forEach((d, di) => d.exercises.forEach(e => m[e.id] = { ...e, day: d, di })); return m; }
const dayOf = id => S.days.find(d => d.id === id);
const dayNo = id => S.days.findIndex(d => d.id === id) + 1;
const entryName = (e, m = exMap()) => (e.exId && m[e.exId] ? m[e.exId].name : e.name) || 'Exercise';
const entryKey = e => e.exId || 'n:' + String(e.name || '').trim().toLowerCase();
// A set counts once it's ticked or has reps typed in. Weights alone are just last time's numbers carried over.
const filled = s => !!s.done || String(s.r ?? '').trim() !== '';
const doneSets = e => e.sets.filter(filled);
function parseTarget(t) {
  const m = String(t || '').match(/(\d+)\s*(?:rds?|rounds?)?\s*[x×]\s*(\d+)(?:\s*[-–]\s*(\d+))?/i);
  return m ? { sets: +m[1], lo: +m[2], hi: +(m[3] || m[2]) } : null;
}
// "80" -> 80, "5+5" -> 10, "-45" -> -45, "BW" -> bodyweight, "BW+10" -> bodyweight plus 10
function wVal(w) {
  w = String(w ?? '').trim().replace(/−/g, '-');
  if (!w) return null;
  const bw = /^bw/i.test(w), nums = w.replace(/^bw/i, '').match(/-?\d+(?:\.\d+)?/g) || [];
  if (!nums.length && !bw) return null;
  return { kg: nums.reduce((a, b) => a + parseFloat(b), 0), bw };
}
const wShow = w => { w = String(w ?? '').trim(); if (!w) return '—'; return /^bw$/i.test(w) ? 'BW' : w.replace(/^-/, '−') + (/\d$/.test(w) ? ' kg' : ''); };
function setsText(sets) {
  const f = sets.filter(filled);
  if (!f.length) return '';
  const ws = [...new Set(f.map(s => String(s.w).trim()))];
  if (ws.length === 1) return `${wShow(ws[0])} × ${f.map(s => s.r || '?').join(', ')}`;
  return f.map(s => `${wShow(s.w).replace(' kg', '')}×${s.r || '?'}`).join(' · ') + (f.some(s => /\d$/.test(s.w)) ? ' kg' : '');
}
const nextDay = () => {
  const done = S.sessions.filter(s => !s.draft).sort((a, b) => b.date.localeCompare(a.date))[0];
  const i = done ? S.days.findIndex(d => d.id === done.dayId) : -1;
  return S.days[(i + 1) % S.days.length] || S.days[0];
};
const sorted = () => S.sessions.filter(s => !s.draft).sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0));

// The last time this exercise was done before the given session.
function lastFor(key, cur) {
  for (const s of sorted()) {
    if (cur && (s.id === cur.id || s.date > cur.date)) continue;
    const e = s.entries.find(x => entryKey(x) === key && doneSets(x).length);
    if (e) return { s, e };
  }
  return null;
}

// What to aim for, following the plan's progression rule.
function suggestion(ex, last) {
  const t = parseTarget(ex && ex.target);
  if (!last) return t ? `First time: pick a weight you can do ${t.lo}${t.hi > t.lo ? '–' + t.hi : ''} reps with, with 1–2 reps left in the tank.` : '';
  if (!t) return '';
  const sets = doneSets(last.e), reps = sets.map(s => parseInt(s.r)).filter(n => !isNaN(n));
  if (!reps.length) return '';
  const w = wVal(sets[0].w), assisted = w && w.kg < 0;
  if (reps.length >= t.sets && reps.every(r => r >= t.hi)) {
    return assisted ? `Top of the range on every set: take 2.5 kg less assistance and go back to ${t.lo} reps.`
      : w && w.bw && !w.kg ? `Top of the range on every set: add a little weight or a harder variation, back to ${t.lo} reps.`
      : `Top of the range on every set: add 2.5 kg and go back to ${t.lo} reps.`;
  }
  const aim = reps.slice(0, t.sets); while (aim.length < t.sets) aim.push(aim[aim.length - 1]);
  const lo = aim.indexOf(Math.min(...aim)); aim[lo] = Math.min(aim[lo] + 1, Math.max(t.hi, aim[lo] + 1));
  return `Same weight, one more rep somewhere. Aim for ${aim.join(', ')}.`;
}

/* ---------- routing ---------- */
let route = [];
window.addEventListener('hashchange', render);
function go(h) { if (location.hash === h) render(); else location.hash = h; }
function render() {
  route = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const [a, b] = route;
  closePad();
  const v = $('#view');
  const locked = !G.known && !isLocal;
  document.body.classList.toggle('gate', locked);
  if (locked) { v.innerHTML = viewGate(); return; }
  if (a === 'log' && b) v.innerHTML = viewLog(b);
  else if (a === 'history') v.innerHTML = viewHistory();
  else if (a === 'progress') v.innerHTML = b ? viewExercise(decodeURIComponent(b)) : viewProgress();
  else if (a === 'plan') v.innerHTML = b ? viewDay(b) : viewPlan();
  else v.innerHTML = viewHome();
  const tab = a === 'log' ? 'home' : (a || 'home');
  $$('#tabs a').forEach(x => x.classList.toggle('on', x.dataset.tab === tab));
  document.body.classList.toggle('logging', a === 'log');
  if (a === 'progress' && b) drawChart();
  if (!render.keepScroll) window.scrollTo(0, 0);
  render.keepScroll = false;
}
function rerender() { const y = scrollY; render.keepScroll = true; render(); window.scrollTo(0, y); }

/* ---------- sign-in screen ---------- */
function viewGate() {
  const busy = G.state === 'connecting';
  return `<section class="gatebox">
    <img src="icon.svg" alt="" class="gateicon">
    <h1>Workout Tracker</h1>
    <p class="muted">Sign in with your Google account to see your plan and workouts. They're kept in your own Google Drive.</p>
    <button class="btn primary wide" data-act="sync-in" ${busy ? 'disabled' : ''}>${busy ? 'Signing in…' : 'Sign in with Google'}</button>
    <p class="fine">Only the Google account this app is set up for can sign in.</p>
  </section>`;
}

/* ---------- Today ---------- */
function viewHome() {
  if (!S.days.length && !S.sessions.length) return viewEmpty();
  const draft = S.sessions.find(s => s.draft);
  const nd = nextDay(), all = sorted();
  const weekAgo = iso(new Date(Date.now() - 6 * 864e5));
  const thisWeek = all.filter(s => s.date >= weekAgo).length;
  const monthStart = todayISO().slice(0, 8) + '01';
  const thisMonth = all.filter(s => s.date >= monthStart).length;
  const h = new Date().getHours(), hello = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  return `
  <header class="top hometop"><div><p class="eyebrow">${fmtDate(todayISO())}</p><h1>${hello}</h1></div>${syncChip()}</header>
  ${draft ? `<section class="card hero"><p class="eyebrow">In progress</p><h2>Day ${dayNo(draft.dayId)} · ${esc(dayOf(draft.dayId)?.name || '')}</h2>
    <p class="muted">${draft.entries.reduce((a, e) => a + e.sets.filter(s => s.done).length, 0)} sets done so far${draft.start ? ` · started ${clock(draft.start)}` : ''}</p>
    <a class="btn primary" href="#/log/${draft.id}">Continue workout</a></section>` : `
  <section class="card hero"><p class="eyebrow">Next up</p><h2>Day ${dayNo(nd.id)} · ${esc(nd.name)}</h2>
    <ul class="mini">${nd.exercises.map(e => `<li>${esc(e.name)} <span>${esc(e.target)}</span></li>`).join('')}</ul>
    <button class="btn primary" data-act="start" data-day="${nd.id}">Start Day ${dayNo(nd.id)}</button></section>`}
  <section class="stats">
    <div><b>${thisWeek}</b><span>this week</span></div>
    <div><b>${thisMonth}</b><span>this month</span></div>
    <div><b>${all.length}</b><span>all sessions</span></div>
  </section>
  ${draft ? '' : `<h3 class="sec">Or start another day</h3>
  <div class="days">${S.days.filter(d => d.id !== nd.id).map(d => {
    const l = all.find(s => s.dayId === d.id);
    return `<button class="day" data-act="start" data-day="${d.id}"><b>Day ${dayNo(d.id)}</b><span>${esc(d.name)}</span><small>${l ? 'Last: ' + ago(l.date) : 'Not done yet'}</small></button>`;
  }).join('')}
    <button class="day ghost" data-act="start" data-day=""><b>Empty workout</b><span>Pick exercises as you go</span></button></div>`}
  <h3 class="sec">Recent</h3>
  ${all.slice(0, 3).map(sessionRow).join('') || '<p class="muted">Nothing logged yet.</p>'}
  ${all.length > 3 ? '<a class="more" href="#/history">All history ›</a>' : ''}`;
}

function viewEmpty() {
  const loading = G.state === 'syncing' || G.state === 'connecting';
  return `<header class="top hometop"><div><p class="eyebrow">${fmtDate(todayISO())}</p><h1>Welcome</h1></div>${syncChip()}</header>
    ${loading ? '<section class="card"><p class="muted">Getting your workouts from Google Drive…</p></section>' : `
    <section class="card hero"><h2>Nothing here yet</h2>
      <p class="muted">Your Google Drive doesn't have any workouts for this app yet. Bring in your plan and history from your backup file (<b>my-workouts.json</b>), or build a plan from scratch.</p>
      <button class="btn primary" data-act="import">Restore a backup</button>
      <a class="btn" href="#/plan" style="width:100%;margin-top:10px">Build a plan</a></section>`}`;
}

function sessionRow(s) {
  const m = exMap(), d = dayOf(s.dayId), ents = s.entries.filter(e => doneSets(e).length);
  const sets = ents.reduce((a, e) => a + doneSets(e).length, 0);
  return `<a class="card srow" href="#/log/${s.id}">
    <div class="sdate"><b>${pd(s.date).getDate()}</b><span>${MON[pd(s.date).getMonth()]}</span></div>
    <div class="sbody"><b>${d ? `Day ${dayNo(d.id)} · ${esc(d.name)}` : 'Workout'}</b>
      <span>${ents.length} exercises · ${sets} sets${durOf(s) ? ' · ' + durOf(s) : ''}</span>
      <small>${esc(ents.map(e => entryName(e, m)).join(', '))}</small>
      ${s.notes ? `<small class="note">${esc(s.notes)}</small>` : ''}</div></a>`;
}

function startSession(dayId) {
  const d = dayOf(dayId);
  const s = { id: 's' + Date.now().toString(36), dayId: d ? d.id : '', date: todayISO(), warmup: '', notes: '', draft: true, at: Date.now(), entries: [] };
  if (d) s.entries = d.exercises.map(ex => newEntry(ex, s));
  S.sessions.push(s); save(); go('#/log/' + s.id);
}
function newEntry(ex, s) {
  const key = ex.id || 'n:' + ex.name.toLowerCase();
  const last = lastFor(key, s), t = parseTarget(ex.target);
  const lw = last ? doneSets(last.e).map(x => x.w) : [];
  const n = (t && t.sets) || lw.length || 3;
  const sets = [];
  for (let i = 0; i < n; i++) sets.push({ w: lw[i] ?? lw[lw.length - 1] ?? '', r: '', done: false });
  return ex.id ? { exId: ex.id, sets, note: '' } : { name: ex.name, sets, note: '' };
}

/* ---------- Log a workout ---------- */
function viewLog(id) {
  const s = S.sessions.find(x => x.id === id);
  if (!s) return `<p class="muted pad">That workout isn't here any more. <a href="#/">Back</a></p>`;
  const m = exMap(), d = dayOf(s.dayId);
  return `
  <header class="top logtop">
    <a class="back" href="${s.draft ? '#/' : '#/history'}">‹</a>
    <div><p class="eyebrow">${d ? 'Day ' + dayNo(d.id) : 'Workout'}${s.draft ? '' : ' · saved'}</p><h1>${d ? esc(d.name) : 'Workout'}</h1></div>
    <button class="icon" data-act="session-menu" aria-label="More">⋯</button>
  </header>
  ${s.start ? `<p class="timing">${s.draft ? `Started ${clock(s.start)} · <span data-elapsed="${s.start}">${fmtDur(Date.now() - s.start)}</span> so far` : durOf(s) ? `${clock(s.start)} – ${clock(s.end)} · <b>${durOf(s)}</b>` : `Started ${clock(s.start)}`}</p>` : ''}
  <section class="meta">
    <label>Date<input type="date" value="${s.date}" data-sf="date"></label>
    <label>Warm-up<input type="text" value="${esc(s.warmup)}" placeholder="e.g. 8 min" data-sf="warmup"></label>
  </section>
  ${s.entries.map((e, i) => entryCard(s, e, i, m)).join('')}
  <button class="btn ghost wide" data-act="add-ex">+ Add an exercise</button>
  <label class="notes">Notes<textarea data-sf="notes" rows="3" placeholder="Machines used, how it felt…">${esc(s.notes)}</textarea></label>
  ${s.draft ? `<button class="btn primary wide" data-act="finish">Finish workout</button>` : `<button class="btn wide" data-act="done-edit">Done</button>`}
  <div class="spacer"></div>`;
}

function ssLabel(day, ex) {
  if (!day || !ex) return '';
  const xs = day.exercises, i = xs.findIndex(x => x.id === ex.id);
  if (i < 0) return '';
  const inSS = xs[i].ss || (i > 0 && xs[i - 1].ss);
  if (!inSS) return '';
  let start = i; while (start > 0 && xs[start - 1].ss) start--;
  return 'Superset ' + 'ABCDEF'[i - start];
}

function entryCard(s, e, i, m) {
  const ex = e.exId ? m[e.exId] : null, name = entryName(e, m);
  const last = lastFor(entryKey(e), s);
  const t = parseTarget(ex?.target);
  const ss = ex ? ssLabel(dayOf(s.dayId), ex) : '';
  const lastReps = last ? doneSets(last.e).map(x => x.r) : [];
  return `<section class="card ex${e.sets.length && e.sets.every(x => x.done) ? ' complete' : ''}" data-i="${i}">
    <div class="ex-head">
      <div><h2>${esc(name)}</h2>
        <p class="chips">${ex?.target ? `<span class="chip">${esc(ex.target)}</span>` : ''}${ss ? `<span class="chip ss">${ss}</span>` : ''}${e.swapOf ? `<span class="chip">instead of ${esc(m[e.swapOf]?.name || '')}</span>` : ''}</p></div>
      <button class="icon" data-act="ex-menu" data-i="${i}" aria-label="Exercise options">⋯</button>
    </div>
    ${last ? `<p class="last">Last time <span>(${fmtDate(last.s.date, false)})</span>: <b>${esc(setsText(last.e.sets))}</b></p>` : ''}
    <div class="sets">
      <div class="sh"><span>Set</span><span>kg</span><span>Reps</span><span></span></div>
      ${e.sets.map((x, j) => `<div class="set${x.done ? ' done' : ''}">
        <span class="n">${j + 1}</span>
        <input class="cell" data-i="${i}" data-j="${j}" data-f="w" value="${esc(x.w)}" placeholder="${esc(last ? (doneSets(last.e)[j]?.w ?? '') : '')}" ${touch ? 'inputmode="none"' : ''} autocomplete="off" aria-label="Set ${j + 1} weight">
        <input class="cell" data-i="${i}" data-j="${j}" data-f="r" value="${esc(x.r)}" placeholder="${esc(x.rh || lastReps[j] || (t ? (t.lo === t.hi ? t.lo : t.lo + '–' + t.hi) : ''))}" data-ph="${esc(lastReps[j] || (t ? (t.lo === t.hi ? t.lo : t.lo + '–' + t.hi) : ''))}" ${touch ? 'inputmode="none"' : 'inputmode="numeric"'} autocomplete="off" aria-label="Set ${j + 1} reps">
        <button class="tick" data-act="tick" data-i="${i}" data-j="${j}" aria-label="Set done">✓</button>
      </div>`).join('')}
    </div>
    <div class="ex-foot">
      <button class="link" data-act="add-set" data-i="${i}">+ Set</button>
      ${e.sets.length ? `<button class="link" data-act="del-set" data-i="${i}">− Set</button>` : ''}
      <button class="link" data-act="ex-note" data-i="${i}">${e.note ? 'Edit note' : 'Note'}</button>
    </div>
    ${e.note ? `<p class="enote">${esc(e.note)}</p>` : ''}
  </section>`;
}

const cur = () => route[0] === 'log' ? S.sessions.find(x => x.id === route[1]) : null;

/* ---------- History ---------- */
function viewHistory() {
  const all = sorted();
  if (!all.length) return `<header class="top"><h1>History</h1></header><p class="muted">Nothing logged yet.</p>`;
  let html = '<header class="top"><h1>History</h1><p class="muted">' + all.length + ' workouts</p></header>', month = '';
  for (const s of all) {
    const m = s.date.slice(0, 7);
    if (m !== month) { month = m; html += `<h3 class="sec">${MON[+m.slice(5) - 1]} ${m.slice(0, 4)}</h3>`; }
    html += sessionRow(s);
  }
  return html;
}

/* ---------- Progress ---------- */
function stats() {
  const m = exMap(), by = {};
  const add = (key, name, day) => by[key] || (by[key] = { key, name, day, sessions: [], sets: 0, best: null });
  S.days.forEach(d => d.exercises.forEach(e => add(e.id, e.name, d)));
  for (const s of S.sessions.filter(x => !x.draft)) for (const e of s.entries) {
    const ds = doneSets(e); if (!ds.length) continue;
    const st = add(entryKey(e), entryName(e, m), null);
    st.sessions.push({ s, e }); st.sets += ds.length;
    for (const x of ds) { const v = wVal(x.w); if (v && !v.bw && (st.best === null || v.kg > st.best)) st.best = v.kg; }
  }
  Object.values(by).forEach(st => st.sessions.sort((a, b) => a.s.date.localeCompare(b.s.date)));
  return by;
}
function viewProgress() {
  const by = stats(), all = sorted();
  const totalSets = Object.values(by).reduce((a, x) => a + x.sets, 0);
  const groups = S.days.map(d => ({ d, items: d.exercises.map(e => by[e.id]) }));
  const extra = Object.values(by).filter(x => !x.day && !S.days.some(d => d.exercises.some(e => e.id === x.key)));
  const row = st => `<a class="prow" href="#/progress/${encodeURIComponent(st.key)}">
      <span class="pname">${esc(st.name)}</span>
      <span class="pnum">${st.sessions.length}<small>sessions</small></span>
      <span class="pnum">${st.sets}<small>sets</small></span>
      <span class="pnum">${st.best === null ? '—' : fmtKg(st.best)}<small>${st.best !== null && st.best < 0 ? 'least help' : 'heaviest'}</small></span>
      ${spark(st)}</a>`;
  return `<header class="top"><h1>Progress</h1><p class="muted">${all.length} workouts · ${totalSets} sets logged</p></header>
    <p class="hint">Tap an exercise to see every session and a chart.</p>
    ${groups.map(g => `<h3 class="sec">Day ${dayNo(g.d.id)} · ${esc(g.d.name)}</h3><div class="card plist">${g.items.map(row).join('')}</div>`).join('')}
    ${extra.length ? `<h3 class="sec">Other exercises</h3><div class="card plist">${extra.map(row).join('')}</div>` : ''}`;
}
const fmtKg = n => (n < 0 ? '−' : '') + (Math.round(Math.abs(n) * 100) / 100) + ' kg';
function topWeight(e) { let b = null; for (const x of doneSets(e)) { const v = wVal(x.w); if (v && !v.bw && (b === null || v.kg > b)) b = v.kg; } return b; }
function spark(st) {
  const pts = st.sessions.map(x => topWeight(x.e)).filter(v => v !== null);
  if (pts.length < 2) return '<span class="spark"></span>';
  const lo = Math.min(...pts), hi = Math.max(...pts), W = 64, H = 22;
  const p = pts.map((v, i) => `${(i / (pts.length - 1) * W).toFixed(1)},${(H - 3 - (hi === lo ? .5 : (v - lo) / (hi - lo)) * (H - 6)).toFixed(1)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 ${W} ${H}"><polyline points="${p}"/></svg>`;
}

let metric = 'top';
function viewExercise(key) {
  const st = stats()[key];
  if (!st) return `<p class="muted pad">No such exercise. <a href="#/progress">Back</a></p>`;
  const ex = exMap()[key];
  return `<header class="top logtop"><a class="back" href="#/progress">‹</a><div><p class="eyebrow">${ex ? 'Day ' + dayNo(ex.day.id) + ' · ' + esc(ex.target) : 'Exercise'}</p><h1>${esc(st.name)}</h1></div><span></span></header>
    <section class="stats">
      <div><b>${st.sessions.length}</b><span>sessions</span></div>
      <div><b>${st.sets}</b><span>sets</span></div>
      <div><b>${st.best === null ? '—' : fmtKg(st.best)}</b><span>${st.best !== null && st.best < 0 ? 'least help' : 'heaviest'}</span></div>
    </section>
    ${st.sessions.length ? `<section class="card chartcard">
      <div class="seg">${[['top', 'Heaviest set'], ['reps', 'Total reps'], ['vol', 'Volume']].map(([k, l]) => `<button data-act="metric" data-v="${k}" class="${metric === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div id="chart" data-key="${esc(key)}"></div>
      <p class="hint small">${metric === 'vol' ? 'Volume is weight × reps added up over every set. Bodyweight and assisted sets count as 0.' : metric === 'reps' ? 'All the reps done in that session.' : 'The heaviest weight used in that session. Bodyweight sets are left out.'}</p>
    </section>` : ''}
    <h3 class="sec">Every session</h3>
    ${st.sessions.slice().reverse().map(({ s, e }) => `<a class="card hrow" href="#/log/${s.id}"><span>${fmtDate(s.date)}</span><b>${esc(setsText(e.sets))}</b>${e.note ? `<small>${esc(e.note)}</small>` : ''}</a>`).join('') || '<p class="muted">Not done yet.</p>'}`;
}
function metricVal(e) {
  const ds = doneSets(e);
  if (metric === 'reps') return ds.reduce((a, x) => a + (parseInt(x.r) || 0), 0);
  if (metric === 'vol') return ds.reduce((a, x) => { const v = wVal(x.w); return a + (v && !v.bw && v.kg > 0 ? v.kg * (parseInt(x.r) || 0) : 0); }, 0);
  return topWeight(e);
}
function drawChart() {
  const el = $('#chart'); if (!el) return;
  const st = stats()[el.dataset.key];
  const pts = st.sessions.map(({ s, e }) => ({ s, e, v: metricVal(e) })).filter(p => p.v !== null);
  if (!pts.length) { el.innerHTML = '<p class="muted small">Nothing to chart for this one yet.</p>'; return; }
  const W = 340, H = 180, L = 40, R = 12, T = 14, B = 26;
  const t0 = pd(pts[0].s.date).getTime(), t1 = pd(pts[pts.length - 1].s.date).getTime();
  let lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v));
  if (metric !== 'top' || lo > 0) lo = Math.min(0, lo);
  if (hi === lo) hi = lo + 1;
  const pad = (hi - lo) * .08; hi += pad; if (lo < 0) lo -= pad;
  const x = t => t1 === t0 ? L + (W - L - R) / 2 : L + (t - t0) / (t1 - t0) * (W - L - R);
  const y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const ticks = niceTicks(lo, hi, 4);
  const line = pts.map(p => `${x(pd(p.s.date).getTime()).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const unit = metric === 'reps' ? '' : ' kg';
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="${esc(st.name)} over time">
    ${ticks.map(v => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${L - 6}" y="${y(v) + 3.5}" text-anchor="end">${Math.round(v * 10) / 10}</text>`).join('')}
    <text class="ax" x="${L}" y="${H - 6}">${fmtDate(pts[0].s.date, false)}</text>
    ${pts.length > 1 ? `<text class="ax" x="${W - R}" y="${H - 6}" text-anchor="end">${fmtDate(pts[pts.length - 1].s.date, false)}</text><polyline class="ln" points="${line}"/>` : ''}
    ${pts.map((p, i) => `<g class="pt" data-k="${i}"><circle class="hit" cx="${x(pd(p.s.date).getTime())}" cy="${y(p.v)}" r="14"/><circle class="dot" cx="${x(pd(p.s.date).getTime())}" cy="${y(p.v)}" r="4.5"/></g>`).join('')}
  </svg><div class="tipbox" hidden></div>`;
  const tipbox = $('.tipbox', el), svg = $('svg', el);
  const show = k => {
    const p = pts[k]; if (!p) return;
    $$('.pt', svg).forEach(g => g.classList.toggle('on', g.dataset.k == k));
    tipbox.hidden = false;
    tipbox.innerHTML = `<b>${fmtDate(p.s.date)}</b> · ${Math.round(p.v * 10) / 10}${unit}<br><span>${esc(setsText(p.e.sets))}</span>`;
  };
  $$('.pt', svg).forEach(g => { g.addEventListener('pointerenter', () => show(g.dataset.k)); g.addEventListener('click', () => show(g.dataset.k)); });
  show(pts.length - 1);
}
function niceTicks(lo, hi, n) {
  const step0 = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(step0)), f = step0 / mag;
  const step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag, out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}

/* ---------- Plan ---------- */
function viewPlan() {
  return `<header class="top"><h1>Plan</h1><p class="muted">${S.days.length} days · change anything, your history stays</p></header>
    ${S.days.map((d, i) => `<a class="card dayrow" href="#/plan/${d.id}">
      <b>Day ${i + 1} · ${esc(d.name)}</b>
      <ul class="mini">${d.exercises.map(e => `<li>${esc(e.name)} <span>${esc(e.target)}${e.ss ? ' · superset' : ''}</span></li>`).join('')}</ul></a>`).join('')}
    <button class="btn ghost wide" data-act="add-day">+ Add a day</button>
    <h3 class="sec">How to progress</h3>
    <section class="card"><textarea class="rules" data-rules rows="7">${esc(S.rules)}</textarea></section>
    <h3 class="sec">Your data</h3>
    <section class="card data">
      ${syncCard()}
      <p class="muted small">${G.known ? 'A copy also stays on this device, so the app works without a connection.' : 'Right now everything is saved on this device only.'} ${G.known ? 'Google Drive also keeps a dated copy from each day you use the app.' : ''} You can also download a backup file.</p>
      <div class="row"><button class="btn" data-act="export">Download backup</button><button class="btn" data-act="import">Restore a backup</button></div>
      ${G.known ? '<button class="btn wide" data-act="drive-backups" style="margin-top:10px">Bring back from a daily Drive backup</button>' : ''}
      <button class="link danger" data-act="reset">Start fresh…</button>
    </section>
    <p class="fine">General fitness tracking, not medical advice.</p>`;
}
function viewDay(id) {
  const d = dayOf(id);
  if (!d) return `<p class="muted pad">No such day. <a href="#/plan">Back</a></p>`;
  return `<header class="top logtop"><a class="back" href="#/plan">‹</a><div><p class="eyebrow">Day ${dayNo(id)}</p><h1>Edit day</h1></div><button class="icon" data-act="day-menu" aria-label="More">⋯</button></header>
    <section class="card form"><label>Name<input data-day-f="name" value="${esc(d.name)}"></label></section>
    ${d.exercises.map((e, i) => `<section class="card form exedit" data-i="${i}">
      <div class="ex-head"><b class="exn">${i + 1}</b>
        <div class="order"><button class="icon" data-act="ex-up" data-i="${i}" ${i ? '' : 'disabled'} aria-label="Move up">↑</button><button class="icon" data-act="ex-down" data-i="${i}" ${i < d.exercises.length - 1 ? '' : 'disabled'} aria-label="Move down">↓</button><button class="icon" data-act="ex-del" data-i="${i}" aria-label="Remove">✕</button></div></div>
      <label>Exercise<input data-ex-f="name" data-i="${i}" value="${esc(e.name)}"></label>
      <div class="two"><label>Target<input data-ex-f="target" data-i="${i}" value="${esc(e.target)}" placeholder="3 x 8-10"></label>
      <label>Rest (sec)<input data-ex-f="rest" data-i="${i}" value="${esc(e.rest)}" inputmode="numeric"></label></div>
      <label>Notes<input data-ex-f="notes" data-i="${i}" value="${esc(e.notes)}" placeholder="Optional"></label>
      ${i < d.exercises.length - 1 ? `<label class="check"><input type="checkbox" data-ex-f="ss" data-i="${i}" ${e.ss ? 'checked' : ''}> Superset with the next exercise</label>` : ''}
    </section>`).join('')}
    <button class="btn ghost wide" data-act="plan-add-ex">+ Add an exercise</button>
    <p class="hint">Renaming an exercise keeps its history. Targets are written like <b>3 x 8-10</b>, <b>2 x 12/side</b> or <b>3 rds x 6</b>.</p>`;
}

/* ---------- sheets, toasts ---------- */
let sheetT;
function sheet(html, onOpen) {
  clearTimeout(sheetT); const sh = $('#sheet'); $('.sheet-card', sh).innerHTML = html; sh.hidden = false;
  requestAnimationFrame(() => sh.classList.add('open'));
  onOpen && onOpen($('.sheet-card', sh));
}
function closeSheet() { const sh = $('#sheet'); sh.classList.remove('open'); clearTimeout(sheetT); sheetT = setTimeout(() => sh.hidden = true, 180); }
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });
let toastT;
function toast(msg, undo) {
  const t = $('#toast'); t.innerHTML = esc(msg) + (undo ? ' <button data-act="undo">Undo</button>' : ''); t.hidden = false;
  toast.undo = undo; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, undo ? 6000 : 2600);
}
function menu(title, items) {
  sheet(`<h3>${esc(title)}</h3>${items.map((it, i) => `<button class="mitem${it.danger ? ' danger' : ''}" data-mi="${i}">${esc(it.label)}</button>`).join('')}<button class="mitem cancel" data-mi="x">Cancel</button>`,
    card => card.onclick = e => { const b = e.target.closest('[data-mi]'); if (!b) return; closeSheet(); if (b.dataset.mi !== 'x') items[+b.dataset.mi].run(); });
}
function ask(title, { value = '', placeholder = '', options = [], multiline = false, okLabel = 'Save' } = {}, done) {
  sheet(`<h3>${esc(title)}</h3>
    ${multiline ? `<textarea class="askin" rows="4" placeholder="${esc(placeholder)}">${esc(value)}</textarea>` : `<input class="askin" value="${esc(value)}" placeholder="${esc(placeholder)}" list="askList">`}
    ${options.length ? `<div class="opts">${options.map(o => `<button class="opt" data-o="${esc(o)}">${esc(o)}</button>`).join('')}</div>` : ''}
    <div class="row"><button class="btn" data-a="x">Cancel</button><button class="btn primary" data-a="ok">${esc(okLabel)}</button></div>`,
    card => {
      const inp = $('.askin', card); setTimeout(() => { if (!touch || !options.length) inp.focus(); }, 60);
      const finish = v => { closeSheet(); done(v); };
      card.onclick = e => {
        const o = e.target.closest('[data-o]'); if (o) return finish(o.dataset.o);
        const a = e.target.closest('[data-a]'); if (!a) return;
        if (a.dataset.a === 'ok') finish(inp.value.trim()); else closeSheet();
      };
      inp.onkeydown = e => { if (e.key === 'Enter' && !multiline) finish(inp.value.trim()); };
      if (options.length) inp.oninput = () => { const q = inp.value.toLowerCase(); $$('.opt', card).forEach(b => b.hidden = !b.dataset.o.toLowerCase().includes(q)); };
    });
}
function allExerciseNames() {
  const names = new Set(); S.days.forEach(d => d.exercises.forEach(e => names.add(e.name)));
  S.sessions.forEach(s => s.entries.forEach(e => e.name && names.add(e.name)));
  return [...names];
}
function entryFromName(name, s) {
  const ex = S.days.flatMap(d => d.exercises).find(e => e.name.toLowerCase() === name.toLowerCase());
  return newEntry(ex || { name }, s);
}

/* ---------- rest timer ---------- */
const T = { end: 0, total: 0, iv: 0 };
let actx;
function startTimer(sec, label) {
  if (!sec) return;
  T.total = sec; T.end = Date.now() + sec * 1000; $('#timer .t-label').textContent = label;
  $('#timer').hidden = false; $('#timer').classList.remove('over');
  clearInterval(T.iv); T.iv = setInterval(tickTimer, 250); tickTimer();
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch (e) {}
}
function tickTimer() {
  const left = Math.max(0, Math.round((T.end - Date.now()) / 1000));
  $('#timer .t-time').textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
  $('#timer .t-fill').style.width = (100 * (1 - (T.end - Date.now()) / (T.total * 1000))) + '%';
  if (left <= 0) {
    clearInterval(T.iv); $('#timer').classList.add('over'); $('#timer .t-label').textContent = 'Rest over';
    beep(); try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) {}
    setTimeout(() => { if (Date.now() >= T.end) $('#timer').hidden = true; }, 4000);
  }
}
function beep() {
  try {
    const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = 880; o.connect(g); g.connect(actx.destination);
    g.gain.setValueAtTime(.0001, actx.currentTime); g.gain.exponentialRampToValueAtTime(.3, actx.currentTime + .02);
    g.gain.exponentialRampToValueAtTime(.0001, actx.currentTime + .5); o.start(); o.stop(actx.currentTime + .5);
  } catch (e) {}
}

/* ---------- number pad (phones) ---------- */
let padIn = null, padFresh = false;
function openPad(inp) {
  padIn = inp; padFresh = true;
  const s = cur(), e = s?.entries[+inp.dataset.i];
  $('#padLabel').textContent = `${e ? entryName(e) : ''} · set ${+inp.dataset.j + 1} · ${inp.dataset.f === 'w' ? 'kg' : 'reps'}`;
  $('#pad').classList.toggle('reps', inp.dataset.f === 'r');
  $('#pad').hidden = false; document.body.classList.add('padopen');
  $$('.cell.focus').forEach(x => x.classList.remove('focus')); inp.classList.add('focus');
  const r = inp.getBoundingClientRect(), padTop = innerHeight - $('#pad').offsetHeight;
  if (r.bottom > padTop - 12 || r.top < 70) window.scrollBy({ top: r.top - padTop / 2, behavior: 'smooth' });
}
function closePad() {
  $('#pad').hidden = true; document.body.classList.remove('padopen');
  $$('.cell.focus').forEach(x => x.classList.remove('focus'));
  if (padIn) padIn.blur(); padIn = null;
}
function padKey(k) {
  if (!padIn) return;
  let v = padIn.value; const reps = padIn.dataset.f === 'r';
  if (k === 'done') return closePad();
  if (k === 'next') {
    const cells = $$('.cell'), i = cells.indexOf(padIn);
    if (cells[i + 1]) { cells[i + 1].focus(); openPad(cells[i + 1]); } else closePad();
    return;
  }
  if (k === 'back') v = padFresh ? '' : v.slice(0, -1);
  else if (k === 'plus') v = reps ? String((parseInt(v || padIn.placeholder) || 0) + 1) : (padFresh ? '' : v) + '+';
  else if (k === 'minus') v = reps ? String(Math.max(0, (parseInt(v || padIn.placeholder) || 0) - 1)) : (padFresh || !v ? '-' : v + '-');
  else if (k === 'bw') v = reps ? v : 'BW';
  else v = (padFresh ? '' : v) + k;
  padFresh = false; padIn.value = v; setCell(padIn);
}
$('#pad').addEventListener('pointerdown', e => e.preventDefault());
$('#pad').addEventListener('click', e => { const b = e.target.closest('[data-pad]'); if (b) padKey(b.dataset.pad); });

function setCell(inp) {
  const s = cur(); if (!s) return;
  const set = s.entries[+inp.dataset.i]?.sets[+inp.dataset.j]; if (!set) return;
  const f = inp.dataset.f, j = +inp.dataset.j, sets = s.entries[+inp.dataset.i].sets, old = String(set[f] ?? ''), v = inp.value.trim();
  set[f] = v; s.at = s.at || Date.now();
  // Sets are usually repeated, so carry this to the sets below that aren't ticked yet. A weight is copied in
  // (it was blank or the same as this one). Reps become the grey hint, which ticking the set saves, so a set
  // you skip isn't counted as done.
  for (let k = j + 1; k < sets.length; k++) {
    const o = sets[k], c = $(`.cell[data-i="${inp.dataset.i}"][data-j="${k}"][data-f="${f}"]`);
    if (o.done) continue;
    if (f === 'w') { if (String(o.w ?? '') === '' || String(o.w) === old) { o.w = v; if (c) c.value = v; } }
    else if (!String(o.r ?? '').trim()) { if (v) o.rh = v; else delete o.rh; if (c) c.placeholder = v || c.dataset.ph; }
  }
  if (inp.dataset.f === 'r' && set.r && !s.start && s.draft) s.start = Date.now();
  save();
}


/* ---------- Google Drive sync ----------
 * One private file, workouts.json, in this app's hidden app-data folder in your Google Drive (the same Google
 * project as Soundshelf, so the same sign-in). Each device keeps its own copy and merges with it: the newest
 * version of each workout wins, and the newest plan wins. Google gives a site without a server a 1-hour pass,
 * so after that, syncing waits for one tap to reconnect. */
const G = {
  CLIENT_ID: '597319050670-0ffafg8lqccju4kcfp6tr10vihigo6ih.apps.googleusercontent.com',
  SCOPE: 'https://www.googleapis.com/auth/drive.appdata',
  FILE: 'workouts.json',
  token: null, expires: 0, client: null, fileId: null, busy: false, again: false, timer: 0, state: 'off', lib: null,
  get known() { try { return !!localStorage.getItem('wt-signed-in'); } catch (e) { return false; } },
  get syncedAt() { try { return +localStorage.getItem('wt-synced') || 0; } catch (e) { return 0; } },
  restore() {
    try { const t = JSON.parse(localStorage.getItem('wt-gtoken') || 'null'); if (t && t.expires > Date.now()) { this.token = t.token; this.expires = t.expires; } } catch (e) {}
    this.state = !this.known ? 'off' : this.valid() ? 'ok' : 'expired';
  },
  valid() { return !!this.token && Date.now() < this.expires; },
  loadLib() {
    return this.lib ||= new Promise((res, rej) => {
      if (window.google?.accounts?.oauth2) return res();
      const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = res; s.onerror = () => { this.lib = null; rej(new Error('Google sign-in could not load. Check your connection.')); };
      document.head.appendChild(s);
    });
  },
  async signIn() {
    await this.loadLib();
    return new Promise((res, rej) => {
      this.client ||= google.accounts.oauth2.initTokenClient({ client_id: this.CLIENT_ID, scope: this.SCOPE, callback: () => {} });
      this.client.callback = r => {
        if (r.error) return rej(new Error(r.error_description || r.error));
        this.token = r.access_token; this.expires = Date.now() + (r.expires_in - 60) * 1000;
        try { localStorage.setItem('wt-gtoken', JSON.stringify({ token: this.token, expires: this.expires })); localStorage.setItem('wt-signed-in', '1'); } catch (e) {}
        res();
      };
      this.client.error_callback = e => rej(new Error(e.type === 'popup_closed' ? 'Sign-in was closed before it finished.' : e.message || e.type || 'Sign-in was cancelled.'));
      this.client.requestAccessToken({ prompt: this.known ? '' : 'select_account' });
    });
  },
  async connect() {
    this.setState('connecting');
    try { await this.signIn(); render(); await this.sync(true); }
    catch (e) { this.setState(this.known ? 'expired' : 'off'); if (!this.known) render(); toast(e.message); }
  },
  // Forgets the pass on this device only. (Revoking it would also sign Soundshelf out, since they share a Google project.)
  signOut() {
    this.token = null; this.expires = 0; this.fileId = null;
    try { ['wt-gtoken', 'wt-signed-in', 'wt-synced', 'wt-backup'].forEach(k => localStorage.removeItem(k)); } catch (e) {}
    this.setState('off');
  },
  async req(url, opts = {}) {
    if (!this.valid()) throw Object.assign(new Error('Sign-in has run out'), { expired: true });
    const r = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + this.token } });
    if (r.status === 401) { this.expires = 0; throw Object.assign(new Error('Sign-in has run out'), { expired: true }); }
    if (!r.ok) throw new Error('Google Drive error ' + r.status);
    return r;
  },
  async sync(loud) {
    if (!this.known) return;
    if (!this.valid()) { this.setState('expired'); if (loud) toast('Tap “Reconnect” to sync'); return; }
    if (this.busy) { this.again = true; return; }
    this.busy = true; clearTimeout(this.timer); this.setState('syncing');
    const wasEmpty = !S.days.length && !S.sessions.length;
    try {
      // If two copies of the file ever got made (two devices signing in at once), read and merge every one of them,
      // and always write to the oldest, so every device ends up on the same file.
      let ids = [this.fileId];
      if (!this.fileId) {
        const fs = await this.list(`name='${this.FILE}'`);
        ids = fs.map(f => f.id); this.fileId = ids[0] || null;
      }
      let changed = false;
      for (const id of ids.filter(Boolean)) if (mergeRemote(await this.read(id))) changed = true;
      if (changed) { resetSnap(); saveLocal(); refreshAfterSync(); }
      stamp(); saveLocal();
      const body = JSON.stringify(S);
      if (!this.fileId) {
        this.fileId = await this.create(this.FILE, body);
      } else {
        await this.req(`https://www.googleapis.com/upload/drive/v3/files/${this.fileId}?uploadType=media`, { method: 'PATCH', body, headers: { 'Content-Type': 'application/json' } });
      }
      try { localStorage.setItem('wt-synced', String(Date.now())); } catch (e) {}
      await this.backup();
      this.setState('ok');
      if (wasEmpty) rerender();
      if (loud) toast('Synced with Google Drive');
    } catch (e) {
      console.warn('sync', e);
      this.setState(e.expired ? 'expired' : 'error');
      if (loud && !e.expired) toast('Sync didn’t work: ' + e.message);
    } finally {
      this.busy = false;
      if (this.again) { this.again = false; this.schedule(1000); }
    }
  },
  async list(q, order = 'createdTime') {
    const d = await (await this.req(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${encodeURIComponent(q)}&orderBy=${order}&pageSize=200&fields=files(id,name,createdTime)`)).json();
    return d.files || [];
  },
  async read(id) {
    try { return await (await this.req(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`)).json(); }
    catch (e) { if (e.expired) throw e; console.warn('read', id, e); return null; }
  },
  async create(name, body) {
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify({ name, parents: ['appDataFolder'] })], { type: 'application/json' }));
    form.append('file', new Blob([body], { type: 'application/json' }));
    return (await (await this.req('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', body: form })).json()).id;
  },
  // Once a day, a dated copy (backup-YYYY-MM-DD.json) goes next to the main file and is never changed afterwards,
  // so any day's workouts can be brought back even if something goes wrong later.
  async backup() {
    const day = todayISO();
    try {
      if (!S.sessions.length || localStorage.getItem('wt-backup') === day) return;
      const name = `backup-${day}.json`;
      if (!(await this.list(`name='${name}'`)).length) await this.create(name, JSON.stringify(S));
      localStorage.setItem('wt-backup', day);
    } catch (e) { if (e.expired) throw e; console.warn('backup', e); }
  },
  schedule(ms = 4000) { if (!this.known) return; clearTimeout(this.timer); this.timer = setTimeout(() => this.sync(), ms); },
  setState(st) { this.state = st; if ($('.gatebox')) return render(); $$('.syncchip').forEach(el => el.outerHTML = syncChip()); const c = $('#syncCard'); if (c) c.outerHTML = syncCard(); },
};

// Bring in the other device's changes. Returns true if anything here changed.
function mergeRemote(r) {
  if (!r || !Array.isArray(r.sessions)) return false;
  let changed = false;
  S.deleted ||= {};
  for (const [id, t] of Object.entries(r.deleted || {})) if (!(S.deleted[id] >= t)) { S.deleted[id] = t; }
  const idx = new Map(S.sessions.map((s, i) => [s.id, i]));
  for (const rs of r.sessions) {
    if (S.deleted[rs.id] >= (rs.mod || 0)) continue;
    const i = idx.get(rs.id);
    if (i === undefined) { S.sessions.push(rs); changed = true; }
    else if ((rs.mod || 0) > (S.sessions[i].mod || 0)) { S.sessions[i] = rs; changed = true; }
  }
  const n = S.sessions.length;
  S.sessions = S.sessions.filter(s => !(S.deleted[s.id] >= (s.mod || 0)));
  if (S.sessions.length !== n) changed = true;
  // Take the other device's plan if it's newer, or if this device has no plan at all (so a device that just signed
  // in can never send an empty plan back over the real one).
  if (Array.isArray(r.days) && ((r.planAt || 0) > (S.planAt || 0) || (!S.days.length && r.days.length))) { S.days = r.days; S.rules = r.rules; S.planAt = r.planAt; changed = true; }
  return changed;
}
// Show what came in, unless you're in the middle of typing.
function refreshAfterSync() {
  const typing = document.activeElement && document.activeElement.matches('input, textarea') || padIn;
  if (!typing && $('#sheet').hidden) rerender();
}

function syncAgo() {
  const t = G.syncedAt; if (!t) return '';
  const m = Math.round((Date.now() - t) / 6e4);
  return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : fmtDate(iso(new Date(t)), false);
}
function syncChip() {
  const st = G.state, label = {
    off: 'Sync to Drive', connecting: 'Connecting…', syncing: 'Syncing…', ok: 'Synced', expired: 'Reconnect', error: 'Sync failed',
  }[st] || '';
  return `<button class="syncchip ${st}" data-act="sync-chip" title="${st === 'ok' ? 'Synced ' + syncAgo() + '. Tap to sync now.' : ''}">
    <svg viewBox="0 0 24 24"><path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 9.2 4.5 4.5 0 0 0 7 18z"/>${st === 'ok' ? '<path d="M9.5 13.5l2 2 3.5-4"/>' : st === 'expired' || st === 'error' ? '<path d="M12 10v3M12 15.5v.1"/>' : ''}</svg>${label}</button>`;
}
function syncCard() {
  const st = G.state;
  if (!G.known || st === 'off') return `<div id="syncCard"><b>Sync with Google Drive</b>
    <p class="muted small">Sign in with your Google account (the one you use for Soundshelf) to keep your workouts safe in your Drive and the same on your phone and computer. Only this app can see the file it saves there.</p>
    <button class="btn primary" data-act="sync-in">Sign in with Google</button></div>`;
  return `<div id="syncCard"><b>Synced with Google Drive</b>
    <p class="muted small">${st === 'expired' ? 'Google’s sign-in lasts an hour. Tap Reconnect to sync again. Your workouts are still saved here meanwhile.'
      : st === 'error' ? 'The last sync didn’t work. Your workouts are still saved here.'
      : st === 'syncing' || st === 'connecting' ? 'Syncing…' : 'Last synced ' + (syncAgo() || 'not yet') + '.'}</p>
    <div class="row">${st === 'expired' ? '<button class="btn primary" data-act="sync-in">Reconnect</button>' : '<button class="btn" data-act="sync-now">Sync now</button>'}
    <button class="btn" data-act="sync-out">Sign out</button></div></div>`;
}
document.addEventListener('visibilitychange', () => { if (G.known && G.valid()) G.sync(); });

/* ---------- events ---------- */
document.addEventListener('input', e => {
  const t = e.target;
  if (t.matches('.cell')) return setCell(t);
  const s = cur();
  if (t.dataset.sf && s) { s[t.dataset.sf] = t.value; save(); return; }
  if (t.matches('[data-rules]')) { S.rules = t.value; save(); return; }
  const d = route[0] === 'plan' && dayOf(route[1]);
  if (d && t.dataset.dayF) { d[t.dataset.dayF] = t.value; save(); return; }
  if (d && t.dataset.exF) {
    const ex = d.exercises[+t.dataset.i], f = t.dataset.exF;
    ex[f] = f === 'ss' ? t.checked : f === 'rest' ? (parseInt(t.value) || 0) : t.value; save();
  }
});
document.addEventListener('change', e => {
  if (e.target.dataset.sf === 'date') rerender();
  if (e.target.id === 'importFile') importFile(e.target.files[0]);
});
document.addEventListener('focusin', e => { if (touch && e.target.matches('.cell')) openPad(e.target); });
document.addEventListener('pointerdown', e => {
  if (!padIn) return;
  if (!e.target.closest('#pad') && !e.target.closest('.cell') && !e.target.closest('.tick')) closePad();
});

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act, i = +b.dataset.i, s = cur();
  const A = actions[act]; if (A) { e.preventDefault(); A(b, i, s); }
});

const actions = {
  start: b => {
    const draft = S.sessions.find(x => x.draft);
    if (draft) return go('#/log/' + draft.id);
    startSession(b.dataset.day);
  },
  tick: (b, i, s) => {
    const e = s.entries[i], set = e.sets[+b.dataset.j];
    set.done = !set.done;
    if (set.done) {
      if (!s.start) { s.start = Date.now(); setTimeout(rerender, 0); }
      const row = b.closest('.set'), r = row.querySelector('[data-f=r]'), w = row.querySelector('[data-f=w]');
      if (!set.r && r.placeholder) { set.r = String(parseInt(r.placeholder) || r.placeholder); r.value = set.r; }
      if (!set.w && w.placeholder) { set.w = w.placeholder; w.value = set.w; }
      const ex = exMap()[e.exId], day = dayOf(s.dayId);
      let rest = ex ? ex.rest : 60;
      if (ex && ex.ss && day) rest = 0; // first half of a superset: go straight to the partner
      const isLast = e.sets.every(x => x.done);
      startTimer(rest, isLast && !(ex && ex.ss) ? 'Rest, then next exercise' : rest ? 'Rest' : '');
      if (ex && ex.ss) toast('Superset: go straight to the next exercise');
    }
    save(); closePad();
    b.closest('.set').classList.toggle('done', set.done);
    b.closest('.ex').classList.toggle('complete', e.sets.every(x => x.done));
  },
  'add-set': (b, i, s) => { const e = s.entries[i], l = e.sets[e.sets.length - 1]; e.sets.push({ w: l ? l.w : '', r: '', done: false }); save(); rerender(); },
  'del-set': (b, i, s) => { s.entries[i].sets.pop(); save(); rerender(); },
  'ex-note': (b, i, s) => ask('Note for ' + entryName(s.entries[i]), { value: s.entries[i].note, multiline: true, placeholder: 'e.g. used the leg press instead' }, v => { s.entries[i].note = v; save(); rerender(); }),
  'ex-menu': (b, i, s) => {
    const e = s.entries[i];
    menu(entryName(e), [
      { label: 'Swap for a different exercise', run: () => ask('Swap ' + entryName(e) + ' for…', { placeholder: 'Type or pick an exercise', options: allExerciseNames().filter(n => n !== entryName(e)), okLabel: 'Swap' }, v => {
        if (!v) return; const ne = entryFromName(v, s); ne.swapOf = e.swapOf || e.exId || undefined; ne.note = e.note; s.entries[i] = ne; save(); rerender();
      }) },
      { label: 'Move up', run: () => { if (i > 0) { [s.entries[i - 1], s.entries[i]] = [s.entries[i], s.entries[i - 1]]; save(); rerender(); } } },
      { label: 'Move down', run: () => { if (i < s.entries.length - 1) { [s.entries[i + 1], s.entries[i]] = [s.entries[i], s.entries[i + 1]]; save(); rerender(); } } },
      { label: 'Remove from this workout', danger: true, run: () => { const [gone] = s.entries.splice(i, 1); save(); rerender(); toast('Removed ' + entryName(gone), () => { s.entries.splice(i, 0, gone); save(); rerender(); }); } },
    ]);
  },
  'add-ex': (b, i, s) => ask('Add an exercise', { placeholder: 'Type or pick an exercise', options: allExerciseNames(), okLabel: 'Add' }, v => { if (!v) return; s.entries.push(entryFromName(v, s)); save(); rerender(); setTimeout(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }), 50); }),
  finish: (b, i, s) => {
    const sets = s.entries.reduce((a, e) => a + doneSets(e).length, 0);
    if (!sets) return menu('Nothing logged yet', [{ label: 'Discard this workout', danger: true, run: () => { forget(s); S.sessions = S.sessions.filter(x => x !== s); save(); go('#/'); } }]);
    s.entries.forEach(e => { e.sets = e.sets.filter(filled); e.sets.forEach(x => delete x.rh); });
    delete s.draft; s.at = s.end = Date.now(); save(); G.schedule(300);
    $('#timer').hidden = true; clearInterval(T.iv);
    const d = durOf(s);
    go('#/'); toast(`Saved: ${s.entries.filter(e => e.sets.length).length} exercises, ${sets} sets${d ? ' in ' + d : ''}. Nice work!`);
  },
  'done-edit': (b, i, s) => { s.entries.forEach(e => e.sets = e.sets.filter(filled)); save(); history.length > 1 ? history.back() : go('#/history'); },
  'session-menu': (b, i, s) => menu('This workout', [
    ...(s.dayId ? [{ label: 'Reset to the plan for this day', run: () => { s.entries = dayOf(s.dayId).exercises.map(ex => newEntry(ex, s)); save(); rerender(); } }] : []),
    { label: s.draft ? 'Discard this workout' : 'Delete this workout', danger: true, run: () => {
      const idx = S.sessions.indexOf(s); forget(s); S.sessions.splice(idx, 1); save(); go(s.draft ? '#/' : '#/history');
      toast('Workout deleted', () => { S.sessions.splice(idx, 0, s); save(); render(); });
    } },
  ]),
  undo: () => { $('#toast').hidden = true; toast.undo && toast.undo(); toast.undo = null; },
  'timer-add': b => { T.end += +b.dataset.v * 1000; T.total += +b.dataset.v; if (T.end > Date.now()) { $('#timer').classList.remove('over'); clearInterval(T.iv); T.iv = setInterval(tickTimer, 250); } tickTimer(); },
  'timer-stop': () => { clearInterval(T.iv); $('#timer').hidden = true; },
  metric: b => { metric = b.dataset.v; rerender(); },
  'sync-chip': () => (G.known && G.valid()) ? G.sync(true) : G.connect(),
  'sync-now': () => G.sync(true),
  'sync-in': () => G.connect(),
  'sync-out': () => menu(G.valid() ? 'Sign out on this device? Your workouts stay in your Google Drive.' : 'Reconnect first, or changes made since your last sync will be lost.', [
    ...(G.valid() ? [] : [{ label: 'Reconnect', run: () => G.connect() }]),
    { label: 'Sign out and remove workouts from this device', danger: true, run: async () => {
      if (G.valid()) { try { await G.sync(); } catch (e) {} }
      G.signOut(); S = seedData(); try { localStorage.removeItem(KEY); } catch (e) {} resetSnap(); go('#/'); render();
    } },
  ]),
  // plan
  'add-day': () => { const d = { id: 'd' + uid(), name: 'New day', short: '', exercises: [] }; S.days.push(d); save(); go('#/plan/' + d.id); },
  'plan-add-ex': () => { const d = dayOf(route[1]); d.exercises.push({ id: 'x' + uid(), name: 'New exercise', target: '3 x 10', rest: 60, ss: false, notes: '' }); save(); rerender(); setTimeout(() => { const ins = $$('[data-ex-f=name]'); const l = ins[ins.length - 1]; l && (l.focus(), l.select()); }, 30); },
  'ex-up': (b, i) => { const x = dayOf(route[1]).exercises; [x[i - 1], x[i]] = [x[i], x[i - 1]]; save(); rerender(); },
  'ex-down': (b, i) => { const x = dayOf(route[1]).exercises; [x[i + 1], x[i]] = [x[i], x[i + 1]]; save(); rerender(); },
  'ex-del': (b, i) => {
    const d = dayOf(route[1]), [gone] = d.exercises.splice(i, 1);
    // history keeps the name even though the exercise left the plan
    S.sessions.forEach(s => s.entries.forEach(e => { if (e.exId === gone.id) { e.name = gone.name; delete e.exId; } if (e.swapOf === gone.id) delete e.swapOf; }));
    save(); rerender(); toast('Removed ' + gone.name + ' from the plan. Its history is kept.');
  },
  'day-menu': () => {
    const d = dayOf(route[1]), i = S.days.indexOf(d);
    menu('Day ' + (i + 1), [
      { label: 'Move earlier', run: () => { if (i > 0) { [S.days[i - 1], S.days[i]] = [S.days[i], S.days[i - 1]]; save(); rerender(); } } },
      { label: 'Move later', run: () => { if (i < S.days.length - 1) { [S.days[i + 1], S.days[i]] = [S.days[i], S.days[i + 1]]; save(); rerender(); } } },
      { label: 'Delete this day', danger: true, run: () => {
        if (S.sessions.some(s => s.dayId === d.id)) return toast('This day has workouts logged, so it can’t be deleted. Rename it instead.');
        S.days.splice(i, 1); save(); go('#/plan');
      } },
    ]);
  },
  export: () => {
    const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `workout-backup-${todayISO()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
  import: () => $('#importFile').click(),
  'drive-backups': () => driveBackups(),
  reset: () => menu('Start fresh?', [
    { label: 'Clear my workout history (keep the plan)', danger: true, run: () => { forget(...S.sessions); S.sessions = []; save(); go('#/'); toast('History cleared'); } },
  ]),
};
function importFile(f) {
  if (!f) return;
  f.text().then(t => {
    const j = JSON.parse(t);
    if (!j || !j.v || !Array.isArray(j.days) || !Array.isArray(j.sessions)) throw new Error('bad');
    bringBack(j, true);
  }).catch(() => toast('That file isn’t a workout backup'));
}
// Adds a backup's workouts that aren't here (even ones deleted since). Never removes or overwrites a workout you have.
function bringBack(j, withPlan) {
  const now = Date.now(), have = new Set(S.sessions.map(s => s.id));
  S.deleted ||= {};
  const add = j.sessions.filter(s => !have.has(s.id));
  add.forEach(s => { s.mod = now; delete S.deleted[s.id]; S.sessions.push(s); snap[s.id] = snapKey(s); });
  if (j.days.length && (withPlan || !S.days.length)) { S.days = j.days; S.rules = j.rules || ''; }
  saveLocal(); save(); G.schedule(300); go('#/');
  toast(add.length ? `Brought back ${add.length} workout${add.length > 1 ? 's' : ''}` : 'Nothing missing: every workout in that backup is already here');
}
async function driveBackups() {
  if (!G.valid()) return toast('Sign in first (or Reconnect) to see your Drive backups');
  try {
    const fs = (await G.list(`name contains 'backup-'`, 'name desc')).slice(0, 30);
    if (!fs.length) return toast('No daily backups yet. The first one is made on your next sync.');
    menu('Bring back workouts from', fs.map(f => ({ label: fmtDate(f.name.slice(7, 17)), run: async () => {
      const j = await G.read(f.id);
      if (!j || !Array.isArray(j.sessions)) return toast('That backup couldn’t be read');
      bringBack(j, false);
    } })));
  } catch (e) { toast(e.expired ? 'Tap Reconnect first' : 'Couldn’t reach Google Drive'); }
}

setInterval(() => $$('[data-elapsed]').forEach(el => el.textContent = fmtDur(Date.now() - +el.dataset.elapsed)), 30000);

// Keep the screen on while a workout is open.
let wake;
async function keepAwake() {
  try { if (document.body.classList.contains('logging') && !wake && navigator.wakeLock) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => wake = null); } } catch (e) {}
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) keepAwake(); });
window.addEventListener('hashchange', keepAwake);

resetSnap();
G.restore();
render(); keepAwake();
if (G.known) G.sync();
