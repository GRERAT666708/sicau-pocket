const { withGradleProperties } = require('expo/config-plugins');

/**
 * Android 安装包瘦身配置（幂等，跨 expo prebuild 持久生效）：
 * - expo.useLegacyPackaging=true：压缩 lib/arm64-v8a/*.so（省 ~15.4 MB 下载体积）；
 * - android.enableBundleCompression=true：压缩 JS bundle（省 ~2.5 MB）；
 * - expo.gif.enabled / expo.webp.enabled=false：移除未用的 libgifimage.so / libstatic-webp.so（启动图标由系统 OS 解码，不受影响）。
 */
const PROPS = {
  'expo.useLegacyPackaging': 'true',
  'android.enableBundleCompression': 'true',
  'expo.gif.enabled': 'false',
  'expo.webp.enabled': 'false',
};

module.exports = function withAndroidSlimming(config) {
  return withGradleProperties(config, (cfg) => {
    const list = cfg.modResults;
    for (const [key, value] of Object.entries(PROPS)) {
      const idx = list.findIndex((item) => item.type === 'property' && item.key === key);
      if (idx >= 0) {
        list[idx] = { type: 'property', key, value };
      } else {
        list.push({ type: 'property', key, value });
      }
    }
    return cfg;
  });
};
