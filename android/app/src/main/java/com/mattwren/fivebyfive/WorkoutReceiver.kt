package com.mattwren.fivebyfive

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Done taps and the rest alarm. Android starts the process for these if it has to. */
class WorkoutReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            WorkoutNotification.ACTION_DONE ->
                if (WorkoutNotification.done(context, intent.data?.schemeSpecificPart)) WorkoutNotificationPlugin.notifyDone()
            WorkoutNotification.ACTION_REST_UP -> WorkoutNotification.restUp(context)
        }
    }
}
