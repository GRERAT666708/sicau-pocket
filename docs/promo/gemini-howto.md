# 怎么让 Gemini / Veo 做这条片（照着贴）

前提：Gemini 的视频模型**一次只出 5–8 秒**，而且**画不了中文界面**。所以分工是：

| 谁做 | 做什么 |
| --- | --- |
| Gemini / Veo | 手机机身、桌面、走廊、光影、运镜、氛围 |
| 我们后期 | 把真实录屏贴进屏幕、加字幕、加横幅通知、配乐 |

不要试图让模型「生成整个 App 界面」。屏幕一律留空，我们已经有 8 段 60fps 录屏（`docs/promo/captures/`）。

---

## 第一步：先给 Gemini 一段「总设定」（整段复制）

```
你是短片导演，帮我做一条 9:16 竖屏、28 秒的产品宣传片，产品是一款中国大学生用的极简课表 App。

风格：克制的 Apple 式产品摄影，大量留白，磨砂玻璃卡片感，不炫技、不煽情。
主色只有三个：深森林绿 #0E7A43、米白 #F4F7F3、近黑 #0B0F0C；点缀色只允许一个暗金 #C9A227。
绝对不要：彩虹渐变、霓虹、赛博朋克、镜头光斑、卡通/3D 黏土风。

拍摄对象：一台深色钛金属手机（不要出现任何品牌 logo），立在木质宿舍书桌上，旁边有书和一盏暖光台灯；另一组是手持手机走在明亮的教学楼走廊。
镜头语言：低角度缓慢推近、手持跟拍 + 焦点从手移到屏幕、90° 俯拍、缓慢横移；浅景深、35mm 和 85mm 质感、轻微胶片颗粒；自然窗光 + 暖色台灯，环境里带一点冷绿反光。

最重要的一条：**手机屏幕区域必须是一块干净的发光面板（纯米白或深色渐变），不要在里面画任何文字、图标、界面、状态栏。** 屏幕内容我后期贴真实录屏。

请先按这个设定回我 4 个 5–8 秒的分镜方案（每个镜头写：时长 / 画面 / 运镜 / 光线 / 情绪），不要直接生成视频。
```

它给出分镜后，你挑 4 个，再用下面的分段 prompt 逐条生成。

---

## 第二步：逐段生成（每段一条，英文更稳）

### 镜头 A｜开场：桌面上的手机（3–4 秒）

```
Vertical 9:16, 1080x1920, 30fps. Slow low-angle dolly-in on a dark titanium iPhone standing
on a wooden dorm desk among stacked books and a warm desk lamp, early morning window light,
cool green ambient bounce, shallow depth of field, 35mm feel, subtle film grain. The phone
screen is a blank glowing off-white panel — no text, no icons, no UI, no status bar, no
notch exaggeration, no brand logo anywhere. Calm, precise camera move, no shake, no zoom
pump. Mood: quiet morning, honest student life, no people.
```

### 镜头 B｜走廊：手持手机走路（4–6 秒）

```
Vertical 9:16, 1080x1920, 30fps. Handheld follow shot from behind a student's shoulder
(face never visible) walking through a bright university corridor with tall windows and
soft green-white light. The hand holds a dark titanium iPhone; camera racks focus from the
hand to the phone. The phone screen stays a blank glowing panel — no text, no icons, no UI.
Gentle natural handheld motion, 85mm compression, shallow depth of field, warm concrete and
cool green tones. No logos, no readable signs, no faces.
```

### 镜头 C｜俯拍：桌面上手机特写（3–4 秒）

```
Vertical 9:16, 1080x1920, 30fps. 90-degree top-down shot of a dark titanium iPhone lying on
an off-white desk, a hand gently taps the blank glowing screen once, then withdraws. Soft
diffused daylight, faint green reflection, very shallow depth of field, slow micro push-in.
Screen remains a blank glowing panel — absolutely no text, icons, widgets or UI elements.
No logos, no rings, no shadows of fingers crossing the screen area.
```

### 镜头 D｜收尾：品牌定版底（4 秒）

```
Vertical 9:16, 1080x1920, 30fps. Minimal off-white #F4F7F3 studio background with an extremely
subtle frosted glass panel floating in the lower third; a very soft green light drift across
the surface, almost still, gentle breathing motion, no text of any kind (logo and name will be
added in post). Premium, quiet, generous negative space.
```

> 每段建议生成 2–3 条，挑屏幕最干净、运镜最稳的。出现中文/伪汉字/图标，直接丢弃重生成。

---

## 第三步：如果它只能「图生视频」

Gemini App 里可以传一张参考图。传我们已有的截图（`docs/promo/captures/01-today.mov` 抽一帧，或 App Store 截图 `docs/appstore/screenshots/6.9-inch/01-today.png`），然后补一句：

```
Use this image only as a reference for the phone model, framing and color grading.
Do NOT redraw or reinterpret the screen content — keep the screen as a blank glowing
panel. Add camera motion and lighting only, no text changes.
```

如果它坚持把界面重画糊了，就退回「纯空屏」方案，屏幕我们后期贴。

---

## 第四步：拿到片子之后

你把 4 段（或更多）mp4 放到桌面，告诉我文件名，我做这些：

1. 用真实录屏替换屏幕区域（8 段都在 `docs/promo/captures/`，含今天页、课表、空教室、番茄钟、成绩、校历、小组件）
2. 贴横幅通知（`12-notification-banner.png`，滑入 0.35s / 停 2.5s / 滑出 0.25s）
3. 加中文字幕（按分镜表，白字 + 半透明底，0.12s 淡入上移 8px）
4. 出 1080×1920 / 30fps 成片 + 一版 24 秒短版

---

## 常见翻车与对策

| 现象 | 对策 |
| --- | --- |
| 屏幕里冒出中文/伪汉字 | 提示里加 `no text, no UI, blank glowing panel`，或直接丢 |
| 手机变形、多指 | 换 `top-down` 或 `static tripod` 描述，少写「手」的动作 |
| 出现别的 App logo / 学校校徽 | 负面提示里加 `third-party app logos, university seal` |
| 画面太亮发灰、没有绿调 | 强调 `cool green ambient bounce, deep forest green #0E7A43 accents` |
| 运镜太猛像广告片 | 加 `slow, precise, no zoom pump, no shake, documentary calm` |
| 生成里出现人脸 | 负面提示：`no faces, no identifiable person`（我们不放真人） |
