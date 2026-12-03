# 泥龙课表 · 给 Neon 的 10 条硬规矩

> 开工前先扫这 10 条，详细版见同目录 `ui-handoff-neon.md`。违反任何一条都算返工。

**仓库路径**：`/Users/grerat/Documents/deepseek-harness/default-workspace/sicau-pocket`（先 `cd` 到这里，下文相对路径都以它为准）。

1. **只精修，不重做** —— 克制、安静、绿色、玻璃质感。不要花活、不要渐变泛滥、不要霓虹/3D。
2. **颜色只从 Token 取** —— App 用 `constants/theme.ts`，网页用 `site/assets/css/style.css` 的 CSS 变量。别写死色值；课程色板 7 色顺序别动。
3. **备案号一字不差** —— App 关于页 `app/about.tsx:191-208`、官网页脚 `site/index.html:213-214`。法律要求，改错下架。
4. **图标 / 校徽水印 / 官方无关声明，原样保留** —— `assets/images/icon.png` 必须 = `docs/appstore/icon-1024.png`；`emblem-*.png` 别换；「与川农官方无关」别删。
5. **`lib/*` 零改动** —— 课表解析、存储、教务、成绩、提醒、小组件同步，全是功能逻辑，一行都别碰。
6. **`targets/widget/*` 零改动** —— iOS 桌面小组件的 Swift 与资源。
7. **不要跑 `expo prebuild` / `run:ios` / `run:android`** —— 会重写原生工程、破坏签名和小组件 target。构建打包由负责人做。
8. **不引入任何第三方依赖** —— 网页无第三方脚本/字体/CDN/统计；App 不加新 npm 包。
9. **交付前必须过检查** —— App：`npx tsc --noEmit` 0 错误；网页：无 JS 报错、浅色/深色都正常、`prefers-reduced-motion` 下无动画残留。
10. **附改动文件清单** —— 列出改了哪些文件、为什么。今天/课表/导入/小组件四个页面只做精修（App Store 审核截图已提交，大改要重拍）。
