# AndroidX Test references this compile-time annotation, and never uses it on Android.
-dontwarn com.google.errorprone.annotations.CanIgnoreReturnValue

# The class is selected by its name in the adb instrumentation command.
-keep class vn.campus.lostfound.MobilePerformanceTest { *; }
