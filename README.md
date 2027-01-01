# 5×5

A personal barbell tracker (StrongLifts 5×5 and Lite 2×5) packaged as an Android app.
Plain JS + SCSS, built with esbuild and PostCSS, wrapped with Capacitor. Fully offline; data stays on the phone.

`reference/Main.dc.html` is the Claude Design prototype this was ported from, and `HANDOFF.md` is the design brief.

## Get the APK
Every push builds an APK on GitHub Actions (**Actions → Android APK → run → Artifacts**).
Pushes to `main` also update **Releases → Latest build**, so the newest APK is always at the same link.

On the phone, open the `.apk`, allow "install unknown apps" for your browser or Files app once, then install.

**Signing:** add the repo secrets `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS` and `KEY_PASSWORD`
(Settings → Secrets and variables → Actions). With them, each new APK installs over the old one and keeps your data.
Without them, builds use a throwaway debug key and you'd have to uninstall first, which erases the log.
Keep the keystore safe: losing it means the next build can't update the installed app.

## Develop
```sh
npm install
npm run dev       # rebuilds www/ on save, serves it with live reload
npm test          # training logic tests
npm run lint
npm run preview   # preview/index.html: one self-contained file to open in any browser
npm run android   # build www/ and copy it into the Android project
npm run apk       # needs a local Android SDK
```

`src/js/model.js` holds all the program logic (no DOM), `view.js` renders it, `native.js` wraps the
Capacitor plugins (haptics, keep-awake, share/backup) with browser fallbacks.

`WorkoutNotificationPlugin.kt` runs the workout notification: the app hands it the sets left today, and its
Done button logs them natively, so it works with the app asleep or killed. The app picks those sets up when it wakes.
`cd android && ./gradlew testReleaseUnitTest` covers it.

## Progression and plates
Setup → Lifts sets how much each main lift goes up and after how many good workouts (or holds it).
Setup → My equipment lists your bar and plates. The smallest pair sets the smallest jump, so if 2.5 kg plates are the
lightest you own, lifts go up by at least 5 kg and warm-ups and deloads round to match.

## Day C
Setup → Day C (or Edit Day C on the log) is its own list: add, remove and reorder exercises, and set weight, sets,
reps or seconds, and rest for each. Make your own if it isn't in the library (`DAYC_LIB` in `model.js`).
Turn on **Goes up** for an exercise and it adds reps after each session where you hit them all, then moves up in weight.
Setup → My equipment lists your kettlebells; weights step between those. History → Progress charts work per session.
Numbers there are separate from the same exercise used as a Day A or B accessory. Backups from before the list
existed are converted when they load.

## Strava
Setup → Sync & backup → Strava posts each finished workout with its sets, reps and weights (`src/js/strava.js`).
The title and description come from `src/js/summary.js`.
It needs a Strava subscription and your own API app from <https://www.strava.com/settings/api>, with the
Authorization Callback Domain set to `localhost`. Paste the Client ID and Secret into the app; they stay on the
phone, outside backups. Strava's API can't delete activities, so remove those on Strava.

## Backup
Setup → Sync & backup saves a v3 JSON file through the Android share sheet (Drive, email, Files).
Restore by opening the file or pasting the text. Backups from the prototype restore too.
