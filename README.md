<div align="center">

<img src="assets/images/icon.png" width="96" height="96" alt="泥龙课表图标" />

# 泥龙课表 · SICAU Pocket

为四川农业大学（SICAU）同学打造的轻量校园助手，使用 **Expo + React Native + TypeScript** 构建，支持 **iOS / Android**。

![Version](https://img.shields.io/badge/version-v0.10.47-2E8B6E?style=flat-square)
![Platform](https://img.shields.io/badge/platform-iOS%20%7C%20Android-2E8B6E?style=flat-square)
![Expo](https://img.shields.io/badge/Expo-SDK%2058-226D56?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-647972?style=flat-square)

[官网](https://sicau-pocket.com/) · [下载页](https://sicau-pocket.com/download.html) · [GitHub Releases](https://github.com/GRERAT666708/sicau-pocket/releases/latest) · [隐私政策](https://sicau-pocket.com/privacy.html)

</div>

---

## 界面预览

> 截图来自 **iPhone TestFlight `v0.10.47 (build 13)`** 实拍（已做个人隐私脱敏），与官网 [sicau-pocket.com](https://sicau-pocket.com/) 共用同一份高清图源。

| 今天 | 课表 · 一周 | 专注 |
| :---: | :---: | :---: |
| <img src="site/assets/img/shot-today.png" width="240" alt="今天页" /> | <img src="site/assets/img/shot-schedule.png" width="240" alt="课表页" /> | <img src="site/assets/img/shot-focus.png" width="240" alt="专注页" /> |

| 我的 | 设置 | 空闲教室 |
| :---: | :---: | :---: |
| <img src="site/assets/img/shot-me.png" width="240" alt="我的页" /> | <img src="site/assets/img/shot-settings.png" width="240" alt="设置页" /> | <img src="site/assets/img/shot-classroom.png" width="240" alt="空闲教室" /> |

<details>
<summary>桌面小组件样式示意（待换新青玉绿配色图）</summary>
<br />
<p align="center">
  <img src="docs/screenshots/widgets.png" width="540" alt="桌面小组件样式示意" />
</p>
</details>

---

## 核心功能

| 模块 | 说明 |
| --- | --- |
| 今天 | 清爽雾面光晕头：当前/下一节课程与实时进度条、快捷入口、今日日程、专注统计 |
| 课表 | 10 节次网格（08:10 起，按官方作息）、一屏一周、连续节次自动合并、单双周 / 非本周灰底占位、翻周动画 |
| 专注 | 番茄钟（15/25/45/60 分钟）、平滑进度弧动画、标签、今日记录、17 周热力图、连续天数 |
| 我的 | 雾面玻璃个人卡、校区切换、校园服务入口、外观与数据设置 |
| 课表导入 | 支持内置浏览器登录教务网导入，也支持免登录课表截图离线 OCR 导入 |
| 空闲教室 | 拉取教务处公开教室课表，按校区 / 教学楼 / 时段查询并本地缓存 |
| 成绩查询 | 内置浏览器登录后一键解析加权平均分 / 绩点 / 挂科数 |
| 校园卡与电费 | 绑定学校一卡通 H5（`openid` 仅存本机），支持宿舍房间记忆 |
| 校历与日历导出 | 校历原图与周历；支持导出或分享 `.ics` 文件到系统日历（鸿蒙可用桌面日历卡片替代小组件） |
| 桌面小组件 | iOS WidgetKit（`targets/widget/`）与 Android 原生 `AppWidgetProvider`（`plugins/withScheduleWidget.js`） |

---

## 快速下载

- **Android（arm64，Android 8.0+）**：前往 [GitHub Releases](https://github.com/GRERAT666708/sicau-pocket/releases/latest) 或 [官网下载页](https://sicau-pocket.com/download.html) 下载最新 APK（当前 `v0.10.47` / `versionCode 57`）。
- **iOS**：当前通过 **TestFlight** 分发（build `13`），正式版正在推进上架审核。

---

## 隐私与安全

- **无自有服务器与账号体系**：课程表、专注记录、成绩快照、个人设置均仅保存在本机 `AsyncStorage`。
- **不接触账号密码**：教务网与校园一卡通登录都在学校官方网页内完成，App 不保存密码。
- **按需联网**：仅在导入课表/成绩、同步公开空闲教室或检查版本更新（只拉取 `version.json`，不带设备标识）时联网。

详见 [隐私政策](https://sicau-pocket.com/privacy.html)。

---

## 目录结构

```text
.
├── app/              # 页面与路由（expo-router，file-based routing）
├── components/       # 通用 UI 组件与动效（Reanimated 4：motion.tsx、TabBar.tsx、Glass.tsx）
├── constants/        # 主题色、间距、字号等设计令牌（清透青玉绿 theme.ts）
├── hooks/            # 自定义 React Hooks（如 useTheme.ts）
├── lib/              # 业务逻辑、课表解析、数据存储、小组件同步、日历导出等
├── modules/          # 本地原生模块桥接（mlkit-ocr、widget-bridge）
├── plugins/          # Expo Config Plugins（Android 桌面小组件与混淆规则）
├── targets/          # iOS WidgetKit 小组件扩展（SicauWidget）
├── assets/           # 图标、校徽、校历等静态资源
├── site/             # 官网静态文件、展示图与 ECS 部署脚本（site/deploy/）
├── scripts/          # 开发、构建、发版与同步脚本
└── docs/             # 参考文档（android-setup.md、sicau-api.md）
```

> 说明：`ios/`、`android/` 为原生工程目录，`.home/`（本地签名凭据与缓存）和 `docs/appstore/`（上架素材与备案资料）均已被 `.gitignore` 忽略，不会进入 Git 仓库。

---

## 本地开发

环境要求：Node.js、pnpm（或 npm / npx）、Xcode（iOS 原生构建）或 Android SDK（Android 构建）。

```bash
# 安装依赖
pnpm install

# 启动 Expo 开发服务
npx expo start

# TypeScript 类型检查（不生成构建产物）
./node_modules/.bin/tsc --noEmit
```

> 提示：`modules/mlkit-ocr` 已做可选加载保护，Web / Expo Go 可直接预览页面与动效；完整离线 OCR 与桌面小组件需在原生构建包中验证。更多说明见 [docs/android-setup.md](docs/android-setup.md) 与 [docs/sicau-api.md](docs/sicau-api.md)。

---

## 发布入口

- **iOS / TestFlight**：`bash scripts/ios-release.sh --upload`（支持 `SICAU_HOME`、`SICAU_KEYCHAIN`、`SICAU_ASC_KEY_PATH` 等环境变量覆盖；导出后自动校验 WidgetKit 图片像素上限）
- **Android APK**：`bash scripts/build-apk-local.sh --arm64`（务必带 `--arm64` 输出精简包）
- **版本与更新清单**：`pnpm run bump`、`pnpm run manifest`
- **官网（阿里云 ECS）**：见 [site/DEPLOY-ECS.md](site/DEPLOY-ECS.md)（`site/deploy/upload.sh` / `site/deploy/pull-and-deploy.sh`）
- **GitHub API 同步**：`GH_TOKEN=... node scripts/push-github.mjs`

---

## 备案与致谢

- **APP 备案**：`蜀ICP备2026071533号-2A`
- **网站备案**：`蜀ICP备2026071533号-1`
- 产品思路参考郑州大学开源项目 [ZZUPocket](https://github.com/3beuml/ZZUPocket)，开源协议详见 [LICENSE](LICENSE)。
