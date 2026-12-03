# 泥龙课表 · 界面美化交接文档

> 给 Antigravity（Neon）的工作简报。请把这份文档当作唯一事实来源：项目里没有你的历史上下文，所有约定都写在这里。开工前先通读一遍，尤其第 2 节（设计哲学）和第 5 节（红线）。

## 仓库位置（先 `cd` 到这里）

```
/Users/grerat/Documents/deepseek-harness/default-workspace/sicau-pocket
```

项目根目录就是上面这个。下文所有相对路径（`constants/theme.ts`、`site/index.html` …）都以它为根。

---

## 0. 一句话任务

在**不改变现有设计语言、不动任何功能逻辑、不碰备案与构建**的前提下，对「泥龙课表」的**官网（纯静态站）**和 **App（Expo / React Native）**做一轮视觉精修与统一。这是「精修 / 提质感」，不是推倒重做。

---

## 1. 项目背景（30 秒了解）

- **泥龙课表**：四川农业大学校园助手 App，**个人学习作品，与学校官方无关**。
- 功能：课表（一周一屏）、空闲教室、番茄钟专注、成绩 / 校历、宿舍电费、校园卡、桌面小组件。
- 平台：iOS（TestFlight 内测）、Android（APK 直下）、Web。
- 品牌：App 显示名「泥龙课表」，官网站名叫「青禾小站」（域名 sicau-pocket.com）。
- 版本：当前 `0.10.46`。技术栈见第 3 节。

---

## 2. 设计哲学（最重要，先读）

整个产品反复强调一句话：**克制、安静、绿色、玻璃质感**。

- 官网文案原文：「没有信息流、没有签到任务、没有让人多刷一会儿的设计」「玻璃质感的卡片、校徽水印，都是克制的那种好看」。
- 所以美化的正确方向是：**统一间距 / 层次更清晰 / 深色模式对比度更好 / 玻璃材质边缘更精致 / 动效更顺滑**，而不是加花活。
- 禁止：渐变泛滥、霓虹、大面积高饱和色块、复杂 3D、第三方字体、任何 CDN 或第三方脚本（网页红线，见 5.1）。

一句话：**如果你不确定某个改动合不合适，倾向「少改一点」。**

---

## 3. 设计 Token（必须遵守，两处共用一个设计意图）

### 3.1 App（`constants/theme.ts`，单一事实来源）

`useTheme()` 返回 `Theme`，所有颜色都从这里来，**不要写死颜色字面量**。

浅色（light）：

| 角色 | 值 |
|---|---|
| 背景 `bg` | `#F4F7F3` |
| 柔和背景 `bgSoft` | `#E9F0E9` |
| 卡片 `surface` | `#FFFFFF` |
| 主文字 `text` | `#12201A` |
| 次文字 `textSecondary` | `#4A5A50` |
| 三级文字 `textTertiary` | `#637569` |
| 边框 `border` | `#E2EAE2` |
| 主色 `primary` | `#0E7A43`（绿） |
| 主色深 `primaryDark` | `#0A5C33` |
| 主色浅底 `primarySoft` | `#E1F2E7` |
| 强调 `accent` | `#C97B2E`（橙，少量点缀用） |
| 危险 `danger` | `#C0443B` |

深色（dark）：`bg #0E1411` · `surface #17211B` · `text #ECF3ED` · `primary #5BC98C` · `accent #E3A25E`。完整值见 `constants/theme.ts:58-81`。

- 圆角 `radius`：sm 10 / md 16 / lg 22 / xl 28 / pill 999（`constants/theme.ts:85-91`）。
- 间距 `spacing`：xs 4 / sm 8 / md 12 / lg 16 / xl 22 / xxl 32（`constants/theme.ts:93-100`）。
- 课程色板 `coursePalette`：7 组浅底+深前景，深色自动降饱和（`constants/theme.ts:103-111`）。**不要新增或改顺序**，否则课表配色会乱。

### 3.2 网页（`site/assets/css/style.css`，CSS 变量）

变量定义在 `:root`（`style.css:4-30`）和 `prefers-color-scheme: dark`（`style.css:32-46`）。

- 绿：`--green-700 #176b47`（主）· `--green-600 #1b7f53` · `--green-500 #22a066` · `--green-100 #e6f3ec` · `--green-50 #f2f9f5`。
- 墨：`--ink-900 #14201a` · `--ink-700 #33443b` · `--ink-500 #5d6f65` · `--ink-300 #93a39a`。
- 背景：`--bg #fff` · `--bg-soft #f6faf7` · `--card #fff`；深色 `--bg #0d1512` · `--card #14201a`。
- 圆角：`--radius-lg 22px` · `--radius-md 16px` · `--radius-sm 10px`。
- 字体 `--font`：`-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Source Han Sans SC", "Microsoft YaHei", system-ui, sans-serif`。**系统字体栈，不引入 webfont**。
- 已有动效（`style.css:243-328`）：滚动入场 `.rv`、hero 绿色光斑漂移、截图轻微浮动、卡片 hover 上浮、FAQ grid 行高展开动画，全部只动 `transform`/`opacity`，且 `prefers-reduced-motion` 时全降级为静态。**保留这个「尊重系统减少动态」的约定**。

---

## 4. 交付范围

### 4.1 网页（`site/`，纯静态，无构建）

文件清单：

| 文件 | 用途 |
|---|---|
| `site/index.html` | 首页：hero + 功能网格(9 卡) + 截图横滑 + 隐私 + FAQ 摘要 |
| `site/download.html` | 下载页：Android APK + iOS TestFlight 引导 |
| `site/faq.html` | 常见问题 |
| `site/privacy.html` | 隐私政策 |
| `site/terms.html` | 用户协议 |
| `site/404.html` | 404 |
| `site/assets/css/style.css` | 全站唯一样式表 |
| `site/assets/js/main.js` | 滚动入场、版本号注入、平台检测 |
| `site/assets/img/*` | 图标 / 截图 / 公安备案图标 |

现状已是一套完整绿白设计（毛玻璃导航、渐变 hero、卡片网格）。可优化的点（按优先级，供参考而非强制）：

1. hero 区文字层次与留白（`index.html:36-62`）。
2. 功能卡片 9 张的图标徽章与文案对齐（`index.html:64-118`）。
3. 下载页的 CTA 区与安装步骤区层次（`download.html`）。
4. FAQ 展开态的可读性（`style.css:197-205`）。
5. 移动端响应式细节（多处 `@media`）。
6. 深色模式下的卡片 / 边框对比度。

### 4.2 App（`app/` + `components/`，Expo / React Native）

页面（`app/`）：

- 4 个 tab：`(tabs)/index.tsx`（今天）、`(tabs)/schedule.tsx`（课表）、`(tabs)/focus.tsx`（专注）、`(tabs)/me.tsx`（我的）。
- push 页面：`about.tsx`（关于）、`settings.tsx`、`import.tsx`、`web-import.tsx`、`grades.tsx`、`grade-import.tsx`、`calendar.tsx`、`privacy.tsx`、`course/[id].tsx`、`course/edit.tsx`、`campus/[kind].tsx`、`ecard.tsx`、`semesters.tsx`、`import-image.tsx`、`widget-preview.tsx`。

共享组件（`components/`）：

- `Glass.tsx` —— **玻璃材质是 App 的核心视觉**。`GlassSurface`（模糊层 + 染色 + 镜面高光 + 1px 亮边）、`GlassPressable`（按下缩放 + 涟漪高光）。改这里影响全局，要小心。
- `TabBar.tsx` —— 自定义浮动玻璃 TabBar（选中滑块弹簧滑动、iOS 26 Liquid Glass 自动启用）。4 个 tab 图标/文案映射在这里。
- `UIKit.tsx` —— 基础件：`Screen` / `Card` / `SectionTitle` / `Chip` / `Badge` / `PrimaryButton` / `GhostButton` / `ListRow` / `EmptyState`。
- `AppBackground.tsx`、`motion.tsx`（动画常量 `SPRING`/`DUR`/`stackTransition`）、`GuideCard.tsx`、`Heatmap.tsx`、`WhatsNew.tsx`。

可优化的点：

1. 列表项密度与留白（`UIKit.tsx` 的 `ListRow`、`Card`）。
2. 各页面标题区 / 工具栏的一致性（很多页面手写了返回箭头，见 `about.tsx:59-64`，可抽成统一组件——但**先确认不破坏导航**）。
3. 深色模式下文字 / 边框 / 玻璃的对比度。
4. 空状态（`EmptyState`）的视觉与文案排版。
5. 按钮层级（`PrimaryButton` vs `GhostButton`）是否统一。

---

## 5. 红线（碰了就出事，逐条遵守）

### 5.1 网页红线

1. **页脚备案号，一字不差**：`site/index.html:213-214` 的「蜀ICP备2026071533号-1」和「川公网安备51010702045039号」（含 gongan.png 图标和链接）。这是法律要求，改错会被下架/处罚。
2. **无第三方脚本 / CDN / 字体 / 统计**：`style.css:1-2` 注释明确「纯静态，无构建、无外部依赖、无第三方脚本（App Store 审核友好）」。不要引入任何外部资源。
3. **SEO / OG / canonical 标签**别删（`index.html:6-18`）：title、description、keywords、og:*、canonical、theme-color、favicon。其中 og:image 和 favicon 指向 `icon.png`。
4. **版本号是 JS 注入的**：`<span data-app-version>`（`index.html:39,50`）由 `main.js` 读 `app/version.json` 填充，别改成写死。
5. **「与四川农业大学官方无关」声明**要保留（`index.html:181,190,212`）。

### 5.2 App 红线

1. **备案区，一字不差**：`app/about.tsx:191-208` 的「蜀ICP备2026071533号-2A」「蜀ICP备2026071533号-1」两行及跳转链接。**关于页整体可以美化，但这两行的文字和链接不能动。**
2. **`lib/*` 一个都别动**：课表解析（`timetable.ts`、`ocrTimetable.ts`、`gb2312.ts`）、存储（`store.ts`）、教务（`jiaowu.ts`）、成绩（`grades.ts`）、提醒（`reminders.ts`）、小组件同步（`widgetSync.ts`）等，全是功能逻辑。
3. **`targets/widget/*` 别动**：iOS 桌面小组件的 Swift 代码和资源（`index.swift`、`Assets.xcassets/*`、`Info.plist`）。
4. **图标必须一致**：`assets/images/icon.png` 必须保持 = `docs/appstore/icon-1024.png`（同一份 3D 玻璃图标，sha256 `2a5954d5…`）。美化不要动图标本身，也不要动 `app.json` 里的 icon/splash/adaptiveIcon 指向。
5. **不要跑 `expo prebuild`**：会重写 `ios/` `android/` 原生工程，破坏签名、小组件 target、ProGuard 配置。构建打包由项目负责人做，Neon 只改 TS/TSX/CSS/HTML。
6. **「与学校官方无关」声明**保留：`app/about.tsx:236-238`、`app/privacy.tsx`、`site/privacy.html`。
7. **小组件水印**：`assets/images/emblem-*.png` 是校徽水印，别替换。
8. **不新增 npm 依赖**（除非确有必要，且要在交付说明里写清楚为什么）。

---

## 6. 技术栈速览

- **App**：Expo `~58.0.23` · React Native `0.88.1` · React `19.3.0` · expo-router `~58.0.30` · TypeScript `~6.0.3` · react-native-reanimated `4.7.1`。
  - 关键依赖：`expo-blur`（玻璃模糊）、`expo-linear-gradient`、`expo-glass-effect`（iOS 26 Liquid Glass）、`react-native-svg`、`@expo/vector-icons`（Ionicons）、`expo-haptics`。
  - 路径别名 `@/` → 项目根（`tsconfig.json`），导入写 `@/components/Glass` 这种。
- **网页**：纯 HTML + CSS + 原生 JS，无框架、无构建。

---

## 7. 怎么预览 / 验证

### 7.1 网页

```bash
cd site
python3 -m http.server 8080
# 浏览器开 http://localhost:8080
```

纯静态即可。注意 `main.js` 会 fetch `/app/version.json` 和 `/assets/img/*`，用 http.server 都能正常读到。

### 7.2 App

```bash
pnpm install          # 项目根，已有 pnpm-lock.yaml
npx tsc --noEmit      # 类型检查，等价于 pnpm typecheck；改动后必须通过
npx expo start        # 起 Metro，用 Expo Go / 模拟器预览
```

- **不要** `expo prebuild`、`expo run:ios`、`expo run:android`（会动原生工程，见 5.2.5）。
- 部分页面用到原生模块（小组件、Liquid Glass），Expo Go 里可能看不到，UI 美化以主要 tab 页 + push 页为准即可。
- 改动 TS/TSX 后跑一次 `npx tsc --noEmit`，报 0 错误才算可交付。

---

## 8. 验收标准

- [ ] `npx tsc --noEmit` 通过（App）。
- [ ] 网页无 JS 报错，light / dark 都正常，`prefers-reduced-motion` 下无动画残留。
- [ ] 未引入任何第三方脚本 / 字体 / CDN / 新 npm 依赖。
- [ ] 备案号（App 关于页 + 官网页脚）、图标、校徽水印、官方无关声明全部原样保留。
- [ ] 设计 Token 未破坏：颜色仍从 `theme.ts` / CSS 变量取，课程色板 7 色顺序未变。
- [ ] `lib/*`、`targets/widget/*`、`app.json`、构建脚本（`scripts/`、`site/deploy/`）零改动。

---

## 附录：关键文件路径速查

```
constants/theme.ts                  # App 设计 Token（颜色/圆角/间距/课程色板）
hooks/useTheme.ts                   # useTheme() → Theme
components/Glass.tsx                # 玻璃材质核心（GlassSurface / GlassPressable）
components/TabBar.tsx               # 浮动玻璃 TabBar
components/UIKit.tsx                # Card / ListRow / Badge / Button 等基础件
components/motion.tsx               # 动画常量 SPRING / DUR / stackTransition
app/_layout.tsx                     # 根布局（主题、路由、状态栏）
app/(tabs)/{index,schedule,focus,me}.tsx   # 4 个 tab 页
app/about.tsx                       # 关于页（含备案区红线，191-208）
site/index.html                     # 官网首页
site/assets/css/style.css           # 全站样式
site/assets/js/main.js              # 滚动入场 / 版本注入
docs/appstore/screenshots/6.9-inch/ # 已提交 App Store 的 4 张审核截图（今天/课表/导入/小组件）
docs/appstore/icon-1024.png         # 权威图标（与 assets/images/icon.png 一致）
```

> 附注：App 的 4 张审核截图（`docs/appstore/screenshots/6.9-inch/`）已经提交 App Store。如果美化大幅改变了「今天 / 课表 / 导入 / 小组件」这几个页面的观感，需要提醒项目负责人重新截图。所以这几个页面的改动请尽量是「统一与精修」级别，避免推倒重做。
