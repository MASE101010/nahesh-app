# הגשר בין JavaScript ל-Kotlin: אסור לשנות את שמות המתודות
-keepattributes JavascriptInterface
-keepclassmembers class com.sapirproductions.nahesh.AppBridge {
    @android.webkit.JavascriptInterface <methods>;
}
