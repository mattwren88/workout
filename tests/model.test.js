import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Tracker, persisted, STORAGE_KEY, healthRecords } from '../src/js/model.js';
import { dayCRows } from '../src/js/view.js';

const mem = (init) => {
  const m = new Map(init ? [[STORAGE_KEY, JSON.stringify(init)]] : []);
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m };
};
const DAY = 86400000;
const make = (opts = {}) => {
  let t0 = Date.UTC(2026, 9, 1, 12);
  const tr = new Tracker({ storage: mem(opts.saved), now: () => t0 });
  tr.advance = (ms) => { t0 += ms; };
  return tr;
};
// Log every set of a lift at `reps` (null = target reps).
const logAll = (t, id, reps) => {
  const sc = t.schemeFor(id);
  const [n, target] = sc.split('x').map(Number);
  for (let i = 0; i < n; i++) {
    t.tapSet(id, i, n, target, 180);
    for (let r = target; r > (reps ?? target); r--) t.tapSet(id, i, n, target, 180);
  }
};

test('tap cycles target → countdown → clear', () => {
  const t = make();
  const seq = [];
  for (let k = 0; k < 7; k++) { t.tapSet('squat', 0, 5, 5, 180); seq.push(t.state.sets.squat[0]); }
  assert.deepEqual(seq, [5, 4, 3, 2, 1, 0, null]);
});

test('full session adds increment, alternates day, logs history', () => {
  const t = make();
  ['squat', 'bench', 'row'].forEach((id) => logAll(t, id));
  t.finish();
  assert.equal(t.state.weights.squat, 50);
  assert.equal(t.state.weights.row, 70);
  assert.equal(t.state.next, 'B');
  assert.equal(t.state.history.length, 1);
  assert.equal(t.state.history[0].lifts[0].outcome, 'next 50');
});

test('three misses deload 10%; two deloads offer lower volume', () => {
  const t = make();
  t.save({ weights: { ...t.state.weights, squat: 200 } });
  for (let k = 0; k < 6; k++) {
    logAll(t, 'squat', 3);
    t.finish();
    t.save({ next: 'A' });
  }
  assert.equal(t.state.weights.squat, 160); // 200 → 180 → 160
  assert.equal(t.state.deloads.squat, 2);
  assert.equal(t.state.offers.squat, true);
  t.acceptOffer('squat');
  assert.equal(t.state.schemes.squat, '3x5');
});

test('ease back in after time off', () => {
  const t = make();
  logAll(t, 'squat'); t.finish();
  t.save({ weights: { ...t.state.weights, squat: 200 } });
  t.advance(30 * DAY);
  assert.deepEqual([t.returnInfo().days, t.returnInfo().pct], [30, 20]);
  t.applyReturn();
  assert.equal(t.state.weights.squat, 160);
  assert.equal(t.returnInfo(), null);
});

test('warm-ups and plates', () => {
  const t = make();
  const w = t.warmups('squat', 225);
  assert.deepEqual(w.map((r) => [r.reps, r.weightText, r.plates]), [
    ['2×5', '45', 'bar'], ['1×5', '90', '10 10 2.5'], ['1×3', '135', '45'], ['1×2', '180', '45 10 10 2.5'], ['5×5', '225', '45 45']
  ]);
  assert.equal(t.warmups('row', 135)[0].reps, '1×5'); // no empty-bar sets on row
});

test('unit switch converts and rounds', () => {
  const t = make();
  t.save({ weights: { ...t.state.weights, squat: 225 } });
  t.setUnit('kg');
  assert.equal(t.state.weights.squat, 102.5);
  assert.equal(t.state.bar, 20);
});

test('rest timer: full set uses rest target, miss uses 5:00', () => {
  const t = make();
  t.tapSet('squat', 0, 5, 5, 120);
  assert.equal(t.state.restTarget, 120);
  t.tapSet('squat', 0, 5, 5, 120);
  assert.equal(t.state.restTarget, 300);
});

test('v3 backup round-trips and persists', () => {
  const a = make();
  logAll(a, 'squat'); a.finish();
  const text = a.backupText();
  assert.equal(JSON.parse(text).v, 3);
  const b = make();
  assert.equal(b.restore(text), true);
  assert.equal(b.state.history.length, 1);
  assert.equal(b.state.weights.squat, 50);
  assert.equal(b.restore('nope'), false);
  const c = new Tracker({ storage: mem(persisted(a.state)) });
  assert.equal(c.state.weights.squat, 50);
});

test('Day C logs its own exercises and cycling without touching A/B', () => {
  const t = make();
  t.addDayC('cycle'); t.addDayC('pullup'); t.addDayC('pullup');
  t.setMode('c');
  assert.deepEqual(t.dayCExtras().map((d) => d.key), ['kb_halo', 'goblet', 'kbswing', 'kb_tgu', 'pullup']);
  t.tapSet('c:kbswing', 0, 10, 10, 90);
  t.toggleCycleDone();
  t.finish();
  const h = t.state.history[0];
  assert.equal(h.workout, 'C');
  assert.deepEqual(h.lifts.map((l) => l.name), ['Two-Hand Swing', 'Cycling']); // list order
  assert.equal(h.lifts[1].weightText, '45 min');
  assert.equal(t.state.next, 'A');
  assert.equal(t.state.cycleDone, false);
  t.setMode('bar');
  assert.equal(t.activeAccs().length, 0); // Day C exercises stay off A/B
});

test('accessory sets × reps can be changed and survive backup', () => {
  const t = make();
  t.cycleAccDay('pullup'); // A + B
  t.cycleSR('pullup', 'sets'); // 3 → 4
  t.cycleSR('pullup', 'reps'); // 8 → 10
  assert.deepEqual([t.activeAccs()[0].sets, t.activeAccs()[0].reps], [4, 10]);
  const b = make();
  b.restore(t.backupText());
  assert.deepEqual(b.state.accSR.pullup, { sets: 4, reps: 10 });
});

test('prototype kettlebell mode restores as Day C', () => {
  const t = make();
  const old = JSON.parse(t.backupText());
  old.mode = 'kb'; delete old.dayC; delete old.accSR;
  t.restore(JSON.stringify(old));
  assert.equal(t.state.mode, 'c');
  assert.deepEqual(t.state.dayC, make().state.dayC);
});

test('health records: strength session, Day C ride placed before work', () => {
  const t = make();
  t.tapSet('squat', 0, 5, 5, 180);
  t.advance(40 * 60000);
  t.finish();
  const [rec] = healthRecords(t.state.history[0]);
  assert.equal(rec.type, 'strength');
  assert.equal(rec.end - rec.start, 40 * 60000);
  assert.match(rec.notes, /Squat · 45 lb · 5 0 0 0 0/);

  const c = { date: '2026-10-08T18:00:00.000Z', workout: 'C', mins: 20, lifts: [
    { id: 'x:cycle', name: 'Cycling', weightText: '45 min', reps: '' },
    { id: 'x:kb_swing', name: 'Two-Hand Swing', weightText: '35 lb', reps: '10' }] };
  const [work, ride] = healthRecords(c);
  assert.equal(ride.type, 'cycling');
  assert.equal(ride.end, work.start);
  assert.equal(ride.end - ride.start, 45 * 60000);
  assert.equal(healthRecords({ ...c, lifts: [c.lifts[0]] })[0].end, Date.parse(c.date));
});

test('health sync writes pending sessions once and deletes on remove', async () => {
  const calls = { write: [], remove: [] };
  const t = make();
  t.health = { request: async () => true, write: async (r) => { calls.write.push(r); }, remove: async (ids) => { calls.remove.push(ids); } };
  logAll(t, 'squat'); t.finish();
  await t.syncHealth(); // off: nothing
  assert.equal(calls.write.length, 0);
  await t.enableHealth();
  assert.equal(calls.write.length, 1);
  assert.equal(t.state.history[0].synced, true);
  await t.syncHealth();
  assert.equal(calls.write.length, 1);
  t.deleteSession(0);
  assert.deepEqual(calls.remove[0], ['fivebyfive:' + '2026-10-01T12:00:00.000Z', 'fivebyfive:2026-10-01T12:00:00.000Z:ride']);
});

const setsOf = (t, id) => t.plan().find((x) => x.id === id).sets;
const hitAll = (t, id) => setsOf(t, id).forEach((x, i, a) => t.tapSet(id, i, a.length, x.reps, 180));

test('Madcow: Monday ramp, Friday triple + back-off, +2.5% after a good Friday', () => {
  const t = make();
  t.setProgram('madcow');
  t.save({ weights: { ...t.state.weights, squat: 200, ohp: 100 } });
  assert.equal(t.state.next, 'M');
  assert.deepEqual(setsOf(t, 'squat').map((x) => x.w), [100, 125, 150, 175, 200]);
  hitAll(t, 'squat'); t.finish();
  assert.equal(t.state.weights.squat, 200); // Monday doesn't progress
  assert.equal(t.state.next, 'W');
  assert.deepEqual(setsOf(t, 'squat').map((x) => x.w), [100, 125, 150, 150]);
  hitAll(t, 'ohp'); t.finish();
  assert.equal(t.state.weights.ohp, 102.5);
  const fri = setsOf(t, 'squat');
  assert.deepEqual(fri.map((x) => [x.reps, x.w]), [[5, 100], [5, 125], [5, 150], [5, 175], [3, 205], [8, 150]]);
  hitAll(t, 'squat'); t.finish();
  assert.equal(t.state.weights.squat, 205);
  assert.equal(t.state.next, 'M');
  assert.equal(t.state.history[0].lifts[0].w, 205); // logs the top set
});

test('Madcow: missed triple repeats', () => {
  const t = make();
  t.setProgram('madcow');
  t.save({ next: 'F', weights: { ...t.state.weights, squat: 200 } });
  const fri = setsOf(t, 'squat');
  fri.forEach((x, i) => { t.tapSet('squat', i, fri.length, x.reps, 180); if (i === 4) t.tapSet('squat', i, fri.length, x.reps, 180); });
  t.finish();
  assert.equal(t.state.weights.squat, 200);
  assert.equal(t.state.fails.squat, 1);
});

test('Texas Method: 90% volume, 80% recovery, Friday PR, bench/press swap', () => {
  const t = make();
  t.setProgram('texas');
  t.save({ weights: { ...t.state.weights, squat: 300, bench: 200, ohp: 135, dead: 365 } });
  assert.deepEqual(t.plan().map((x) => [x.id, x.sets.length, x.sets[0].w]), [['squat', 5, 270], ['bench', 5, 180], ['dead', 1, 365]]);
  hitAll(t, 'dead'); t.finish();
  assert.equal(t.state.weights.dead, 375);
  assert.deepEqual(t.plan().map((x) => [x.id, x.sets.length, x.sets[0].w]), [['squat', 2, 215], ['ohp', 3, 120]]);
  t.tapSet('squat', 0, 2, 5, 180); t.finish();
  assert.equal(t.state.next, 'I');
  hitAll(t, 'squat'); hitAll(t, 'bench'); t.finish();
  assert.equal(t.state.weights.squat, 305);
  assert.equal(t.state.weights.bench, 205);
  assert.equal(t.state.texasPress, 'ohp');
  assert.equal(t.plan()[1].id, 'ohp');
});

test('switching programs keeps weights and picks a valid day', () => {
  const t = make();
  t.save({ next: 'B', weights: { ...t.state.weights, squat: 225 } });
  t.setProgram('texas');
  assert.equal(t.state.next, 'V');
  assert.equal(t.state.weights.squat, 225);
  t.setProgram('sl');
  assert.equal(t.state.next, 'A');
});

test('program guide recommendations', async () => {
  const { recommend } = await import('../src/js/programs.js');
  assert.equal(recommend({}, 0).id, 'sl');
  assert.equal(recommend({}, 2).id, 'madcow'); // log shows stalls
  assert.equal(recommend({ exp: 'stalled', style: 'heavy' }, 0).id, 'texas');
  assert.equal(recommend({ exp: 'new' }, 3).id, 'sl'); // answer beats log
  assert.equal(recommend({ exp: 'stalled', rec: 'low' }, 0).id, 'lite');
  assert.equal(recommend({ exp: 'back' }, 0).id, 'sl');
});

test('plate loadout respects the inventory', async () => {
  const { loadout } = await import('../src/js/model.js');
  assert.deepEqual(loadout(225, 45, { 45: 8, 25: 2, 10: 2, 5: 2, 2.5: 2 }).plates, [45, 45]);
  // No 35s: 115 per side... 155 total → 55/side = 45 + 10
  assert.deepEqual(loadout(155, 45, { 45: 8, 10: 2 }).plates, [45, 10]);
  // Greedy would fail here (45+? for 50/side); exact answer uses 25+25
  assert.deepEqual(loadout(145, 45, { 45: 1, 25: 2 }).plates, [25, 25]);
  // Not loadable: heaviest under target
  const r = loadout(137.5, 45, { 45: 4, 10: 2, 5: 2 });
  assert.equal(r.exact, false);
  assert.equal(r.total, 135);
  // Runs out of plates
  assert.equal(loadout(405, 45, { 45: 2 }).total, 225);
  const t = make();
  t.setPairs(2.5, -2);
  assert.equal(t.plates(140), '45 · closest 135'); // no 2.5s left
});

test('set progress counts logged and untapped sets', () => {
  const t = make();
  assert.deepEqual(t.setProgress(), { done: 0, total: 15, untapped: 0 });
  t.tapSet('squat', 0, 5, 5, 180);
  t.tapSet('squat', 1, 5, 5, 180);
  assert.deepEqual(t.setProgress(), { done: 2, total: 15, untapped: 3 }); // bench/row not started
  t.setMode('c');
  t.addDayC('cycle');
  assert.equal(t.setProgress().total, 2 + 3 + 10 + 5 + 1);
});

test('warm-up sets are optional taps and land in history', () => {
  const t = make();
  t.save({ weights: { ...t.state.weights, squat: 225 } });
  const warm = t.warmSets('squat', 225);
  assert.deepEqual(warm.map((x) => [x.reps, x.w]), [[5, 45], [5, 45], [5, 90], [3, 135], [2, 180]]);
  t.tapWarm('squat', 0, warm.length);
  t.tapWarm('squat', 1, warm.length);
  t.tapWarm('squat', 1, warm.length); // second tap clears
  assert.deepEqual(t.setProgress().done, 0); // warm-ups don't count as work sets
  logAll(t, 'squat');
  t.finish();
  assert.equal(t.state.history[0].lifts[0].warm, '1/5');
});

test('font choice persists and falls back to the theme default', () => {
  const t = make();
  t.save({ font: 'hand' });
  const b = make();
  b.restore(t.backupText());
  assert.equal(b.state.font, 'hand');
  const old = JSON.parse(t.backupText()); old.font = 'comic';
  b.restore(JSON.stringify(old));
  assert.equal(b.state.font, 'auto');
});

test('typed weights clamp to the bar and first-run nudge clears', () => {
  const t = make();
  assert.equal(t.isFirstRun(), true);
  t.setWeight('squat', 227.3);
  assert.equal(t.state.weights.squat, 227.25);
  assert.equal(t.isFirstRun(), false);
  t.setWeight('bench', 10);
  assert.equal(t.state.weights.bench, 45);
  const u = make();
  u.save({ onboarded: true });
  assert.equal(u.isFirstRun(), false);
});

const titles = (t) => t.workoutSteps().map((x) => x.title);
const doneFrom = (t, x) => ({ session: t.state.sessionStart, key: x.key, i: x.i, reps: x.reps, rest: x.rest, at: t.now() });

test('notification steps: warm-ups, work sets, accessories, in order', () => {
  const t = make();
  t.save({ weights: { ...t.state.weights, squat: 225, bench: 135 }, accs: { pullup: 'A', goblet: 'B' } });
  assert.equal(t.workoutSteps(), null); // no session yet
  t.tapWarm('squat', 0, 5);
  const steps = t.workoutSteps();
  assert.equal(steps[0].title, 'Squat · Warm-up 2 of 5');
  assert.equal(steps[0].text, '5 reps @ 45 lb');
  assert.equal(steps[0].rest, 0);
  const work = steps.find((x) => x.key === 'squat');
  assert.deepEqual([work.title, work.text, work.rest], ['Squat · Set 1 of 5', '5 reps @ 225 lb', 180]);
  assert.ok(steps.findIndex((x) => x.key === 'w:bench') > steps.findIndex((x) => x.key === 'squat'));
  assert.deepEqual([steps.at(-1).title, steps.at(-1).text, steps.at(-1).rest], ['Pull-ups · Set 3 of 3', '8 reps · bodyweight', 90]);
  assert.ok(!steps.some((x) => x.key === 'x:goblet'));
});

test('notification steps: skipped warm-ups drop out and the lift under way comes first', () => {
  const t = make();
  t.save({ weights: { ...t.state.weights, squat: 225, bench: 135 } });
  t.tapSet('bench', 0, 5, 5, 180);
  assert.equal(titles(t)[0], 'Bench Press · Set 2 of 5');
  assert.ok(!t.workoutSteps().some((x) => x.key === 'w:bench'));
  t.state.restLift = null; // as after a restart
  assert.equal(titles(t)[0], 'Bench Press · Set 2 of 5');
  for (let i = 0; i < 6; i++) t.tapSet('bench', 0, 5, 5, 180); // undo the only set
  assert.equal(t.state.sets.bench[0], null);
  assert.equal(t.workoutSteps(), null);
});

test('notification steps: ramp programs and Day C', () => {
  const t = make();
  t.setProgram('madcow');
  t.save({ weights: { ...t.state.weights, squat: 200 } });
  t.tapSet('squat', 0, 5, 5, 180);
  assert.equal(t.workoutSteps()[0].text, '5 reps @ 125 lb');
  assert.ok(!t.workoutSteps().some((x) => x.key.startsWith('w:')));
  const c = make();
  c.setMode('c');
  c.tapSet('c:kb_halo', 0, 2, 5, 90);
  assert.equal(c.workoutSteps()[0].title, 'Halos · Set 2 of 2');
});

test('sets done from the notification match tapping them, and replaying is harmless', () => {
  const t = make(), u = make();
  for (const x of [t, u]) x.tapSet('squat', 0, 5, 5, 180);
  t.advance(200000); u.advance(200000);
  const e = doneFrom(t, t.workoutSteps()[0]);
  t.applyDone([e]);
  u.tapSet('squat', 1, 5, 5, 180);
  assert.deepEqual(t.state.sets.squat.filter((v) => v != null), [5, 5]);
  for (const k of ['restFrom', 'restTarget', 'restLift']) assert.equal(t.state[k], u.state[k]);
  t.applyDone([e]);
  assert.equal(t.state.sets.squat[1], 5);
  t.applyDone([{ ...e, i: 2, session: 1 }]); // another session's leftover
  assert.equal(t.state.sets.squat[2], null);
});

test('a running rest survives a restart; a finished one does not come back', () => {
  const t = make();
  t.tapSet('squat', 0, 5, 5, 180);
  const rest = { session: t.state.sessionStart, restFrom: t.now(), restTarget: 180, restKey: 'squat' };
  const again = make({ saved: persisted(t.state) });
  again.advance(60000);
  again.resumeRest(rest);
  assert.equal(again.state.restFrom, rest.restFrom);
  const late = make({ saved: persisted(t.state) });
  late.advance(200000);
  late.resumeRest(rest);
  assert.equal(late.state.restFrom, null);
});

// Kilograms, lightest plates 2.5 kg.
const kgGym = () => {
  const t = make();
  t.setUnit('kg');
  t.setPairs(1.25, -2);
  return t;
};
const squatDay = (t, reps) => { t.save({ next: 'A' }); logAll(t, 'squat', reps); t.finish(); return t.state.history[0].lifts[0].outcome; };

test('progression: +5 kg after every 2 good workouts; a miss does not count', () => {
  const t = kgGym();
  t.setWeight('squat', 60);
  t.cycleEvery('squat');
  assert.equal(t.incFor('squat'), 5); // stored 2.5 isn't loadable
  assert.equal(squatDay(t), 'repeat · good 1/2');
  assert.equal(squatDay(t, 3), 'repeat · miss 1/3');
  const b = make({ saved: persisted(t.state) }); // banked workout survives a restart
  assert.equal(squatDay(b), 'next 65');
  assert.equal(b.state.streak.squat, 0);
  assert.equal(squatDay(b), 'repeat · good 1/2');
  b.setWeight('squat', 80); // new weight starts the count again
  assert.equal(squatDay(b), 'repeat · good 1/2');
});

test('progression: hold keeps the weight, and old backups go up every workout', () => {
  const t = kgGym();
  assert.equal(t.state.incs.squat, 2.5);
  const seen = [];
  for (let i = 0; i < 3; i++) { t.cycleInc('squat'); seen.push(t.incFor('squat')); }
  assert.deepEqual(seen, [10, 0, 5]);
  t.cycleInc('squat'); t.cycleInc('squat');
  t.setWeight('squat', 60);
  assert.equal(squatDay(t), 'hold 60');
  const old = persisted(make().state);
  delete old.every; delete old.streak;
  assert.equal(squatDay(make({ saved: old })), 'next 50');
});

test('owned plates drive jumps, rounding and deloads', () => {
  const t = kgGym();
  t.setWeight('squat', 62.5); // left over from when 1.25s were around
  assert.equal(squatDay(t), 'next 65');
  t.setWeight('squat', 62.5); t.adjust('squat', -1);
  assert.equal(t.state.weights.squat, 60);
  t.adjust('squat', 1);
  assert.equal(t.state.weights.squat, 65);
  assert.ok(t.warmSets('squat', 65).every((x) => t.loadout(x.w).exact));
  t.setWeight('squat', 25);
  squatDay(t, 3); squatDay(t, 3);
  assert.equal(squatDay(t, 3), 'deload to 20');
  t.setProgram('madcow');
  t.save({ weights: { ...t.state.weights, squat: 100 }, next: 'F' });
  assert.ok(setsOf(t, 'squat').every((x) => t.loadout(x.w).exact));
});

// ---------- Day C list ----------
const itemOf = (t, key) => t.state.dayC.find((x) => x.key === key);

test('Day C: the old routine, switches, weights and logged sets carry over', () => {
  const old = JSON.parse(make().backupText());
  Object.assign(old, {
    dayC: { kb: true, cycle: true }, custom: undefined, mode: 'c', sessionStart: 5,
    accs: { pullup: 'C', dip: 'both' }, accW: { kb_swing: 53, kb_goblet: 44, kbswing: 30 },
    accSR: { kb_swing: { sets: 8, reps: 12 }, pullup: { sets: 4, reps: 5 }, dip: { sets: 2, reps: 6 } },
    sets: { 'x:kb_swing': [12, 11], 'x:dip': [6] },
    history: [{ date: '2026-09-30T12:00:00.000Z', workout: 'C', lifts: [{ id: 'x:kb_goblet', name: 'Goblet Squat', w: 44, weightText: '44 lb', reps: '5 5 5' }] }]
  });
  const t = make({ saved: old });
  assert.deepEqual(t.state.dayC.map((x) => x.key), ['cycle', 'kb_halo', 'goblet', 'kbswing', 'kb_tgu', 'pullup']);
  assert.deepEqual(itemOf(t, 'kbswing'), { key: 'kbswing', sets: 8, reps: 12, rest: 90, w: 53 });
  assert.equal(itemOf(t, 'goblet').w, 44);
  assert.deepEqual(itemOf(t, 'pullup'), { key: 'pullup', sets: 4, reps: 5, rest: 90 });
  assert.deepEqual(t.state.sets, { 'c:kbswing': [12, 11], 'x:dip': [6] });
  assert.deepEqual(t.state.accs, { dip: 'both' });
  assert.deepEqual(t.state.accSR, { dip: { sets: 2, reps: 6 } });
  assert.equal(t.state.accW.kbswing, 30); // the Day A/B swing keeps its own weight
  assert.equal(t.lastExtra(t.dayCExtras()[1]).w, 44); // history from the old key
  const again = make({ saved: persisted(t.state) });
  assert.deepEqual(persisted(again.state), persisted(t.state)); // migrates once

  old.dayC = { kb: false, cycle: false }; old.accs = {};
  assert.deepEqual(make({ saved: old }).state.dayC, []); // routine off stays off
});

test('Day C: add, remove, reorder and edit survive a restart', () => {
  const t = make();
  t.addDayC('kb_clean'); t.removeDayC('kb_tgu'); t.moveDayC('kb_clean', -1); t.moveDayC('kb_halo', -1);
  assert.deepEqual(t.state.dayC.map((x) => x.key), ['kb_halo', 'goblet', 'kb_clean', 'kbswing']);
  t.stepDayC('kbswing', 'sets', -1); t.stepDayC('kbswing', 'sets', -1);
  t.stepDayC('kbswing', 'rest', -1);
  t.setDayC('kbswing', 'w', 53); t.setDayC('kbswing', 'reps', 15);
  assert.deepEqual(itemOf(t, 'kbswing'), { key: 'kbswing', sets: 8, reps: 15, rest: 75, w: 53 });
  t.stepDayC('kbswing', 'w', 1);
  assert.equal(itemOf(t, 'kbswing').w, 55);
  t.setDayC('kbswing', 'sets', 0); t.setDayC('kbswing', 'reps', 999); t.setDayC('kbswing', 'w', NaN);
  assert.deepEqual(itemOf(t, 'kbswing'), { key: 'kbswing', sets: 1, reps: 100, rest: 75, w: 55 });
  const b = make(); b.restore(t.backupText());
  assert.deepEqual(b.state.dayC, t.state.dayC);
  for (const x of t.state.dayC.slice()) t.removeDayC(x.key);
  assert.deepEqual(make({ saved: persisted(t.state) }).state.dayC, []); // empty stays empty
});

test('Day C: the same exercise on Day A keeps separate sets and last time', () => {
  const t = make();
  t.cycleAccDay('goblet'); // A + B
  t.tapSet('x:goblet', 0, 3, 8, 90);
  t.setMode('c');
  assert.equal(t.setProgress().done, 0);
  t.tapSet('c:goblet', 0, 3, 5, 90); t.finish();
  assert.deepEqual(t.state.sets['x:goblet'], [8, null, null]);
  t.setMode('bar'); t.finish();
  assert.equal(t.lastExtra(t.activeAccs()[0]).reps, '8 0 0');
  assert.equal(t.lastExtra(t.dayCExtras()[1]).reps, '5 0 0');
});

test('Day C: custom timed exercise, from adding to history and deleting', () => {
  const t = make();
  assert.equal(t.addCustom({ name: '  ' }), null);
  const key = t.addCustom({ name: ' Bottoms-up hold ', kind: 'kb', timed: true, perSide: true });
  const twin = t.addCustom({ name: 'Other', kind: 'bw' }); // same clock tick
  assert.notEqual(key, twin);
  t.renameCustom(key, 'Bottoms-up'); t.renameCustom(key, '');
  const b = make({ saved: persisted(t.state) });
  b.setMode('c');
  const d = b.dayCExtras().find((x) => x.key === key);
  assert.deepEqual([d.name, d.sets, d.reps, d.timed, d.note, d.w], ['Bottoms-up', 3, 30, true, 'per side', 35]);
  const tap = (i) => b.tapSet(d.log, i, 3, 30, d.rest, { missRest: d.rest, down: 5 });
  tap(0); tap(1); tap(1);
  assert.equal(b.state.restTarget, 90); // not the 5:00 missed-lift rest
  assert.match(b.workoutSteps()[0].text, /^30 seconds @ 35 lb · per side$/);
  b.finish();
  assert.equal(b.state.history[0].lifts[0].reps, '30s 25s 0s');
  b.deleteCustom(key);
  assert.ok(!b.onDayC(key) && !b.exercise(key));
  assert.equal(b.state.history[0].lifts[0].name, 'Bottoms-up');
});

test('Day C: rest off leaves the timer alone; units convert; bad data is dropped', () => {
  const t = make();
  t.tapSet('c:kb_halo', 0, 2, 5, 0);
  assert.equal(t.state.restFrom, null);
  assert.equal(t.state.restLift, 'c:kb_halo');
  t.addDayC('pullup'); t.setUnit('kg');
  assert.deepEqual(t.state.dayC.map((x) => x.w), [8, 16, 16, 12, undefined]);
  const bad = JSON.parse(t.backupText());
  bad.custom = [null, { key: '"><b>', name: 'x', kind: 'kb' }, { key: 'my_1', name: 'Ok', kind: 'nope' }];
  bad.dayC = [null, { key: 'gone' }, { key: 'goblet', sets: 'x', reps: 1e9, w: -4 }, { key: 'goblet' }];
  const b = make({ saved: bad });
  assert.deepEqual(b.state.custom, []);
  assert.deepEqual(b.state.dayC, [{ key: 'goblet', sets: 3, reps: 100, rest: 90, w: 16 }]);
});

// ---------- kettlebells, Day C progression and charts ----------
const cDay = (t, key, miss) => {
  t.setMode('c');
  const d = t.dayCExtras().find((x) => x.key === key);
  for (let i = 0; i < d.sets; i++) t.tapSet(d.log, i, d.sets, d.reps, 0);
  if (miss) t.tapSet(d.log, 0, d.sets, d.reps, 0);
  t.advance(DAY);
  t.finish();
  return t.state.history[0].lifts[0].outcome;
};

test('kettlebells: weights step between the ones owned, else by the usual jump', () => {
  const t = make();
  t.stepDayC('goblet', 'w', 1);
  assert.equal(itemOf(t, 'goblet').w, 40); // none listed
  for (const w of [53, 26, 44, 99]) t.toggleBell(w); // 99 isn't a size
  assert.deepEqual(t.bells(), [26, 44, 53]);
  const seen = [];
  for (const dir of [1, 1, 1, -1, -1, -1]) { t.stepDayC('goblet', 'w', dir); seen.push(itemOf(t, 'goblet').w); }
  assert.deepEqual(seen, [44, 53, 53, 44, 26, 26]);
  t.addDayC('kb_snatch');
  assert.equal(itemOf(t, 'kb_snatch').w, 26); // starts at a bell you have
  t.cycleAccDay('kbrow');
  assert.equal(t.activeAccs()[0].w, 26); // accessories too: 35 is a tie, and the lighter bell wins
});

test('kettlebells: survive a restart, and switching units lands on owned bells', () => {
  const t = make();
  t.setUnit('kg'); t.toggleBell(12); t.toggleBell(20); t.setUnit('lb');
  t.setUnit('kg');
  assert.ok(t.state.dayC.every((x) => [12, 20].includes(x.w)));
  const saved = persisted(t.state);
  assert.deepEqual(make({ saved }).bells(), [12, 20]);
  saved.bells = { kg: ['12', 7, 20], lb: 'x' };
  assert.deepEqual(make({ saved }).state.bells, { lb: [], kg: [20] });
  delete saved.bells;
  assert.deepEqual(make({ saved }).state.bells, { lb: [], kg: [] });
});

test('Day C progression: reps climb, then the next bell, then hold at the heaviest', () => {
  const t = make();
  for (const w of [35, 44]) t.toggleBell(w);
  assert.equal(cDay(t, 'goblet'), ''); // off by default
  assert.equal(itemOf(t, 'goblet').reps, 5);
  t.toggleProg('goblet');
  t.setDayC('goblet', 'top', 6);
  assert.equal(cDay(t, 'goblet', true), 'repeat');
  assert.equal(cDay(t, 'goblet'), 'next ×6');
  assert.equal(cDay(t, 'goblet', true), 'repeat');
  assert.equal(cDay(t, 'goblet'), 'next 44 ×5');
  assert.deepEqual(itemOf(t, 'goblet'), { key: 'goblet', sets: 3, reps: 5, rest: 90, w: 44, low: 5, top: 6 });
  const b = make({ saved: persisted(t.state) });
  cDay(b, 'goblet');
  assert.equal(cDay(b, 'goblet'), 'heaviest bell');
  assert.deepEqual([itemOf(b, 'goblet').w, itemOf(b, 'goblet').reps], [44, 6]);
  assert.equal(itemOf(b, 'kbswing').reps, 10); // others untouched
  b.toggleProg('goblet');
  assert.ok(!('top' in itemOf(b, 'goblet')));
});

test('Day C progression: untapped sets do not count; timed and bodyweight; range stays in order', () => {
  const t = make();
  t.addDayC('plank'); t.toggleProg('plank'); t.toggleProg('kb_tgu');
  assert.deepEqual([itemOf(t, 'plank').low, itemOf(t, 'plank').top], [30, 50]);
  t.setMode('c'); t.tapSet('c:plank', 0, 3, 30, 0); t.finish();
  assert.equal(t.state.history[0].lifts[0].outcome, 'repeat');
  assert.equal(cDay(t, 'plank'), 'next ×35s');
  assert.equal(cDay(t, 'kb_tgu'), 'next ×4'); // both sides
  t.setDayC('plank', 'top', 35);
  assert.equal(cDay(t, 'plank'), 'top of range');
  t.setDayC('plank', 'top', 20);
  assert.deepEqual([itemOf(t, 'plank').low, itemOf(t, 'plank').reps, itemOf(t, 'plank').top], [20, 20, 20]);
  t.setDayC('plank', 'reps', 60);
  assert.deepEqual([itemOf(t, 'plank').low, itemOf(t, 'plank').top], [20, 60]);
  t.setDayC('plank', 'low', 90);
  assert.deepEqual([itemOf(t, 'plank').reps, itemOf(t, 'plank').top], [90, 90]);
});

test('Day C charts: work per session, old keys included, Day A sessions and other units left out', () => {
  const t = make();
  const day = (n, workout, l) => ({ date: new Date(Date.UTC(2026, 8, n)).toISOString(), workout, lifts: [l] });
  const swing = (id, w, unit, reps) => ({ id, name: 'Swing', kind: 'kb', w, unit, weightText: w + ' ' + unit, reps });
  t.save({ history: [
    day(5, 'C', swing('x:kbswing', 44, 'lb', '10 10 5')), day(4, 'A', swing('x:kbswing', 99, 'lb', '10')),
    day(3, 'C', swing('x:kbswing', 16, 'kg', '10')), day(2, 'C', swing('x:kb_swing', 35, 'lb', '10 10 0')),
    day(1, 'C', { id: 'x:goblet', name: 'Goblet Squat', w: 35, unit: 'lb', weightText: '35 lb', reps: '5' })
  ] });
  const rows = dayCRows(t);
  assert.deepEqual(rows.map((r) => r.name), ['Two-Hand Swing']); // one goblet session isn't a trend
  assert.match(rows[0].aria, /2 sessions.*from 700 to 1,100 lb, last at 44 lb/);
  assert.equal(rows[0].delta, '35 → 44 lb');
});

test('day ticks clear when the rotation comes round; Day C clears at the next lift', () => {
  const t = make(), ticks = () => [...t.doneThisRound()].sort().join('');
  const lift = () => { const it = t.plan()[0]; t.tapSet(it.id, 0, it.sets.length, it.sets[0].reps, 0); t.advance(DAY); t.finish(); };
  assert.equal(ticks(), '');
  lift(); assert.deepEqual([t.state.next, ticks()], ['B', 'A']);
  cDay(t, 'goblet');
  assert.deepEqual([t.state.mode, t.state.next, ticks()], ['bar', 'B', 'AC']); // back on what's next
  lift(); assert.deepEqual([t.state.next, ticks()], ['A', '']);
  cDay(t, 'goblet'); assert.equal(ticks(), 'C');
  lift(); assert.equal(ticks(), 'A');
  t.pickDay('A'); assert.equal(ticks(), ''); // doing A again
  t.setProgram('madcow'); assert.equal(ticks(), '');
  lift(); lift(); assert.deepEqual([t.state.next, ticks()], ['F', 'MW']);
  lift(); assert.deepEqual([t.state.next, ticks()], ['M', '']);
});
