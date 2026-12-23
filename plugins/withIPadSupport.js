const { withInfoPlist, withXcodeProject } = require('expo/config-plugins');

/**
 * iPad 通用应用支持插件：
 * - iPhone 继续锁定竖屏（避免破坏手机端竖屏排版假设）
 * - iPad 开放全部 4 个方向 + 分屏 / 台前调度 / 自由缩放窗口
 * - 确保主 App Target 的 TARGETED_DEVICE_FAMILY = "1,2"（与 SicauWidget 一致）
 */
module.exports = function withIPadSupport(config) {
  config = withInfoPlist(config, (cfg) => {
    cfg.modResults.UIRequiresFullScreen = false;
    cfg.modResults.UISupportedInterfaceOrientations = [
      'UIInterfaceOrientationPortrait',
      'UIInterfaceOrientationPortraitUpsideDown',
    ];
    cfg.modResults['UISupportedInterfaceOrientations~ipad'] = [
      'UIInterfaceOrientationPortrait',
      'UIInterfaceOrientationPortraitUpsideDown',
      'UIInterfaceOrientationLandscapeLeft',
      'UIInterfaceOrientationLandscapeRight',
    ];
    return cfg;
  });

  config = withXcodeProject(config, (cfg) => {
    const project = cfg.modResults;
    const configurations = project.pbxXCBuildConfigurationSection();
    for (const key of Object.keys(configurations)) {
      const entry = configurations[key];
      if (!entry || typeof entry !== 'object' || !entry.buildSettings) continue;
      if (entry.buildSettings.TARGETED_DEVICE_FAMILY !== undefined) {
        entry.buildSettings.TARGETED_DEVICE_FAMILY = '"1,2"';
      }
    }
    return cfg;
  });

  return config;
};
