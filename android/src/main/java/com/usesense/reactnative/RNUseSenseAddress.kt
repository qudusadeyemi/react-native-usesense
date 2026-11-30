package com.usesense.reactnative

import android.content.Context
import com.usesense.reactnative.address.AddressBridge

/**
 * The one native line a React Native app adds for Human at Address
 * (spec 8.11, SDK-41). Call it in `MainApplication.onCreate`, after
 * `super.onCreate()`:
 *
 * ```kotlin
 * RNUseSenseAddress.configure(this, "yourscheme")   // or configure(this) without reminder links
 * ```
 *
 * It must run in native code at launch, not from JS: Android restarts the
 * app process for the module's geofences, location updates and boot
 * receiver with no JS runtime, and the module re-registers them here. It
 * forwards to the native `UseSenseAddress.configure`, never throws, and does
 * nothing when no address check runs on the phone (or when this build has
 * no address module).
 *
 * Lives in this package (not the native SDK) so the line compiles in the
 * host app: the native SDK is an `implementation` dependency of this
 * library and is not on the app's compile classpath.
 */
object RNUseSenseAddress {
    /** Restores the address check after a cold start or reboot. */
    @JvmStatic
    fun configure(context: Context) {
        runCatching { AddressBridge.configure(context.applicationContext) }
    }

    /**
     * [configure] plus the reminder links' scheme (the `deep_link_scheme`
     * set in the dashboard, registered in an intent filter of your main
     * activity). Returns false, and sets no scheme, for one the server
     * would refuse.
     */
    @JvmStatic
    fun configure(context: Context, addressDeepLinkScheme: String): Boolean =
        runCatching { AddressBridge.configure(context.applicationContext, addressDeepLinkScheme) }.getOrDefault(false)

    /** True when this build includes the native address module. */
    @JvmStatic
    val isAvailable: Boolean get() = AddressBridge.AVAILABLE
}
