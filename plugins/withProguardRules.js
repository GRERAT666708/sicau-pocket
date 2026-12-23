const { withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

/**
 * ML Kit 文字识别靠反射/服务加载，R8 一裁就运行时 NPE。
 * android/ 是 prebuild 产物，直接改 proguard-rules.pro 会被下次 prebuild 覆盖，
 * 所以用 config plugin 注入。
 */
const RULES = `

# ML Kit 文字识别：内部通过反射/服务加载，必须整体保留，否则运行时 NPE
-keep class com.google.mlkit.** { *; }
-keep class com.google.android.gms.internal.mlkit_vision_text** { *; }
-keep class com.google.android.gms.internal.mlkit_vision_common** { *; }
-dontwarn com.google.mlkit.**
-dontwarn com.google.android.gms.internal.mlkit_vision_text**

# Expo Modules / SecureStore / Kotlin 反射元数据（防止 R8 裁剪引发启动崩溃）
-keepattributes RuntimeVisibleAnnotations, RuntimeVisibleParameterAnnotations, Signature, InnerClasses, EnclosingMethod
-keep class kotlin.Metadata { *; }
-dontwarn expo.modules.**
-keep class expo.modules.** { *; }
-keepclassmembers class expo.modules.** { *; }
-keep class expo.modules.kotlin.** { *; }
-keep class expo.modules.securestore.** { *; }
-keepclassmembers class expo.modules.securestore.** { *; }

# AndroidX Biometric & WorkManager（expo-secure-store / expo-background-task 依赖）
-dontwarn androidx.biometric.**
-keep class androidx.biometric.** { *; }
-dontwarn androidx.work.**
-keep class androidx.work.** { *; }

# Reanimated / Worklets 运行时反射
-keep class com.swmansion.reanimated.** { *; }
-keep class com.swmansion.worklets.** { *; }
`;

module.exports = function withProguardRules(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const file = path.join(cfg.modRequest.platformProjectRoot, 'app/proguard-rules.pro');
      const prev = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      let next = prev;
      if (!next.includes('com.google.mlkit.**')) {
        next += RULES;
      } else if (!next.includes('expo.modules.securestore.**')) {
        next += `
# Expo Modules / SecureStore / Kotlin 反射元数据（防止 R8 裁剪引发启动崩溃）
-keepattributes RuntimeVisibleAnnotations, RuntimeVisibleParameterAnnotations, Signature, InnerClasses, EnclosingMethod
-keep class kotlin.Metadata { *; }
-keep class expo.modules.securestore.** { *; }
-keepclassmembers class expo.modules.securestore.** { *; }

# AndroidX Biometric & WorkManager（expo-secure-store / expo-background-task 依赖）
-dontwarn androidx.biometric.**
-keep class androidx.biometric.** { *; }
-dontwarn androidx.work.**
-keep class androidx.work.** { *; }

# Reanimated / Worklets 运行时反射
-keep class com.swmansion.worklets.** { *; }
`;
      }
      if (next !== prev) fs.writeFileSync(file, next);
      return cfg;
    },
  ]);
};
