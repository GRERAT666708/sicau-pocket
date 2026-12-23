# AGENTS.md — 泥龙课表（SICAU Pocket）工作区避坑规则

> 本文件由新对话自动加载。完整复盘与排查命令见 [docs/postmortem-v0.11.0.md](docs/postmortem-v0.11.0.md)。

## 1. 本机工具链与命令约定
- 默认 `PATH` 不含 `node`、`pnpm`、`adb`、`gradle`、`Pillow`；工具链位于 `/Users/grerat/Documents/deepseek-harness/default-workspace/`：
  - Node / npx：`.../tools/node/bin`（Node `v26.13.0`）
  - Android 构建：`SICAU_WS=/Users/grerat/Documents/deepseek-harness/default-workspace`、`PY_BIN=.../tools/pybin/python3`（内置 `PIL`）
  - CocoaPods（Ruby 2.6.10）：`/Users/grerat/.gem/ruby/2.6.0/bin/pod`，执行时带 `RUBYOPT="-rlogger" LANG=en_US.UTF-8`
- **单元测试**：必须运行 `node scripts/tests/run.mjs`（勿直接运行 `node --test scripts/tests/*.ts`，扩展名解析会失败）。
- **类型检查**：`./node_modules/.bin/tsc --noEmit`（`scripts/tests/**` 已在 `tsconfig.json` 中排除）。
- **Python 3.9 兼容**：内联 `python3 -c` 脚本的 f-string `{}` 内不要写反斜杠，优先用 `%` 格式化。

## 2. 发版与版本号陷阱
- **`scripts/bump-version.mjs` 的两个已知缺陷**：
  1. **不会**更新 `package.json` 的 `"version"` 与 `lib/changelog.ts`，发布前必须手动补齐；
  2. 只跳过 `<td>v`，**会误替换 `site/download.html` 中 `<td class="ver-col">v...` 的历史记录行**，执行后必须用 `git diff site/download.html` 核对并恢复历史行。
- APK 构建完必须同步更新 `site/index.html`、`site/download.html` 的实际体积文案，并用 `node scripts/gen-version-json.mjs` 重新生成 `site/app/version.json`（核对 `sha256`、`md5`、`size`、`minimumVersionCode`）。
- 改动 `site/assets/css/style.css` 后，必须同步递增所有 `site/*.html` 中的 `?v=YYYYMMDD` 缓存版本号。
- 本机无 `pnpm` 时直接解包 npm tarball 安装的新依赖，发布前后需提醒在有 `pnpm` 的环境补跑 `pnpm install` 刷新 `pnpm-lock.yaml`。

## 3. iOS / TestFlight 签名与钥匙串规则
- **先查钥匙串搜索列表再归档**：运行 `security list-keychains` 和 `security find-identity -v -p codesigning "$HOME/Library/Keychains/login.keychain-db"`。
- 警惕 `/private/tmp/sicau-signing.keychain-db` 抢占搜索列表第一位（会导致 `errSecInternalComponent` 与密码弹窗）；若出现，用 `security list-keychains -d user -s "$HOME/Library/Keychains/login.keychain-db"` 移出（**不要删文件**）。
- `Xcode` Organizer 会缓存旧证书指纹（如 `7A770298...`）报 `no identity found`；此时直接对最新 `.xcarchive` 执行 `xcodebuild -exportArchive`（`signingStyle: automatic` + `-allowProvisioningUpdates` + `-authenticationKeyPath .home/asc/AuthKey_4GN64G2L6M.p8`）再 `xcrun altool --upload-app`，无需临时钥匙串密码。
- 导出后必须核对两项：`CFBundleShortVersionString` / `CFBundleVersion`，以及 `SicauWidget.appex/Assets.car` 像素上限（`PixelWidth * PixelHeight <= 248230` 且宽高 `<= 756`）。
- Xcode 菜单区分：**本地上传 TestFlight 走 `Product → Archive`**（选 `App Store Connect`，勿选 `TestFlight Internal Only`），不要点 `Integrate`（那是 Xcode Cloud）。
- `ios/` 已被 `.gitignore` 忽略；`ios/app/Info.plist` 直接引用 `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION`，切签名时同步检查两者。

## 4. Android 构建规则
- 改动 `plugins/withScheduleWidget.js` 或新增原生依赖后，必须先跑 `CI=1 npx expo prebuild --platform android --no-install`（**不要加 `--clean`**），并在前后比对 `android/app/debug.keystore` SHA-256 指纹确保老用户可覆盖安装。
- 构建 arm64 精简包命令：
  `SICAU_WS=/Users/grerat/Documents/deepseek-harness/default-workspace PY_BIN=/Users/grerat/Documents/deepseek-harness/default-workspace/tools/pybin/python3 bash scripts/build-apk-local.sh --arm64`
- 构建完核对日志中新增原生模块（如 `expo-secure-store`）已 autolinked。

## 5. Git 与 GitHub 推送规则
- **绝不盲目强推**。若 `git push` 被 `[rejected]`，先 `git fetch origin main` 并用 `git diff --summary` 比对；历史上 `scripts/push-github.mjs`（GitHub Data API）硬编码 `mode: '100644'` 曾导致提交图分叉和 7 个 `.sh` 丢可执行位。确认文件内容一致后，使用 `git merge --allow-unrelated-histories -s ours origin/main` 无损对齐再 fast-forward 推送。
- `scripts/push-github.mjs` 仅上传 `git ls-files` 跟踪文件且跳过 `*.apk`；新增未跟踪文件必须先 `git add`。

## 6. 代码与 UI 约定
- 封装玻璃容器组件（如 `components/UIKit.tsx` 的 `Card`）时，必须将内层布局属性（`gap` / `flexDirection` / `padding*` 等）拆到 `contentStyle`，避免传给外层 `GlassSurface` 导致零间距。
- 主题圆角令牌使用 `radius.pill`（无 `radius.full`）；RN 0.88 `TextInput` ref 使用 `React.ComponentRef<typeof TextInput>`。
- 课表翻周使用原生 `FlatList` `horizontal` `pagingEnabled` + 粘性表头，勿回退为 `PanResponder`。
- 教务 ASP 页面为 **GB2312** 编码（测试 fixture 用 `encodeGb2312`，勿用 UTF-8 `TextEncoder`）；周次计算统一用上海时区 `teachingMonday()`。
- 若用户附带疑似旧版 UI 截图，先核对当前代码是否已修复，再向用户说明。

## 7. 安全与开源合规
- **严禁**将 `ghp_...` token、钥匙串密码、`.p8`/`.p12`/`.key`、学生密码、Cookie、ticket、完整学号/手机号写入仓库、日志或复盘文档。若用户在对话中临时贴过 token，完成后必须立即提醒吊销。
- `better-sicau-ios`（`@zymooll`）仓库根目录无 `LICENSE`，仅参考公开接口契约与架构思路，严禁直接拷贝源码；在文档与官网致谢中保持该说明。
