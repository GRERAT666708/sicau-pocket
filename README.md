<div align="center">

<img src="assets/images/icon.png" width="96" height="96" alt="泥龙课表图标" />

# 泥龙课表 · SICAU Pocket

为四川农业大学（SICAU）同学打造的轻量校园助手，使用 **Expo + React Native + TypeScript** 构建，**iOS / Android / Web 三端同源**。

![Version](https://img.shields.io/badge/version-v0.12.0-2E8B6E?style=flat-square)
![Platform](https://img.shields.io/badge/platform-iOS%20%7C%20iPadOS%20%7C%20Android%20%7C%20Web-2E8B6E?style=flat-square)
![Expo](https://img.shields.io/badge/Expo-SDK%2058-226D56?style=flat-square)
![Zero Server](https://img.shields.io/badge/server-zero%20backend-2E8B6E?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-647972?style=flat-square)

[官网](https://sicau-pocket.com/) · [下载页](https://sicau-pocket.com/download.html) · [GitHub Releases](https://github.com/GRERAT666708/sicau-pocket/releases/latest) · [隐私政策](https://sicau-pocket.com/privacy.html) · [致谢](#致谢)

</div>

---

## 为什么选择泥龙课表？（核心优势对比）

市面上不少校园课表应用依赖云端中转、只覆盖单一平台，或者把考试安排和课表割裂开。泥龙课表在架构和体验上坚持「**本地优先、三端同源、全链路打通**」：

| 维度 | 泥龙课表 · SICAU Pocket | 常见校园课表工具 |
| --- | --- | --- |
| **跨端覆盖** | **iOS + iPadOS + Android + Web 同源构建**，原生适配 iPad 分屏/四向旋转与双栏布局，并提供 iOS 小/中/大号 WidgetKit 与 Android `AppWidgetProvider` 桌面小组件 | 多为单一平台，或缺少 iPad 与原生桌面小组件 |
| **隐私与安全** | **零自有服务器 / 无中转 / 无统计埋点**；统一认证直连学校 `webvpn.sicau.edu.cn` / `auth.sicau.edu.cn`，会话 Cookie 加密存入 Keychain / Keystore，**默认不保存密码** | 常依赖开发者服务器代转请求或要求注册云端账号 |
| **导入容错率** | **三模统一认证（账号密码 / 短信 / 微信扫码）+ 内置浏览器导入 + 免登录离线截图 OCR** 三路兜底，接口微调也能照常导出课表 | 多为单一登录通道，教务改版或验证码异常即无法使用 |
| **考试全链路融合** | 自动扩展 **第 19/20+ 考试周**、课表网格红卡直显、桌面小组件红标与**小时级倒计时**、**1 天 / 1 小时双重本地提醒**、`.ics` 日历导出自带 `VALARM` | 多为孤立列表，不联动课表、小组件与系统日历 |
| **成绩与数据稳健性** | 串行队列隔离 ASP 会话状态、双源考试确认、**部分失败保护（绝不覆写旧数据）**、有效学分与初修必修 / 综合双排名，并自动补全姓名 / 专业 / 校区 | 容易因网络抖动覆盖历史数据，或缺少排名与容错保护 |
| **排错与维护** | 内置**本地脱敏诊断日志**（自动隐去学号、手机号、密码、Cookie、ticket），可一键分类筛选与分享 | 报错黑盒化，难以定位学校接口或网络问题 |
| **交互与视觉** | **Reanimated 4** 驱动、原生 `pagingEnabled` **跟手水平翻周**、粘性星期表头、实时时间红线、长按课程快捷菜单（编辑 / 删除）、清透青玉绿玻璃主题 | 切周生硬、缺少实时进度指示或界面广告信息流干扰 |

---

## 界面预览

> 截图来自 **v0.12.0** iPhone 与 iPad TestFlight 实拍（已脱敏隐去姓名、学号、教师名与考场座位号，并移除测试条目），与官网 [sicau-pocket.com](https://sicau-pocket.com/) 共用同一份高清图源。

### iPhone 实拍

| 今天 | 课表 · 一周 | 考试安排 |
| :---: | :---: | :---: |
| <img src="site/assets/img/shot-today.png" width="220" alt="iPhone 今天页" /> | <img src="site/assets/img/shot-schedule.png" width="220" alt="iPhone 课表页" /> | <img src="site/assets/img/shot-exams.png" width="220" alt="iPhone 考试安排" /> |

| 专注 | 我的 | 设置 | 空闲教室 |
| :---: | :---: | :---: | :---: |
| <img src="site/assets/img/shot-focus.png" width="180" alt="iPhone 专注页" /> | <img src="site/assets/img/shot-me.png" width="180" alt="iPhone 我的页" /> | <img src="site/assets/img/shot-settings.png" width="180" alt="iPhone 设置页" /> | <img src="site/assets/img/shot-classroom.png" width="180" alt="iPhone 空闲教室" /> |

### iPad 横屏通用适配

| 课表 · 全周宽屏 | 今天 · 双栏 | 专注 · 双栏 |
| :---: | :---: | :---: |
| <img src="site/assets/img/shot-ipad-schedule.png" width="320" alt="iPad 课表页" /> | <img src="site/assets/img/shot-ipad-today.png" width="320" alt="iPad 今天页" /> | <img src="site/assets/img/shot-ipad-focus.png" width="320" alt="iPad 专注页" /> |

<details>
<summary>展开更多 iPad 横屏截图（考试安排 / 空闲教室 / 我的 / 设置）</summary>
<br />

| 考试安排 | 空闲教室 |
| :---: | :---: |
| <img src="site/assets/img/shot-ipad-exams.png" width="420" alt="iPad 考试安排" /> | <img src="site/assets/img/shot-ipad-classroom.png" width="420" alt="iPad 空闲教室" /> |

| 我的 | 设置 |
| :---: | :---: |
| <img src="site/assets/img/shot-ipad-me.png" width="420" alt="iPad 我的页" /> | <img src="site/assets/img/shot-ipad-settings.png" width="420" alt="iPad 设置页" /> |

</details>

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
| 今天 | 清爽雾面光晕头：当前/下一节课程与实时进度条、近期 3 场考试倒计时（完整教室与座位号）、学期进度、明日预告、快捷入口、今日日程与专注统计 |
| 课表 | 10 节次网格（08:10 起，按官方作息）、一屏一周、原生 `pagingEnabled` 跟手水平翻周、流动极光正在上课高亮、非本周叠字合并、自动扩展第 19/20+ 考试周、考试红卡与详情弹层（单场 `.ics`）；iPad 横屏单行顶栏一屏看全 1–8 节并支持旋转保周次 |
| 专注 | 番茄钟（15/25/45/60 分钟 + 5 分钟短休息）、今日目标进度、近 7 天柱状图、今日课程快捷标签、本地专注待办清单、17 周可点热力图与极简全屏护眼桌面时钟 |
| 我的 | 雾面玻璃个人卡、校区切换、校园服务入口、外观与数据设置、本地脱敏诊断日志 |
| 课表导入 | 统一认证（密码 / 短信 / 微信扫码）一键同步课表；保留内置浏览器导入与免登录课表截图离线 OCR 双兜底 |
| 考试安排 | 双源确认正考与缓补考，支持学期/类型筛选，保留未确定学期的记录；同步展示在课表网格、桌面小组件、本地提醒（1 天 + 1 小时）与 `.ics` 日历导出 |
| 空闲教室 | 拉取教务处公开教室课表，按校区 / 教学楼 / 时段查询并本地缓存 |
| 成绩与排名 | 统一认证一键同步有效学分成绩、初修必修排名与综合排名，并自动补全姓名、专业与校区；保留内置浏览器导入兜底 |
| 校园卡与电费 | 绑定学校一卡通 H5（`openid` 仅存本机），支持宿舍房间记忆 |
| 校历与日历导出 | 校历原图与周历；支持导出或分享 `.ics` 文件到系统日历（含课程 + 考试与 `VALARM` 提醒，鸿蒙可用桌面日历卡片替代小组件） |
| 桌面小组件 | iOS WidgetKit（`targets/widget/`）与 Android 原生 `AppWidgetProvider`（`plugins/withScheduleWidget.js`），同步展示当日考试红标与 30 天内倒计时 |

---

## 快速下载

- **Android（arm64，Android 8.0+）**：前往 [GitHub Releases](https://github.com/GRERAT666708/sicau-pocket/releases/latest) 或 [官网下载页](https://sicau-pocket.com/download.html) 下载最新 APK（当前 `v0.12.0` / `versionCode 61`）。
- **iOS / iPadOS**：前往 **[TestFlight 公开内测](https://testflight.apple.com/join/7mSpTb1f)** 安装通用包（`0.12.0` build `17`，同时适配 iPhone 与 iPad；若微信内打开请切换至 Safari），正式版正在推进上架审核。

---

## 隐私与安全

- **无自有服务器与账号体系**：课程表、考试安排、专注记录、成绩与排名快照、个人设置均仅保存在本机。
- **凭据安全存储**：统一认证请求由设备直连学校 `webvpn.sicau.edu.cn` / `auth.sicau.edu.cn`，会话 Cookie 加密存于系统 Keychain / Keystore（`expo-secure-store`）；默认不保存密码，仅在用户主动开启「记住密码」时加密保存并可随时清除。内置浏览器导入与截图 OCR 兜底流程不接触密码。
- **按需联网**：仅在登录/同步课表、成绩与排名、考试安排、公开空闲教室或检查版本更新（只拉取 `version.json`，不带设备标识）时联网。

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

# 运行单元测试（Node v26+，覆盖加密、CookieJar、解析、双源确认等核心逻辑）
node scripts/tests/run.mjs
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

## 致谢

泥龙课表的成长离不开优秀开源项目的启发与社区贡献，在此致以诚挚感谢：

1. **[better-sicau-ios](https://github.com/zymooll/better-sicau-ios)**（作者 **[@zymooll](https://github.com/zymooll)**）  
   特别致谢作者对四川农业大学 WebVPN / 统一认证加密协议、教务系统 ASP 会话序列化、双源考试数据确认、成绩排名解析与工程容错思路的公开探索与分享。这些扎实的一线经验大幅提升了泥龙课表同步链路的稳定性与准确性。  
   > 协议说明：由于 `better-sicau-ios` 仓库根目录未附带开源许可证文件，本项目仅参考其公开的 HTTP 接口契约、加密参数与架构思路，所有 TypeScript / Swift / Kotlin 代码均由本项目独立洁净室实现。

2. **[ZZUPocket](https://github.com/3beuml/ZZUPocket)**（作者 **[@3beuml](https://github.com/3beuml)**）  
   特别致谢作者在高校口袋校园助手产品形态、页面组织与信息架构上的早期启发，为泥龙课表的诞生提供了宝贵的参考范本。

3. **开源生态**  
   感谢 Expo、React Native、React Native Reanimated、Expo Router、`qrcode-generator` 等开源项目与维护者。

---

## 备案与协议

- **APP 备案**：`蜀ICP备2026071533号-2A`
- **网站备案**：`蜀ICP备2026071533号-1`
- 本项目代码以 [MIT 协议](LICENSE) 开源；四川农业大学校名、校徽等标识归学校所有，本项目为个人学习作品，与四川农业大学官方无关。
