// Posts finished sessions to Strava. No DOM and no Capacitor here: `http` and
// `open` are passed in, so it runs under node:test.
// Docs: https://developers.strava.com/docs/uploads/ (JSON strength format) and /docs/authentication/
import { DAY_TITLES } from './programs.js';
import { LIFTS } from './model.js';

// Strava is moving this to https://api-v3.strava.com (available from January 4, 2027).
const API = 'https://www.strava.com/api/v3';
const OAUTH = 'https://www.strava.com/oauth';
export const REDIRECT = 'fivebyfive://localhost'; // Strava allows localhost for any app; see AndroidManifest.xml
const STORE = 'fivebyfive.strava'; // apart from the log, so keys never end up in a backup file
const POLLS = 8;

// Our lifts → Strava's exercise_type values.
export const EXERCISES = {
  squat: 'BARBELL_BACK_SQUAT', bench: 'BARBELL_BENCH_PRESS', row: 'BENT_OVER_BARBELL_ROW',
  ohp: 'OVERHEAD_BARBELL_PRESS', dead: 'BARBELL_DEADLIFT',
  'x:pullup': 'PULL_UP_GENERIC', 'x:chinup': 'PULL_UP_GENERIC', 'x:dip': 'BODY_WEIGHT_DIP', 'x:pushup': 'PUSH_UP_GENERIC',
  'x:facepull': 'FACE_PULL', 'x:curl': 'BARBELL_BICEPS_CURL', 'x:tricep': 'TRICEPS_EXTENSION_GENERIC',
  'x:kbswing': 'KETTLEBELL_SWING', 'x:goblet': 'GOBLET_SQUAT', 'x:kbrow': 'KETTLEBELL_ROW', 'x:kbpress': 'SHOULDER_PRESS_GENERIC',
  'x:kb_halo': 'KETTLEBELL_HALO', 'x:kb_goblet': 'GOBLET_SQUAT', 'x:kb_swing': 'KETTLEBELL_SWING', 'x:kb_tgu': 'TURKISH_GET_UP',
  'x:kb_swing1': 'SINGLE_ARM_KETTLEBELL_SWING', 'x:kb_dead': 'KETTLEBELL_DEADLIFT', 'x:kb_rdl': 'SINGLE_LEG_ROMANIAN_DEADLIFTS',
  'x:kb_clean': 'KETTLEBELL_CLEAN', 'x:kb_cp': 'SINGLE_ARM_CLEAN_AND_PRESS', 'x:kb_snatch': 'SINGLE_ARM_KETTLEBELL_SNATCH',
  'x:kb_thruster': 'TOTAL_BODY_GENERIC', 'x:kb_lunge': 'KETTLEBELL_LUNGE', 'x:kb_windmill': 'KETTLEBELL_WINDMILL',
  'x:kb_suitcase': 'SUITCASE_CARRY', 'x:kb_farmer': 'FARMERS_CARRY', 'x:kb_overhead': 'OVERHEAD_CARRY',
  'x:plank': 'PLANK_HOLD', 'x:sideplank': 'SIDE_PLANK_HOLD', 'x:hang': 'DEAD_HANG', 'x:bridge': 'GLUTE_BRIDGE'
};

const toKg = (w, unit) => Math.round((unit === 'kg' ? w : w / 2.20462262) * 100) / 100;
const times = (entry) => {
  const end = Date.parse(entry.date);
  return { start: typeof entry.start === 'number' ? entry.start : end - Math.max(1, entry.mins || 1) * 60000, end };
};
const isoLocal = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 19);

/** One history entry in Strava's JSON strength format, or null when no reps were done. */
export function strengthFile(entry) {
  const { start, end } = times(entry);
  const sets = [];
  for (const l of entry.lifts || []) {
    if (l.id === 'x:cycle') continue;
    const id = l.id || Object.keys(LIFTS).find((k) => LIFTS[k].name === l.name);
    const reps = (l.reps || '').trim().split(/\s+/);
    reps.forEach((r, i) => {
      const n = parseInt(r, 10), timed = r.endsWith('s'); // timed sets are logged as '30s'
      if (!(n > 0)) return; // missed entirely: nothing was lifted
      const set = { exercise_type: EXERCISES[id] || 'TOTAL_BODY_GENERIC', [timed ? 'duration' : 'repetitions']: n };
      const w = l.ws ? l.ws[i] : l.w;
      if (typeof w === 'number') set.weight = toKg(w, l.unit);
      sets.push(set);
    });
  }
  if (!sets.length) return null;
  return {
    version: '1.0', start_time: new Date(start).toISOString(), utc_offset: -new Date(start).getTimezoneOffset() * 60,
    elapsed_time: Math.max(60, Math.round((end - start) / 1000)), creator: { name: '5×5' }, sets
  };
}

/** Day C cycling as a manual activity, placed just before any strength work. */
export function rideFields(entry) {
  const ride = (entry.lifts || []).find((l) => l.id === 'x:cycle');
  if (!ride) return null;
  const secs = (parseInt(ride.weightText, 10) || 30) * 60;
  const { start, end } = times(entry);
  const rideEnd = entry.lifts.length > 1 ? start : end;
  return { name: 'Cycling', sport_type: 'Ride', start_date_local: isoLocal(rideEnd - secs * 1000), elapsed_time: String(secs) };
}

const base64 = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));
const plain = (html) => String(html || '').replace(/<[^>]*>/g, '').trim();

// kind: 'later' (try again by itself), 'auth' (reconnect) or 'rejected' (Strava won't take this one).
class StravaError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}

export class Strava {
  /** http({ method, url, headers, form | multipart }) → { status, data }; rejects when offline. */
  constructor({ tracker, storage, http, open, wait = (ms) => new Promise((r) => { setTimeout(r, ms); }) }) {
    Object.assign(this, { tracker, storage, http, open, wait, busy: false });
    try { this.auth = JSON.parse(storage.getItem(STORE)) || {}; } catch { this.auth = {}; }
  }

  get connected() { return !!this.auth.refresh; }
  get rides() { return this.auth.rides === true; }

  keep(patch) {
    this.auth = { ...this.auth, ...patch };
    this.storage.setItem(STORE, JSON.stringify(this.auth));
  }

  say(ok, msg) { this.tracker.setState({ stravaOk: ok, stravaMsg: msg }); }

  // ---------- connecting ----------
  connect(id, secret) {
    id = String(id || '').trim(); secret = String(secret || '').trim();
    if (!/^\d+$/.test(id) || !secret) { this.say(false, 'Enter the Client ID (a number) and Client Secret from your Strava API app.'); return; }
    const state = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
    this.keep({ id, secret, state });
    this.say(true, 'Waiting for Strava. Leave the upload permission ticked.');
    this.open('https://www.strava.com/oauth/mobile/authorize?' + new URLSearchParams({
      client_id: id, redirect_uri: REDIRECT, response_type: 'code', approval_prompt: 'auto', scope: 'activity:write,read', state
    }));
  }

  /** The link Strava sends the browser back to. Ignores anything we didn't ask for. */
  async handleUrl(url) {
    if (!url || !url.startsWith(REDIRECT) || !this.auth.state) return;
    const q = new URLSearchParams(url.split('?')[1] || '');
    if (q.get('state') !== this.auth.state) return;
    this.keep({ state: null }); // one use: Android can deliver the same link twice
    this.tracker.setState({ tab: 'setup-data' });
    if (!q.get('code')) { this.say(false, 'Strava access was not granted.'); return; }
    if (!(q.get('scope') || '').includes('activity:write')) { this.say(false, 'Strava needs the upload permission. Connect again and leave it ticked.'); return; }
    try {
      const data = await this.tokenCall({ grant_type: 'authorization_code', code: q.get('code') });
      // Only sessions from here on: old ones would flood the feed.
      this.keep({ since: this.auth.since || this.tracker.now() });
      this.tracker.setState({ stravaId: '', stravaSecret: '' });
      const who = data.athlete && data.athlete.firstname;
      this.say(true, 'Connected' + (who ? ' as ' + who : '') + '. Workouts you finish from now on post to Strava.');
      await this.sync();
    } catch (e) {
      this.say(false, e.kind === 'later' ? 'Could not reach Strava. Try connecting again.' : 'Strava did not accept those keys. Check the Client ID and Secret.');
    }
  }

  async tokenCall(form) {
    const { status, data } = await this.call({ method: 'POST', url: OAUTH + '/token', form: { client_id: this.auth.id, client_secret: this.auth.secret, ...form } });
    if (status >= 300 || !data || !data.access_token) throw new StravaError('auth', 'Strava sign-in has expired. Connect again.');
    // Strava may replace the refresh token each time; the old one then stops working.
    this.keep({ access: data.access_token, refresh: data.refresh_token, expires: data.expires_at });
    return data;
  }

  async disconnect() {
    const { id, secret, refresh } = this.auth;
    this.auth = {};
    this.storage.removeItem(STORE);
    this.say(true, 'Disconnected. Activities already on Strava stay there.');
    if (!refresh) return;
    await this.http({ method: 'POST', url: OAUTH + '/revoke', headers: { Authorization: 'Basic ' + btoa(id + ':' + secret) }, form: { token: refresh } }).catch(() => {});
  }

  setRides(on) { this.keep({ rides: on }); this.tracker.setState({}); }

  // ---------- posting ----------
  async call(req) {
    let r;
    try { r = await this.http(req); } catch { throw new StravaError('later', 'No connection to Strava. It will retry next time.'); }
    if (r.status === 429) throw new StravaError('later', 'Strava’s request limit was reached. It will retry later.');
    if (r.status >= 500) throw new StravaError('later', 'Strava is having trouble. It will retry next time.');
    return r;
  }

  async api(method, path, body = {}) {
    if (!this.connected) throw new StravaError('auth', 'Strava is not connected.');
    if (!this.auth.access || this.auth.expires * 1000 < this.tracker.now() + 300000) {
      await this.tokenCall({ grant_type: 'refresh_token', refresh_token: this.auth.refresh });
    }
    const { status, data } = await this.call({ method, url: API + path, headers: { Authorization: 'Bearer ' + this.auth.access }, ...body });
    if (status === 401) { this.keep({ access: null }); throw new StravaError('auth', 'Strava refused the sign-in. If this keeps happening, disconnect and connect again.'); }
    if (status === 402 || status === 403) throw new StravaError('auth', 'Strava refused access. Its API needs an active Strava subscription.');
    if (status >= 300 && !(data && data.error)) throw new StravaError('rejected', plain(data && data.message) || 'error ' + status);
    return data || {};
  }

  mark(date, patch) {
    this.tracker.save({ history: this.tracker.state.history.map((h) => (h.date === date ? { ...h, strava: { ...h.strava, ...patch } } : h)) });
  }

  pending() {
    return this.tracker.state.history
      .filter((h) => Date.parse(h.date) >= this.auth.since && !(h.strava && (h.strava.done || h.strava.err))).reverse();
  }

  failed() { return this.tracker.state.history.filter((h) => h.strava && h.strava.err).length; }

  /** Posts every finished session not yet on Strava. Safe to repeat. */
  async sync() {
    if (!this.connected || this.busy) return;
    this.busy = true;
    let posted = 0, waiting = 0, problem = null;
    try {
      for (const entry of this.pending()) {
        try {
          const n = await this.post(entry);
          if (n === null) waiting++; else posted += n;
        } catch (e) {
          if (e.kind !== 'rejected') throw e;
          this.mark(entry.date, { err: e.message });
          problem = 'Strava could not add a workout: ' + e.message;
        }
      }
    } catch (e) {
      problem = (e && e.message) || 'Strava sync failed.';
    } finally {
      this.busy = false;
    }
    if (problem) this.say(false, problem);
    else if (waiting) this.say(true, 'Strava is still processing. It will check again next time.');
    else if (posted) this.say(true, 'Posted ' + posted + (posted === 1 ? ' activity' : ' activities') + ' to Strava.');
  }

  retry() {
    this.tracker.save({
      history: this.tracker.state.history.map((h) => {
        if (!h.strava || !h.strava.err) return h;
        return { ...h, strava: { ...h.strava, err: undefined, up: undefined } }; // undefined drops out when saved
      })
    });
    return this.sync();
  }

  // Returns how many activities were added, or null while Strava is still processing.
  // Each step is saved as it completes, so a killed app picks up where it stopped.
  async post(entry) {
    let n = 0;
    const m = entry.strava || {}, file = strengthFile(entry), ride = this.rides ? rideFields(entry) : null;
    if (file && !m.work) {
      const work = await this.upload(entry, file, m.up);
      if (!work) return null;
      this.mark(entry.date, { work });
      n++;
    }
    if (ride && !m.ride) {
      const r = await this.api('POST', '/activities', { form: ride });
      if (r.error) throw new StravaError('rejected', plain(r.error));
      this.mark(entry.date, { ride: String(r.id_str || r.id || true) });
      n++;
    }
    this.mark(entry.date, { done: true });
    return n;
  }

  async upload(entry, file, up) {
    let r;
    if (!up) {
      const id = 'fivebyfive-' + Date.parse(entry.date);
      r = await this.api('POST', '/uploads', {
        multipart: [
          { key: 'data_type', type: 'string', value: 'json' },
          { key: 'sport_type', type: 'string', value: 'WeightTraining' },
          { key: 'name', type: 'string', value: '5×5 · ' + (DAY_TITLES[entry.workout] || 'Day ' + entry.workout) },
          { key: 'external_id', type: 'string', value: id },
          { key: 'file', type: 'base64File', value: base64(JSON.stringify(file)), contentType: 'application/json', fileName: id + '.json' }
        ]
      });
      up = r.id_str || (r.id && String(r.id));
      if (up && !r.error) this.mark(entry.date, { up });
    }
    for (let i = 0; ; i++) {
      if (r && r.error) {
        // An earlier try got through but its answer was lost.
        const dup = /duplicate of\D*(\d+)/i.exec(plain(r.error));
        if (dup) return dup[1];
        throw new StravaError('rejected', plain(r.error));
      }
      if (r && r.activity_id) return String(r.activity_id);
      if (!up) throw new StravaError('rejected', 'unexpected answer from Strava');
      if (i >= POLLS) return null;
      await this.wait(1500);
      r = await this.api('GET', '/uploads/' + up);
    }
  }
}
