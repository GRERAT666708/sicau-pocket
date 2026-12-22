# Android 开发环境说明

这份文档记录使用命令行 Android SDK 在 macOS 上构建与运行本项目的常用配置。

## 推荐环境变量

如果你没有安装 Android Studio，而是将命令行 SDK 放在仓库同级目录，可在终端中按需配置：

```bash
export ANDROID_HOME="$PWD/../android-sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export ANDROID_USER_HOME="$PWD/../android-user"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
```

如果已安装 Android Studio，直接将 `ANDROID_HOME` 指向 Android Studio 自带的 SDK 目录即可。

## 常用命令

```bash
# 启动 Metro 开发服务
npx expo start --port 8081

# 使用 Expo 打开 Android 开发/预览环境
npx expo run:android

# 本地构建 arm64 Release APK（发版请务必带 --arm64）
bash scripts/build-apk-local.sh --arm64

# 截取当前设备/模拟器屏幕
adb exec-out screencap -p > shot.png
```

## 常见问题

1. **`sdkmanager` 写 `~/.android` 权限报错**：可通过 `JAVA_OPTS="-Duser.home=<可写目录>"` 指定可写目录，并重新执行 `yes | sdkmanager --licenses`。
2. **`emulator: Unknown AVD name`**：确认 `ANDROID_AVD_HOME` 指向包含 `.ini` 与 `.avd/` 的目录。
3. **`adb` 提示无法创建 `~/.android`**：检查 `HOME` 或 `ANDROID_USER_HOME` 是否指向当前用户可写路径。
4. **版本号不一致导致脚本拦截**：`scripts/build-apk-local.sh` 会校验 `app.json` 与 `lib/version.ts` 的 `version` / `versionCode`，请确保两者同步（可使用 `pnpm run bump`）。
