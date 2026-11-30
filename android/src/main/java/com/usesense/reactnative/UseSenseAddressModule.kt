package com.usesense.reactnative

import android.app.Activity
import android.content.Intent
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import com.usesense.reactnative.address.AddressBridge
import java.lang.ref.WeakReference

/**
 * React Native bridge for the address module (Human at Address):
 * `status`, `isActive`, `open`, `stop`, `clear`, `setLinkScheme`,
 * `handleLink` and `handleNotification` (the names the Flutter wrapper uses). The constant `available` says
 * whether the native address module is compiled in (see [AddressBridge]).
 *
 * `configure` is not a JS method: it runs in the host's
 * `Application.onCreate` through [RNUseSenseAddress].
 *
 * A notification tap the host routes through its own activity arrives in
 * `onNewIntent`; the native call takes only the module's own intents, so
 * every other intent is left alone. Each intent is handled once: the last
 * one handled is remembered, so `handleNotification` for the same old tap
 * (the activity's launch intent does not change) never reopens the screen.
 *
 * One `open` is pending per bridge: a second `open` resolves the earlier
 * promise as `{ opened: false }` before it starts.
 */
class UseSenseAddressModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), ActivityEventListener {

    init {
        reactContext.addActivityEventListener(this)
    }

    override fun getName(): String = "UseSenseAddressModule"

    override fun getConstants(): Map<String, Any> = mapOf("available" to AddressBridge.AVAILABLE)

    @ReactMethod
    fun status(promise: Promise) {
        runCatching { AddressBridge.status(reactContext.applicationContext) }
            .onSuccess { promise.resolve(it?.let(::toWritable)) }
            .onFailure { promise.reject("unknown", it.message ?: "Could not read the address check") }
    }

    @ReactMethod
    fun isActive(promise: Promise) {
        promise.resolve(runCatching { AddressBridge.isActive(reactContext.applicationContext) }.getOrDefault(false))
    }

    /** The promise of the `open` whose screen has not closed yet; main thread only. */
    private var pendingOpen: Promise? = null

    @ReactMethod
    fun open(promise: Promise) {
        val activity = reactContext.currentActivity ?: run {
            promise.reject("no_activity", "No current activity to open the address check from")
            return
        }
        UiThreadUtil.runOnUiThread {
            // One pending open per bridge: settle the earlier caller first.
            pendingOpen?.resolve(result(opened = false, status = null))
            pendingOpen = promise
            val opened = runCatching {
                AddressBridge.open(activity) { status ->
                    UiThreadUtil.runOnUiThread {
                        // A later open already settled this promise; its own screen resolves it.
                        if (pendingOpen === promise) {
                            pendingOpen = null
                            promise.resolve(result(opened = true, status = status))
                        }
                    }
                }
            }.getOrElse {
                if (pendingOpen === promise) pendingOpen = null
                promise.reject("unknown", it.message ?: "Could not open the address check")
                return@runOnUiThread
            }
            if (!opened && pendingOpen === promise) {
                pendingOpen = null
                promise.resolve(result(opened = false, status = null))
            }
        }
    }

    @ReactMethod
    fun stop(promise: Promise) {
        runCatching { AddressBridge.stop(reactContext.applicationContext) }
            .onSuccess { promise.resolve(null) }
            .onFailure { promise.reject("unknown", it.message ?: "Could not stop the address check") }
    }

    @ReactMethod
    fun clear(promise: Promise) {
        runCatching { AddressBridge.clear(reactContext.applicationContext) }
            .onSuccess { promise.resolve(null) }
            .onFailure { promise.reject("unknown", it.message ?: "Could not clear the address check") }
    }

    /**
     * Android takes the API per link, so a given `apiBaseUrl` is remembered
     * for later `handleLink` calls that pass none. Null keeps the one set.
     */
    @ReactMethod
    fun setLinkScheme(scheme: String?, apiBaseUrl: String?, promise: Promise) {
        if (scheme.isNullOrBlank()) {
            promise.resolve(false)
            return
        }
        val ok = runCatching { AddressBridge.setScheme(scheme) }.getOrDefault(false)
        if (ok) apiBaseUrl?.takeIf { it.isNotBlank() }?.let { apiBase = it.trim() }
        promise.resolve(ok)
    }

    /** `apiBaseUrl` null: the one remembered from `setLinkScheme`, else production. */
    @ReactMethod
    fun handleLink(url: String?, apiBaseUrl: String?, promise: Promise) {
        if (url.isNullOrBlank()) {
            promise.resolve(false)
            return
        }
        val activity = reactContext.currentActivity ?: run {
            promise.reject("no_activity", "No current activity to open the address check from")
            return
        }
        val base = apiBaseUrl?.takeIf { it.isNotBlank() }?.trim() ?: apiBase
        UiThreadUtil.runOnUiThread {
            promise.resolve(runCatching { AddressBridge.handleUrl(activity, url, base) }.getOrDefault(false))
        }
    }

    /**
     * The intent that started the current activity, when it is one of the
     * module's notification taps not handled before. Resolves false for an
     * intent already handled (here or in `onNewIntent`).
     */
    @ReactMethod
    fun handleNotification(promise: Promise) {
        val intent = reactContext.currentActivity?.intent
        promise.resolve(handleOnce(intent))
    }

    override fun onNewIntent(intent: Intent) {
        handleOnce(intent)
    }

    /**
     * Hands `intent` to the native module unless it was handled before: it is
     * the intent handled last, or carries the handled mark (which survives a
     * host's `Intent(intent)` copy).
     */
    private fun handleOnce(intent: Intent?): Boolean = synchronized(Companion) {
        if (intent == null) return@synchronized false
        if (lastHandledIntent?.get() === intent || intent.getBooleanExtra(HANDLED_EXTRA, false)) {
            return@synchronized false
        }
        val handled = runCatching { AddressBridge.handleNotification(intent) }.getOrDefault(false)
        if (handled) {
            lastHandledIntent = WeakReference(intent)
            runCatching { intent.putExtra(HANDLED_EXTRA, true) }
        }
        handled
    }

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {}

    override fun invalidate() {
        reactContext.removeActivityEventListener(this)
        UiThreadUtil.runOnUiThread {
            pendingOpen?.resolve(result(opened = false, status = null))
            pendingOpen = null
        }
        super.invalidate()
    }

    private fun result(opened: Boolean, status: Map<String, Any?>?): WritableMap =
        Arguments.createMap().apply {
            putBoolean("opened", opened)
            if (status == null) putNull("status") else putMap("status", toWritable(status))
        }

    private fun toWritable(map: Map<String, Any?>): WritableMap {
        val out = Arguments.createMap()
        for ((k, v) in map) {
            when (v) {
                null -> out.putNull(k)
                is Boolean -> out.putBoolean(k, v)
                is Int -> out.putInt(k, v)
                // Epoch milliseconds exceed Int; JS numbers hold them exactly.
                is Long -> out.putDouble(k, v.toDouble())
                is Number -> out.putDouble(k, v.toDouble())
                else -> out.putString(k, v.toString())
            }
        }
        return out
    }

    private companion object {
        const val DEFAULT_API_BASE_URL = "https://api.usesense.ai"
        const val HANDLED_EXTRA = "com.usesense.reactnative.address.HANDLED"

        /** The API for links, from the last `setLinkScheme` that gave one. */
        @Volatile
        var apiBase: String = DEFAULT_API_BASE_URL

        /** The notification intent handled last (weak: never keeps an activity's intent alive). */
        var lastHandledIntent: WeakReference<Intent>? = null
    }
}
