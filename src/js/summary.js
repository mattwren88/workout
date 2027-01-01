// How a finished workout is described outside the app (Strava and Health Connect).
import { PROGRAMS, DAY_TITLES } from './programs.js';
import { LIFTS, fmt } from './model.js';

const list = (names) => (names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' & ' + names[names.length - 1]);
const isC = (entry) => entry.workout === 'C' || entry.workout === 'KB';
const liftId = (l) => l.id || Object.keys(LIFTS).find((k) => LIFTS[k].name === l.name);

/** Sets that were actually done: [{ n, w, timed }]. Timed sets are logged as '30s'; w is null for bodyweight. */
export function doneSets(l) {
  return (l.reps || '').trim().split(/\s+/)
    .map((r, i) => ({ n: parseInt(r, 10), w: l.ws ? l.ws[i] : l.w, timed: r.endsWith('s') }))
    .filter((x) => x.n > 0);
}

/** 'StrongLifts 5×5: Squat, Bench & Row', or 'Kettlebell Workout' for Day C. */
export function workoutTitle(entry) {
  const lifts = (entry.lifts || []).filter((l) => l.id !== 'x:cycle' && doneSets(l).length);
  if (isC(entry)) return lifts.some((l) => l.kind === 'kb') || entry.workout === 'KB' ? 'Kettlebell Workout' : 'Accessory Workout';
  const program = PROGRAMS[entry.program] ? PROGRAMS[entry.program].title : 'Lifting';
  const main = lifts.filter((l) => LIFTS[liftId(l)]).map((l) => LIFTS[liftId(l)].short);
  return program + ': ' + (main.length ? list(main) : dayName(entry));
}

const dayName = (entry) => DAY_TITLES[entry.workout] || 'Day ' + entry.workout;

/** The day and length, one line per exercise, then the total lifted. */
export function workoutNotes(entry) {
  const lines = [], totals = {};
  for (const l of entry.lifts || []) {
    const sets = doneSets(l);
    if (l.id === 'x:cycle' || !sets.length) continue;
    const s = sets[0].timed ? 's' : '', same = sets.every((x) => x.n === sets[0].n);
    const reps = same ? sets.length + '×' + sets[0].n + s : sets.map((x) => x.n + s).join(' ');
    const ws = sets.map((x) => x.w).filter((w) => typeof w === 'number');
    const load = ws.length ? (new Set(ws).size > 1 ? ' up to ' : ' @ ') + fmt(Math.max(...ws)) + ' ' + (l.unit || 'lb') : '';
    lines.push(l.name + ': ' + reps + load);
    for (const x of sets) if (!x.timed && typeof x.w === 'number') totals[l.unit || 'lb'] = (totals[l.unit || 'lb'] || 0) + x.n * x.w;
  }
  const total = Object.keys(totals).map((u) => Math.round(totals[u]).toLocaleString('en-US') + ' ' + u).join(' + ');
  const head = [isC(entry) ? '' : dayName(entry), entry.mins ? entry.mins + ' min' : ''].filter(Boolean).join(' · ');
  return [head, ...lines, total && 'Total lifted: ' + total].filter(Boolean).join('\n');
}
