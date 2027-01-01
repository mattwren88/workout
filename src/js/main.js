import { Tracker } from './model.js';
import { render, parentOf, restInfo, restInner, sessionText } from './view.js';
import * as native from './native.js';
import { Strava } from './strava.js';

const root = document.getElementById('app');
let acts = [];
let lastTab = null;

const tracker = new Tracker({ storage: window.localStorage, onChange: draw });

tracker.health = native.health;
if (native.strava) tracker.strava = new Strava({ tracker, storage: window.localStorage, ...native.strava });
const syncStrava = () => { if (tracker.strava) tracker.strava.sync(); };
tracker.ui = {
  async shareBackup() {
    try {
      const msg = await native.shareBackup(tracker.backupText());
      tracker.setState({ backupOk: true, backupMsg: msg });
    } catch {
      tracker.setState({ backupOpen: true, backupOk: false, backupMsg: 'Could not save here. Copy the backup text below instead.' });
    }
  },
  async pickBackupFile() {
    const text = await native.pickFile();
    if (text != null) tracker.restore(text);
  }
};

let sent = null, ack = 0, synced = false;
function syncNative(s) {
  native.keepAwake(!!s.sessionStart && s.tab === 'workout');
  if (!synced) return; // hold until sets logged while the app was closed are in
  const steps = tracker.workoutSteps();
  const payload = steps
    ? { active: true, ack, session: s.sessionStart, steps, restFrom: s.restFrom || 0, restTarget: s.restTarget, restKey: s.restLift || '' }
    : { active: false, ack };
  const key = JSON.stringify(payload);
  if (key === sent) return;
  sent = key;
  native.syncWorkout(payload);
}

// Bring in sets marked done from the notification.
async function pullWorkout() {
  const r = await native.pullWorkout();
  if (r) {
    const entries = r.pending.filter((e) => e.id > ack);
    if (entries.length) ack = entries[entries.length - 1].id;
    tracker.applyDone(entries);
    if (!synced) tracker.resumeRest(r);
    // The phone already buzzed for a rest that ended while we were away.
    const s = tracker.state;
    if (entries.length && s.restFrom && restInfo(s, Date.now()).up) buzzedFor = s.restFrom;
  }
  synced = true;
  syncNative(tracker.state);
}

let theme = null;
function applyTheme(name) {
  if (name === theme) return;
  theme = name;
  if (name === 'ledger') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = name;
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim();
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta && bg) meta.setAttribute('content', bg);
  native.setBars(bg, ['iron', 'terminal', 'arcade'].includes(name));
}

function draw() {
  const s = tracker.state;
  applyTheme(s.theme);
  if (s.font === 'auto') document.documentElement.removeAttribute('data-font');
  else document.documentElement.dataset.font = s.font;
  const main = document.getElementById('main');
  const scroll = main && s.tab === lastTab ? main.scrollTop : 0;
  const out = render(tracker, Date.now());
  acts = out.acts;
  root.innerHTML = out.html;
  document.getElementById('main').scrollTop = scroll;
  // Coming from a Day C card: bring that exercise into view.
  if (s.tab !== lastTab && s.fromLog) {
    const open = root.querySelector('.group.is-open');
    if (open) open.scrollIntoView({ block: 'nearest' });
  }
  lastTab = s.tab;
  syncNative(s);
}

// A typed value commits on blur and redraws, which would swallow the tap that caused
// it. So buttons don't take focus from a field; the click commits it first.
const isCommit = (el) => !!(el && el.dataset && (el.dataset.num || el.dataset.name));
root.addEventListener('mousedown', (e) => {
  if (e.target.closest('[data-act]') && isCommit(document.activeElement)) e.preventDefault();
});
root.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn || btn.disabled) return;
  const fn = acts[Number(btn.dataset.act)];
  if (isCommit(document.activeElement)) document.activeElement.blur();
  if (fn) fn();
});

// Typed numbers and names commit on change (blur or Enter), then re-render.
root.addEventListener('change', (e) => {
  if (e.target.dataset && e.target.dataset.name) { tracker.renameCustom(e.target.dataset.name, e.target.value); return; }
  const key = e.target.dataset && e.target.dataset.num;
  if (!key) return;
  const v = parseFloat(e.target.value);
  if (!isFinite(v)) { draw(); return; }
  if (key === 'calc') tracker.setState({ calcW: Math.max(tracker.state.bar, Math.round(v * 4) / 4) });
  else if (key.startsWith('weight:')) tracker.setWeight(key.slice(7), v);
  else if (key.startsWith('dayc:')) { const [, id, field] = key.split(':'); tracker.setDayC(id, field, v); }
});
root.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (isCommit(e.target) || (e.target.dataset && e.target.dataset.draft))) e.target.blur();
});
root.addEventListener('focusin', (e) => {
  if (e.target.dataset && e.target.dataset.num) e.target.select();
});

// Text fields update state without re-rendering, so focus and caret survive.
root.addEventListener('input', (e) => {
  const key = e.target.dataset && e.target.dataset.input;
  if (key) tracker.state = { ...tracker.state, [key]: e.target.value };
  const draft = e.target.dataset && e.target.dataset.draft;
  if (draft) tracker.state = { ...tracker.state, draft: { ...tracker.state.draft, error: false, [draft]: e.target.value } };
});

// Every second: update timer text in place (a full re-render would swallow taps).
let buzzedFor = null;
setInterval(() => {
  const s = tracker.state, now = Date.now();
  if (s.restFrom) {
    const r = restInfo(s, now);
    if (r.up && buzzedFor !== s.restFrom) { buzzedFor = s.restFrom; native.buzz(); }
    root.querySelectorAll('[data-live="rest"]').forEach((el) => {
      el.innerHTML = restInner(r);
      el.style.setProperty('--pct', r.pct + '%');
      el.setAttribute('aria-label', r.aria);
      el.classList.toggle('is-up', r.up);
    });
  }
  if (s.sessionStart) root.querySelectorAll('[data-live="session"]').forEach((el) => { el.textContent = sessionText(s, now); });
}, 1000);

// Coming back from the background: refresh dates, timers and the welcome-back check.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { pullWorkout(); draw(); tracker.syncHealth(); syncStrava(); }
});

native.init({
  onBack() {
    const s = tracker.state;
    const up = parentOf(s);
    if (up) tracker.setState({ tab: up, confirmReset: false, confirmDel: null, backupMsg: '', adding: null, fromLog: false });
    else if (s.tab !== 'workout') tracker.setState({ tab: 'workout' });
    else native.minimize();
  },
  onDone: pullWorkout,
  onUrl(url) { if (tracker.strava) tracker.strava.handleUrl(url); },
  onOpen() { tracker.setState({ tab: 'workout' }); }
});

draw();
pullWorkout();
tracker.syncHealth(); // retry anything a previous run couldn't write
syncStrava();
