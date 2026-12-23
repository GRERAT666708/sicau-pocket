# v0.11.0 开发与三端发布复盘（Postmortem & Runbook）

> 归档日期：2026-12-23  
> 适用范围：泥龙课表（SICAU Pocket）`v0.11.0`（Android `versionCode 58` / iOS `buildNumber 14`）开发、构建与三端发布全流程。  
> 配套自动加载规则见根目录 [AGENTS.md](../AGENTS.md)。

---

## 一、失误与踩坑清单（现象 → 根因 → 解决 → 预防）

### 1. iOS TestFlight 签名卡死：`errSecInternalComponent` 与旧证书指纹缓存
- **现象**：
  1. 执行 `bash scripts/ios-release.sh --upload` 编译通过，但在 `CodeSign SicauWidget.appex` 失败：`errSecInternalComponent`。
  2. 改为在 Xcode 中点击 `Product → Archive → Distribute App` 后仍弹密码框。
  3. 移出临时钥匙串后，Xcode 仍报错：`codesign command failed (7A7702988DB02CFB988D3C1D50D5CB8E2A1EAF90: no identity found)`。
- **根因**：
  1. 历史脚本创建的临时钥匙串 `/private/tmp/sicau-signing.keychain-db` 处于**已锁定**状态，且排在 macOS 钥匙串搜索列表**第一位**，挡住了本来就持有有效 `Apple Distribution: ChengYi Wang (HV6N28UTVZ)`（`EC6C9F8FB921FB65E562B8FFD47DFF71EA5C4A15`）的 `login.keychain-db`。
  2. 移出搜索列表后，已打开的 Xcode Organizer 仍缓存旧证书指纹 `7A770298...`。
- **解决**：
  1. `security list-keychains -d user -s "$HOME/Library/Keychains/login.keychain-db"` 将旧临时钥匙串移出搜索列表（**未删除文件**）。
  2. 直接用 Xcode 归档好的 `.xcarchive`，执行 `xcodebuild -exportArchive`（`signingStyle: automatic` + `-allowProvisioningUpdates` + `-authenticationKeyPath .home/asc/AuthKey_4GN64G2L6M.p8`）导出 `21 MB` IPA，再通过 `xcrun altool --upload-app` 成功上传（Delivery UUID `07188ea9-a74c-4e1f-bb66-25891cda3f5f`）。
- **预防**：
  - 每次发 iOS 包前先运行 `security list-keychains` 和 `security find-identity -v -p codesigning "$HOME/Library/Keychains/login.keychain-db"`。
  - 尽量优先走 `login.keychain-db` + 云端自动签名 + ASC API Key，不依赖密码未知的 `/tmp/*.keychain-db`。

### 2. Xcode 操作误点 Xcode Cloud 向导
- **现象**：用户打开了 `Select Product`（`Choose an app or framework to use with Xcode Cloud`）弹窗，误把 `Expo` Pod 选作目标。
- **根因**：菜单误点 `Integrate → Create Workflow`，而非 `Product → Archive`。
- **解决**：取消弹窗，确认顶部工具栏为 `app > Any iOS Device (arm64)`，走 `Product → Archive → Distribute App → App Store Connect`。
- **预防**：指导文档中明确区分 `Product → Archive`（本地上传 TestFlight）与 `Integrate`（Xcode Cloud），并提醒选择 **`App Store Connect`** 而非仅限内部的 `TestFlight Internal Only`。

### 3. `scripts/bump-version.mjs` 漏改与误改
- **现象**：
  1. 跑完 `node scripts/bump-version.mjs 0.11.0` 后，`package.json` 仍停留在 `"0.10.47"`。
  2. `site/download.html` 中历史表格前两行（`v0.10.47`、`v0.10.46`）被错误替换成了 `v0.11.0`。
- **根因**：
  1. 脚本只改了 `app.json`、`lib/version.ts`、`site/index.html`、`site/download.html`，未包含 `package.json` 与 `lib/changelog.ts`。
  2. 脚本过滤历史行的条件是 `line.includes('<td>v')`，未匹配 `<td class="ver-col">v`。
- **解决**：手动更新 `package.json` 与 `lib/changelog.ts`，并在 `site/download.html` 恢复两条历史版本号并插入真正的 `v0.11.0` 行。
- **预防**：在 `AGENTS.md` 中固化检查清单：跑完 `bump-version.mjs` 必查 `git diff site/download.html`，并手动同步 `package.json`、`lib/changelog.ts` 与 APK 体积文案。

### 4. Android 构建缺 `PIL` 模块与原生小组件需重新 `prebuild`
- **现象**：
  1. 首次运行 `SICAU_WS=... bash scripts/build-apk-local.sh --arm64` 报错 `ModuleNotFoundError: No module named 'PIL'`。
  2. 现有 `android/` 生成于 `expo-secure-store` 接入与 `plugins/withScheduleWidget.js` 改动之前，直接编译会打出旧小组件。
- **根因**：系统默认 `python3` 未安装 Pillow；内置 Pillow 的解释器位于 `.../tools/pybin/python3`。
- **解决**：
  1. 先记录 `android/app/debug.keystore` SHA-256 指纹，执行 `CI=1 npx expo prebuild --platform android --no-install`（不加 `--clean`），核对指纹一致且 `ScheduleWidgetProvider.kt` / `ScheduleWidgetSmallProvider.kt` 已包含 `urgencyLabel`。
  2. 指定 `PY_BIN=/Users/grerat/Documents/deepseek-harness/default-workspace/tools/pybin/python3` 完成构建（2m10s，35.8 MB，`expo-secure-store 58.0.4` 自动链接成功）。
- **预防**：构建命令固定同时携带 `SICAU_WS` 和 `PY_BIN`。

### 5. GitHub `main` 历史分叉与脚本可执行位丢失
- **现象**：`git push origin main` 被 `[rejected]`；fetch 后发现远端 `origin/main`（`378fc09`）与本地 `dd75880` 提交说明完全一致，但树哈希不同。
- **根因**：之前使用 `scripts/push-github.mjs` 通过 GitHub Git Data API 推送时，脚本重建了提交对象并把所有文件模式硬编码为 `100644`，导致历史分叉及 7 个 `.sh` / `.mjs` 脚本丢失 `100755` 可执行位。
- **解决**：先 `git diff --summary dd75880 origin/main` 确认文件内容 **100% 相同**（仅 7 个 mode change），随后执行 `git merge --allow-unrelated-histories -s ours origin/main` 完成无强推 fast-forward 对齐，再推送 `main` 与 `v0.11.0` 标签。
- **预防**：遇 `rejected` 绝不盲目强推，必须先 `fetch + diff --summary`；以后网络可达时优先用原生 `git push`。

### 6. 内联 Python 3.9 f-string 语法错误
- **现象**：校验 `SicauWidget.appex/Assets.car` 时报 `SyntaxError: f-string expression part cannot include a backslash`。
- **根因**：macOS 自带 Python 3.9 不支持在 f-string `{...}` 表达式内包含转义双引号 `\"`。
- **解决**：单独重跑改用 `%` 格式化的版本，确认输出 `ok: 小组件图片都在归档上限内`。
- **预防**：内联 `python3 -c` 统一使用 `%` 格式化或单双引号错开。

### 7. 前序迭代中的代码与环境坑（一并归档）
- **`components/UIKit.tsx` `Card` 零间距**：外层 `GlassSurface` 接收了 `gap` / `padding*` 等内层布局属性 → 已通过 `splitCardStyle()` 拆分至 `contentStyle`。
- **令牌与类型**：无 `radius.full`（应为 `radius.pill`）；RN 0.88 `TextInput` ref 用 `React.ComponentRef<typeof TextInput>`。
- **翻周手感**：`PanResponder` 切周生硬 → 已改为原生 `FlatList` `horizontal` `pagingEnabled` + Reanimated 粘性表头。
- **测试运行器**：Node v26 无法直接跑 `node --test scripts/tests/*.ts`（无扩展名导入）→ 必须用 `node scripts/tests/run.mjs`。
- **GB2312 编码**：教务 ASP 页面为 GB2312，测试 fixture 需用 `encodeGb2312(html)`。
- **CocoaPods（Ruby 2.6.10）**：需带 `RUBYOPT="-rlogger"` 运行 `/Users/grerat/.gem/ruby/2.6.0/bin/pod`。
- **安全与隐私**：对话中不要回显或落盘任何 token（已提醒用户吊销临时 `ghp_...` token）；`better-sicau-ios` 根目录无 `LICENSE`，仅洁净室借鉴契约与思路。

---

## 二、标准发版核对清单（下次发版直接照走）

1. **版本与文案**：
   - `node scripts/bump-version.mjs <X.Y.Z>`
   - 手动同步 `package.json` `"version"` 与 `lib/changelog.ts`
   - `git diff site/download.html` 确认历史 `<td class="ver-col">v...` 未被误改
   - 若改了 `style.css`，同步更新 `site/*.html` 的 `?v=YYYYMMDD`
2. **代码质量校验**：
   - `./node_modules/.bin/tsc --noEmit`
   - `node scripts/tests/run.mjs`
   - `npx expo export --platform web --output-dir /tmp/sicau-web-export && rm -rf /tmp/sicau-web-export`
3. **Android APK**：
   - 记录 `debug.keystore` SHA-256 → `CI=1 npx expo prebuild --platform android --no-install` → 复核指纹
   - `SICAU_WS=... PY_BIN=.../tools/pybin/python3 bash scripts/build-apk-local.sh --arm64`
   - 复制 APK → 更新 `site/index.html` / `download.html` 体积文案 → `node scripts/gen-version-json.mjs`
4. **GitHub**：
   - `git status` 确认无 `.home/`、`ios/`、`android/`、`*.apk`
   - `git commit` + `git tag -a vX.Y.Z` → `git push origin main && git push origin vX.Y.Z`
   - 创建 GitHub Release 并挂载 `sicau-pocket-vX.Y.Z-arm64.apk`（若用临时 token，上传后立即吊销）
5. **iOS TestFlight**：
   - `security list-keychains` 确认 `login.keychain-db` 排在第一位
   - 核对 `ios/app.xcodeproj` 的 `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION`
   - Xcode `Product → Archive`（选 `app > Any iOS Device (arm64)`）
   - 若 Organizer 报错旧证书指纹，用 `xcodebuild -exportArchive`（automatic + ASC `.p8`）→ 校验 `Info.plist` 与 `Assets.car` → `xcrun altool --upload-app`
6. **官网 ECS**：
   - 待 GitHub Release APK 就绪后在 Workbench 执行 `sudo bash /var/www/sicau-pocket/deploy/pull-and-deploy.sh sicau-pocket.com`
   - 验收 `https://sicau-pocket.com/`、`/app/version.json`、`/apk/sicau-pocket-latest.apk`

---

## 三、归档时尚未闭环的事项
- 确认是否已在 GitHub Settings 中吊销 `v0.11.0` 上传时使用的临时 `ghp_...` token。
- 官网 `sicau-pocket.com` 待在 ECS Workbench 执行 `pull-and-deploy.sh` 完成同步。
- `pnpm-lock.yaml` 待在有 `pnpm` 的环境补跑 `pnpm install` 刷新锁文件。
- `scripts/bump-version.mjs` 的两处缺陷已记录，暂未修改（按计划保持只归档文档）。
