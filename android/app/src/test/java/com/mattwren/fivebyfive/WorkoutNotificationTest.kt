package com.mattwren.fivebyfive

import android.app.AlarmManager
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Drives the real notification: posts it, presses its button, fires its alarm. No web app involved. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class WorkoutNotificationTest {
    private lateinit var app: Application
    private val session = 1000L

    @Before
    fun setUp() {
        app = RuntimeEnvironment.getApplication()
        shadowOf(app).grantPermissions(android.Manifest.permission.POST_NOTIFICATIONS)
    }

    private fun step(key: String, i: Int, rest: Int = 180) = JSONObject()
        .put("key", key).put("i", i).put("reps", 5).put("rest", rest)
        .put("title", "$key ${i + 1}").put("text", "5 reps @ 225 lb")

    private fun sync(vararg steps: JSONObject, ack: Long = 0, restFrom: Long = 0, session: Long = this.session) =
        WorkoutNotification.sync(app, JSONObject().put("active", true).put("ack", ack).put("session", session)
            .put("steps", JSONArray(steps.toList())).put("restFrom", restFrom).put("restTarget", 180).put("restKey", ""))

    private fun note(id: Int = WorkoutNotification.WORKOUT_ID): Notification? =
        shadowOf(app.getSystemService(NotificationManager::class.java)).getNotification(id)
    private fun title() = note()!!.extras.getString(Notification.EXTRA_TITLE)
    private fun counting() = note()!!.extras.getBoolean(Notification.EXTRA_SHOW_CHRONOMETER)

    /** Robolectric won't deliver to a manifest receiver without an intent filter, so check the target and hand it over. */
    private fun press(pi: PendingIntent = note()!!.actions[0].actionIntent) {
        val intent = shadowOf(pi).savedIntent
        val target = app.packageManager.queryBroadcastReceivers(intent, 0).single().activityInfo.name
        assertEquals(WorkoutReceiver::class.java.name, target)
        WorkoutReceiver().onReceive(app, intent)
    }

    private fun alarm() = shadowOf(app.getSystemService(AlarmManager::class.java)).nextScheduledAlarm
    private fun pending(): JSONArray = WorkoutNotification.pull(app).getJSONArray("pending")
    /** Pretend the last Done was a while ago. */
    private fun passTime() {
        val p = app.getSharedPreferences("workout_notification", 0)
        p.edit().putString("state", JSONObject(p.getString("state", null)!!).put("lastDone", 1).toString()).commit()
    }

    @Test
    fun `done logs the set, starts the countdown and moves on`() {
        sync(step("squat", 2), step("squat", 3))
        assertEquals("squat 3", title())
        assertEquals("Done", note()!!.actions[0].title.toString())
        assertFalse(counting())
        press()
        assertEquals("squat 4", title())
        assertTrue(counting())
        assertTrue(note()!!.extras.getBoolean(Notification.EXTRA_CHRONOMETER_COUNT_DOWN))
        val e = pending().getJSONObject(0)
        assertEquals("squat", e.getString("key"))
        assertEquals(2, e.getInt("i"))
        assertEquals(session, e.getLong("session"))
        assertEquals(e.getLong("at") + 180_000, alarm()!!.triggerAtMs)
        assertEquals(e.getLong("at") + 180_000, note()!!.`when`)
    }

    @Test
    fun `button is a broadcast that works on the lock screen`() {
        sync(step("squat", 0))
        assertTrue(note()!!.actions[0].actionIntent.isBroadcast)
        assertFalse(note()!!.actions[0].isAuthenticationRequired)
        assertEquals(Notification.VISIBILITY_PUBLIC, note()!!.visibility)
    }

    @Test
    fun `double-tap and stale taps log one set`() {
        sync(step("squat", 0), step("squat", 1), step("squat", 2))
        val first = note()!!.actions[0].actionIntent
        press()
        press()
        assertEquals(1, pending().length())
        passTime()
        press(first)
        assertEquals(1, pending().length())
        press()
        assertEquals(2, pending().length())
        assertEquals("squat 3", title())
    }

    @Test
    fun `warm-ups leave the rest timer alone`() {
        sync(step("w:squat", 0, rest = 0), step("squat", 0))
        press()
        assertEquals("squat 1", title())
        assertFalse(counting())
        assertNull(alarm())
    }

    @Test
    fun `a stale sync cannot bring back a set or cancel its rest`() {
        sync(step("squat", 0), step("squat", 1))
        press()
        sync(step("squat", 0), step("squat", 1))
        assertEquals("squat 2", title())
        assertTrue(counting())
        sync(step("squat", 1), ack = 1, restFrom = System.currentTimeMillis())
        assertEquals(0, pending().length())
        assertTrue(counting())
    }

    @Test
    fun `rest alarm buzzes once and ends the countdown`() {
        sync(step("squat", 1), restFrom = System.currentTimeMillis() - 180_000 + 60_000)
        assertTrue(counting())
        val fire = System.currentTimeMillis() + 60_000
        WorkoutNotification.restUp(app) // early or outdated alarm
        assertNull(note(WorkoutNotification.REST_ID))
        WorkoutNotification.restUp(app, fire)
        assertEquals("Rest is up", note(WorkoutNotification.REST_ID)!!.extras.getString(Notification.EXTRA_TITLE))
        assertEquals(WorkoutNotification.REST_CHANNEL, note(WorkoutNotification.REST_ID)!!.channelId)
        assertFalse(counting())
        press()
        assertNull(note(WorkoutNotification.REST_ID))
    }

    @Test
    fun `last set shows all done, finishing clears everything, ids never repeat`() {
        sync(step("squat", 4))
        press()
        assertEquals("All sets done", title())
        assertNull(note()!!.actions)
        WorkoutNotification.sync(app, JSONObject().put("active", false).put("ack", 1))
        assertNull(note())
        assertNull(alarm())
        sync(step("bench", 0), ack = 1, session = 2000)
        assertNotNull(note())
        press()
        assertEquals(2L, pending().getJSONObject(0).getLong("id"))
    }
}
