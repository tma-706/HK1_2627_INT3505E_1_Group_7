# Error Prone annotations referenced by AndroidX Test are only used at compile time.
-dontwarn com.google.errorprone.annotations.**

# The class is selected by its name in the adb instrumentation command.
-keep class vn.campus.lostfound.MobilePerformanceTest { *; }
