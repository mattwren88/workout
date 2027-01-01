import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Tracker, persisted, DAYC_LIB, LIFTS } from '../src/js/model.js';
import { workoutTitle, workoutNotes } from '../src/js/summary.js';
import { Strava, EXERCISES, REDIRECT, strengthFile } from '../src/js/strava.js';

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), m }; };

// A small stand-in for Strava. `over(req)` can answer first, or throw to be offline.
function setup() {
  let t0 = Date.UTC(2026, 9, 1, 12), tokens = 0;
  const storage = mem(), reqs = [], opened = [], polls = {};
  const t = new Tracker({ storage, now: () => t0 });
  const env = { t, storage, reqs, opened, over: null, advance: (ms) => { t0 += ms; } };
  const http = async (req) => {
    reqs.push(req);
    const o = env.over && env.over(req);
    if (o) return o;
    if (req.url.endsWith('/oauth/token')) {
      tokens++;
      return { status: 200, data: { access_token: 'a' + tokens, refresh_token: 'r' + tokens, expires_at: t0 / 1000 + 21600, athlete: { firstname: 'Sam' } } };
    }
    if (req.method === 'POST' && req.url.endsWith('/uploads')) return { status: 201, data: { id: 77, id_str: '77', error: null, activity_id: null } };
    if (req.url.endsWith('/uploads/77')) { polls.n = (polls.n || 0) + 1; return { status: 200, data: { error: null, activity_id: polls.n > 1 ? 900 : null } }; }
    if (req.url.endsWith('/activities')) return { status: 201, data: { id: 901 } };
    return { status: 200, data: '' };
  };
  env.make = () => new Strava({ tracker: t, storage, http, open: (u) => opened.push(u), wait: async () => {} });
  env.strava = t.strava = env.make();
  env.connect = async (extra = '') => {
    env.strava.connect(' 123 ', 'shh');
    const state = new URL(opened.at(-1)).searchParams.get('state');
    await env.strava.handleUrl(`${REDIRECT}?state=${state}&code=abc&scope=read,activity:write${extra}`);
  };
  env.workout = () => { t.plan().forEach((it) => it.sets.forEach((x, i) => t.tapSet(it.id, i, it.sets.length, x.reps, 180))); env.advance(3600000); t.finish(); };
  env.uploads = () => reqs.filter((r) => r.method === 'POST' && r.url.endsWith('/uploads'));
  return env;
}
const fileOf = (req) => JSON.parse(Buffer.from(req.multipart.find((p) => p.key === 'file').value, 'base64').toString());

test('every lift and accessory has a Strava exercise', () => {
  for (const id of Object.keys(LIFTS)) assert.ok(EXERCISES[id], id);
  for (const d of DAYC_LIB) assert.ok(EXERCISES['x:' + d.key], d.key);
});

test('timed sets go to Strava as seconds, not reps', () => {
  const f = strengthFile({ date: '2026-10-01T12:00:00.000Z', mins: 20, lifts: [
    { id: 'x:plank', name: 'Plank', w: null, unit: 'lb', reps: '30s 25s 0s' }, { id: 'x:my_1', name: 'Mine', w: 16, unit: 'kg', reps: '5' }] });
  assert.deepEqual(f.sets, [{ exercise_type: 'PLANK_HOLD', duration: 30 }, { exercise_type: 'PLANK_HOLD', duration: 25 },
    { exercise_type: 'TOTAL_BODY_GENERIC', repetitions: 5, weight: 16 }]);
});

test('connect: right request, one-use link, keys never in a backup', async () => {
  const e = setup();
  e.strava.connect('abc', 'x');
  assert.equal(e.opened.length, 0);
  await e.connect();
  const u = new URL(e.opened[0]);
  assert.equal(u.searchParams.get('redirect_uri'), REDIRECT);
  assert.match(u.searchParams.get('scope'), /activity:write/);
  assert.deepEqual(e.reqs[0].form, { client_id: '123', client_secret: 'shh', grant_type: 'authorization_code', code: 'abc' });
  assert.ok(e.strava.connected);
  assert.match(e.t.state.stravaMsg, /Connected as Sam/);
  await e.strava.handleUrl(`${REDIRECT}?state=${u.searchParams.get('state')}&code=abc&scope=activity:write`);
  assert.equal(e.reqs.length, 1);
  assert.ok(!/shh|refresh|a1/.test(JSON.stringify(persisted(e.t.state))));
  assert.ok(e.make().connected); // survives a restart
});

test('connect: forged link, refusal and missing permission', async () => {
  const e = setup();
  e.strava.connect('123', 'shh');
  await e.strava.handleUrl(REDIRECT + '?state=nope&code=evil&scope=activity:write');
  assert.equal(e.reqs.length, 0);
  const state = () => new URL(e.opened.at(-1)).searchParams.get('state');
  await e.strava.handleUrl(`${REDIRECT}?state=${state()}&error=access_denied`);
  assert.match(e.t.state.stravaMsg, /not granted/);
  e.strava.connect('123', 'shh');
  await e.strava.handleUrl(`${REDIRECT}?state=${state()}&code=abc&scope=read`);
  assert.match(e.t.state.stravaMsg, /upload permission/);
  assert.ok(!e.strava.connected);
});

test('posts a finished workout once, with every set in kilograms', async () => {
  const e = setup();
  e.workout(); // before connecting: stays off Strava
  e.advance(1000);
  await e.connect();
  assert.equal(e.uploads().length, 0);
  e.t.save({ next: 'A', weights: { ...e.t.state.weights, squat: 225 } });
  e.workout();
  await e.strava.sync();
  await e.strava.sync();
  assert.equal(e.uploads().length, 1);
  const part = (k) => e.uploads()[0].multipart.find((p) => p.key === k).value;
  assert.equal(part('name'), 'StrongLifts 5×5: Squat, Bench & Row');
  assert.match(part('description'), /^Day A · 60 min\nSquat: 5×5 @ 225 lb\n/);
  const f = fileOf(e.uploads()[0]);
  assert.equal(f.version, '1.0');
  assert.equal(f.sets.length, 15);
  assert.deepEqual(f.sets[0], { exercise_type: 'BARBELL_BACK_SQUAT', repetitions: 5, weight: 102.06 });
  assert.equal(f.elapsed_time, 3600);
  assert.equal(e.t.state.history[0].strava.work, '900');
  assert.equal(e.t.state.history[1].strava, undefined);
  assert.match(e.t.state.stravaMsg, /Posted 1 activity/);
});

test('ramps keep their own weights; missed sets and bodyweight are honest', () => {
  const e = setup();
  e.t.setProgram('madcow');
  e.t.save({ weights: { ...e.t.state.weights, squat: 200 }, accs: { pullup: 'A' } });
  e.t.tapSet('squat', 0, 5, 5, 180);
  e.t.tapSet('squat', 4, 5, 5, 180);
  e.t.tapSet('squat', 4, 5, 5, 180); // 4 reps
  e.t.tapSet('x:pullup', 0, 3, 8, 90);
  e.t.finish();
  assert.deepEqual(strengthFile(e.t.state.history[0]).sets, [
    { exercise_type: 'BARBELL_BACK_SQUAT', repetitions: 5, weight: 45.36 },
    { exercise_type: 'BARBELL_BACK_SQUAT', repetitions: 4, weight: 90.72 },
    { exercise_type: 'PULL_UP_GENERIC', repetitions: 8 }
  ]);
});

test('offline retries by itself; a lost answer does not post twice', async () => {
  const e = setup();
  await e.connect();
  e.workout();
  e.over = () => { throw new Error('offline'); };
  await e.strava.sync();
  assert.match(e.t.state.stravaMsg, /retry/);
  assert.equal(e.t.state.history[0].strava, undefined);
  e.over = (r) => (r.method === 'POST' && r.url.endsWith('/uploads') ? { status: 400, data: { id: 78, error: 'x.json duplicate of <a href="/activities/555">activity 555</a>' } } : null);
  await e.strava.sync();
  assert.deepEqual([e.t.state.history[0].strava.work, e.t.state.history[0].strava.done], ['555', true]);
});

test('killed while Strava is processing: checks the same upload, does not send another', async () => {
  const e = setup();
  await e.connect();
  e.workout();
  e.over = (r) => { if (r.method === 'GET') throw new Error('gone'); return null; };
  await e.strava.sync();
  assert.equal(e.t.state.history[0].strava.up, '77');
  e.over = null;
  await e.make().sync();
  assert.equal(e.uploads().length, 1);
  assert.equal(e.t.state.history[0].strava.done, true);
});

test('a rejected workout is reported, not retried until asked, and does not block the next', async () => {
  const e = setup();
  await e.connect();
  e.workout();
  e.over = (r) => (r.url.endsWith('/uploads/77') ? { status: 200, data: { error: 'bad <b>file</b>', activity_id: null } } : null);
  await e.strava.sync();
  assert.match(e.t.state.stravaMsg, /bad file/);
  e.over = null;
  await e.strava.sync();
  assert.equal(e.uploads().length, 1);
  await e.strava.retry();
  assert.equal(e.uploads().length, 2);
  assert.equal(e.strava.failed(), 0);
  assert.equal(e.t.state.history[0].strava.done, true);
});

test('refreshes an expired token and keeps the new refresh token', async () => {
  const e = setup();
  await e.connect();
  e.workout();
  e.advance(22000000);
  await e.strava.sync();
  const refresh = e.reqs.filter((r) => r.form && r.form.grant_type === 'refresh_token');
  assert.equal(refresh.length, 1);
  assert.equal(refresh[0].form.refresh_token, 'r1');
  assert.equal(e.uploads()[0].headers.Authorization, 'Bearer a2');
  assert.equal(e.make().auth.refresh, 'r2');
});

test('Day C rides are off by default, and post as a Ride when on', async () => {
  const e = setup();
  await e.connect();
  const ride = () => { e.t.setMode('c'); e.t.save({ dayC: [{ key: 'cycle' }] }); e.t.toggleCycleDone(); e.advance(60000); e.t.finish(); };
  ride();
  await e.strava.sync();
  assert.equal(e.reqs.filter((r) => r.url.endsWith('/activities')).length, 0);
  assert.equal(e.t.state.history[0].strava.done, true);
  e.strava.setRides(true);
  ride();
  await e.strava.sync();
  const [r] = e.reqs.filter((x) => x.url.endsWith('/activities'));
  assert.deepEqual([r.form.sport_type, r.form.elapsed_time], ['Ride', '2700']);
  assert.match(r.form.start_date_local, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/);
});

test('disconnect and reset forget the keys', async () => {
  const e = setup();
  await e.connect();
  e.t.reset();
  assert.equal(e.strava.connected, false);
  assert.equal(e.storage.getItem('fivebyfive.strava'), null);
  assert.ok(e.reqs.at(-1).url.endsWith('/revoke'));
});

test('titles and descriptions fit what was done', () => {
  const lift = (id, name, w, reps, more) => ({ id, name, w, unit: 'lb', reps, ...more });
  const a = { workout: 'A', program: 'sl', mins: 42, lifts: [
    lift('squat', 'Squat', 185, '5 5 5 5 5'), lift('bench', 'Bench Press', 135, '5 5 4 0 0'), lift('row', 'Barbell Row', 95, '0 0 0 0 0'),
    lift('x:pullup', 'Pull-ups', null, '8 8 8', { kind: 'bw' })] };
  assert.equal(workoutNotes(a), 'Day A · 42 min\nSquat: 5×5 @ 185 lb\nBench Press: 5 5 4 @ 135 lb\nPull-ups: 3×8\nTotal lifted: 6,515 lb');
  assert.equal(workoutTitle({ ...a, program: 'madcow', workout: 'F', lifts: [a.lifts[0]] }), 'Madcow 5×5: Squat');
  assert.equal(workoutTitle({ ...a, lifts: [a.lifts[3]] }), 'StrongLifts 5×5: Day A');
  assert.equal(workoutTitle({ ...a, program: undefined }), 'Lifting: Squat & Bench');
  assert.match(workoutNotes({ workout: 'M', lifts: [lift('squat', 'Squat', 200, '5 5 5', { ws: [100, 150, 200] })] }), /^Monday\nSquat: 3×5 up to 200 lb\n/);
  const c = { workout: 'C', mins: 20, lifts: [lift('x:cycle', 'Cycling', null, '', { kind: 'cardio' }), lift('x:kb_farmer', 'Farmer Carry', 35, '40s 40s 30s', { kind: 'kb' })] };
  assert.equal(workoutTitle(c), 'Kettlebell Workout');
  assert.equal(workoutNotes(c), '20 min\nFarmer Carry: 40s 40s 30s @ 35 lb');
  assert.equal(workoutTitle({ workout: 'C', lifts: [a.lifts[3]] }), 'Accessory Workout');
});
