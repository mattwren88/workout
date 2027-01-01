// Program data, state and all training logic. No DOM here, so it runs under node:test.
// Ported from reference/Main.dc.html (the Claude Design prototype).

import { planFor, daysFor, madcowBump, isLinear } from './programs.js';
import { workoutTitle } from './summary.js';

export const STORAGE_KEY = 'fivebyfive.v1';

export const LIFTS = {
  squat: { name: 'Squat', short: 'Squat', barWarm: true, color: '#FF5A36', stroke: '#D9401E' },
  bench: { name: 'Bench Press', short: 'Bench', barWarm: true, color: '#2D5BFF', stroke: '#2D5BFF' },
  row: { name: 'Barbell Row', short: 'Row', barWarm: false, color: '#F2B800', stroke: '#B88A00' },
  ohp: { name: 'Overhead Press', short: 'Press', barWarm: true, color: '#1FA57A', stroke: '#178A65' },
  dead: { name: 'Deadlift', short: 'Deadlift', barWarm: false, color: '#9B6BFF', stroke: '#7A48E6' }
};

export const SCHEMES = {
  '5x5': { sets: 5, reps: 5 }, '3x5': { sets: 3, reps: 5 }, '3x3': { sets: 3, reps: 3 },
  '1x5': { sets: 1, reps: 5 }, '1x3': { sets: 1, reps: 3 }, '2x5': { sets: 2, reps: 5 }
};

export const LADDER = { '5x5': '3x5', '3x5': '3x3', '1x5': '1x3' };
export const PLAN = { A: ['squat', 'bench', 'row'], B: ['squat', 'ohp', 'dead'] };
export const PROGRAM_IDS = ['sl', 'lite', 'madcow', 'texas'];
// Weekly programs reuse the Day A / Day B accessory slots: A = Mon + Fri, B = Wed.
const AB_SLOT = { M: 'A', W: 'B', F: 'A', V: 'A', R: 'B', I: 'A' };
export const abSlot = (day) => AB_SLOT[day] || day;

export const ACC_LIB = [
  { key: 'pullup', name: 'Pull-ups', sets: 3, reps: 8, kind: 'bw' },
  { key: 'chinup', name: 'Chin-ups', sets: 3, reps: 8, kind: 'bw' },
  { key: 'dip', name: 'Dips', sets: 3, reps: 8, kind: 'bw' },
  { key: 'pushup', name: 'Push-ups', sets: 3, reps: 10, kind: 'bw' },
  { key: 'facepull', name: 'Face Pulls', sets: 3, reps: 12, kind: 'wt', dflt: { lb: 30, kg: 12.5 } },
  { key: 'curl', name: 'Barbell Curls', sets: 3, reps: 10, kind: 'wt', barbell: true, dflt: { lb: 45, kg: 20 } },
  { key: 'tricep', name: 'Triceps Extensions', sets: 3, reps: 10, kind: 'wt', dflt: { lb: 25, kg: 10 } },
  { key: 'kbswing', name: 'Two-Hand Swing', sets: 5, reps: 10, kind: 'kb', tip: 'snap the hips', dflt: { lb: 35, kg: 16 } },
  { key: 'goblet', name: 'Goblet Squat', sets: 3, reps: 8, kind: 'kb', tip: 'slow, sit deep', dflt: { lb: 35, kg: 16 } },
  { key: 'kbrow', name: 'KB Rows', sets: 3, reps: 8, kind: 'kb', note: 'per side', dflt: { lb: 35, kg: 16 } },
  { key: 'kbpress', name: 'KB Press', sets: 3, reps: 5, kind: 'kb', note: 'per side', dflt: { lb: 25, kg: 12 } }
];

// Day C can also use these. `timed` exercises count seconds instead of reps.
const bells = (lb, kg) => ({ kind: 'kb', dflt: { lb, kg } });
export const DAYC_LIB = [
  { key: 'kb_halo', name: 'Halos', sets: 2, reps: 5, note: 'each direction', tip: 'warm-up', ...bells(15, 8) },
  { key: 'kb_tgu', name: 'Turkish Get-Up', sets: 5, reps: 2, repStep: 2, note: 'alternate sides', ...bells(25, 12) },
  { key: 'kb_swing1', name: 'One-Arm Swing', sets: 5, reps: 10, note: 'per side', ...bells(35, 16) },
  { key: 'kb_dead', name: 'KB Deadlift', sets: 3, reps: 10, ...bells(50, 24) },
  { key: 'kb_rdl', name: 'Single-Leg Deadlift', sets: 3, reps: 8, note: 'per side', ...bells(25, 12) },
  { key: 'kb_clean', name: 'KB Clean', sets: 5, reps: 5, note: 'per side', ...bells(35, 16) },
  { key: 'kb_cp', name: 'Clean & Press', sets: 5, reps: 3, note: 'per side', ...bells(25, 12) },
  { key: 'kb_snatch', name: 'KB Snatch', sets: 5, reps: 5, note: 'per side', ...bells(25, 12) },
  { key: 'kb_thruster', name: 'KB Thruster', sets: 3, reps: 8, note: 'per side', ...bells(25, 12) },
  { key: 'kb_lunge', name: 'Goblet Lunge', sets: 3, reps: 8, note: 'per side', ...bells(25, 12) },
  { key: 'kb_windmill', name: 'Windmill', sets: 3, reps: 5, note: 'per side', ...bells(15, 8) },
  { key: 'kb_suitcase', name: 'Suitcase Carry', sets: 3, reps: 30, timed: true, note: 'per side', ...bells(35, 16) },
  { key: 'kb_farmer', name: 'Farmer Carry', sets: 3, reps: 40, timed: true, note: 'a bell in each hand', ...bells(35, 16) },
  { key: 'kb_overhead', name: 'Overhead Carry', sets: 3, reps: 30, timed: true, note: 'per side', ...bells(25, 12) },
  { key: 'plank', name: 'Plank', sets: 3, reps: 30, timed: true, kind: 'bw' },
  { key: 'sideplank', name: 'Side Plank', sets: 3, reps: 20, timed: true, note: 'per side', kind: 'bw' },
  { key: 'hang', name: 'Dead Hang', sets: 3, reps: 30, timed: true, kind: 'bw' },
  { key: 'bridge', name: 'Glute Bridge', sets: 3, reps: 12, kind: 'bw' }
].concat(ACC_LIB);

// What Day C starts with: [key, sets, reps].
const STARTER = [['kb_halo', 2, 5], ['goblet', 3, 5], ['kbswing', 10, 10], ['kb_tgu', 5, 2]];
// Keys the old fixed routine used for exercises that are also in the library.
const OLD_KEYS = { kb_goblet: 'goblet', kb_swing: 'kbswing' };
const CUSTOM_DFLT = { kb: { lb: 35, kg: 16 }, wt: { lb: 25, kg: 10 } };
export const DAYC_LIMITS = { sets: [1, 20, 1], reps: [1, 100, 1], secs: [5, 600, 5], rest: [0, 600, 15] };

// On the Day C list like an exercise, but logged as one ride.
export const CYCLE = { key: 'cycle', name: 'Cycling', kind: 'cardio' };
export const NAME_MAX = 40;
export const SET_CHOICES = [1, 2, 3, 4, 5, 6, 8, 10];
export const REP_CHOICES = [1, 2, 3, 5, 6, 8, 10, 12, 15, 20];

// Plates a gym might have, per unit, and a typical commercial-gym starting set (pairs).
export const PLATE_SIZES = {
  lb: [55, 45, 35, 25, 15, 10, 5, 2.5, 1.25, 1, 0.5, 0.25],
  kg: [25, 20, 15, 10, 5, 2.5, 2, 1.25, 1, 0.5, 0.25]
};
// Kettlebells to pick from: competition and poured sizes, plus even-pound sets.
export const BELL_SIZES = {
  lb: [5, 9, 10, 13, 15, 18, 20, 25, 26, 30, 35, 40, 44, 45, 50, 53, 55, 60, 62, 70, 80, 88, 97, 106],
  kg: [4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 36, 40, 44, 48]
};
// The nearest bell owned, or w itself when none are listed.
const nearestBell = (w, owned) => (owned.length ? owned.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a)) : w);
export const defaultInventory = () => ({
  lb: { 45: 8, 35: 2, 25: 2, 10: 2, 5: 2, 2.5: 2 },
  kg: { 20: 8, 15: 2, 10: 2, 5: 2, 2.5: 2, 1.25: 2 }
});

/**
 * Plates per side for `w` on `bar`, using only `pairs` (size → pairs owned).
 * Exact if possible with the fewest plates; otherwise the heaviest load under w.
 */
export function loadout(w, bar, pairs) {
  const side = round2((w - bar) / 2);
  if (side <= 0) return { plates: [], total: bar, exact: Math.abs(w - bar) < 0.01 };
  const sizes = Object.keys(pairs).map(Number).filter((p) => pairs[p] > 0).sort((a, b) => b - a);
  let best = null;
  const cents = (x) => Math.round(x * 100);
  const target = cents(side);
  const seen = new Set();
  const dfs = (i, left, used) => {
    const key = i + ':' + left;
    if (seen.has(key)) return;
    seen.add(key);
    const sum = target - left;
    if (!best || sum > best.sum || (sum === best.sum && used.length < best.plates.length)) best = { sum, plates: used.slice() };
    if (left === 0 || i >= sizes.length) return;
    const p = cents(sizes[i]);
    const max = Math.min(pairs[sizes[i]], Math.floor(left / p));
    for (let n = max; n >= 0; n--) {
      for (let k = 0; k < n; k++) used.push(sizes[i]);
      dfs(i + 1, left - n * p, used);
      used.length -= n;
      if (best.sum === target && n < max) break; // more of a bigger plate is never worse
    }
  };
  dfs(0, target, []);
  return { plates: best.plates, total: round2(bar + 2 * best.sum / 100), exact: best.sum === target };
}

export const THEMES = [
  { id: 'ledger', name: 'LEDGER', blurb: 'Paper and ink', swatch: ['#F3EEE2', '#1D1B17', '#FF5A36'] },
  { id: 'clean', name: 'CLEAN', blurb: 'Soft cards, round sets', swatch: ['#F2F3F5', '#FFFFFF', '#2563EB'] },
  { id: 'iron', name: 'IRON', blurb: 'Gym poster, dark', swatch: ['#0B0B0B', '#F4F4F4', '#FFD400'] },
  { id: 'terminal', name: 'TERMINAL', blurb: 'Green screen, dark', swatch: ['#050A06', '#3DFF7A', '#22A64C'] },
  { id: 'logbook', name: 'LOGBOOK', blurb: 'Handwritten notebook', swatch: ['#FBF8EF', '#24407A', '#D8433A'] },
  { id: 'arcade', name: 'ARCADE', blurb: '8-bit, dark', swatch: ['#1B0B3A', '#FF4FD8', '#3CF2FF'] },
  { id: 'soft', name: 'SOFT', blurb: 'Bubbly and pastel', swatch: ['#EEF0FB', '#FFB6C8', '#7C6CF2'] }
];
// Fonts override a theme's own pair (display for headings and numbers, mono for the rest).
export const FONTS = [
  { id: 'auto', name: 'THEME’S OWN', family: null },
  { id: 'grotesk', name: 'GROTESK', family: '"Bricolage Grotesque"' },
  { id: 'sans', name: 'SANS', family: 'Inter' },
  { id: 'mono', name: 'MONO', family: '"Space Mono"' },
  { id: 'rounded', name: 'ROUNDED', family: 'Fredoka' },
  { id: 'hand', name: 'HANDWRITTEN', family: '"Patrick Hand"' },
  { id: 'poster', name: 'POSTER', family: '"Bebas Neue"' },
  { id: 'pixel', name: 'PIXEL', family: '"Press Start 2P"' }
];
// Earlier theme names map to their nearest replacement.
const THEME_RENAMES = { chalk: 'iron', blueprint: 'terminal' };

export const MISS_REST = 300;
export const EXTRA_REST = 90;

export const schemeCycle = (id) => (id === 'dead' ? ['1x5', '1x3'] : ['5x5', '3x5', '3x3']);
export const schemeLabel = (k) => k.replace('x', '×');
export const defaultSchemes = () => ({ squat: '5x5', bench: '5x5', row: '5x5', ohp: '5x5', dead: '1x5' });
export const defaults = (unit) => (unit === 'kg'
  ? { squat: 20, bench: 20, row: 30, ohp: 20, dead: 40 }
  : { squat: 45, bench: 45, row: 65, ohp: 45, dead: 95 });
export const defaultIncs = (unit) => (unit === 'kg'
  ? { squat: 2.5, bench: 2.5, row: 2.5, ohp: 2.5, dead: 5 }
  : { squat: 5, bench: 5, row: 5, ohp: 5, dead: 10 });
export const zeros = () => ({ squat: 0, bench: 0, row: 0, ohp: 0, dead: 0 });
export const ones = () => ({ squat: 1, bench: 1, row: 1, ohp: 1, dead: 1 });
// Increments worth offering when `jump` is the smallest one the plates allow; 0 holds the weight.
export const incChoices = (unit, jump) => [jump]
  .concat((unit === 'kg' ? [1.25, 2.5, 5, 10] : [2.5, 5, 10, 20]).filter((x) => x > jump), 0);
export const EVERY_CHOICES = [1, 2, 3, 4];
export const barChoices = (unit) => (unit === 'kg' ? [20, 15, 10] : [45, 35, 33]);

export const step = (unit) => (unit === 'kg' ? 2.5 : 5);
// Smallest change you can make to a loaded bar: one pair of the smallest plates owned.
export function plateJump(s) {
  const pairs = s.inventory[s.unit] || {};
  const sizes = Object.keys(pairs).map(Number).filter((p) => pairs[p] > 0);
  return sizes.length ? round2(Math.min(...sizes) * 2) : step(s.unit);
}
// Rounding for warm-ups, ramps and deloads. Micro plates don't make these fussier.
export const loadStep = (s) => Math.max(step(s.unit), plateJump(s));
export const extraStep = (kind, unit) => (kind === 'kb' ? (unit === 'kg' ? 4 : 5) : (unit === 'kg' ? 2.5 : 5));
export const roundTo = (x, s) => Math.round(x / s) * s;
export const round2 = (x) => Math.round(x * 100) / 100;
// The next multiple of st above or below x.
export const snap = (x, st, dir) => round2((dir > 0 ? Math.floor(x / st + 1e-6) + 1 : Math.ceil(x / st - 1e-6) - 1) * st);
export const fmt = (n) => String(round2(n));
export const clock = (secs) => {
  const m = Math.floor(secs / 60), ss = secs % 60;
  return m + ':' + (ss < 10 ? '0' : '') + ss;
};

export function extraDef(key) {
  return ACC_LIB.find((d) => d.key === key) || null;
}

// ---------- Day C ----------
// The list holds { key, sets, reps, rest, w } per exercise, or { key: 'cycle' }.
// Each item keeps its own numbers, so the same exercise can differ on Day A or B.
const customDef = (c) => ({ ...c, sets: 3, reps: c.timed ? 30 : 10, dflt: CUSTOM_DFLT[c.kind] });
const findExercise = (key, custom) => {
  const c = custom.find((d) => d.key === key);
  return c ? customDef(c) : DAYC_LIB.find((d) => d.key === key) || null;
};
const clampTo = ([lo, hi], v) => Math.max(lo, Math.min(hi, Math.round(v)));
const limitsFor = (def, field) => DAYC_LIMITS[['reps', 'low', 'top'].includes(field) ? (def.timed ? 'secs' : 'reps') : field];

// A complete, in-range list item, filling gaps from the exercise's defaults.
function dayCItem(def, unit, from = {}) {
  const item = { key: def.key };
  for (const f of ['sets', 'reps', 'rest']) {
    const base = f === 'rest' ? EXTRA_REST : def[f];
    item[f] = clampTo(limitsFor(def, f), Number.isFinite(from[f]) ? from[f] : base);
  }
  if (def.kind !== 'bw') item.w = from.w > 0 && Number.isFinite(from.w) ? from.w : def.dflt[unit];
  // low and top are only there while progression is on: reps climb from low to top, then the weight goes up.
  if (Number.isFinite(from.low) && Number.isFinite(from.top)) {
    item.low = Math.min(item.reps, clampTo(limitsFor(def, 'reps'), from.low));
    item.top = Math.max(item.reps, clampTo(limitsFor(def, 'reps'), from.top));
  }
  return item;
}

// How far reps go up after a good session.
export const repJump = (def) => (def.timed ? DAYC_LIMITS.secs[2] : def.repStep || 1);

export const starterDayC = (unit) => STARTER.map(([key, sets, reps]) => dayCItem(findExercise(key, []), unit, { sets, reps }));

function cleanCustom(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).filter((c) => {
    const ok = c && /^my_\w+$/.test(c.key) && !seen.has(c.key) && typeof c.name === 'string' && c.name.trim() && ['kb', 'wt', 'bw'].includes(c.kind);
    if (ok) seen.add(c.key);
    return ok;
  }).map((c) => ({ key: c.key, name: c.name.trim().slice(0, NAME_MAX), kind: c.kind, timed: c.timed === true, note: c.note === 'per side' ? c.note : '' }));
}

function cleanDayC(list, custom, unit) {
  const out = [];
  for (const it of list) {
    if (!it || out.some((x) => x.key === it.key)) continue;
    const def = findExercise(it.key, custom);
    if (it.key === CYCLE.key) out.push({ key: CYCLE.key });
    else if (def) out.push(dayCItem(def, unit, it));
  }
  return out;
}

// Before Day C had its own list it was a fixed kettlebell routine, a cycling
// switch and any accessories set to day 'C'. Rebuild that as a list.
function migrateDayC(s, old) {
  const was = { kb: true, cycle: false, ...old };
  const list = was.cycle ? [{ key: CYCLE.key }] : [];
  const accW = { ...s.accW }, accSR = { ...s.accSR }, accs = { ...s.accs }, sets = { ...s.sets };
  const move = (oldKey, key, base) => {
    if (!list.some((x) => x.key === key)) {
      const sr = accSR[oldKey] || {};
      list.push(dayCItem(findExercise(key, []), s.unit, { sets: sr.sets || base.sets, reps: sr.reps || base.reps, w: accW[oldKey] }));
      if (sets['x:' + oldKey]) sets['c:' + key] = sets['x:' + oldKey];
    }
    delete sets['x:' + oldKey]; delete accW[oldKey]; delete accSR[oldKey]; delete accs[oldKey];
  };
  if (was.kb) {
    for (const [key, n, reps] of STARTER) move(Object.keys(OLD_KEYS).find((k) => OLD_KEYS[k] === key) || key, key, { sets: n, reps });
  }
  for (const d of ACC_LIB) if (accs[d.key] === 'C') move(d.key, d.key, d);
  Object.assign(s, { dayC: list, accW, accSR, accs, sets });
}

export function fresh() {
  return {
    program: 'sl', texasPress: 'bench', unit: 'lb', bar: 45, incs: defaultIncs('lb'), every: ones(), streak: zeros(), restGood: 180,
    weights: defaults('lb'), fails: zeros(), deloads: zeros(), schemes: defaultSchemes(),
    offers: {}, accs: {}, accW: {}, accSR: {}, dayC: starterDayC('lb'), custom: [], cycleMins: 45,
    cycleDone: false, healthSync: false, inventory: defaultInventory(), bells: { lb: [], kg: [] }, theme: 'ledger', font: 'auto', onboarded: false, mode: 'bar', next: 'A', sets: {}, history: [],
    sessionStart: null, returnSeen: null,
    // UI-only state below, never persisted
    tab: 'workout', openLift: null, adding: null, fromLog: false, draft: null, chart: 'lifts', openWarm: null, restFrom: null, restLift: null, restTarget: 180,
    confirmReset: false, confirmDel: null, confirmDay: null, confirmFinish: false, healthMsg: '', healthOk: true, stravaMsg: '', stravaOk: true, stravaId: '', stravaSecret: '', backupOpen: false, backupMsg: '', backupOk: true, importText: ''
  };
}

// The v3 backup format. Matches the prototype exactly so old backups restore.
export function persisted(m) {
  return {
    v: 3, program: m.program, texasPress: m.texasPress, unit: m.unit, bar: m.bar, incs: m.incs, every: m.every, streak: m.streak, restGood: m.restGood,
    weights: m.weights, fails: m.fails, deloads: m.deloads, schemes: m.schemes, offers: m.offers,
    accs: m.accs, accW: m.accW, accSR: m.accSR, dayC: m.dayC, custom: m.custom, cycleMins: m.cycleMins,
    cycleDone: m.cycleDone, healthSync: m.healthSync, inventory: m.inventory, bells: m.bells, theme: m.theme, font: m.font, onboarded: m.onboarded, mode: m.mode, next: m.next, sets: m.sets,
    history: m.history, sessionStart: m.sessionStart, returnSeen: m.returnSeen
  };
}

export function absorb(s, p) {
  if (!p || typeof p !== 'object' || !p.weights || (p.unit !== 'lb' && p.unit !== 'kg')) return false;
  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  s.program = PROGRAM_IDS.includes(p.program) ? p.program : 'sl';
  s.texasPress = p.texasPress === 'ohp' ? 'ohp' : 'bench';
  s.unit = p.unit;
  s.bar = typeof p.bar === 'number' ? p.bar : (p.unit === 'kg' ? 20 : 45);
  s.incs = Object.assign(defaultIncs(p.unit), obj(p.incs));
  // Good sessions needed before a lift goes up, and how many are banked.
  s.every = Object.assign(ones(), obj(p.every));
  for (const id in s.every) if (!EVERY_CHOICES.includes(s.every[id])) s.every[id] = 1;
  s.streak = Object.assign(zeros(), obj(p.streak));
  s.restGood = typeof p.restGood === 'number' ? p.restGood : 180;
  s.weights = Object.assign(defaults(p.unit), p.weights);
  s.fails = Object.assign(zeros(), obj(p.fails));
  s.deloads = Object.assign(zeros(), obj(p.deloads));
  s.schemes = Object.assign(defaultSchemes(), obj(p.schemes));
  s.offers = obj(p.offers);
  s.accs = obj(p.accs);
  s.accW = obj(p.accW);
  s.accSR = obj(p.accSR);
  s.cycleMins = typeof p.cycleMins === 'number' ? p.cycleMins : 45;
  s.cycleDone = p.cycleDone === true;
  s.healthSync = p.healthSync === true;
  const th = THEME_RENAMES[p.theme] || p.theme;
  s.theme = THEMES.some((x) => x.id === th) ? th : 'ledger';
  s.font = FONTS.some((x) => x.id === p.font) ? p.font : 'auto';
  // Anyone restoring a log is past first run.
  s.onboarded = p.onboarded === true || s.history.length > 0;
  const inv = obj(p.inventory), dInv = defaultInventory();
  s.inventory = { lb: Object.keys(obj(inv.lb)).length ? inv.lb : dInv.lb, kg: Object.keys(obj(inv.kg)).length ? inv.kg : dInv.kg };
  const bells = obj(p.bells);
  for (const u of ['lb', 'kg']) s.bells[u] = BELL_SIZES[u].filter((w) => Array.isArray(bells[u]) && bells[u].includes(w));
  // 'kb' was the prototype's kettlebell mode; it is now Day C.
  s.mode = p.mode === 'kb' || p.mode === 'c' ? 'c' : 'bar';
  s.next = daysFor(s.program).includes(p.next) ? p.next : daysFor(s.program)[0];
  s.sets = obj(p.sets);
  s.custom = cleanCustom(p.custom);
  if (Array.isArray(p.dayC)) s.dayC = cleanDayC(p.dayC, s.custom, s.unit);
  else migrateDayC(s, obj(p.dayC));
  s.history = Array.isArray(p.history) ? p.history : [];
  s.sessionStart = typeof p.sessionStart === 'number' ? p.sessionStart : null;
  s.returnSeen = typeof p.returnSeen === 'string' ? p.returnSeen : null;
  return true;
}

// Health Connect records for one history entry. IDs are stable so re-syncing
// updates rather than duplicates. Day C cycling is its own biking record,
// placed just before any strength work so the two never overlap.
export function healthId(entry) { return 'fivebyfive:' + entry.date; }

export function healthRecords(entry) {
  const end = Date.parse(entry.date);
  const start = typeof entry.start === 'number' ? entry.start : end - Math.max(1, entry.mins || 1) * 60000;
  const lifts = entry.lifts || [];
  const ride = lifts.find((l) => l.id === 'x:cycle');
  const work = lifts.filter((l) => l !== ride);
  const notes = work.map((l) => l.name + ' · ' + l.weightText + (l.reps ? ' · ' + l.reps : '')).join('\n');
  const out = [];
  if (work.length) out.push({ id: healthId(entry), type: 'strength', start, end, title: workoutTitle(entry), notes });
  if (ride) {
    const ms = (parseInt(ride.weightText, 10) || 30) * 60000;
    const rEnd = work.length ? start : end;
    out.push({ id: healthId(entry) + ':ride', type: 'cycling', start: rEnd - ms, end: rEnd, title: 'Cycling', notes: '' });
  }
  return out;
}

// The same for accessories and Day C exercises, including keys from the old fixed routine.
export function extraEntry(l, def) { return l.id ? (OLD_KEYS[l.id.slice(2)] || l.id.slice(2)) === def.key : l.name === def.name; }
export function liftEntry(l, id, name) { return l.id === id || (!l.id && l.name === name); }
export function entryWeight(l) { return typeof l.w === 'number' ? l.w : parseFloat(l.weightText); }
export function entryUnit(l, fallback) {
  return l.unit || (/kg/.test(l.weightText || '') ? 'kg' : (l.weightText ? 'lb' : fallback));
}

/**
 * Holds state, persists it and exposes every action the UI can take.
 * `storage` is anything with getItem/setItem; `onChange` re-renders; `now` is injectable for tests.
 */
export class Tracker {
  constructor({ storage, onChange = () => {}, now = () => Date.now() } = {}) {
    this.storage = storage;
    this.onChange = onChange;
    this.now = now;
    this.state = this.load();
  }

  load() {
    const s = fresh();
    try {
      const raw = this.storage && this.storage.getItem(STORAGE_KEY);
      if (raw) absorb(s, JSON.parse(raw));
    } catch { /* corrupt storage: start fresh */ }
    return s;
  }

  setState(patch) {
    this.state = Object.assign({}, this.state, patch);
    this.onChange(this.state);
  }

  save(patch) {
    const m = Object.assign({}, this.state, patch);
    try { this.storage && this.storage.setItem(STORAGE_KEY, JSON.stringify(persisted(m))); } catch { /* quota */ }
    this.setState(patch);
  }

  schemeFor(id) {
    return this.state.program === 'lite' ? '2x5' : (this.state.schemes[id] || defaultSchemes()[id]);
  }

  // Library entry with the person's own sets × reps applied.
  def(base) {
    const o = this.state.accSR[base.key];
    return o ? { ...base, sets: o.sets || base.sets, reps: o.reps || base.reps } : base;
  }

  cycleSR(key, field) {
    const base = extraDef(key);
    if (!base) return;
    const ch = field === 'sets' ? SET_CHOICES : REP_CHOICES;
    const cur = this.def(base)[field];
    const i = ch.indexOf(cur);
    const nxt = ch[(i + 1) % ch.length];
    const accSR = { ...this.state.accSR, [key]: { ...this.def(base), [field]: nxt } };
    accSR[key] = { sets: accSR[key].sets, reps: accSR[key].reps };
    if (accSR[key].sets === base.sets && accSR[key].reps === base.reps) delete accSR[key];
    const sets = { ...this.state.sets }; delete sets['x:' + key];
    this.save({ accSR, sets });
  }

  // ---------- editing Day C ----------
  exercise(key) { return findExercise(key, this.state.custom); }
  onDayC(key) { return this.state.dayC.some((x) => x.key === key); }

  addDayC(key) {
    if (this.onDayC(key)) return;
    const def = this.exercise(key), { unit, dayC } = this.state;
    if (key === CYCLE.key) this.save({ dayC: dayC.concat({ key }) });
    else if (def) this.save({ dayC: dayC.concat(dayCItem(def, unit, { w: def.kind === 'bw' ? undefined : this.extraW(def) })) });
  }

  removeDayC(key) {
    const s = this.state, sets = { ...s.sets };
    delete sets['c:' + key];
    this.save({ dayC: s.dayC.filter((x) => x.key !== key), sets, cycleDone: key === CYCLE.key ? false : s.cycleDone });
  }

  moveDayC(key, dir) {
    const list = this.state.dayC.slice(), i = list.findIndex((x) => x.key === key), j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    this.save({ dayC: list });
  }

  useStarterDayC() { this.save({ dayC: starterDayC(this.state.unit).map((x) => ({ ...x, w: this.startW(this.exercise(x.key)) })) }); }

  // Turn progression on with a sensible range from today's reps, or off.
  toggleProg(key) {
    const def = this.exercise(key);
    if (!def) return;
    this.save({ dayC: this.state.dayC.map((x) => {
      if (x.key !== key) return x;
      const { low, top, ...rest } = x;
      if (low != null && top != null) return rest;
      const climb = def.timed ? 4 : (def.repStep ? 1 : (x.reps <= 5 ? 3 : 5));
      return { ...x, low: x.reps, top: clampTo(limitsFor(def, 'top'), x.reps + climb * repJump(def)) };
    }) });
  }

  /**
   * What a Day C exercise does after its sets in `arr`: { item, outcome }.
   * Every rep hit adds reps; at the top of the range the weight goes up and reps
   * start over. Bodyweight work, or the heaviest bell owned, holds at the top.
   */
  progress(item, arr) {
    const def = this.exercise(item.key);
    if (item.top == null) return { item, outcome: '' };
    const good = Array.from({ length: item.sets }, (_, i) => arr[i]).every((v) => v != null && v >= item.reps);
    const s = def.timed ? 's' : '';
    if (!good) return { item, outcome: 'repeat' };
    if (item.reps < item.top) {
      const reps = Math.min(item.top, item.reps + repJump(def));
      return { item: { ...item, reps }, outcome: 'next ×' + reps + s };
    }
    const w = def.kind === 'bw' ? null : this.stepWeight(def, item.w, 1);
    if (w == null || w <= item.w) return { item, outcome: w == null ? 'top of range' : 'heaviest bell' };
    return { item: { ...item, w, reps: item.low }, outcome: 'next ' + fmt(w) + ' ×' + item.low + s };
  }

  // field: sets, reps (seconds when timed), low, top, rest or w. Sets already logged stay logged.
  setDayC(key, field, value) {
    const def = this.exercise(key);
    if (!def || !Number.isFinite(value) || (field === 'w' && def.kind === 'bw')) return;
    const v = field === 'w' ? Math.max(0.25, roundTo(value, 0.25)) : clampTo(limitsFor(def, field), value);
    this.save({ dayC: this.state.dayC.map((x) => {
      if (x.key !== key) return x;
      const n = { ...x, [field]: v };
      if (n.top != null) {
        // Keep low ≤ reps ≤ top: the field just changed wins.
        if (field === 'low') n.top = Math.max(n.top, v);
        if (field === 'top') n.low = Math.min(n.low, v);
        if (field === 'reps') { n.low = Math.min(n.low, v); n.top = Math.max(n.top, v); }
        n.reps = Math.max(n.low, Math.min(n.top, n.reps));
      }
      return n;
    }) });
  }

  stepDayC(key, field, dir) {
    const item = this.state.dayC.find((x) => x.key === key), def = this.exercise(key);
    if (!item || !def) return;
    const size = field === 'w' ? 0 : limitsFor(def, field)[2];
    this.setDayC(key, field, field === 'w' ? this.stepWeight(def, item.w, dir) : snap(item[field], size, dir));
  }

  addCustom({ name, kind = 'kb', timed = false, perSide = false }) {
    const [c] = cleanCustom([{ key: 'my_' + this.now().toString(36), name, kind, timed, note: perSide ? 'per side' : '' }]);
    if (!c) return null;
    while (this.exercise(c.key)) c.key += '0';
    this.save({ custom: this.state.custom.concat(c) });
    this.addDayC(c.key);
    return c.key;
  }

  renameCustom(key, name) {
    const clean = String(name).trim().slice(0, NAME_MAX);
    this.save({ custom: this.state.custom.map((c) => (c.key === key && clean ? { ...c, name: clean } : c)) });
  }

  // Past sessions keep the name they were logged with.
  deleteCustom(key) {
    this.removeDayC(key);
    this.save({ custom: this.state.custom.filter((c) => c.key !== key) });
  }

  adjustCycle(dir) { this.save({ cycleMins: Math.max(5, this.state.cycleMins + dir * 5) }); }

  toggleCycleDone() {
    const patch = { cycleDone: !this.state.cycleDone };
    if (!this.state.sessionStart && patch.cycleDone) patch.sessionStart = this.now();
    this.save(patch);
  }

  extraW(def) {
    const v = this.state.accW[def.key];
    return typeof v === 'number' ? v : this.startW(def);
  }

  // ---------- kettlebells ----------
  // Sizes owned in this unit, lightest first. Empty = not set, so any weight goes.
  bells(unit = this.state.unit) { return this.state.bells[unit]; }

  toggleBell(w) {
    const { unit, bells } = this.state, has = bells[unit].includes(w);
    this.save({ bells: { ...bells, [unit]: BELL_SIZES[unit].filter((x) => (x === w ? !has : bells[unit].includes(x))) } });
  }

  startW(def) {
    const w = def.dflt ? def.dflt[this.state.unit] : 0;
    return def.kind === 'kb' ? nearestBell(w, this.bells()) : w;
  }

  pairs() { return this.state.inventory[this.state.unit] || defaultInventory()[this.state.unit]; }

  loadout(w) { return loadout(w, this.state.bar, this.pairs()); }

  plates(w) {
    if (w <= this.state.bar) return 'bar';
    const L = this.loadout(w);
    const txt = L.plates.length ? L.plates.map(fmt).join(' ') : 'bar';
    return L.exact ? txt : txt + ' · closest ' + fmt(L.total);
  }

  // Increment for a lift, raised to the smallest jump the plates allow. 0 = hold.
  incFor(id) {
    const inc = this.state.incs[id];
    return inc > 0 ? Math.max(inc, plateJump(this.state)) : 0;
  }

  // `inc` up from w, settling on the nearest loadable weight below if the plates can't make it.
  raise(w, inc) {
    const target = round2(w + inc), L = this.loadout(target);
    return !L.exact && L.total > w ? L.total : target;
  }

  setPairs(size, dir) {
    const unit = this.state.unit;
    const cur = { ...this.pairs() };
    cur[size] = Math.max(0, Math.min(20, (cur[size] || 0) + dir));
    if (!cur[size]) delete cur[size];
    this.save({ inventory: { ...this.state.inventory, [unit]: cur } });
  }

  warmups(id, w, label) {
    const lift = LIFTS[id], bar = this.state.bar, st = loadStep(this.state);
    const rows = [];
    if (w > bar) {
      if (lift.barWarm) rows.push({ w: bar, reps: '2×5' });
      let last = bar;
      for (const [pct, reps] of [[0.4, 5], [0.6, 3], [0.8, 2]]) {
        const x = roundTo(w * pct, st);
        if (x > last && x < w) { rows.push({ w: x, reps: '1×' + reps }); last = x; }
      }
    }
    const list = rows.map((r) => ({ reps: r.reps, weightText: fmt(r.w), plates: this.plates(r.w), work: false }));
    list.push({ reps: label || schemeLabel(this.schemeFor(id)), weightText: fmt(w), plates: this.plates(w), work: true });
    return list;
  }

  // Warm-up sets as individual taps: '2×5' on the bar becomes two sets of 5.
  warmSets(id, w) {
    const out = [];
    for (const row of this.warmups(id, w)) {
      if (row.work) continue;
      const [n, reps] = row.reps.split('×').map(Number);
      for (let i = 0; i < n; i++) out.push({ reps, w: Number(row.weightText) });
    }
    return out;
  }

  // Ramp programs climb through their work sets, so only flat lifts get warm-ups.
  isRamp(item) { return item.sets.some((x) => x.w !== item.sets[0].w || x.reps !== item.sets[0].reps); }
  warmFor(item) { return this.isRamp(item) ? [] : this.warmSets(item.id, item.top); }

  /**
   * What's left today, in the order the workout notification walks through it:
   * a lift already started comes first, then warm-ups → work sets per lift, then
   * accessories. Null when no session is under way.
   * Each step: { key, i, reps, rest (seconds, 0 = leave the timer alone), title, text }.
   */
  workoutSteps() {
    const s = this.state;
    if (!s.sessionStart) return null;
    const load = (w) => fmt(w) + ' ' + s.unit;
    const group = (key, name, work, warm, rest) => {
      const log = s.sets[key] || [], warmLog = s.sets['w:' + key] || [];
      const steps = [];
      const started = work.some((_, i) => log[i] != null);
      // Going straight to the work sets means the warm-ups were skipped.
      if (!started) {
        warm.forEach((x, i) => {
          if (!warmLog[i]) steps.push({ key: 'w:' + key, i, reps: x.reps, rest: 0, title: `${name} · Warm-up ${i + 1} of ${warm.length}`, text: `${x.reps} reps @ ${load(x.w)}` });
        });
      }
      work.forEach((x, i) => {
        if (log[i] == null) steps.push({ key, i, reps: x.reps, rest, title: `${name} · Set ${i + 1} of ${work.length}`, text: x.reps + (x.timed ? ' seconds' : (x.reps === 1 ? ' rep' : ' reps')) + (x.w == null ? ' · bodyweight' : ' @ ' + load(x.w)) + (x.note ? ' · ' + x.note : '') });
      });
      return { key, steps, started: started || warm.some((_, i) => warmLog[i]) };
    };
    const extra = (d) => group(d.log, d.name,
      Array.from({ length: d.sets }, () => ({ reps: d.reps, w: d.w, note: d.note, timed: d.timed })), [], d.rest);
    const groups = s.mode === 'c'
      ? this.dayCExtras().map(extra)
      : this.plan().map((it) => group(it.id, LIFTS[it.id].name, it.sets, this.warmFor(it), s.restGood)).concat(this.activeAccs().map(extra));
    // An undone first tap leaves the clock running with nothing logged.
    if (!groups.some((g) => g.started) && !(s.mode === 'c' && this.onDayC(CYCLE.key) && s.cycleDone)) return null;
    const rank = (g) => (g.key === s.restLift ? 0 : (g.started ? 1 : 2));
    return groups.slice().sort((a, b) => rank(a) - rank(b)).flatMap((g) => g.steps);
  }

  /**
   * Sets marked done from the notification: [{ session, key, i, reps, rest, at }].
   * Only fills empty sets, so replaying one never lowers a rep count.
   */
  applyDone(entries) {
    const s = this.state, sets = { ...s.sets }, patch = {};
    let changed = false;
    for (const e of entries) {
      if (!s.sessionStart || e.session !== s.sessionStart) continue;
      const arr = (sets[e.key] || []).slice();
      while (arr.length <= e.i) arr.push(null);
      if (arr[e.i] != null) continue;
      arr[e.i] = e.key.startsWith('w:') ? true : e.reps;
      sets[e.key] = arr;
      changed = true;
      if (e.rest && e.at >= (patch.restFrom || s.restFrom || 0)) Object.assign(patch, { restFrom: e.at, restTarget: e.rest, restLift: e.key });
    }
    if (changed) this.save({ ...patch, sets, confirmFinish: false });
  }

  // The rest timer isn't persisted; after a restart, pick up one still running.
  resumeRest({ session, restFrom, restTarget, restKey }) {
    const s = this.state;
    if (s.restFrom || !s.sessionStart || session !== s.sessionStart || !restFrom) return;
    if (this.now() < restFrom + restTarget * 1000) this.setState({ restFrom, restTarget, restLift: restKey || null });
  }

  // Warm-ups are optional: a tap marks one done, a second tap clears it.
  tapWarm(id, i, n) {
    const s = this.state;
    const key = 'w:' + id;
    const arr = (s.sets[key] || []).slice();
    while (arr.length < n) arr.push(null);
    arr[i] = arr[i] ? null : true;
    const patch = { sets: { ...s.sets, [key]: arr } };
    if (!s.sessionStart && arr[i]) patch.sessionStart = this.now();
    this.save(patch);
  }

  // Typed weight: clamped to the bar, kept to quarter units.
  setWeight(id, value) {
    if (!(id in this.state.weights) || !isFinite(value)) return;
    this.save({
      weights: { ...this.state.weights, [id]: Math.max(this.state.bar, roundTo(value, 0.25)) },
      streak: { ...this.state.streak, [id]: 0 }
    });
  }

  // Show the setup nudge until a weight is set, a session is logged or it's dismissed.
  isFirstRun() {
    const s = this.state, d = defaults(s.unit);
    return !s.onboarded && !s.history.length && Object.keys(d).every((id) => s.weights[id] === d[id]);
  }

  adjust(id, dir) {
    const s = this.state, w = { ...s.weights };
    const inc = Math.max(plateJump(s), Math.min(this.incFor(id) || step(s.unit), step(s.unit)));
    const L = this.loadout(w[id]);
    if (dir > 0) w[id] = this.raise(w[id], inc);
    // Off the plates' grid: the first step down lands on the next loadable weight.
    else w[id] = Math.max(s.bar, !L.exact && w[id] - L.total < inc ? L.total : round2(w[id] - inc));
    this.save({ weights: w, streak: { ...s.streak, [id]: 0 } });
  }

  // Land on multiples of the step, even from a weight the plates can't make.
  // Kettlebells step through the ones owned, and stay put past either end.
  stepWeight(def, w, dir) {
    const owned = def.kind === 'kb' ? this.bells() : [];
    if (owned.length) return (dir > 0 ? owned.find((x) => x > w) : owned.filter((x) => x < w).pop()) ?? w;
    const s = this.state, st = def.barbell ? loadStep(s) : extraStep(def.kind, s.unit);
    return Math.max(st, snap(w, st, dir));
  }

  adjustExtra(def, dir) {
    this.save({ accW: { ...this.state.accW, [def.key]: this.stepWeight(def, this.extraW(def), dir) } });
  }

  cycleInc(id) {
    const s = this.state, ch = incChoices(s.unit, plateJump(s));
    this.save({ incs: { ...s.incs, [id]: ch[(ch.indexOf(this.incFor(id)) + 1) % ch.length] } });
  }

  cycleEvery(id) {
    const s = this.state, ch = EVERY_CHOICES;
    this.save({ every: { ...s.every, [id]: ch[(ch.indexOf(s.every[id]) + 1) % ch.length] } });
  }

  cycleScheme(id) {
    const s = this.state, ch = schemeCycle(id);
    const schemes = { ...s.schemes };
    schemes[id] = ch[(ch.indexOf(s.schemes[id]) + 1) % ch.length];
    const offers = { ...s.offers }; delete offers[id];
    const sets = { ...s.sets }; delete sets[id];
    this.save({ schemes, offers, sets });
  }

  acceptOffer(id) {
    const s = this.state, nextScheme = LADDER[s.schemes[id]];
    if (!nextScheme) return;
    const schemes = { ...s.schemes, [id]: nextScheme };
    const offers = { ...s.offers }; delete offers[id];
    const deloads = { ...s.deloads, [id]: 0 };
    const fails = { ...s.fails, [id]: 0 };
    const sets = { ...s.sets }; delete sets[id];
    this.save({ schemes, offers, deloads, fails, sets });
  }

  declineOffer(id) {
    const offers = { ...this.state.offers }; delete offers[id];
    this.save({ offers });
  }

  cycleAccDay(key) {
    const order = ['', 'both', 'A', 'B'];
    const accs = { ...this.state.accs };
    const nxt = order[(order.indexOf(accs[key] || '') + 1) % order.length];
    if (nxt) accs[key] = nxt; else delete accs[key];
    this.save({ accs });
  }

  // Tap = target reps; each further tap counts down to 0, then clears.
  // A rest of 0 leaves the timer alone.
  tapSet(key, i, n, target, restFull, { missRest = MISS_REST, down = 1 } = {}) {
    const s = this.state;
    const sets = { ...s.sets };
    const arr = (sets[key] || []).slice();
    while (arr.length < n) arr.push(null);
    const v = arr[i];
    const nv = v == null ? target : (v === 0 ? null : Math.max(0, v - down));
    arr[i] = nv;
    sets[key] = arr;
    const patch = { sets, confirmFinish: false };
    if (!s.sessionStart && nv != null) patch.sessionStart = this.now();
    if (nv != null) {
      patch.restLift = key;
      const rest = nv === target ? restFull : missRest;
      if (rest) {
        patch.restTarget = rest;
        if (!(s.restLift === key && s.restFrom && v != null)) patch.restFrom = this.now();
      }
    }
    this.save(patch);
  }

  setUnit(unit) {
    const s = this.state;
    if (unit === s.unit) return;
    const st = loadStep({ ...s, unit }), bar = unit === 'kg' ? 20 : 45;
    const conv = (x) => (unit === 'kg' ? x / 2.20462 : x * 2.20462);
    const load = (def, x) => {
      if (def.kind === 'kb' && this.bells(unit).length) return nearestBell(conv(x), this.bells(unit));
      const es = def.barbell ? st : extraStep(def.kind, unit);
      return Math.max(es, roundTo(conv(x), es));
    };
    const w = {};
    for (const id in s.weights) w[id] = Math.max(bar, roundTo(conv(s.weights[id]), st));
    const accW = {};
    for (const k of Object.keys(s.accW)) {
      const def = extraDef(k);
      if (!def) continue;
      accW[k] = load(def, s.accW[k]);
    }
    const dayC = s.dayC.map((x) => {
      if (x.w == null) return x;
      return { ...x, w: load(this.exercise(x.key), x.w) };
    });
    const incs = defaultIncs(unit);
    for (const id in incs) if (s.incs[id] === 0) incs[id] = 0; // held lifts stay held
    this.save({ unit, weights: w, bar, incs, accW, dayC });
  }

  // Switching keeps working weights; each program reads them as its own base.
  setProgram(p) {
    if (p === this.state.program) return;
    const days = daysFor(p);
    const next = days.includes(this.state.next) ? this.state.next : days[0];
    this.save({ program: p, next, sets: {}, offers: {}, streak: zeros(), sessionStart: null, restFrom: null, restLift: null });
  }

  plan(day = this.state.next) { return planFor(this.state, day, (id) => this.schemeFor(id)); }

  nextDay(day = this.state.next) {
    const days = daysFor(this.state.program);
    return days[(days.indexOf(day) + 1) % days.length];
  }
  setMode(m) { this.save({ mode: m, restFrom: null, restLift: null }); }

  // Today's workout from the day row: a program day, or 'C'.
  pickDay(d, guard = false) {
    const s = this.state;
    if (d === 'C') { if (s.mode !== 'c') this.save({ mode: 'c', restFrom: null, restLift: null, confirmDay: null, confirmFinish: false }); return; }
    const changing = d !== s.next;
    // Switching barbell days drops today's logged sets, so ask for a second tap.
    if (changing && guard && s.confirmDay !== d) { this.setState({ confirmDay: d }); return; }
    const patch = { mode: 'bar', confirmDay: null, confirmFinish: false };
    if (changing) Object.assign(patch, { next: d, sets: {}, sessionStart: null, openWarm: null, restFrom: null, restLift: null });
    this.save(patch);
  }

  /**
   * Days to tick. Lifting days are ticked until the rotation comes back round, so
   * what's up next is never ticked. Day C is ticked until the next lifting workout.
   */
  doneThisRound() {
    const days = daysFor(this.state.program), done = new Set();
    let at = days.indexOf(this.state.next);
    for (const h of this.state.history) {
      const isC = h.workout === 'C' || h.workout === 'KB', i = days.indexOf(h.workout);
      if (isC) { if (![...done].some((d) => d !== 'C')) done.add('C'); continue; }
      if (i < 0 || i >= at) break;
      done.add(h.workout);
      at = i;
    }
    return done;
  }

  swapWorkout() {
    this.save({ next: this.nextDay(), sets: {}, sessionStart: null, openWarm: null, restFrom: null, restLift: null });
  }

  // Accessories and Day C exercises share one shape: a library entry plus today's
  // sets, reps, rest and w (null = bodyweight), and `log`, its key in state.sets.
  activeAccs() {
    const s = this.state, today = abSlot(s.next);
    return ACC_LIB.filter((d) => s.accs[d.key] === today || s.accs[d.key] === 'both')
      .map((d) => ({ ...this.def(d), rest: EXTRA_REST, w: d.kind === 'bw' ? null : this.extraW(d), log: 'x:' + d.key }));
  }

  // The Day C list in order; cycling is included as CYCLE.
  dayCItems() {
    return this.state.dayC.map((x) => (x.key === CYCLE.key ? CYCLE : { ...this.exercise(x.key), w: null, ...x, log: 'c:' + x.key }));
  }

  // Everything with set buttons on Day C.
  dayCExtras() { return this.dayCItems().filter((d) => d !== CYCLE); }

  logExtra(def, arr) {
    const s = this.state, reps = [];
    let any = false;
    for (let i = 0; i < def.sets; i++) { const v = arr[i]; if (v != null) any = true; reps.push((v == null ? 0 : v) + (def.timed ? 's' : '')); }
    if (!any) return null;
    const w = def.w;
    return {
      id: 'x:' + def.key, name: def.name, w, unit: s.unit, kind: def.kind,
      weightText: w == null ? 'bodyweight' : fmt(w) + ' ' + s.unit,
      reps: reps.join(' '), outcome: ''
    };
  }

  // Sets on today's screen: how many are logged, and how many are still
  // untapped in lifts already started (finish would count those as 0 reps).
  setProgress() {
    const s = this.state;
    const groups = s.mode === 'c'
      ? this.dayCExtras().map((d) => [d.log, d.sets])
      : this.plan().map((it) => [it.id, it.sets.length]).concat(this.activeAccs().map((d) => [d.log, d.sets]));
    let done = 0, total = 0, untapped = 0;
    for (const [key, n] of groups) {
      const arr = s.sets[key] || [];
      const logged = arr.slice(0, n).filter((v) => v != null).length;
      done += logged; total += n;
      if (logged) untapped += n - logged;
    }
    if (s.mode === 'c' && this.onDayC(CYCLE.key)) { total += 1; if (s.cycleDone) done += 1; }
    return { done, total, untapped };
  }

  sessionMins() {
    const s = this.state;
    return s.sessionStart ? Math.max(1, Math.round((this.now() - s.sessionStart) / 60000)) : null;
  }

  finish() {
    const s = this.state;
    const date = new Date(this.now()).toISOString();
    if (s.mode === 'c') {
      const ride = { id: 'x:cycle', name: CYCLE.name, w: null, kind: 'cardio', weightText: s.cycleMins + ' min', reps: '', outcome: '' };
      const items = this.dayCItems();
      const cLogged = [];
      let dayC = s.dayC;
      for (const d of items) {
        const entry = d === CYCLE ? (s.cycleDone ? ride : null) : this.logExtra(d, s.sets[d.log] || []);
        if (!entry) continue;
        if (d !== CYCLE) {
          const next = this.progress(s.dayC.find((x) => x.key === d.key), s.sets[d.log]);
          entry.outcome = next.outcome;
          dayC = dayC.map((x) => (x.key === d.key ? next.item : x));
        }
        cLogged.push(entry);
      }
      if (!cLogged.length) return;
      const cSets = { ...s.sets };
      items.forEach((d) => { delete cSets[d.log]; });
      this.save({
        history: [{ date, start: s.sessionStart || undefined, workout: 'C', mins: this.sessionMins(), lifts: cLogged }].concat(s.history),
        // Back to the lifting day that's up next.
        mode: 'bar', dayC, sets: cSets, cycleDone: false, sessionStart: null, tab: 'history', confirmFinish: false, restFrom: null, restLift: null
      });
      return;
    }
    const weights = { ...s.weights }, fails = { ...s.fails }, streak = { ...s.streak };
    const deloads = { ...s.deloads }, offers = { ...s.offers };
    const logged = [];
    for (const item of this.plan()) {
      const id = item.id, arr = s.sets[id] || [];
      let any = false;
      const reps = [];
      item.sets.forEach((set, i) => { const v = arr[i]; if (v != null) any = true; reps.push(v == null ? 0 : v); });
      if (!any) continue;
      const pr = item.progress;
      const idx = pr && pr.idx ? pr.idx : item.sets.map((_, i) => i);
      const ok = idx.every((i) => arr[i] === item.sets[i].reps);
      const sk = item.scheme || item.label;
      const w = weights[id];
      let outcome;
      if (!pr) {
        outcome = '';
      } else if (ok) {
        fails[id] = 0;
        const inc = this.incFor(id), good = (streak[id] || 0) + 1;
        if (pr.type === 'pct') {
          weights[id] = madcowBump(w, s);
          outcome = 'next ' + fmt(weights[id]);
        } else if (!inc) {
          outcome = 'hold ' + fmt(w);
        } else if (good < s.every[id]) {
          streak[id] = good;
          outcome = 'repeat · good ' + good + '/' + s.every[id];
        } else {
          weights[id] = this.raise(w, inc);
          streak[id] = 0;
          outcome = 'next ' + fmt(weights[id]);
        }
      } else {
        fails[id] = (fails[id] || 0) + 1;
        if (fails[id] >= 3) {
          // Big plate jumps can round −10% back up to the same weight, so drop at least one jump.
          const st = loadStep(s);
          const down = roundTo(w * 0.9, st);
          weights[id] = Math.max(s.bar, down < w ? down : down - st);
          fails[id] = 0;
          streak[id] = 0;
          deloads[id] = (deloads[id] || 0) + 1;
          outcome = 'deload to ' + fmt(weights[id]);
          if (s.program === 'sl' && deloads[id] >= 2 && LADDER[sk]) offers[id] = true;
        } else {
          outcome = 'repeat · miss ' + fails[id] + '/3';
        }
      }
      const entry = { id, name: LIFTS[id].name, w: item.top, unit: s.unit, ok, scheme: sk, weightText: fmt(item.top) + ' ' + s.unit, reps: reps.join(' '), outcome };
      // Ramps: keep each set's own weight, since `w` is only the top set.
      if (this.isRamp(item)) entry.ws = item.sets.map((x) => x.w);
      const warm = s.sets['w:' + id] || [];
      const warmTotal = isLinear(s.program) ? this.warmSets(id, item.top).length : 0;
      if (warmTotal && warm.some(Boolean)) entry.warm = warm.slice(0, warmTotal).filter(Boolean).length + '/' + warmTotal;
      logged.push(entry);
    }
    this.activeAccs().forEach((d) => { const e = this.logExtra(d, s.sets[d.log] || []); if (e) logged.push(e); });
    if (!logged.length) return;
    const history = [{ date, start: s.sessionStart || undefined, workout: s.next, program: s.program, mins: this.sessionMins(), lifts: logged }].concat(s.history);
    this.save({
      weights, fails, streak, deloads, offers, history, sets: {}, sessionStart: null,
      // Texas Method: bench and press swap after each Friday.
      texasPress: s.program === 'texas' && s.next === 'I' ? (s.texasPress === 'ohp' ? 'bench' : 'ohp') : s.texasPress,
      next: this.nextDay(), tab: 'history', confirmFinish: false, openWarm: null, restFrom: null, restLift: null
    });
  }

  // Ease back in after time off: ≥14 days −10%, ≥28 −20%, ≥56 −30%.
  returnInfo() {
    const s = this.state;
    if (!s.history.length) return null;
    const lastDate = s.history[0].date;
    if (s.returnSeen === lastDate) return null;
    const days = Math.floor((this.now() - new Date(lastDate).getTime()) / 86400000);
    if (!(days >= 14)) return null;
    const pct = days >= 56 ? 30 : (days >= 28 ? 20 : 10);
    return { days, pct, lastDate };
  }

  applyReturn() {
    const info = this.returnInfo();
    if (!info) return;
    const s = this.state, w = {};
    for (const id in s.weights) w[id] = Math.max(s.bar, roundTo(s.weights[id] * (1 - info.pct / 100), loadStep(s)));
    this.save({ weights: w, fails: zeros(), streak: zeros(), returnSeen: info.lastDate });
  }

  skipReturn() {
    const info = this.returnInfo();
    if (info) this.save({ returnSeen: info.lastDate });
  }

  // ---------- Health Connect (this.health is set on Android; null in the browser) ----------
  async enableHealth() {
    if (!this.health) return;
    try {
      const granted = await this.health.request();
      if (!granted) { this.setState({ healthOk: false, healthMsg: 'Permission not granted. Allow 5×5 to write exercise in Health Connect.' }); return; }
      this.save({ healthSync: true });
      await this.syncHealth();
    } catch (e) {
      this.setState({ healthOk: false, healthMsg: (e && e.message) || 'Could not reach Health Connect.' });
    }
  }

  disableHealth() { this.save({ healthSync: false, healthMsg: '' }); }

  // Writes every finished session not yet synced. Safe to repeat: records upsert by id.
  async syncHealth() {
    if (!this.health || !this.state.healthSync || this.syncing) return;
    const pending = this.state.history.filter((h) => !h.synced);
    if (!pending.length) return;
    this.syncing = true;
    try {
      await this.health.write(pending.flatMap(healthRecords));
      const done = new Set(pending.map((h) => h.date));
      this.save({
        history: this.state.history.map((h) => (done.has(h.date) ? { ...h, synced: true } : h)),
        healthOk: true, healthMsg: 'Synced ' + pending.length + (pending.length === 1 ? ' session.' : ' sessions.')
      });
    } catch (e) {
      this.setState({ healthOk: false, healthMsg: 'Sync failed: ' + ((e && e.message) || 'unknown error') + '. It will retry next time.' });
    } finally {
      this.syncing = false;
    }
  }

  deleteSession(idx) {
    const gone = this.state.history[idx];
    if (gone && gone.synced && this.health) {
      this.health.remove([healthId(gone), healthId(gone) + ':ride']).catch(() => {});
    }
    const next = this.state.history.slice();
    next.splice(idx, 1);
    this.save({ history: next, confirmDel: null });
  }

  lastFor(id, name) {
    for (const h of this.state.history) {
      for (const l of h.lifts || []) if (liftEntry(l, id, name)) return l;
    }
    return null;
  }

  // Last time for an accessory or Day C exercise, preferring the same kind of day.
  lastExtra(def) {
    const isC = (h) => h.workout === 'C' || h.workout === 'KB', onC = def.log.startsWith('c:');
    const same = (l) => extraEntry(l, def);
    let other = null;
    for (const h of this.state.history) {
      const l = (h.lifts || []).find(same);
      if (l && isC(h) === onC) return l;
      other = other || l;
    }
    return other || null;
  }

  backupText() { return JSON.stringify(persisted(this.state)); }

  restore(text) {
    const f = fresh();
    let ok = false;
    try { ok = absorb(f, JSON.parse(text)); } catch { ok = false; }
    if (!ok) { this.setState({ backupOk: false, backupMsg: 'That does not look like a backup from this app.' }); return false; }
    const patch = persisted(f);
    delete patch.v;
    this.save({ ...patch, backupOk: true, backupMsg: 'Restored ' + f.history.length + ' sessions.', importText: '' });
    return true;
  }

  reset() {
    if (this.strava) this.strava.disconnect();
    const f = fresh();
    f.tab = 'settings';
    this.save(f);
  }
}
