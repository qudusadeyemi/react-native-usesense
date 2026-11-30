package com.usesense.reactnative.address

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import com.usesense.sdk.address.ObservationStatus
import com.usesense.sdk.address.UseSenseAddress
import com.usesense.sdk.flows.FlowRunResult

/**
 * The address bridge, built against a native SDK that ships
 * `com.usesense.sdk.address` (expected Android 4.17.0 and later, HaA Phase 2;
 * the real number follows the native release).
 *
 * Compiled only with the Gradle property `useSenseAddress=true` until the
 * release that raises the native pin; `src/addressStub` stands in otherwise.
 * Both files declare the same members. See RELEASING.md, "Human at Address".
 */
internal object AddressBridge {
    const val AVAILABLE: Boolean = true

    fun configure(context: Context) = UseSenseAddress.configure(context)

    fun configure(context: Context, scheme: String): Boolean = UseSenseAddress.configure(context, scheme)

    fun setScheme(scheme: String): Boolean = UseSenseAddress.configure(scheme)

    fun status(context: Context): Map<String, Any?>? = UseSenseAddress.status(context)?.let(::toMap)

    fun isActive(context: Context): Boolean = UseSenseAddress.isActive(context)

    fun open(activity: Activity, onClosed: (Map<String, Any?>?) -> Unit): Boolean =
        UseSenseAddress.open(activity) { status -> onClosed(status?.let(::toMap)) }

    fun handleUrl(activity: Activity, url: String, apiBaseUrl: String): Boolean =
        UseSenseAddress.handle(activity, Intent(Intent.ACTION_VIEW, Uri.parse(url)), apiBaseUrl)

    fun handleNotification(intent: Intent?): Boolean = UseSenseAddress.handleNotification(intent)

    fun stop(context: Context) = UseSenseAddress.stop(context)

    fun clear(context: Context) = UseSenseAddress.clear(context)

    /** `awaiting_observation` for a run handed back after the observation setup. */
    fun pendingReason(result: FlowRunResult): String? = result.pendingReason

    private fun toMap(s: ObservationStatus): Map<String, Any?> = mapOf(
        "windowId" to s.windowId,
        "route" to s.route,
        "collecting" to s.collecting,
        "health" to s.health,
        "unitsConfirmed" to s.unitsConfirmed,
        "unitsNeeded" to s.unitsNeeded,
        "nextAction" to s.nextAction,
        "endsAt" to s.endsAtMs,
        "queuedBursts" to s.queuedBursts,
    )
}
