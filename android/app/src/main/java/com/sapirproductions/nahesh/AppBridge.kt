package com.sapirproductions.nahesh

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.webkit.JavascriptInterface
import org.json.JSONObject

/**
 * הגשר שה-JavaScript של המשחק קורא לו (window.AndroidBridge).
 * כל שם מתודה כאן חייב להתאים ל-web/js/ads.js.
 */
class AppBridge(private val activity: MainActivity) {

    @JavascriptInterface
    fun showRewarded(payload: String) {
        val id = runCatching { JSONObject(payload).optString("id") }.getOrDefault("")
        activity.runOnUiThread { activity.ads.showRewarded(id) }
    }

    @JavascriptInterface
    fun isRewardedReady(): Boolean = activity.ads.isRewardedReady

    @JavascriptInterface
    fun showInterstitial() {
        activity.runOnUiThread { activity.ads.showInterstitial() }
    }

    @JavascriptInterface
    fun setBannerVisible(visible: String) {
        activity.runOnUiThread { activity.ads.setBannerVisible(visible == "true") }
    }

    @JavascriptInterface
    fun isPrivacyOptionsRequired(): Boolean = activity.ads.isPrivacyOptionsRequired

    @JavascriptInterface
    fun showPrivacyOptions() {
        activity.runOnUiThread { activity.ads.showPrivacyOptions() }
    }

    @JavascriptInterface
    fun vibrate(msText: String) {
        val ms = msText.toLongOrNull()?.coerceIn(1L, 500L) ?: return
        val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            activity.getSystemService(VibratorManager::class.java)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            activity.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
        if (vibrator == null || !vibrator.hasVibrator()) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vibrator.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE))
        } else {
            @Suppress("DEPRECATION")
            vibrator.vibrate(ms)
        }
    }

    @JavascriptInterface
    fun share(text: String) {
        activity.runOnUiThread { activity.shareText(text) }
    }

    @JavascriptInterface
    fun rateApp() {
        activity.runOnUiThread { activity.openStorePage() }
    }

    @JavascriptInterface
    fun exitApp() {
        activity.runOnUiThread { activity.finish() }
    }
}
