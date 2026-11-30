package com.usesense.reactnative.address

import android.app.Activity
import android.content.Context
import android.content.Intent
import com.usesense.sdk.flows.FlowRunResult

/**
 * Stand-in for the address bridge while the pinned native SDK has no
 * `com.usesense.sdk.address` (the default build). Same members as
 * `src/address`; every call reports that no address check runs here, so the
 * host's `RNUseSenseAddress.configure(this)` line and the JS API stay safe.
 *
 * Deleted in the release that raises the native pin to the SDK with the
 * address module. See RELEASING.md, "Human at Address".
 */
internal object AddressBridge {
    const val AVAILABLE: Boolean = false

    fun configure(context: Context) {
        runCatching {
            android.util.Log.i(
                "UseSenseAddress",
                "react-native-usesense was built without the address module (useSenseAddress=false); configure does nothing",
            )
        }
    }

    fun configure(context: Context, scheme: String): Boolean {
        configure(context)
        return false
    }

    fun setScheme(scheme: String): Boolean = false

    fun status(context: Context): Map<String, Any?>? = null

    fun isActive(context: Context): Boolean = false

    fun open(activity: Activity, onClosed: (Map<String, Any?>?) -> Unit): Boolean = false

    fun handleUrl(activity: Activity, url: String, apiBaseUrl: String): Boolean = false

    fun handleNotification(intent: Intent?): Boolean = false

    fun stop(context: Context) {}

    fun clear(context: Context) {}

    fun pendingReason(result: FlowRunResult): String? = null
}
