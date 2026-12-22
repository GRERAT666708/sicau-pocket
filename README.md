# 泥龙课表 · 四川农业大学校园助手

一个为四川农业大学（SICAU）同学打造的轻量校园 App，使用 **Expo + React Native + TypeScript** 开发，支持 **iOS / Android**（另含官网静态站点 `site/`）。

- 官网：<https://sicau-pocket.com/>
- 下载页：<https://sicau-pocket.com/download.html>
- 隐私政策：<https://sicau-pocket.com/privacy.html>
- 当前版本：`v0.10.47`（iOS build `13` / Android versionCode `57`）

产品思路参考了郑州大学的开源项目 [ZZUPocket](https://github.com/3beuml/ZZUPocket)，按川农的作息、学期和校园服务重新设计。

---

## 界面预览

| 今天 | 课表 | 专注 | 我的 |
| :---: | :---: | :---: | :---: |
| ![今天](docs/screenshots/today.png) | ![课表](docs/screenshots/schedule.png) | ![专注](docs/screenshots/focus.png) | ![我的](docs/screenshots/me.png) |

![桌面小组件](docs/screenshots/widgets.png)

---

## 核心功能

| 模块 | 说明 |
| --- | --- |
| 今天 | 聚合首页：当前/下一节课程、今日时间轴、快捷入口、专注统计 |
| 课表 | 10 节次网格（08:10 起，按官方作息）、一屏一周、自动合并连续节次、单双周 / 非本周灰底占位、周次切换 |
| 专注 | 番茄钟（15/25/45/60 分钟）、标签、今日记录、17 周热力图、连续天数 |
| 我的 | 身份绑定、校区切换、校园服务入口、外观与数据设置 |
| 课表导入 | 支持教务网内置浏览器导入与课表截图离线 OCR 导入 |
| 空闲教室 | 拉取教务处公开教室课表，按教学楼与时段查询并本地缓存 |
| 成绩查询 | 内置浏览器登录后一键解析加权平均分 / 绩点 / 挂科数 |
| 校园卡与电费 | 绑定学校一卡通 H5（`openid` 仅存本机），支持房间记忆 |
| 校历与日历导出 | 校历原图与周历；支持导出/分享 `.ics` 文件到系统日历 |
| 桌面小组件 | iOS WidgetKit（`targets/widget/`）与 Android 原生 `AppWidgetProvider`（`plugins/withScheduleWidget.js`） |

---

## 目录结构

```text
.
├── app/              # 页面与路由（expo-router，file-based routing）
├── components/       # 通用 UI 组件与动效（含 motion.tsx、TabBar.tsx、Glass.tsx）
├── constants/        # 主题色、间距、字号等设计令牌（theme.ts）
├── hooks/            # 自定义 React Hooks（如 useTheme.ts）
├── lib/              # 业务逻辑、课表解析、数据存储、小组件同步、日历导出等
├── modules/          # 本地原生模块桥接（mlkit-ocr、widget-bridge）
├── plugins/          # Expo Config Plugins（Android 桌面小组件与混淆规则）
├── targets/          # iOS WidgetKit 小组件扩展（SicauWidget）
├── assets/           # 图标、校徽、校历等静态资源
├── site/             # 官网静态文件与 ECS 部署脚本（site/deploy/）
├── scripts/          # 开发、构建、发版与同步脚本
└── docs/             # 核心参考文档与 README 展示图
```

> 说明：`ios/`、`android/` 为原生工程目录，`.home/`（本地签名凭据与缓存）和 `docs/appstore/`（上架素材与备案清单）均已被 `.gitignore` 忽略，不会进入 Git 仓库。

---

## 本地开发

环境要求：Node.js、pnpm（或 npm / npx）、Xcode（iOS 真机/原生构建）或 Android SDK（Android 构建）。

```bash
# 安装依赖
pnpm install

# 启动 Expo 开发服务（推荐直接用标准命令）
npx expo start

# TypeScript 类型检查（不生成构建产物）
./node_modules/.bin/tsc --noEmit
```

> 注意：项目中 `modules/mlkit-ocr` 为自定义原生模块，完整功能（含 OCR 与小组件）需在原生构建包中验证。更多安卓命令行构建说明见 [docs/android-setup.md](docs/android-setup.md)，教务接口说明见 [docs/sicau-api.md](docs/sicau-api.md)。

---

## 发布入口

- **iOS / TestFlight**：`scripts/ios-release.sh [--upload]`
  - 默认读取 `.home/asc/` 下的 App Store Connect API Key，可通过环境变量 `SICAU_HOME`、`SICAU_ASC_KEY_PATH`、`SICAU_ASC_KEY_ID`、`SICAU_ASC_ISSUER`、`SICAU_KEYCHAIN` 覆盖。
  - 导出后会自动检查 `SicauWidget.appex/Assets.car` 的图片像素上限，防止小组件归档异常。
- **Android APK**：`bash scripts/build-apk-local.sh --arm64`（务必带 `--arm64` 输出单架构精简包）
- **版本号与更新清单**：`pnpm run bump`、`pnpm run manifest`
- **官网（阿里云 ECS）**：见 [site/DEPLOY-ECS.md](site/DEPLOY-ECS.md)，同步脚本位于 `site/deploy/upload.sh` 和 `site/deploy/pull-and-deploy.sh`
- **GitHub API 同步**（直连 `git push` 超时时使用）：`GH_TOKEN=... node scripts/push-github.mjs`

---

## 致谢与协议

详见 [LICENSE](LICENSE)。
