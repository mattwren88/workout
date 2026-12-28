package com.mattwren.fivebyfive

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray
import org.json.JSONObject

/**
 * The workout notification: current set, Done button and rest countdown.
 *
 * The web app sends the sets left today; from there everything here runs without
 * it, because Android may freeze or kill the app while the phone is locked. State
 * lives in SharedPreferences. Sets marked done wait in `pending` until the web app
 * acknowledges them, so none are lost and none are logged twice.
 */
object WorkoutNotification {
    const val ACTION_DONE = "com.mattwren.fivebyfive.SET_DONE"
    const val ACTION_REST_UP = "com.mattwren.fivebyfive.REST_UP"
    const val EXTRA_OPEN = "openWorkout"
    const val REST_ID = 1
    const val WORKOUT_ID = 2
    const val REST_CHANNEL = "rest"
    const val WORKOUT_CHANNEL = "workout"

    /** Nobody finishes a set this fast: a second tap is a double-tap, not the next set. */
    const val DOUBLE_TAP_MS = 2500L

    private const val PREFS = "workout_notification"
    private const val KEY = "state"

    private fun load(c: Context): JSONObject = try {
        JSONObject(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null) ?: "{}")
    } catch (_: Exception) {
        JSONObject()
    }

    // commit(), not apply(): the process can be killed as soon as a receiver returns.
    @SuppressLint("ApplySharedPref")
    private fun store(c: Context, s: JSONObject) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, s.toString()).commit()
    }

    private fun JSONObject.list(name: String): List<JSONObject> {
        val a = optJSONArray(name) ?: return emptyList()
        return (0 until a.length()).map { a.getJSONObject(it) }
    }

    private fun JSONObject.head(): JSONObject? = list("steps").firstOrNull()
    private fun JSONObject.restEnd(): Long {
        val from = optLong("restFrom")
        return if (from > 0) from + optLong("restTarget") * 1000 else 0
    }

    private fun stepId(session: Long, step: JSONObject) = "$session/${step.getString("key")}/${step.getInt("i")}"

    /** Replace what's shown with the web app's view of the session. */
    @Synchronized
    fun sync(c: Context, p: JSONObject) {
        val old = load(c)
        val s = JSONObject()
            // Survives between sessions: ids the web app has seen must never repeat.
            .put("nextId", old.optLong("nextId", 1))
        if (p.optBoolean("active")) {
            val session = p.getLong("session")
            val pending = old.list("pending").filter { it.getLong("id") > p.optLong("ack") && it.getLong("session") == session }
            val doneIds = pending.map { stepId(session, it) }.toSet()
            s.put("active", true)
                .put("session", session)
                .put("steps", JSONArray(p.list("steps").filter { stepId(session, it) !in doneIds }))
                .put("pending", JSONArray(pending))
                .put("lastDone", old.optLong("lastDone"))
            // With sets the web app hasn't seen yet, our rest timer is the newer one.
            val rest = if (pending.isEmpty()) p else old
            s.put("restFrom", rest.optLong("restFrom"))
                .put("restTarget", rest.optLong("restTarget"))
                .put("restKey", rest.optString("restKey"))
        }
        store(c, s)
        val movedOn = s.restEnd() != old.restEnd() || s.head()?.toString() != old.head()?.toString()
        if (movedOn) NotificationManagerCompat.from(c).cancel(REST_ID)
        refresh(c)
    }

    /** Sets not yet acknowledged, and the rest timer. */
    @Synchronized
    fun pull(c: Context): JSONObject {
        val s = load(c)
        return JSONObject()
            .put("pending", JSONArray(s.list("pending")))
            .put("session", s.optLong("session"))
            .put("restFrom", s.optLong("restFrom"))
            .put("restTarget", s.optLong("restTarget"))
            .put("restKey", s.optString("restKey"))
    }

    /** Done button. Returns false when the tap was stale or a double-tap. */
    @Synchronized
    fun done(c: Context, id: String?, now: Long = System.currentTimeMillis()): Boolean {
        val s = load(c)
        val steps = s.list("steps")
        val step = steps.firstOrNull() ?: return false
        val session = s.getLong("session")
        if (id != stepId(session, step)) return false
        if (now - s.optLong("lastDone") in 0 until DOUBLE_TAP_MS) return false

        val entryId = s.optLong("nextId", 1)
        val rest = step.optLong("rest")
        val entry = JSONObject()
            .put("id", entryId).put("session", session).put("at", now)
            .put("key", step.getString("key")).put("i", step.getInt("i"))
            .put("reps", step.getInt("reps")).put("rest", rest)
        s.put("nextId", entryId + 1)
            .put("lastDone", now)
            .put("pending", JSONArray(s.list("pending") + entry))
            .put("steps", JSONArray(steps.drop(1)))
        // Warm-ups don't start a rest, same as in the app.
        if (rest > 0) s.put("restFrom", now).put("restTarget", rest).put("restKey", step.getString("key"))
        store(c, s)
        NotificationManagerCompat.from(c).cancel(REST_ID)
        refresh(c)
        return true
    }

    /** The rest alarm fired: buzz, and drop the countdown. */
    @Synchronized
    fun restUp(c: Context, now: Long = System.currentTimeMillis()) {
        val s = load(c)
        val end = s.restEnd()
        if (!s.optBoolean("active") || end == 0L || end > now + 1000) return
        val next = s.head()
        post(c, REST_ID, NotificationCompat.Builder(c, REST_CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_barbell)
            .setColor(ACCENT)
            .setContentTitle("Rest is up")
            .setContentText(next?.let { "Next: ${it.getString("title")}, ${it.getString("text")}" } ?: "That was the last set.")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setAutoCancel(true)
            .setContentIntent(openApp(c))
            .build())
        show(c, s, end)
    }

    /** Re-post the notification and re-arm the alarm from stored state. */
    @Synchronized
    fun refresh(c: Context, now: Long = System.currentTimeMillis()) {
        val s = load(c)
        schedule(c, s.restEnd().takeIf { s.optBoolean("active") && it > now })
        if (s.optBoolean("active")) show(c, s, now) else NotificationManagerCompat.from(c).cancel(WORKOUT_ID)
    }

    private fun show(c: Context, s: JSONObject, now: Long) {
        val step = s.head()
        val restEnd = s.restEnd()
        val resting = restEnd > now
        val b = NotificationCompat.Builder(c, WORKOUT_CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_barbell)
            .setColor(ACCENT)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_WORKOUT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(openApp(c))
        if (step == null) {
            b.setContentTitle("All sets done").setContentText("Tap to finish your workout.")
        } else {
            val text = step.getString("text")
            b.setContentTitle(step.getString("title"))
                .setContentText(if (resting) "Rest, then $text" else text)
                .addAction(0, "Done", doneIntent(c, stepId(s.getLong("session"), step)))
        }
        // The system draws the countdown, so it stays right with the app asleep.
        if (resting) b.setWhen(restEnd).setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(true)
        else b.setShowWhen(false)
        post(c, WORKOUT_ID, b.build())
    }

    @SuppressLint("MissingPermission") // areNotificationsEnabled covers it
    private fun post(c: Context, id: Int, n: Notification) {
        val nm = NotificationManagerCompat.from(c)
        if (!nm.areNotificationsEnabled()) return
        val system = c.getSystemService(NotificationManager::class.java)
        system.createNotificationChannel(NotificationChannel(REST_CHANNEL, "Rest timer", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Buzzes when rest is up"
            enableVibration(true)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        })
        // Default importance keeps it on the lock screen; no sound keeps it quiet.
        system.createNotificationChannel(NotificationChannel(WORKOUT_CHANNEL, "Workout", NotificationManager.IMPORTANCE_DEFAULT).apply {
            description = "Current set, with a Done button"
            setSound(null, null)
            enableVibration(false)
            setShowBadge(false)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        })
        nm.notify(id, n)
    }

    private fun schedule(c: Context, at: Long?) {
        val am = c.getSystemService(AlarmManager::class.java)
        val pi = PendingIntent.getBroadcast(c, 0, Intent(c, WorkoutReceiver::class.java).setAction(ACTION_REST_UP), FLAGS)
        when {
            at == null -> am.cancel(pi)
            Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms() ->
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            else -> am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        }
    }

    // The set is in the data URI, so each set gets its own PendingIntent and a
    // tap on an outdated notification can't log a different set.
    private fun doneIntent(c: Context, id: String): PendingIntent = PendingIntent.getBroadcast(
        c, 0,
        Intent(c, WorkoutReceiver::class.java).setAction(ACTION_DONE).setData(Uri.fromParts("set", id, null)),
        FLAGS
    )

    private fun openApp(c: Context): PendingIntent = PendingIntent.getActivity(
        c, 0,
        Intent(c, MainActivity::class.java)
            .setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra(EXTRA_OPEN, true),
        FLAGS
    )

    private const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    private const val ACCENT = 0xFF1D1B17.toInt()
}
