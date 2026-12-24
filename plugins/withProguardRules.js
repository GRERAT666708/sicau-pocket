const { withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

/**
 * ML Kit 文字识别靠反射/服务加载，R8 一裁就运行时 NPE。
 * android/ 是 prebuild 产物，直接改 proguard-rules.pro 会被下次 prebuild 覆盖，
 * 所以用 config plugin 注入。
 */
const RULES = `
# Expo Modules / SecureStore / Kotlin 反射元数据（保守保护，防止 R8 裁剪引发覆盖安装启动崩溃）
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
      if (!next.includes('expo.modules.securestore.**')) {
        next += RULES;
      }
      if (next !== prev) fs.writeFileSync(file, next);
      return cfg;
    },
  ]);
};
