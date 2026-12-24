const { withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

/**
 * 保持双端启动画面为纯色自适应背景（无中心图标）：
 * 在 iOS prebuild 时自动移除 SplashScreen.storyboard 中的居中 <imageView>
 * 与 <image name="SplashScreenLogo"> 引用，保留 SplashScreenBackground（light #F4F7F3 / dark #0E1411）。
 */
module.exports = function withCleanSplash(config) {
  return withDangerousMod(config, [
    'ios',
    async (modConfig) => {
      const projectName = modConfig.modRequest.projectName || 'app';
      const storyboardPath = path.join(
        modConfig.modRequest.platformProjectRoot,
        projectName,
        'SplashScreen.storyboard',
      );
      if (fs.existsSync(storyboardPath)) {
        const original = fs.readFileSync(storyboardPath, 'utf8');
        const cleaned = stripStoryboardLogo(original);
        if (cleaned !== original) {
          fs.writeFileSync(storyboardPath, cleaned, 'utf8');
        }
      }
      return modConfig;
    },
  ]);
};

function stripStoryboardLogo(xml) {
  return xml
    .replace(/\s*<imageView[^>]*id="EXPO-SplashScreen"[\s\S]*?<\/imageView>/, '')
    .replace(/\s*<constraint[^>]*firstItem="EXPO-SplashScreen"[^>]*\/>/g, '')
    .replace(/\s*<image\s+name="SplashScreenLogo"[^>]*\/>/, '');
}
