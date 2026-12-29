# Keep Kotlinx Serialization generated serializers
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class dev.timeboprint.data.**$$serializer { *; }
-keepclassmembers class dev.timeboprint.data.** {
    *** Companion;
}
-keepclasseswithmembers class dev.timeboprint.data.** {
    kotlinx.serialization.KSerializer serializer(...);
}
