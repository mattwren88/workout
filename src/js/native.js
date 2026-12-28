// Thin wrappers over Capacitor plugins, with browser fallbacks so the same
// bundle runs as the HTML preview.
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Haptics } from '@capacitor/haptics';
import { Share } from '@capacitor/share';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { KeepAwake } from '@capacitor-community/keep-awake';
import { StatusBar, Style } from '@capacitor/status-bar';

export const isNative = Capacitor.isNativePlatform();

// Our own plugin: android/app/src/main/java/com/mattwren/fivebyfive/HealthSyncPlugin.kt
const HealthSync = registerPlugin('HealthSync');

export const health = isNative ? {
  async status() { return HealthSync.status(); },
  async request() { return (await HealthSync.requestPermission()).granted; },
  async write(records) { await HealthSync.writeSessions({ records }); },
  async remove(ids) { await HealthSync.deleteSessions({ ids }); }
} : null;

// Strava's API has no CORS, so requests go through Android rather than fetch().
export const strava = isNative ? {
  async http({ method, url, headers = {}, form, multipart }) {
    const req = { method, url, headers: { ...headers } };
    if (form) { req.headers['Content-Type'] = 'application/x-www-form-urlencoded'; req.data = form; }
    if (multipart) { req.headers['Content-Type'] = 'multipart/form-data'; req.dataType = 'formData'; req.data = multipart; }
    const { status, data } = await CapacitorHttp.request(req);
    return { status, data };
  },
  // Not an allowed in-app host, so Capacitor hands it to the Strava app or the browser.
  open(url) { window.location.href = url; }
} : null;

// Our own plugin: WorkoutNotificationPlugin.kt. It owns the workout notification,
// its Done button and the rest alert, so all three work while this page is asleep.
const Workout = registerPlugin('WorkoutNotification');

export function init({ onBack, onDone, onOpen, onUrl }) {
  if (!isNative) return;
  App.addListener('backButton', () => onBack());
  App.addListener('appUrlOpen', ({ url }) => onUrl(url));
  App.getLaunchUrl().then((r) => { if (r && r.url) onUrl(r.url); }).catch(() => {});
  Workout.addListener('done', () => onDone());
  Workout.addListener('open', () => onOpen());
}

// Sets logged from the notification that sync() hasn't acknowledged yet, plus its rest timer.
export async function pullWorkout() {
  if (!isNative) return null;
  try { return await Workout.pull(); } catch { return null; }
}

let permAsked = false;
export async function syncWorkout(payload) {
  if (!isNative) return;
  try {
    await Workout.sync(payload);
    if (!payload.active || permAsked) return;
    permAsked = true;
    if ((await Workout.checkPermissions()).display === 'granted') return;
    await Workout.requestPermissions();
    await Workout.refresh(); // show what was held back while the question was open
  } catch { /* notifications unavailable */ }
}

// Foreground buzz. On native the notification also vibrates; this covers the
// case where the person denied notifications.
export function buzz() {
  if (isNative) {
    Haptics.vibrate({ duration: 400 }).catch(() => {});
  } else {
    try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch { /* unsupported */ }
  }
}

let awake = false;
export function keepAwake(on) {
  if (!isNative || on === awake) return;
  awake = on;
  (on ? KeepAwake.keepAwake() : KeepAwake.allowSleep()).catch(() => {});
}

export async function shareBackup(text) {
  const name = 'five-by-five-backup-' + new Date().toISOString().slice(0, 10) + '.json';
  if (isNative) {
    const res = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
    await Share.share({ title: '5×5 backup', files: [res.uri], dialogTitle: 'Save backup' });
    return 'Backup ready. Save it to Drive, email or Files.';
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return 'Backup downloaded.';
}

export function pickFile() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json,text/plain';
    input.onchange = () => {
      const f = input.files && input.files[0];
      if (!f) { resolve(null); return; }
      f.text().then(resolve, () => resolve(null));
    };
    input.click();
  });
}

// Match the Android status bar to the theme. Style.Dark = light icons.
export function setBars(color, dark) {
  if (!isNative) return;
  StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {});
  if (color) StatusBar.setBackgroundColor({ color }).catch(() => {});
}

export function minimize() {
  if (isNative) App.minimizeApp().catch(() => {});
}
