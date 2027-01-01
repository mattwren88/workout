// Turns Tracker state into HTML. Buttons carry data-act="<n>" pointing at a handler
// collected during render; main.js dispatches clicks to them.
import {
  LIFTS, LADDER, ACC_LIB, PLATE_SIZES, THEMES, FONTS, DAYC_LIB, NAME_MAX, CYCLE, BELL_SIZES, repJump, schemeLabel, barChoices,
  fmt, round2, clock, plateJump, liftEntry, extraEntry, entryWeight, entryUnit
} from './model.js';
import { PROGRAMS, DAY_TITLES, isLinear, daysFor, GUIDE, QUIZ, recommend } from './programs.js';

// Setup pages, in menu order.
const PAGE_TITLES = {
  'setup-program': 'Program', 'setup-lifts': 'Lifts', 'setup-acc': 'Accessories', 'setup-dayc': 'Day C', 'setup-gear': 'My equipment',
  'setup-units': 'Units & rest', 'setup-look': 'Look', 'setup-data': 'Sync & backup'
};
// Where back goes from each screen under Setup.
export const PARENT = {
  ...Object.fromEntries(Object.keys(PAGE_TITLES).map((k) => [k, 'settings'])),
  programs: 'setup-program', plates: 'setup-gear'
};
// Day C can be opened from the log, and then back returns there.
export const parentOf = (s) => (s.tab === 'setup-dayc' && s.fromLog ? 'workout' : PARENT[s.tab]);
const SHORT = { squat: 'Squat', bench: 'Bench', row: 'Row', ohp: 'Press', dead: 'Deadlift' };

// Theme-aware: these resolve through CSS custom properties.
const ACC_COLOR = 'var(--acc)';
const KB_COLOR = 'var(--kb)';
const INK = 'var(--ink)';

const esc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function dateText(d) {
  try { return new Date(d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }); } catch { return ''; }
}
function shortDate(d) {
  try { return new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch { return ''; }
}

export function lastText(prev, target) {
  if (!prev) return 'first session';
  const digits = (prev.reps || '').replace(/[^0-9 ]/g, '').trim().split(/\s+/);
  const allHit = prev.ok === true || (digits.length > 0 && digits.every((c) => Number(c) === target));
  const pw = entryWeight(prev);
  const wt = prev.w === null ? 'bw' : (isNaN(pw) ? '' : fmt(pw));
  return 'last: ' + wt + ' · ' + (allHit ? 'all ' + target + 's' : (prev.reps || '').replace(/ · /g, ' '));
}

// Day C targets move between sessions, so "all 10s" goes by the reps done then.
function lastExtraText(prev, target) {
  const reps = ((prev && prev.reps) || '').split(' ').map((x) => parseInt(x, 10));
  return lastText(prev, reps.length > 1 && reps[0] > 0 && reps.every((x) => x === reps[0]) ? reps[0] : target);
}

// Counts down to the rest target, then shows how long you've been over.
export function restInfo(s, now) {
  const secs = s.restFrom ? Math.max(0, Math.floor((now - s.restFrom) / 1000)) : 0;
  const up = secs >= s.restTarget;
  const left = Math.max(0, s.restTarget - secs);
  return {
    up,
    small: up ? 'GO · +' + clock(secs - s.restTarget) : 'REST',
    big: up ? 'GO' : clock(left),
    pct: s.restTarget ? Math.min(100, Math.round((secs / s.restTarget) * 100)) : 100,
    aria: up ? 'Rest done, ' + clock(secs) + ' total. Tap to clear.' : clock(left) + ' rest left. Tap to clear.'
  };
}

export function restInner(r) {
  return `<span class="rest__big">${r.big}</span><span class="rest__small">${r.small}</span>`;
}

export function sessionText(s, now) {
  const secs = s.sessionStart ? Math.max(0, Math.floor((now - s.sessionStart) / 1000)) : 0;
  return Math.floor(secs / 60) + ' MIN';
}

export function render(t, now) {
  const s = t.state;
  const acts = [];
  const on = (fn) => { acts.push(fn); return 'data-act="' + (acts.length - 1) + '"'; };
  const isC = s.mode === 'c';
  let anyLogged = false;

  const seg = (options, current, pick, cls = '') => options.map(([val, label]) => {
    const sel = val === current;
    return `<button class="seg${sel ? ' is-on' : ''} ${cls}" aria-pressed="${sel}" ${on(() => pick(val))}>${esc(label)}</button>`;
  }).join('');

  const pm = (name, minus, plus, ends = []) =>
    `<button class="pm" aria-label="Lower ${esc(name)} weight" ${ends[0] ? 'disabled' : ''} ${on(minus)}>&minus;</button>` +
    `<button class="pm" aria-label="Raise ${esc(name)} weight" ${ends[1] ? 'disabled' : ''} ${on(plus)}>+</button>`;
  // At the lightest or heaviest bell owned, that button has nowhere to go.
  const endsOf = (def) => [-1, 1].map((dir) => t.stepWeight(def, def.w, dir) === def.w);

  // Rest timer lives in the bottom dock so it stays visible while scrolling.
  const restBtn = () => {
    if (!s.restFrom) return '';
    const r = restInfo(s, now);
    return `<button class="rest${r.up ? ' is-up' : ''}" data-live="rest" style="--pct:${r.pct}%" aria-label="${r.aria}" ${on(() => t.setState({ restFrom: null, restLift: null }))}>${restInner(r)}</button>`;
  };

  const setButtons = (key, n, target, restFull, { small = false, timed = false, ...opts } = {}) => {
    const arr = s.sets[key] || [];
    let html = '';
    for (let i = 0; i < n; i++) {
      const v = arr[i];
      if (v != null) anyLogged = true;
      // Over target happens when reps are lowered mid-workout.
      const state = v == null ? '' : (v >= target ? ' is-full' : ' is-miss');
      const aria = v == null ? 'not done' : v + ' of ' + target + (timed ? ' seconds' : ' reps');
      html += `<button class="set${small ? ' set--sm' : ''}${state}" aria-label="Set ${i + 1}: ${aria}" ${on(() => t.tapSet(key, i, n, target, restFull, opts))}>${v == null ? target : v}</button>`;
    }
    return `<div class="sets">${html}</div>`;
  };

  // Day C's editor, opened from the log; `key` opens that exercise.
  const editDayC = (key) => t.setState({ tab: 'setup-dayc', fromLog: true, openLift: key ? 'c:' + key : null, adding: s.dayC.length ? null : 'dayc', confirmDel: null });

  // ---------- LOG ----------
  const logView = () => {
    const ret = !isC ? t.returnInfo() : null;
    const program = PROGRAMS[s.program] || PROGRAMS.sl;
    const prog = t.setProgress();
    // One row picks today's workout and shows what's done this week.
    const done = doneThisWeek(s, now);
    const hasSets = Object.values(s.sets).some((a) => Array.isArray(a) && a.some((v) => v != null));
    const picks = daysFor(s.program).concat('C').map((d) => {
      const sel = d === 'C' ? isC : (!isC && d === s.next);
      const did = done.has(d);
      return `<button class="day${sel ? ' is-on' : ''}${did ? ' is-done' : ''}" aria-pressed="${sel}" aria-label="${DAY_TITLES[d]}${did ? ', done this week' : ''}" ${on(() => t.pickDay(d, hasSets))}>${s.confirmDay === d ? 'SWITCH?' : `${did ? '<span class="day__tick" aria-hidden="true">✓</span>' : ''}${d.length === 1 && 'ABC'.includes(d) ? 'DAY ' + d : shortDay(d)}`}</button>`;
    }).join('');
    let html = `<header class="head">
      <div class="eyebrow">${esc(dateText(now))} · ${isC ? 'IN-BETWEEN DAY' : program.name}</div>
      <div class="head__top">
        <h1 class="title">${isC ? 'Day C' : DAY_TITLES[s.next]}</h1>
        <div class="head__stat"><b>${prog.done}/${prog.total}</b> SETS${s.sessionStart ? ` · <span data-live="session">${sessionText(s, now)}</span>` : ''}</div>
      </div>
      <div class="days" role="group" aria-label="Today's workout">${picks}</div>
    </header>`;

    if (t.isFirstRun()) {
      html += `<section class="callout">
        <div class="callout__title">New here?</div>
        <div>Every lift starts at the empty bar. If you already lift, set your starting weights first. You can type them in.</div>
        <div class="grid2">
          <button class="btn btn--paper" ${on(() => t.setState({ tab: 'setup-lifts' }))}>SET WEIGHTS</button>
          <button class="btn btn--outline-paper" ${on(() => t.save({ onboarded: true }))}>START AT THE BAR</button>
        </div></section>`;
    }
    if (ret) {
      html += `<section class="callout">
        <div class="callout__title">Welcome back</div>
        <div>${ret.days} days since your last session. Take ${ret.pct}% off every main lift and build back up from there?</div>
        <div class="grid2">
          <button class="btn btn--paper" ${on(() => t.applyReturn())}>EASE BACK IN</button>
          <button class="btn btn--outline-paper" ${on(() => t.skipReturn())}>KEEP WEIGHTS</button>
        </div></section>`;
    }
    if (isC) {
      html += `<div class="row row--hint"><p class="note">Light work between lifting days. Keep it easy.</p><button class="link nowrap" ${on(() => editDayC())}>EDIT DAY C</button></div>`;
      html += t.dayCItems().map((d) => (d === CYCLE ? cycleCard() : extraCard(d, d.kind === 'kb' ? INK : ACC_COLOR))).join('');
      if (!s.dayC.length) html += `<p class="note note--pad">Nothing on Day C yet.</p><button class="btn btn--ink btn--wide" ${on(() => editDayC())}>ADD EXERCISES</button>`;
    } else {
      html += t.plan().map((item) => liftCard(item)).join('');
      const extraDefs = t.activeAccs();
      if (extraDefs.length) {
        html += '<div class="label label--pad">ACCESSORIES</div>';
        html += extraDefs.map((d) => extraCard(d, d.kind === 'kb' ? KB_COLOR : ACC_COLOR)).join('');
      } else if (Object.keys(s.accs).length === 0) {
        html += '<p class="note note--pad">Add pull-ups, dips, kettlebell work and more under Setup → Accessories.</p>';
      }
    }

    // Untapped sets in a started lift count as 0 reps, so confirm before finishing.
    const finishTap = () => {
      if (prog.untapped && !s.confirmFinish) { t.setState({ confirmFinish: true }); return; }
      t.finish(); t.syncHealth();
      if (t.strava) t.strava.sync();
    };
    if (s.history.length < 3) html += '<p class="note center note--pad">Tap a set when you hit every rep. Tap again to count down missed reps.</p>';
    // Once a set is logged, Finish and the rest timer dock to the bottom of the screen.
    html += `<div class="dock${anyLogged ? ' is-live' : ''}">
      ${restBtn()}
      <button class="btn btn--finish${s.confirmFinish ? ' is-confirm' : ''}" ${anyLogged ? '' : 'disabled'} ${on(finishTap)}>${s.confirmFinish
        ? `<span>Finish anyway?</span><small>${prog.untapped} untapped ${prog.untapped === 1 ? 'set' : 'sets'} = missed</small>`
        : 'Finish ' + (isC ? 'Day C' : DAY_TITLES[s.next])}</button>
    </div>`;
    return html;
  };

  const liftCard = (item) => {
    const id = item.id, lift = LIFTS[id], w = item.top;
    const linear = isLinear(s.program);
    const sk = item.scheme || '5x5';
    const open = s.openWarm === id;
    const toggle = () => t.setState({ openWarm: open ? null : id });
    const ramp = t.isRamp(item);
    let last = lastText(t.lastFor(id, lift.name), item.sets[item.sets.length - 1].reps);
    if (s.fails[id] > 0) last += ' · miss ' + s.fails[id] + '/3';
    if (item.progress && item.progress.type !== 'pct' && t.incFor(id) && s.streak[id] > 0) last += ' · good ' + s.streak[id] + '/' + s.every[id];
    const nextScheme = LADDER[sk];
    const offer = !!s.offers[id] && !!nextScheme && s.program === 'sl';
    // Warm-ups: optional sets you can tap, ramping to the work weight.
    const warm = t.warmFor(item);
    const warmLog = s.sets['w:' + id] || [];
    const warmCount = warm.length;
    const warmDone = warm.filter((_, i) => warmLog[i]).length;
    const plateLine = (x) => (x <= s.bar ? 'empty bar' : t.plates(x) + ' per side');
    const warmPanel = () => {
      const adjust = `<div class="warm__adjust"><span class="note">Adjust ${linear ? 'working' : (s.program === 'madcow' ? 'top-set' : 'base')} weight</span><div class="pms">${pm(lift.name, () => t.adjust(id, -1), () => t.adjust(id, 1))}</div></div>`;
      if (ramp) {
        // Ramp programs: the work sets already climb, so list their plates.
        return `<div class="warm"><div class="warm__label">PLATES PER SIDE</div>${item.sets.map((x, i) => `<div class="warm__line"><span>Set ${i + 1} · ${fmt(x.w)}</span><span>${t.plates(x.w)}</span></div>`).join('')}${adjust}</div>`;
      }
      const next = warm.findIndex((_, i) => !warmLog[i]);
      const nextW = next < 0 ? w : warm[next].w;
      return `<div class="warm">
        <div class="warm__label">WARM-UP <span>${warmCount ? warmDone + '/' + warmCount + ' · optional' : 'none needed at this weight'}</span></div>
        ${warmCount ? `<div class="sets">${warm.map((x, i) => {
          const did = !!warmLog[i];
          return `<div class="set-col"><button class="set set--warm${did ? ' is-full' : ''}" aria-label="Warm-up ${i + 1}: ${x.reps} reps at ${fmt(x.w)} ${s.unit}${did ? ', done' : ''}" ${on(() => t.tapWarm(id, i, warmCount))}>×${x.reps}</button><div class="set-w">${fmt(x.w)}</div></div>`;
        }).join('')}</div>` : ''}
        <div class="warm__next"><b>${next < 0 ? 'Work sets' : 'Next'}: ${fmt(nextW)} ${s.unit}</b> · ${plateLine(nextW)}</div>
        ${adjust}</div>`;
    };
    return `<section class="lift">
      <div class="stripe" style="background:${lift.color}"></div>
      <div class="lift__body">
        <div class="lift__head">
          <div><h2 class="lift__name">${lift.name}</h2>
          <div class="lift__meta"><span class="note">${esc(item.label)}${s.deloads[id] > 0 && s.program === 'sl' ? ' · deloads ' + s.deloads[id] : ''}</span>
          <button class="link link--sm warm__toggle" aria-expanded="${open}" ${on(toggle)}>${open ? 'hide ▴' : (warmCount ? `warm-up ${warmDone}/${warmCount} ▾` : 'plates ▾')}</button></div></div>
          <button class="weight weight--btn" aria-expanded="${open}" aria-label="${fmt(w)} ${s.unit}. Tap for warm-up, plates and to adjust." ${on(toggle)}>${fmt(w)}<span class="weight__unit"> ${s.unit}</span></button>
        </div>
        ${offer ? `<div class="offer"><div>This lift has stalled through two deloads. Fewer sets usually gets it moving again.</div>
          <div class="grid2"><button class="btn btn--ink" ${on(() => t.acceptOffer(id))}>SWITCH TO ${schemeLabel(nextScheme)}</button>
          <button class="btn btn--ghost" ${on(() => t.declineOffer(id))}>NOT NOW</button></div></div>` : ''}
        ${open ? warmPanel() : ''}
        ${ramp ? rampButtons(id, item.sets, s.restGood) : setButtons(id, item.sets.length, item.sets[0].reps, s.restGood)}
        <div class="lift__foot"><div>${esc(last)}</div></div>
      </div></section>`;
  };

  // Sets with their own reps and weights (ramps): weight printed under each button.
  const rampButtons = (key, list, restFull) => {
    const arr = s.sets[key] || [];
    return `<div class="sets">${list.map((x, i) => {
      const v = arr[i];
      if (v != null) anyLogged = true;
      const state = v == null ? '' : (v === x.reps ? ' is-full' : ' is-miss');
      const aria = (v == null ? 'not done' : v + ' of ' + x.reps + ' reps') + ' at ' + fmt(x.w) + ' ' + s.unit;
      return `<div class="set-col"><button class="set${state}" aria-label="Set ${i + 1}: ${aria}" ${on(() => t.tapSet(key, i, list.length, x.reps, restFull))}>${v == null ? x.reps : v}</button><div class="set-w">${fmt(x.w)}</div></div>`;
    }).join('')}</div>`;
  };

  const cycleCard = () => {
    if (s.cycleDone) anyLogged = true;
    return `<section class="lift lift--extra">
      <div class="stripe" style="background:${INK}"></div>
      <div class="lift__body">
        <div class="lift__head">
          <div><h2 class="lift__name lift__name--sm">${CYCLE.name}</h2><div class="note">easy spin · tap when done</div></div>
          <div class="weight weight--sm">${s.cycleMins}<span class="weight__unit"> min</span></div>
        </div>
        <div class="lift__foot">
          <button class="set set--wide${s.cycleDone ? ' is-full' : ''}" aria-pressed="${s.cycleDone}" ${on(() => t.toggleCycleDone())}>${s.cycleDone ? 'DONE' : 'RIDE'}</button>
          <div class="pms"><button class="pm" aria-label="Fewer minutes" ${on(() => t.adjustCycle(-1))}>&minus;</button><button class="pm" aria-label="More minutes" ${on(() => t.adjustCycle(1))}>+</button></div>
        </div>
      </div></section>`;
  };

  const srText = (d) => d.sets + '×' + d.reps + (d.timed ? 's' : '');
  const extraCard = (def, color) => {
    const key = def.log, w = def.w, hasWeight = w != null, onC = key.startsWith('c:');
    const open = hasWeight && s.openWarm === key;
    const toggle = () => t.setState({ openWarm: open ? null : key });
    const step = (dir) => () => (onC ? t.stepDayC(def.key, 'w', dir) : t.adjustExtra(def, dir));
    const meta = [srText(def), def.note, onC && def.tip].filter(Boolean).join(' · ');
    // Day C is easy work with its own rest times, so a missed rep doesn't call for a long rest.
    const opts = { small: true, timed: def.timed, down: def.timed ? 5 : 1, ...(onC ? { missRest: def.rest } : {}) };
    return `<section class="lift lift--extra">
      <div class="stripe" style="background:${color}"></div>
      <div class="lift__body">
        <div class="lift__head">
          <div><h2 class="lift__name lift__name--sm">${esc(def.name)}</h2>
          <div class="note">${esc(meta)}</div></div>
          ${hasWeight
            ? `<button class="weight weight--sm weight--btn" aria-expanded="${open}" aria-label="${fmt(w)} ${s.unit}. Tap to adjust." ${on(toggle)}>${fmt(w)}<span class="weight__unit"> ${s.unit}</span></button>`
            : '<div class="weight weight--sm">BW</div>'}
        </div>
        ${setButtons(key, def.sets, def.reps, def.rest, opts)}
        <div class="lift__foot"><div>${esc(lastExtraText(t.lastExtra(def), def.reps))}</div></div>
        ${open ? `<div class="warm"><div class="warm__adjust"><span class="note">Adjust weight</span><div class="pms">${pm(def.name, step(-1), step(1), endsOf(def))}</div></div>
          ${onC ? `<button class="link link--sm" ${on(() => editDayC(def.key))}>Sets, reps &amp; rest →</button>` : ''}</div>` : ''}
      </div></section>`;
  };

  // ---------- HISTORY ----------
  const historyView = () => {
    const n = s.history.length;
    let html = `<header class="head head--plain"><div class="eyebrow">${n}${n === 1 ? ' SESSION' : ' SESSIONS'}</div><h1 class="title">${icon('history')}History</h1></header>`;
    if (!n) return html + '<p class="note note--pad">No sessions logged yet. Finish one and it lands here with the weight for next time.</p>';
    const liftRows = progressRows(s), cRows = dayCRows(t);
    if (liftRows.length || cRows.length) {
      const onC = cRows.length > 0 && (s.chart === 'c' || !liftRows.length);
      html += `<section class="progress${onC ? ' progress--c' : ''}"><h2 class="label">PROGRESS</h2>`
        + (liftRows.length && cRows.length ? `<div class="grid2 progress__pick">${seg([['lifts', 'LIFTS'], ['c', 'DAY C']], onC ? 'c' : 'lifts', (chart) => t.setState({ chart }))}</div>` : '')
        + (onC ? '<p class="note note--wrap">Work per session: weight × reps, or total reps or seconds.</p>' : '')
        + (onC ? cRows : liftRows).map((p) => `
        <div class="progress__row">
          <div class="stripe stripe--thin" style="background:${p.color}"></div>
          <div class="grow"><div class="progress__name">${esc(p.name)}</div><div class="note">${esc(p.delta)}</div></div>
          <svg width="110" height="36" viewBox="0 0 110 36" role="img" aria-label="${esc(p.aria)}"><title>${esc(p.aria)}</title>
            <polyline points="${p.points}" fill="none" style="stroke:${p.stroke}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
            <circle cx="${p.endX}" cy="${p.endY}" r="4" stroke-width="2" style="fill:${p.stroke};stroke:var(--paper)"/></svg>
          <div class="progress__now">${p.current}</div>
        </div>`).join('') + '</section>';
    }
    const byName = {};
    Object.values(LIFTS).forEach((l) => { byName[l.name] = l; });
    html += s.history.map((h, idx) => {
      const key = h.date + '|' + idx, confirming = s.confirmDel === key;
      const title = (DAY_TITLES[h.workout] || 'Day ' + h.workout) + (h.program === 'lite' ? ' · Lite' : (h.program === 'madcow' ? ' · Madcow' : (h.program === 'texas' ? ' · Texas' : '')));
      const onC = h.workout === 'C' || h.workout === 'KB';
      const kindColor = (l) => (l.kind === 'cardio' || (onC && l.kind === 'kb') ? INK : (l.kind === 'kb' ? KB_COLOR : ACC_COLOR));
      const lifts = (h.lifts || []).map((l) => {
        const m = (l.id && LIFTS[l.id]) || byName[l.name];
        const c = m ? m.color : kindColor(l);
        return `<div class="entry"><div class="stripe stripe--thin" style="background:${c}"></div>
          <div class="grow"><div class="row"><b>${esc(l.name)}</b><b class="nowrap">${esc(l.weightText)}</b></div>
          <div class="row note"><div>${esc(l.reps)}${l.warm ? ' · warm-up ' + esc(l.warm) : ''}</div><div class="right">${esc(l.outcome || '')}</div></div></div></div>`;
      }).join('');
      return `<section class="session">
        <div class="row row--base"><h2 class="lift__name">${esc(title)}</h2><div class="eyebrow">${esc(dateText(h.date))}${h.mins ? ' · ' + h.mins + ' min' : ''}</div></div>
        ${lifts}
        <div class="right"><button class="link link--sm link--quiet${confirming ? ' is-danger' : ''}" ${on(() => (confirming ? t.deleteSession(idx) : t.setState({ confirmDel: key })))}>${confirming ? 'TAP AGAIN TO DELETE' : 'delete'}</button></div>${confirming && h.strava && (h.strava.work || h.strava.ride) ? '<div class="note">Already on Strava. Delete it there too.</div>' : ''}
      </section>`;
    }).join('');
    return html;
  };

  // Moving between screens drops half-finished confirmations and open "add" lists.
  const go = (tab) => t.setState({ tab, confirmReset: false, confirmDel: null, backupMsg: '', adding: null, fromLog: false });
  const subHead = (title, ic = '') => {
    const up = parentOf(s);
    return `<header class="head head--plain">
      <button class="link link--sm" ${on(() => go(up))}>← ${esc((up === 'workout' ? 'Log' : PAGE_TITLES[up] || 'Setup').toUpperCase())}</button>
      <h1 class="title${ic ? '' : ' title--sub'}">${ic}${title}</h1></header>`;
  };

  // ---------- SETUP ----------
  const settingsView = () => {
    const page = PARENT[s.tab] ? s.tab : 'menu';
    const section = (label, body, note) => `<section class="block"><h2 class="label">${label}</h2>${body}${note ? `<p class="note">${note}</p>` : ''}</section>`;
    const locked = s.program !== 'sl';
    const dayNames = { both: 'A + B', A: 'DAY A', B: 'DAY B' };
    const srLinks = (base) => {
      const d = t.def(base);
      return `<div class="cfg__links">
        <button class="chip-btn" aria-label="${base.name} sets, now ${d.sets}. Tap to change." ${on(() => t.cycleSR(base.key, 'sets'))}>${d.sets} sets</button>
        <button class="chip-btn" aria-label="${base.name} reps, now ${d.reps}. Tap to change." ${on(() => t.cycleSR(base.key, 'reps'))}>× ${d.reps}</button>${base.note ? `<span class="note">${base.note}</span>` : ''}</div>`;
    };
    const pages = {};
    let gh = '';
    gh += section('PICK A PROGRAM', `<div class="grid2">${seg(Object.keys(PROGRAMS).map((k) => [k, PROGRAMS[k].name]), s.program, (p) => t.setProgram(p))}</div>`,
      PROGRAMS[s.program].note + ' Switching keeps your weights and history.' +
      `</p><button class="link" ${on(() => t.setState({ tab: 'programs' }))}>Which program is right for me? →</button><p class="note">`);
    pages['setup-program'] = gh;

    // One row per lift; tapping it opens weight, sets × reps and progression together.
    const progression = (id) => {
      if (s.program === 'madcow') return '+2.5% a week';
      if (s.program === 'texas' && id === 'row') return 'not in this program';
      const inc = t.incFor(id);
      return inc ? '+' + fmt(inc) + ' ' + s.unit + ' ' + everyText(id) : 'hold';
    };
    const everyText = (id) => (s.every[id] === 1 ? 'every workout' : 'every ' + s.every[id] + ' workouts');
    const liftRow = (id) => {
      const l = LIFTS[id], isOpen = s.openLift === id, inc = t.incFor(id);
      const sch = s.program === 'madcow' ? 'top set' : (s.program === 'texas' ? (id === 'dead' ? '1×5' : '5-rep target') : schemeLabel(t.schemeFor(id)));
      const incText = inc ? '+' + fmt(inc) + ' ' + s.unit : 'HOLD';
      const fixed = s.program === 'madcow' || (s.program === 'texas' && id === 'row');
      const line = (label, body) => `<div class="opt"><span class="opt__label">${label}</span>${body}</div>`;
      return `<div class="group${isOpen ? ' is-open' : ''}">
        <button class="group__head" aria-expanded="${isOpen}" ${on(() => t.setState({ openLift: isOpen ? null : id }))}>
          <span class="stripe stripe--thin" style="background:${l.color}"></span>
          <span class="group__txt"><span class="group__title">${l.name}</span><span class="group__sum">${esc((isLinear(s.program) ? sch + ' · ' : '') + progression(id))}</span></span>
          <span class="group__val">${fmt(s.weights[id])} ${s.unit}</span><span aria-hidden="true">${isOpen ? '▴' : '▾'}</span></button>
        ${isOpen ? `<div class="opts">
          ${line('Weight', `<div class="opt__w"><button class="pm" aria-label="Lower ${l.name} weight" ${on(() => t.adjust(id, -1))}>&minus;</button>
            <input class="cfg__w num" type="number" inputmode="decimal" step="any" min="0" value="${fmt(s.weights[id])}" aria-label="${l.name} weight in ${s.unit}" data-num="weight:${id}">
            <button class="pm" aria-label="Raise ${l.name} weight" ${on(() => t.adjust(id, 1))}>+</button></div>`)}
          ${line('Sets × reps', `<button class="chip-btn${locked ? ' is-locked' : ''}" ${locked ? 'disabled' : ''} aria-label="Change ${l.name} sets and reps, now ${sch}" ${on(() => t.cycleScheme(id))}>${sch}</button>`)}
          ${fixed ? line('Goes up', `<span class="note">${progression(id)}</span>`) : line('Goes up', `<button class="chip-btn" aria-label="${l.name} increase, now ${incText}. Tap to change." ${on(() => t.cycleInc(id))}>${incText}</button>`)}
          ${!fixed && inc ? line('How often', `<button class="chip-btn" aria-label="${l.name} goes up ${everyText(id)}. Tap to change." ${on(() => t.cycleEvery(id))}>${everyText(id)}</button>`) : ''}</div>` : ''}</div>`;
    };
    const jumpNote = `Your plates allow jumps of ${fmt(plateJump(s))} ${s.unit}.`;
    pages['setup-lifts'] = Object.keys(LIFTS).map(liftRow).join('') + `<p class="note note--pad">${isLinear(s.program)
      ? 'Only workouts where you hit every rep of a lift count toward its next increase. Three misses in a row drop it 10%, and after two drops the log offers fewer sets. ' + jumpNote
      : (s.program === 'madcow'
        ? 'Weights are your top set of 5: Monday for squat, bench and row; Wednesday for press and deadlift. The ramps are worked out from them.'
        : 'Weights are your Friday 5-rep targets (deadlift: its Monday 1×5). Monday and Wednesday are worked out from them. ' + jumpNote)}</p>`;
    gh = '';
    const inUse = ACC_LIB.filter((d) => s.accs[d.key]), unused = ACC_LIB.filter((d) => !s.accs[d.key]);
    const adder = (key, label, items) => (items.length ? `<button class="btn btn--ghost" aria-expanded="${s.adding === key}" ${on(() => t.setState({ adding: s.adding === key ? null : key }))}>${s.adding === key ? 'DONE' : label}</button>
      ${s.adding === key ? `<div class="grid2">${items.map(([name, add]) => `<button class="seg" ${on(add)}>+ ${name}</button>`).join('')}</div>` : ''}` : '');
    gh += section('ACCESSORIES', (inUse.length ? '' : '<p>None yet.</p>') + inUse.map((d) => `<div class="cfg"><div class="stripe stripe--thin" style="background:${d.kind === 'kb' ? KB_COLOR : ACC_COLOR}"></div>
        <div class="grow"><b>${d.name}</b>${srLinks(d)}</div>
        <button class="seg seg--day is-on" aria-label="${d.name}: on ${dayNames[s.accs[d.key]]}. Tap to change." ${on(() => t.cycleAccDay(d.key))}>${dayNames[s.accs[d.key]]}</button></div>`).join('')
      + adder('acc', 'ADD AN ACCESSORY', unused.map((d) => [d.name, () => t.cycleAccDay(d.key)])),
      'Tap the day to change it: A + B → A → B → removed. These stay at the weight you set. Day C has its own list.');
    pages['setup-acc'] = gh;
    pages['setup-dayc'] = dayCPage();
    const owned = t.pairs();
    gh = section('BAR WEIGHT', `<div class="grid3">${seg(barChoices(s.unit).map((b) => [b, b + ' ' + s.unit]), s.bar, (b) => t.save({ bar: b }))}</div>`);
    gh += section(`MY PLATES (${s.unit.toUpperCase()} · PAIRS)`, `<p class="note">How many pairs of each plate you have. Progression, warm-ups and plate math use only these. Smallest jump: <b>${fmt(plateJump(s))} ${s.unit}</b>.</p>
      ${PLATE_SIZES[s.unit].filter((p) => owned[p] > 0).map((p) => {
        const n = owned[p];
        return `<div class="cfg"><div class="grow"><b>${fmt(p)} ${s.unit}</b></div>
          <button class="pm" aria-label="One fewer pair of ${fmt(p)}" ${on(() => t.setPairs(p, -1))}>&minus;</button>
          <div class="cfg__w">${n}</div>
          <button class="pm" aria-label="One more pair of ${fmt(p)}" ${on(() => t.setPairs(p, 1))}>+</button></div>`;
      }).join('')}
      ${adder('plate', 'ADD A SIZE', PLATE_SIZES[s.unit].filter((p) => !(owned[p] > 0)).map((p) => [fmt(p) + ' ' + s.unit, () => t.setPairs(p, 1)]))}
      <button class="link" ${on(() => t.setState({ tab: 'plates' }))}>Plate calculator →</button>`, 'Pounds and kilograms keep separate plate lists.');
    const bells = t.bells(), lacking = [...new Set(t.dayCExtras().concat(t.activeAccs()).filter((d) => d.kind === 'kb' && !bells.includes(d.w)).map((d) => d.name))];
    gh += section(`MY KETTLEBELLS (${s.unit.toUpperCase()})`, `<p class="note">Tap the ones you have. Kettlebell weights then step between them. With none picked, they move ${s.unit === 'kg' ? '4 kg' : '5 lb'} at a time.</p>
      <div class="bells">${BELL_SIZES[s.unit].map((w) => `<button class="seg${bells.includes(w) ? ' is-on' : ''}" aria-pressed="${bells.includes(w)}" aria-label="${w} ${s.unit} kettlebell" ${on(() => t.toggleBell(w))}>${w}</button>`).join('')}</div>
      ${bells.length && lacking.length ? `<p class="note">Set to a weight you don’t have: ${esc(lacking.join(', '))}.</p>` : ''}`);
    pages['setup-gear'] = gh;
    gh = '';
    gh += section('UNITS', `<div class="grid2">${seg([['lb', 'POUNDS'], ['kg', 'KILOGRAMS']], s.unit, (u) => t.setUnit(u))}</div>`,
      'Switching converts your working weights and rounds them to plates and bells you can load.');
    gh += section('REST AFTER A GOOD SET', `<div class="grid3">${seg([[90, '1:30'], [120, '2:00'], [180, '3:00']], s.restGood, (r) => t.save({ restGood: r }))}</div>`,
      'After a missed set the timer counts to 5:00. Accessories rest 1:30. Day C rest is set per exercise. The phone buzzes when time is up.');
    pages['setup-units'] = gh;
    gh = '';
    gh += section('THEME', `<div class="themes">${THEMES.map((th) => {
      const sel = s.theme === th.id;
      return `<button class="theme${sel ? ' is-on' : ''}" aria-pressed="${sel}" ${on(() => t.save({ theme: th.id }))}>
        <span class="theme__sw" style="background:${th.swatch[0]};border-color:${th.swatch[1]}"><i style="background:${th.swatch[1]}"></i><i style="background:${th.swatch[2]}"></i></span><span class="theme__txt">${th.name}<small>${th.blurb}</small></span></button>`;
    }).join('')}</div>`, 'Iron, Terminal and Arcade are dark, good for dim gyms.');
    gh += section('FONT', `<div class="fonts">${FONTS.map((f) => {
      const sel = s.font === f.id;
      return `<button class="font${sel ? ' is-on' : ''}" aria-pressed="${sel}" ${on(() => t.save({ font: f.id }))}>
        <span class="font__sample"${f.family ? ` style="font-family:${esc(f.family)}"` : ''}>Aa 185</span><span class="font__name">${f.name}</span></button>`;
    }).join('')}</div>`, 'Swaps the type in any theme. Theme’s own keeps each theme’s pairing.');
    pages['setup-look'] = gh;
    gh = '';
    gh += section('GOOGLE HEALTH', t.health
      ? `<div class="grid2">
          <button class="seg${s.healthSync ? ' is-on' : ''}" aria-pressed="${s.healthSync}" ${on(() => t.enableHealth())}>${s.healthSync ? 'SYNC ON' : 'CONNECT'}</button>
          <button class="seg" ${s.healthSync ? '' : 'disabled'} ${on(() => t.disableHealth())}>TURN OFF</button></div>
        ${s.healthMsg ? `<div role="status" class="msg${s.healthOk ? '' : ' is-danger'}">${esc(s.healthMsg)}</div>` : ''}`
      : '<p>Health Connect sync works in the Android app, not in this preview.</p>',
      'Each finished session is written to Health Connect as a strength workout, and Day C cycling as a ride. Connecting also sends your past sessions. Deleting a session here removes it there too.');
    gh += section('STRAVA', t.strava ? stravaPanel() : '<p>Strava sync works in the Android app, not in this preview.</p>',
      'Finished workouts post to Strava with every set, rep and weight. Warm-ups stay out. Deleting a session here does not remove it from Strava. Your Strava keys stay on this phone and are left out of backups.');
    gh += section('BACKUP', `<p class="note">Your log lives on this device. Uninstalling the app erases it, so save a backup somewhere safe now and then.</p>
      <div class="grid2"><button class="btn btn--ink" ${on(() => t.ui.shareBackup())}>SAVE BACKUP</button>
      <button class="btn btn--ghost" aria-expanded="${!!s.backupOpen}" ${on(() => t.setState({ backupOpen: !s.backupOpen, backupMsg: '' }))}>${s.backupOpen ? 'HIDE' : 'RESTORE'}</button></div>
      ${s.backupMsg ? `<div role="status" class="msg${s.backupOk ? '' : ' is-danger'}">${esc(s.backupMsg)}</div>` : ''}
      ${s.backupOpen ? `<div class="stack">
        <div class="label label--sm">CURRENT BACKUP</div><div class="dump">${esc(t.backupText())}</div>
        <label class="label label--sm" for="restore-box">PASTE A BACKUP TO RESTORE</label>
        <textarea id="restore-box" rows="4" data-input="importText">${esc(s.importText)}</textarea>
        <div class="grid2"><button class="btn btn--ghost" ${on(() => t.ui.pickBackupFile())}>OPEN FILE</button>
        <button class="btn btn--ghost" ${on(() => t.restore(t.state.importText))}>RESTORE</button></div></div>` : ''}`);
    gh += `<div class="finish"><button class="btn btn--danger" ${on(() => (s.confirmReset ? t.reset() : t.setState({ confirmReset: true })))}>${s.confirmReset ? 'TAP AGAIN TO ERASE EVERYTHING' : 'RESET ALL DATA'}</button></div>`;
    pages['setup-data'] = gh;

    if (page !== 'menu') return subHead(esc(PAGE_TITLES[page])) + pages[page];
    const weights = Object.keys(LIFTS).filter((id) => s.program !== 'texas' || id !== 'row').map((id) => SHORT[id] + ' ' + fmt(s.weights[id])).join(' · ');
    const sums = {
      'setup-program': PROGRAMS[s.program].name,
      'setup-lifts': weights,
      'setup-acc': (inUse.length ? inUse.length + (inUse.length === 1 ? ' accessory' : ' accessories') : 'No accessories'),
      'setup-dayc': t.dayCItems().map((d) => d.name).join(' · ') || 'Nothing yet',
      'setup-gear': fmt(s.bar) + ' ' + s.unit + ' bar · ' + fmt(plateJump(s)) + ' ' + s.unit + ' jumps' + (bells.length ? ' · ' + bells.length + (bells.length === 1 ? ' bell' : ' bells') : ''),
      'setup-units': (s.unit === 'kg' ? 'Kilograms' : 'Pounds') + ' · ' + clock(s.restGood) + ' rest',
      'setup-look': THEMES.find((x) => x.id === s.theme).name + ' · ' + FONTS.find((x) => x.id === s.font).name,
      'setup-data': [s.healthSync && 'Google Health on', t.strava && t.strava.connected && 'Strava on', 'Backup'].filter(Boolean).join(' · ')
    };
    return `<header class="head"><h1 class="title">${icon('setup')}Setup</h1></header>` + Object.keys(PAGE_TITLES).map((k) => `<div class="group">
      <button class="group__head" ${on(() => go(k))}><span class="group__txt"><span class="group__title">${esc(PAGE_TITLES[k])}</span><span class="group__sum">${esc(sums[k])}</span></span><span class="group__go" aria-hidden="true">›</span></button></div>`).join('');
  };

  // ---------- DAY C EDITOR ----------
  const dayCPage = () => {
    const items = t.dayCItems();
    const line = (label, body) => `<div class="opt"><span class="opt__label">${label}</span>${body}</div>`;
    const stepper = (what, value, down, up, ends = []) => `<div class="opt__w"><button class="pm" aria-label="Lower ${esc(what)}" ${ends[0] ? 'disabled' : ''} ${on(down)}>&minus;</button>${value}<button class="pm" aria-label="Raise ${esc(what)}" ${ends[1] ? 'disabled' : ''} ${on(up)}>+</button></div>`;
    const typed = (d, field, label) => `<input class="cfg__w num" type="number" inputmode="decimal" step="any" min="0" value="${fmt(d[field])}" aria-label="${esc(d.name)} ${label}" data-num="dayc:${d.key}:${field}">`;
    const field = (d, f, label) => stepper(d.name + ' ' + label, typed(d, f, label), () => t.stepDayC(d.key, f, -1), () => t.stepDayC(d.key, f, 1), f === 'w' ? endsOf(d) : []);
    const unitOf = (d) => (d.timed ? 's' : '');
    // Says in words what happens next, so the numbers above make sense.
    const progText = (d) => {
      const jump = repJump(d), up = d.w == null ? null : t.stepWeight(d, d.w, 1), u = unitOf(d);
      const atTop = up == null ? 'it holds there' : (up > d.w ? `it goes up to ${fmt(up)} ${s.unit} and back to ${d.low}${u}` : 'it holds, since that’s your heaviest bell');
      return `Hit every set and it adds ${jump}${d.timed ? ' seconds' : (jump === 1 ? ' rep' : ' reps')} next time. Once you hit ${d.top}${u}, ${atTop}.`;
    };
    const row = (d, i) => {
      const id = 'c:' + d.key, isOpen = s.openLift === id, ride = d === CYCLE;
      const sum = ride ? 'tap when done' : [srText(d) + (d.top == null ? '' : ' → ' + d.top + unitOf(d)), d.rest ? 'rest ' + clock(d.rest) : 'no rest timer', d.note].filter(Boolean).join(' · ');
      const val = ride ? s.cycleMins + ' min' : (d.w == null ? 'BW' : fmt(d.w) + ' ' + s.unit);
      const restText = `<span class="cfg__w">${d.rest ? clock(d.rest) : 'OFF'}</span>`;
      const fields = ride
        ? line('Minutes', stepper('cycling minutes', `<span class="cfg__w">${s.cycleMins}</span>`, () => t.adjustCycle(-1), () => t.adjustCycle(1)))
        : (s.custom.some((c) => c.key === d.key) ? line('Name', `<input class="field field--name" type="text" maxlength="${NAME_MAX}" value="${esc(d.name)}" aria-label="Exercise name" data-name="${d.key}">`) : '')
          + (d.w == null ? '' : line('Weight (' + s.unit + ')', field(d, 'w', 'weight'))
            + (d.kind === 'kb' && t.bells().length && !t.bells().includes(d.w) ? `<p class="note">${fmt(d.w)} ${s.unit} isn’t one of your bells. Tap − or + for one that is.</p>` : ''))
          + line('Sets', field(d, 'sets', 'sets'))
          + line(d.timed ? 'Seconds' : 'Reps', field(d, 'reps', d.timed ? 'seconds' : 'reps'))
          + line('Goes up', `<button class="seg seg--day${d.top == null ? '' : ' is-on'}" aria-pressed="${d.top != null}" aria-label="${esc(d.name)} progression" ${on(() => t.toggleProg(d.key))}>${d.top == null ? 'OFF' : 'ON'}</button>`)
          + (d.top == null ? '' : line(d.timed ? 'From seconds' : 'From reps', field(d, 'low', 'lowest ' + (d.timed ? 'seconds' : 'reps')))
            + line(d.timed ? 'To seconds' : 'To reps', field(d, 'top', 'highest ' + (d.timed ? 'seconds' : 'reps'))) + `<p class="note">${progText(d)}</p>`)
          + line('Rest', stepper(d.name + ' rest', restText, () => t.stepDayC(d.key, 'rest', -1), () => t.stepDayC(d.key, 'rest', 1)));
      return `<div class="group${isOpen ? ' is-open' : ''}">
        <button class="group__head" aria-expanded="${isOpen}" ${on(() => t.setState({ openLift: isOpen ? null : id }))}>
          <span class="stripe stripe--thin" style="background:${ride || d.kind === 'kb' ? INK : ACC_COLOR}"></span>
          <span class="group__txt"><span class="group__title">${esc(d.name)}</span><span class="group__sum">${esc(sum)}</span></span>
          <span class="group__val">${val}</span><span aria-hidden="true">${isOpen ? '▴' : '▾'}</span></button>
        ${isOpen ? `<div class="opts">${fields}
          ${line('Order', `<div class="opt__w"><button class="pm" aria-label="Move ${esc(d.name)} up" ${i ? '' : 'disabled'} ${on(() => t.moveDayC(d.key, -1))}>↑</button>
            <button class="pm" aria-label="Move ${esc(d.name)} down" ${i < items.length - 1 ? '' : 'disabled'} ${on(() => t.moveDayC(d.key, 1))}>↓</button></div>`)}
          <div class="right"><button class="link link--sm" ${on(() => t.removeDayC(d.key))}>REMOVE FROM DAY C</button></div></div>` : ''}</div>`;
    };

    const open = s.adding === 'dayc';
    let html = items.map(row).join('');
    if (!items.length) {
      html += `<p class="note note--pad">Nothing on Day C yet. Add exercises below, or start from the kettlebell routine: halos, goblet squats, swings and get-ups.</p>
        <button class="btn btn--ghost btn--wide" ${on(() => t.useStarterDayC())}>USE THE KETTLEBELL ROUTINE</button>`;
    }
    html += `<section class="block"><button class="btn ${open ? 'btn--ghost' : 'btn--ink'}" aria-expanded="${open}" ${on(() => t.setState({ adding: open ? null : 'dayc', confirmDel: null }))}>${open ? 'DONE ADDING' : 'ADD AN EXERCISE'}</button>
      ${open ? addPanel() : ''}
      <p class="note">Light work between lifting days. Changes here don’t touch the ${isLinear(s.program) ? 'A/B rotation' : 'weekly plan'} or your accessories.</p></section>`;
    return html;
  };

  const addPanel = () => {
    const free = (list) => list.filter((d) => !t.onDayC(d.key));
    const pick = (d) => `<button class="seg" ${on(() => t.addDayC(d.key))}>+ ${esc(d.name)}</button>`;
    const group = (label, list) => (list.length ? `<h2 class="label">${label}</h2><div class="grid2">${list.map(pick).join('')}</div>` : '');
    const byName = (a, b) => a.name.localeCompare(b.name);
    const lib = free(DAYC_LIB).sort(byName), mine = free(s.custom);
    const draft = { name: '', kind: 'kb', timed: false, perSide: false, ...s.draft };
    const set = (patch) => t.setState({ draft: { ...t.state.draft, ...patch } });
    const create = () => {
      const key = t.addCustom({ ...draft, ...t.state.draft });
      if (key) t.setState({ draft: null, adding: null, openLift: 'c:' + key });
      else t.setState({ draft: { ...t.state.draft, error: true } });
    };
    return `<div class="stack stack--loose">
      ${mine.length ? `<h2 class="label">YOURS</h2>${mine.map((d) => {
        const sure = s.confirmDel === d.key;
        return `<div class="cfg"><div class="grow">${pick(d)}</div><button class="link link--sm${sure ? ' is-danger' : ''}" aria-label="${sure ? 'Tap again to delete' : 'Delete'} ${esc(d.name)}" ${on(() => (sure ? t.deleteCustom(d.key) : t.setState({ confirmDel: d.key })))}>${sure ? 'SURE?' : 'delete'}</button></div>`;
      }).join('')}` : ''}
      ${group('KETTLEBELL', lib.filter((d) => d.kind === 'kb'))}
      ${group('BODYWEIGHT', lib.filter((d) => d.kind === 'bw'))}
      ${group('OTHER', lib.filter((d) => d.kind === 'wt').concat(free([CYCLE])))}
      <h2 class="label">MAKE YOUR OWN</h2>
      <input class="field field--name" type="text" maxlength="${NAME_MAX}" placeholder="Exercise name" aria-label="New exercise name" autocomplete="off" data-draft="name" value="${esc(draft.name)}">
      ${draft.error ? '<div role="status" class="msg is-danger">Give it a name first.</div>' : ''}
      <div class="grid3">${seg([['kb', 'KETTLEBELL'], ['wt', 'WEIGHT'], ['bw', 'BODY']], draft.kind, (kind) => set({ kind }))}</div>
      <div class="grid2">${seg([[false, 'REPS'], [true, 'SECONDS']], draft.timed, (timed) => set({ timed }))}</div>
      <div class="grid2">${seg([[false, 'BOTH SIDES'], [true, 'PER SIDE']], draft.perSide, (perSide) => set({ perSide }))}</div>
      <button class="btn btn--ink" ${on(create)}>ADD TO DAY C</button></div>`;
  };

  const stravaPanel = () => {
    const v = t.strava, failed = v.failed();
    const msg = s.stravaMsg ? `<div role="status" class="msg${s.stravaOk ? '' : ' is-danger'}">${esc(s.stravaMsg)}</div>` : '';
    if (v.connected) {
      return `<div class="label label--sm">DAY C RIDES</div>
        <div class="grid2">${seg([[false, 'DON’T POST'], [true, 'POST']], v.rides, (x) => v.setRides(x))}</div>
        <p class="note">Leave this off if you record your rides on Strava, or they show up twice.</p>
        <div class="grid2"><button class="btn btn--ink" ${on(() => v.retry())}>${failed ? 'TRY AGAIN' : 'SYNC NOW'}</button>
        <button class="btn btn--ghost" ${on(() => v.disconnect())}>DISCONNECT</button></div>${msg}`;
    }
    return `<p class="note">You need a Strava subscription and your own API app. Create one at Strava, set its Authorization Callback Domain to <b>localhost</b>, then copy its keys here.</p>
      <button class="link" ${on(() => v.open('https://www.strava.com/settings/api'))}>Open Strava’s API page →</button>
      <div class="stack">
        <label class="label label--sm" for="strava-id">CLIENT ID</label>
        <input id="strava-id" class="field" type="text" inputmode="numeric" autocomplete="off" data-input="stravaId" value="${esc(s.stravaId)}">
        <label class="label label--sm" for="strava-secret">CLIENT SECRET</label>
        <input id="strava-secret" class="field" type="password" autocomplete="off" data-input="stravaSecret" value="${esc(s.stravaSecret)}">
        <button class="btn btn--ink" ${on(() => v.connect(t.state.stravaId, t.state.stravaSecret))}>CONNECT TO STRAVA</button></div>${msg}`;
  };

  // ---------- WHICH PROGRAM ----------
  const programsView = () => {
    const quiz = s.quiz || {};
    const stalls = Object.keys(LIFTS).filter((id) => (s.deloads[id] || 0) >= 2).length;
    const rec = recommend(quiz, stalls);
    let html = subHead('Which program?', icon('program'));
    const quizHtml = QUIZ.map((item) => `<section class="block"><h2 class="label">${item.q.toUpperCase()}</h2>
      <div class="stack">${item.options.map(([val, label]) => {
        const sel = quiz[item.key] === val;
        return `<button class="seg seg--left${sel ? ' is-on' : ''}" aria-pressed="${sel}" ${on(() => t.setState({ quiz: { ...quiz, [item.key]: sel ? undefined : val } }))}>${label}</button>`;
      }).join('')}</div></section>`).join('');
    const current = rec.id === s.program;
    const answered = Object.values(quiz).some(Boolean);
    html += `<section class="callout">
      <div class="eyebrow eyebrow--paper">SUGGESTED FOR YOU</div>
      <div class="callout__title">${PROGRAMS[rec.id].name}</div>
      <div>${rec.why}${stalls >= 2 && !quiz.exp ? ` Your log shows ${stalls} lifts that have deloaded twice.` : ''}</div>
      ${current ? '<div><b>You’re already on it.</b></div>' : `<button class="btn btn--paper" ${on(() => { t.setProgram(rec.id); t.setState({ tab: 'workout' }); })}>USE ${PROGRAMS[rec.id].name}</button>`}
    </section>`;
    html += `<p class="note note--pad">${answered ? 'Updated from your answers below.' : 'Based on your log so far. Answer below to sharpen it.'}</p>`;
    html += quizHtml;
    html += '<div class="label label--pad">ALL PROGRAMS</div>';
    html += Object.keys(PROGRAMS).map((k) => {
      const g = GUIDE[k], on_ = s.program === k;
      return `<section class="session">
        <div class="row row--base"><h2 class="lift__name lift__name--sm">${PROGRAMS[k].name}</h2>${on_ ? '<div class="eyebrow">CURRENT</div>' : ''}</div>
        <p><b>For:</b> ${g.who}</p>
        <p class="note">${g.week} · ${g.time}</p>
        <p><b>Upside:</b> ${g.upside}</p>
        <p><b>Catch:</b> ${g.catch}</p>
        ${on_ ? '' : `<div class="right"><button class="link link--sm" ${on(() => { t.setProgram(k); t.setState({ tab: 'workout' }); })}>USE THIS</button></div>`}
      </section>`;
    }).join('');
    html += '<p class="note note--pad">Switching keeps your weights and history; check the weights under Setup → Lifts afterwards, since each program reads them a little differently. Session times include warm-ups and rest and are rough.</p>';
    return html;
  };

  // ---------- PLATES ----------
  const platesView = () => {
    const stepW = plateJump(s);
    const target = typeof s.calcW === 'number' ? s.calcW : (s.weights.squat || s.bar);
    const L = t.loadout(target);
    const setW = (x) => t.setState({ calcW: Math.max(s.bar, round2(x)) });
    const maxP = PLATE_SIZES[s.unit][0];
    const plateEl = (p) => `<div class="plate ${bumper(p, s.unit)}" style="height:${Math.round(40 + 90 * Math.sqrt(p / maxP))}px">${fmt(p)}</div>`;
    let html = subHead('Plates', icon('plates'));
    html += `<section class="block"><h2 class="label">CALCULATOR</h2>
      <div class="calc">
        <button class="pm" aria-label="Down 10 ${s.unit}" ${on(() => setW(target - (s.unit === 'kg' ? 5 : 10)))}>&minus;${s.unit === 'kg' ? 5 : 10}</button>
        <button class="pm" aria-label="Down ${fmt(stepW)} ${s.unit}" ${on(() => setW(target - stepW))}>&minus;${fmt(stepW)}</button>
        <label class="calc__w"><input class="num" type="number" inputmode="decimal" step="any" min="0" value="${fmt(target)}" aria-label="Target weight in ${s.unit}" data-num="calc"><span class="weight__unit"> ${s.unit}</span></label>
        <button class="pm" aria-label="Up ${fmt(stepW)} ${s.unit}" ${on(() => setW(target + stepW))}>+${fmt(stepW)}</button>
        <button class="pm" aria-label="Up 10 ${s.unit}" ${on(() => setW(target + (s.unit === 'kg' ? 5 : 10)))}>+${s.unit === 'kg' ? 5 : 10}</button>
      </div>
      <div class="barviz" aria-label="Each side: ${L.plates.length ? L.plates.map(fmt).join(', ') : 'empty bar'}">
        <div class="barviz__sleeve"></div>${L.plates.map(plateEl).join('')}<div class="barviz__end"></div>
      </div>
      <p><b>Each side:</b> ${L.plates.length ? L.plates.map(fmt).join(' + ') : 'nothing, just the bar'} · bar ${fmt(s.bar)} ${s.unit}</p>
      ${L.exact ? '' : `<p class="msg is-danger">Can’t make ${fmt(target)} with your plates. Closest is ${fmt(L.total)} ${s.unit}.</p>`}
      <div class="calc__lifts">${Object.keys(LIFTS).map((id) => `<button class="link link--sm" ${on(() => setW(s.weights[id]))}>${SHORT[id]} ${fmt(s.weights[id])}</button>`).join('')}</div>
    </section>`;
    return html;
  };

  const body = s.tab === 'plates' ? platesView() : s.tab === 'programs' ? programsView() : s.tab === 'history' ? historyView() : (s.tab === 'settings' || PARENT[s.tab] ? settingsView() : logView());
  const tabs = [['workout', 'LOG'], ['history', 'HISTORY'], ['settings', 'SETUP']].map(([k, label]) => {
    const cur = s.tab === k || (k === 'settings' && !!PARENT[s.tab]);
    return `<button class="tab${cur ? ' is-on' : ''}" aria-current="${cur ? 'page' : 'false'}" ${on(() => go(k))}>${label}</button>`;
  }).join('');

  return { html: `<main class="main" id="main">${body}</main><nav class="tabs" aria-label="Sections">${tabs}</nav>`, acts };
}

// One- or three-letter label for chips and the switch button.
function shortDay(d) { return { M: 'MON', W: 'WED', F: 'FRI', V: 'VOL', R: 'REC', I: 'INT' }[d] || d; }

// Competition bumper colours by size (kg: 25 red, 20 blue, 15 yellow, 10 green,
// 5 white; lb bumpers follow the same order). Smaller change plates stay plain.
function bumper(p, unit) {
  const order = unit === 'kg' ? [25, 20, 15, 10, 5] : [55, 45, 35, 25, 10];
  return ['plate--red', 'plate--blue', 'plate--yellow', 'plate--green', 'plate--white'][order.indexOf(p)] || 'plate--change';
}

// Line icons for page titles. Stroke follows the theme's text colour.
const ICONS = {
  setup: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  history: '<path d="M3 20h18"/><path d="M4 16l5-5 4 3 7-8"/><circle cx="20" cy="6" r="1.4"/>',
  program: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  plates: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4"/>'
};
function icon(name) {
  return `<svg class="title__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;
}

function doneThisWeek(s, now) {
  const d = new Date(now);
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return new Set(s.history.filter((h) => new Date(h.date) >= start).map((h) => (h.workout === 'KB' ? 'C' : h.workout)));
}

// Line points and end dot for the last 12 values, oldest first.
function sparkline(values) {
  const shown = values.slice(-12), W = 110, H = 36, pad = 5;
  const min = Math.min(...shown), max = Math.max(...shown);
  const coords = shown.map((v, i) => {
    const x = shown.length === 1 ? W - pad : pad + (i / (shown.length - 1)) * (W - pad * 2);
    const y = max === min ? H / 2 : pad + (1 - (v - min) / (max - min)) * (H - pad * 2);
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  });
  if (coords.length === 1) coords.unshift([pad, coords[0][1]]);
  const end = coords[coords.length - 1];
  return { points: coords.map((c) => c.join(',')).join(' '), endX: end[0], endY: end[1] };
}

export function progressRows(s) {
  const chrono = s.history.slice().reverse();
  const rows = [];
  for (const id of Object.keys(LIFTS)) {
    const lift = LIFTS[id], pts = [];
    chrono.forEach((h) => (h.lifts || []).forEach((l) => {
      if (liftEntry(l, id, lift.name) && entryUnit(l, s.unit) === s.unit) {
        const w = entryWeight(l);
        if (!isNaN(w)) pts.push({ w, date: h.date });
      }
    }));
    if (!pts.length) continue;
    const first = pts[0].w, current = s.weights[id], diff = Math.round((current - first) * 100) / 100;
    rows.push({
      name: lift.name, color: lift.color, stroke: lift.stroke, ...sparkline(pts.map((p) => p.w)), current: fmt(current),
      delta: (diff > 0 ? '+' : '') + fmt(diff) + ' ' + s.unit + ' · ' + shortDate(pts[0].date),
      aria: lift.name + ': ' + pts.length + ' sessions, from ' + fmt(first) + ' to ' + fmt(pts[pts.length - 1].w) + ' ' + s.unit + ', next ' + fmt(current)
    });
  }
  return rows;
}

// One row per exercise on the Day C list with two or more Day C sessions. Plots
// work done (weight × reps; total reps or seconds without that), because the
// weight alone sits still while reps climb.
export function dayCRows(t) {
  const s = t.state, rows = [];
  const days = s.history.filter((h) => h.workout === 'C' || h.workout === 'KB').reverse();
  for (const d of t.dayCExtras()) {
    const weighted = d.w != null && !d.timed, pts = [];
    for (const h of days) {
      const l = (h.lifts || []).find((x) => extraEntry(x, d));
      if (!l || (d.w != null && entryUnit(l, s.unit) !== s.unit)) continue;
      const reps = (l.reps || '').split(/\s+/).reduce((sum, x) => sum + (parseInt(x, 10) || 0), 0);
      const w = entryWeight(l), v = round2(weighted ? reps * w : reps);
      if (!isNaN(v)) pts.push({ v, w, date: h.date });
    }
    if (pts.length < 2) continue;
    const first = pts[0], last = pts[pts.length - 1], num = (v) => v.toLocaleString();
    const unit = weighted ? s.unit : (d.timed ? 'sec' : 'reps'), diff = round2(last.v - first.v);
    const change = diff ? (diff > 0 ? '+' : '') + num(diff) + (weighted ? '' : ' ' + unit) : 'no change';
    rows.push({
      name: d.name, color: d.kind === 'kb' ? INK : ACC_COLOR, stroke: INK, ...sparkline(pts.map((p) => p.v)), current: num(last.v),
      // Once the weight has moved, that's the headline; the line shows the rest.
      delta: d.w == null ? change : (first.w === last.w ? fmt(last.w) + ' ' + s.unit + ' · ' + change : fmt(first.w) + ' → ' + fmt(last.w) + ' ' + s.unit),
      aria: `${d.name}: ${pts.length} sessions since ${shortDate(first.date)}, work from ${num(first.v)} to ${num(last.v)} ${unit}` + (d.w == null ? '' : `, last at ${fmt(last.w)} ${s.unit}`)
    });
  }
  return rows;
}
