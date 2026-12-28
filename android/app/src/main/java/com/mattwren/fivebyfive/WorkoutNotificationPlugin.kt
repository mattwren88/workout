package com.mattwren.fivebyfive

import android.Manifest
import android.content.Intent
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import java.lang.ref.WeakReference

/**
 * Bridge between the web app and [WorkoutNotification].
 * Events: "done" (a set was logged from the notification), "open" (it was tapped).
 */
@CapacitorPlugin(
    name = "WorkoutNotification",
    permissions = [Permission(alias = "display", strings = [Manifest.permission.POST_NOTIFICATIONS])]
)
class WorkoutNotificationPlugin : Plugin() {
    override fun load() {
        live = WeakReference(this)
    }

    override fun handleOnNewIntent(intent: Intent) {
        super.handleOnNewIntent(intent)
        if (intent.getBooleanExtra(WorkoutNotification.EXTRA_OPEN, false)) notifyListeners("open", JSObject())
    }

    /** { active, ack, session, steps: [{ key, i, reps, rest, title, text }], restFrom, restTarget, restKey } */
    @PluginMethod
    fun sync(call: PluginCall) {
        WorkoutNotification.sync(context, call.data)
        call.resolve()
    }

    @PluginMethod
    fun pull(call: PluginCall) {
        call.resolve(JSObject.fromJSONObject(WorkoutNotification.pull(context)))
    }

    @PluginMethod
    fun refresh(call: PluginCall) {
        WorkoutNotification.refresh(context)
        call.resolve()
    }

    companion object {
        private var live = WeakReference<WorkoutNotificationPlugin>(null)

        /** Tell the web app, if it's running; otherwise it catches up on its next start. */
        fun notifyDone() {
            live.get()?.notifyListeners("done", JSObject())
        }
    }
}
