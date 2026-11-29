# The application namespace owns its native bridge. SDKs need their own verified rules.
-keep @com.getcapacitor.annotation.CapacitorPlugin class com.danilah.crossmath.** { @com.getcapacitor.PluginMethod public <methods>; }
-keepclassmembers class * { @android.webkit.JavascriptInterface <methods>; }
-keepattributes SourceFile,LineNumberTable,*Annotation*

# Preserve the single typed demo adapter identity for exact optimized APK verification.
-keep,allowoptimization class com.danilah.crossmath.ads.YandexDemoProvider { public *; }
