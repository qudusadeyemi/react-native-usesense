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

/**
 * React Native bridge for the address module (Human at Address):
 * `status`, `isActive`, `open`, `stop`, `clear`, `setDeepLinkScheme`,
 * `handleUrl` and `handleNotification`. The constant `available` says
 * whether the native address module is compiled in (see [AddressBridge]).
 *
 * `configure` is not a JS method: it runs in the host's
 * `Application.onCreate` through [RNUseSenseAddress].
 *
 * A notification tap the host routes through its own activity arrives in
 * `onNewIntent`; the native call takes only the module's own intents, so
 * every other intent is left alone.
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

    @ReactMethod
    fun open(promise: Promise) {
        val activity = reactContext.currentActivity ?: run {
            promise.reject("no_activity", "No current activity to open the address check from")
            return
        }
        UiThreadUtil.runOnUiThread {
            val opened = runCatching {
                AddressBridge.open(activity) { status ->
                    promise.resolve(result(opened = true, status = status))
                }
            }.getOrElse {
                promise.reject("unknown", it.message ?: "Could not open the address check")
                return@runOnUiThread
            }
            if (!opened) promise.resolve(result(opened = false, status = null))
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

    /** Android takes the API per link (`handleUrl`), so `apiBaseUrl` is unused here. */
    @ReactMethod
    fun setDeepLinkScheme(scheme: String?, @Suppress("UNUSED_PARAMETER") apiBaseUrl: String?, promise: Promise) {
        if (scheme.isNullOrBlank()) {
            promise.resolve(false)
            return
        }
        promise.resolve(runCatching { AddressBridge.setScheme(scheme) }.getOrDefault(false))
    }

    @ReactMethod
    fun handleUrl(url: String?, apiBaseUrl: String?, promise: Promise) {
        if (url.isNullOrBlank()) {
            promise.resolve(false)
            return
        }
        val activity = reactContext.currentActivity ?: run {
            promise.reject("no_activity", "No current activity to open the address check from")
            return
        }
        val base = apiBaseUrl?.takeIf { it.isNotBlank() } ?: DEFAULT_API_BASE_URL
        UiThreadUtil.runOnUiThread {
            promise.resolve(runCatching { AddressBridge.handleUrl(activity, url, base) }.getOrDefault(false))
        }
    }

    /** The intent that started the current activity, when it is one of the module's notification taps. */
    @ReactMethod
    fun handleNotification(promise: Promise) {
        val intent = reactContext.currentActivity?.intent
        promise.resolve(runCatching { AddressBridge.handleNotification(intent) }.getOrDefault(false))
    }

    override fun onNewIntent(intent: Intent) {
        runCatching { AddressBridge.handleNotification(intent) }
    }

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {}

    override fun invalidate() {
        reactContext.removeActivityEventListener(this)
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
    }
}
