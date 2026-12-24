const { getDefaultConfig } = require('expo/metro-config');
const fs = require('fs');
const path = require('path');

/**
 * Metro 打包瘦身：
 * 全仓 100% 仅使用 Ionicons，拦截其余 18 套 @expo/vector-icons 字体以及未使用的
 * @expo-google-fonts/material-symbols，直接为 iOS / Android / Web 各省下 3.5–4.5 MB。
 */
const config = getDefaultConfig(__dirname);

const EMPTY_FONT_STUB = path.join(__dirname, 'assets/empty-font-stub.js');
if (!fs.existsSync(EMPTY_FONT_STUB)) {
  fs.mkdirSync(path.dirname(EMPTY_FONT_STUB), { recursive: true });
  fs.writeFileSync(EMPTY_FONT_STUB, 'module.exports = 0;\n');
}

const UNUSED_FONT_RE = /(?:@expo[\\/]vector-icons.*Fonts[\\/](?!Ionicons\.ttf$)[^\\/]+\.ttf|@expo-google-fonts[\\/]material-symbols.*\.ttf)$/i;

const upstreamResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName.endsWith('.ttf')) {
    const candidate = path.isAbsolute(moduleName)
      ? moduleName
      : path.resolve(path.dirname(context.originModulePath || __dirname), moduleName);
    if (UNUSED_FONT_RE.test(candidate) || UNUSED_FONT_RE.test(moduleName)) {
      return { filePath: EMPTY_FONT_STUB, type: 'sourceFile' };
    }
  }
  if (upstreamResolveRequest) {
    return upstreamResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
